-- no.talk · 0008 RIDE CODES + DRIVER PICKUP INFO + OPS DASHBOARD
--
-- Founder round:
--   · Every ride gets ONE human ID (NT-1042) that the rider, the driver and
--     support all see and quote.
--   · The driver sees how far the customer is, how long to reach them, and
--     exactly where to meet them — stamped onto each offer at dispatch.
--   · A main dashboard: ride counts, revenue, silence rate, live rides.
--
-- Note on route calculation: the Google Maps key lives in the APP (engine
-- routes.ts calls the Routes API from the client, falls back to a haversine
-- estimate). The DB prices whatever distance/duration it is given using
-- pricing_config — your per-km / per-minute rates are already data here.

-- ─── one shared ride ID ───────────────────────────────────────────
create sequence if not exists public.ride_code_seq start 1042;
alter table public.rides
  add column if not exists code text unique
    default ('NT-' || nextval('public.ride_code_seq'));
update public.rides set code = 'NT-' || nextval('public.ride_code_seq') where code is null;

-- ─── driver-facing pickup info on every offer ─────────────────────
alter table public.ride_offers
  add column if not exists eta_minutes int,
  add column if not exists pickup_label text;

create or replace function public.dispatch_offers(p_ride uuid) returns int
language plpgsql security definer set search_path = public as $$
declare cfg jsonb; k int; ttl int; radius int; speed_kmh numeric := 28; n int := 0;
        r record; d record; v_road_m numeric;
begin
  select value into cfg from public.app_config where key = 'dispatch';
  k      := coalesce((cfg->>'nearest_drivers')::int, 4);
  ttl    := coalesce((cfg->>'offer_ttl_seconds')::int, 20);
  radius := coalesce((cfg->>'search_radius_m')::int, 8000);
  select * into r from public.rides where id = p_ride;
  if r is null or r.status not in ('requested','offering') then return 0; end if;
  for d in
    select dr.user_id, st_distance(dl.location, r.pickup) as dist_m
      from public.drivers dr
      join public.driver_locations dl on dl.driver_id = dr.user_id
     where dr.online
       and r.mode::text = any(dr.services)
       and dl.updated_at > now() - interval '2 minutes'
       and st_dwithin(dl.location, r.pickup, radius)
       and dr.user_id <> r.rider_id
       and not exists (select 1 from public.rides ar
                        where ar.driver_id = dr.user_id
                          and ar.status in ('accepted','arrived','in_progress'))
       and not exists (select 1 from public.ride_offers ro
                        where ro.ride_id = p_ride and ro.driver_id = dr.user_id)
     order by dist_m asc
     limit k
  loop
    v_road_m := d.dist_m * 1.35;   -- roads are never straight lines
    insert into public.ride_offers
      (ride_id, driver_id, distance_km, eta_minutes, pickup_label, expires_at)
    values (
      p_ride, d.user_id,
      round((v_road_m / 1000.0)::numeric, 2),
      greatest(1, ceil((v_road_m / 1000.0 / speed_kmh) * 60))::int,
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

-- ─── the main dashboard (admin only) ──────────────────────────────
create or replace function public.ops_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not (public.is_admin() or coalesce(auth.jwt()->>'role','') = 'service_role') then
    raise exception 'ADMIN_ONLY';
  end if;
  select jsonb_build_object(
    'totalRides',        (select count(*) from public.rides),
    'activeNow',         (select count(*) from public.rides where status in ('accepted','arrived','in_progress')),
    'completedRides',    (select count(*) from public.rides where status = 'completed'),
    'scheduledRides',    (select count(*) from public.rides where status = 'scheduled'),
    'cancelledByDriver', (select count(*) from public.rides where status = 'cancelled_by_driver'),
    'perfectlySilentPct', coalesce((
        select round(100.0 * count(*) filter (where not exists (
                 select 1 from public.silence_violations v2
                  where v2.ride_id = r.id and not v2.is_warning
                    and v2.status in ('confirmed','auto_confirmed')))
               / greatest(count(*), 1))
          from public.rides r
         where r.status = 'completed' and r.silent_mode and not r.chat_allowed), 100),
    'revenueTotal',      coalesce((select sum(fare_total) from public.rides where status = 'completed'), 0),
    'onlineDrivers',     (select count(*) from public.drivers where online),
    'confirmedViolations', (select count(distinct ride_id) from public.silence_violations
                             where not is_warning and status in ('confirmed','auto_confirmed')),
    'recentRides', coalesce((
      select jsonb_agg(row order by row->>'requestedAt' desc)
        from (
          select jsonb_build_object(
            'rideId', r.id,
            'code', r.code,
            'route', r.pickup_label || ' → ' ||
                     coalesce(r.dropoff_label, case when r.open_ride then 'open ride' else '—' end),
            'riderName', coalesce(pr.full_name, '—'),
            'driverName', pd.full_name,
            'mode', r.mode,
            'status', r.status,
            'total', r.fare_total,
            'requestedAt', r.requested_at
          ) as row
          from public.rides r
          left join public.profiles pr on pr.id = r.rider_id
          left join public.profiles pd on pd.id = r.driver_id
          order by r.requested_at desc
          limit 20
        ) recent), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke execute on function public.ops_dashboard() from public, anon;
