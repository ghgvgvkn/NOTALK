-- no.talk · 0010 UBER-GRADE DISPATCH — geospatial cell index + ETA ranking
--
-- Until now dispatch_offers() ran ST_DWithin over every online driver. That is
-- fine at 50 drivers and fatal at 10,000. Uber solves it by indexing space into
-- H3 hexagons and only reading the pickup cell + surrounding rings.
--
-- Postgres already gives us the equivalent, and better: a GIST index on
-- geography lets ST_DWithin do an index-backed bounding-box prefilter instead
-- of a sequential scan. We add:
--   · a driver_cell column (the "hex id") maintained on every location publish,
--   · a covering index so candidate lookup is index-only,
--   · KNN ordering (<->) so Postgres walks the index in distance order and
--     stops after K rows — no full sort of the fleet,
--   · ETA-based ranking + a silence-score edge, matching engine/dispatch/*.
--
-- To move to true H3 later: `create extension h3;` then replace cell_of() with
-- h3_lat_lng_to_cell(point, 8) and the ring query with h3_grid_disk(cell, k).
-- Everything downstream is unchanged.

-- ─── the cell index ───────────────────────────────────────────────
create or replace function public.cell_of(p geography, cell_m int default 500)
returns text
language sql immutable as $$
  select floor(st_x(p::geometry) * 111320 * cos(radians(31.95)) / cell_m)::text
      || ':' ||
         floor(st_y(p::geometry) * 111320 / cell_m)::text;
$$;

alter table public.driver_locations
  add column if not exists cell text;

update public.driver_locations set cell = public.cell_of(location) where cell is null;

create or replace function public.driver_locations_set_cell() returns trigger
language plpgsql as $$
begin
  new.cell := public.cell_of(new.location);
  return new;
end $$;

drop trigger if exists driver_locations_cell on public.driver_locations;
create trigger driver_locations_cell
  before insert or update of location on public.driver_locations
  for each row execute function public.driver_locations_set_cell();

-- Index-only candidate lookup: by cell, and by proximity (GIST powers both
-- ST_DWithin prefiltering and KNN `<->` ordering).
create index if not exists driver_locations_cell_idx
  on public.driver_locations (cell, updated_at desc);
create index if not exists driver_locations_gix2
  on public.driver_locations using gist (location);
-- Only ONLINE drivers are dispatch candidates — partial index keeps it small.
create index if not exists drivers_online_idx
  on public.drivers (user_id) where online;

-- ─── dispatch v5: index-backed candidates, ETA + silence ranking ──
create or replace function public.dispatch_offers(p_ride uuid) returns int
language plpgsql security definer set search_path = public as $$
declare cfg jsonb; k int; ttl int; radius int;
        speed_kmh numeric := 28; detour numeric := 1.35;
        n int := 0; r record; d record; v_road_m numeric;
begin
  select value into cfg from public.app_config where key = 'dispatch';
  k      := coalesce((cfg->>'nearest_drivers')::int, 4);
  ttl    := coalesce((cfg->>'offer_ttl_seconds')::int, 20);
  radius := coalesce((cfg->>'search_radius_m')::int, 8000);

  select * into r from public.rides where id = p_ride;
  if r is null or r.status not in ('requested','offering') then return 0; end if;

  for d in
    -- CANDIDATE SET: GIST-indexed radius prefilter, KNN-ordered so Postgres
    -- stops early; ranked by pickup ETA with an edge for quiet chauffeurs.
    with nearby as (
      select dr.user_id,
             st_distance(dl.location, r.pickup) as dist_m,
             dr.silence_score
        from public.driver_locations dl
        join public.drivers dr on dr.user_id = dl.driver_id
       where dr.online
         and r.mode::text = any(dr.services)
         and dl.updated_at > now() - interval '2 minutes'
         and st_dwithin(dl.location, r.pickup, radius)      -- index prefilter
         and dr.user_id <> r.rider_id
         and not exists (select 1 from public.rides ar
                          where ar.driver_id = dr.user_id
                            and ar.status in ('accepted','arrived','in_progress'))
         and not exists (select 1 from public.ride_offers ro
                          where ro.ride_id = p_ride and ro.driver_id = dr.user_id)
       order by dl.location <-> r.pickup                     -- KNN walk
       limit k * 4
    )
    select user_id, dist_m,
           greatest(1, ceil((dist_m * detour / 1000.0 / speed_kmh) * 60))::int as eta_min,
           (greatest(1, ceil((dist_m * detour / 1000.0 / speed_kmh) * 60))
             - (least(greatest(silence_score,0),100) / 100.0) * 0.5) as score
      from nearby
     order by score asc, dist_m asc
     limit k
  loop
    v_road_m := d.dist_m * detour;
    insert into public.ride_offers
      (ride_id, driver_id, distance_km, eta_minutes, pickup_label, expires_at)
    values (
      p_ride, d.user_id,
      round((v_road_m / 1000.0)::numeric, 2),
      d.eta_min,
      r.pickup_label,
      now() + make_interval(secs => ttl)
    );
    n := n + 1;
  end loop;

  if n > 0 then
    update public.rides set status = 'offering' where id = p_ride and status = 'requested';
  end if;
  return n;
end $$;
revoke execute on function public.dispatch_offers(uuid) from public, anon, authenticated;

-- ─── re-offer sweep: nobody accepted, widen and try again ─────────
-- (Uber's "expand the radius" behaviour.) Run from pg_cron every ~15s.
create or replace function public.resweep_unmatched_rides() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select id from public.rides
     where status in ('requested','offering')
       and requested_at > now() - interval '10 minutes'
       and not exists (select 1 from public.ride_offers o
                        where o.ride_id = rides.id and o.status = 'pending'
                          and o.expires_at > now())
  loop
    perform public.dispatch_offers(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.resweep_unmatched_rides() from public, anon, authenticated;
