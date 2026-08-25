-- no.talk · 0015 VENUE QUEUES — airport/hotel FIFO ranks.
-- QAIA requires first-in-first-out. Street dispatch (nearest wins) would get
-- the platform thrown out of the airport, so venues get their own mode.

create table public.venues (
  id text primary key,
  name text not null,
  center geography(point,4326) not null,
  radius_m int not null default 1200,
  stale_after_s int not null default 900,
  active boolean not null default true
);
insert into public.venues (id, name, center, radius_m) values
  ('qaia','Queen Alia International Airport',
   st_setsrid(st_makepoint(35.9932, 31.7226),4326)::geography, 1200)
on conflict (id) do nothing;
alter table public.venues enable row level security;
create policy "venues: readable" on public.venues for select using (true);

create table public.venue_queue (
  venue_id text not null references public.venues(id) on delete cascade,
  driver_id uuid not null references public.drivers(user_id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (venue_id, driver_id)
);
create index venue_queue_order_idx on public.venue_queue (venue_id, joined_at);
alter table public.venue_queue enable row level security;
create policy "queue: readable by drivers and staff" on public.venue_queue
  for select using (auth.uid() = driver_id or public.is_staff('view_live'));

-- Join the rank — refused unless physically inside the geofence.
create or replace function public.venue_queue_join(p_venue text, p_lat double precision, p_lng double precision)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record; pos int;
begin
  select * into v from public.venues where id = p_venue and active;
  if v is null then raise exception 'VENUE_NOT_FOUND'; end if;
  if not st_dwithin(st_setsrid(st_makepoint(p_lng,p_lat),4326)::geography, v.center, v.radius_m) then
    raise exception 'OUTSIDE_VENUE';
  end if;
  insert into public.venue_queue (venue_id, driver_id)
  values (p_venue, auth.uid())
  on conflict (venue_id, driver_id) do update set last_seen_at = now();
  select count(*) into pos from public.venue_queue q
   where q.venue_id = p_venue
     and q.joined_at <= (select joined_at from public.venue_queue
                          where venue_id = p_venue and driver_id = auth.uid());
  return jsonb_build_object('venue', p_venue, 'position', pos,
                            'ahead', pos - 1, 'eta_minutes', greatest(0,(pos-1)*4));
end $$;

create or replace function public.venue_queue_heartbeat(p_venue text, p_lat double precision, p_lng double precision)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select * into v from public.venues where id = p_venue;
  if v is null then return false; end if;
  if not st_dwithin(st_setsrid(st_makepoint(p_lng,p_lat),4326)::geography, v.center, v.radius_m) then
    delete from public.venue_queue where venue_id = p_venue and driver_id = auth.uid();
    return false;                                  -- drifted out, place lost
  end if;
  update public.venue_queue set last_seen_at = now()
   where venue_id = p_venue and driver_id = auth.uid();
  return true;
end $$;

create or replace function public.venue_queue_leave(p_venue text) returns void
language sql security definer set search_path = public as $$
  delete from public.venue_queue where venue_id = p_venue and driver_id = auth.uid();
$$;

-- Declined the fare → back of the line.
create or replace function public.venue_queue_send_back(p_venue text, p_driver uuid) returns void
language sql security definer set search_path = public as $$
  update public.venue_queue set joined_at = now()
   where venue_id = p_venue and driver_id = p_driver;
$$;

-- Drop sleeping phones. pg_cron every minute.
create or replace function public.venue_queue_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with gone as (
    delete from public.venue_queue q
     using public.venues v
     where v.id = q.venue_id
       and q.last_seen_at < now() - make_interval(secs => v.stale_after_s)
    returning 1)
  select count(*) into n from gone;
  return n;
end $$;
revoke execute on function public.venue_queue_sweep() from public, anon, authenticated;

-- FIFO assignment: longest wait wins, distance is irrelevant here.
create or replace function public.venue_queue_call_next(p_venue text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare next_driver uuid;
begin
  perform public.venue_queue_sweep();
  select driver_id into next_driver from public.venue_queue
   where venue_id = p_venue order by joined_at asc limit 1;
  if next_driver is null then return null; end if;
  delete from public.venue_queue where venue_id = p_venue and driver_id = next_driver;
  return next_driver;
end $$;

create or replace function public.venue_queue_status(p_venue text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'venue', p_venue,
    'depth', (select count(*) from public.venue_queue where venue_id = p_venue),
    'position', (select count(*) from public.venue_queue q
                  where q.venue_id = p_venue
                    and q.joined_at <= coalesce((select joined_at from public.venue_queue
                          where venue_id = p_venue and driver_id = auth.uid()), 'infinity')),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'driverId', q.driver_id, 'name', p.full_name, 'waitingMin',
        floor(extract(epoch from (now()-q.joined_at))/60)) order by q.joined_at)
      from public.venue_queue q join public.profiles p on p.id = q.driver_id
     where q.venue_id = p_venue), '[]'::jsonb));
$$;

alter publication supabase_realtime add table public.venue_queue;
