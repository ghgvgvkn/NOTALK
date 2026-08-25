-- no.talk · 0003 RIDES & DISPATCH — pricing, rides (3 modes, open rides,
-- book-for-someone-else), nearest-driver offers, accept/pass, and the
-- founder rule: after a driver accepts, ONLY the driver can cancel.

-- ─── pricing (all calculations configurable, per founder) ─────────────────
create table public.pricing_config (
  mode public.ride_mode not null,
  tier public.ride_tier not null,
  base_fare numeric(10,3) not null default 0,
  per_km numeric(10,3) not null default 0,
  per_min numeric(10,3) not null default 0,
  min_fare numeric(10,3) not null default 0,
  music_fee numeric(10,3) not null default 0,
  waiting_free_min int not null default 5,
  waiting_per_min numeric(10,3) not null default 0.100,
  currency text not null default 'JOD',
  primary key (mode, tier)
);
insert into public.pricing_config (mode, tier, base_fare, per_km, per_min, min_fare, music_fee) values
  ('silent','standard',      1.000, 0.350, 0.040, 2.500, 0),
  ('silent','premium',       1.400, 0.500, 0.055, 3.000, 0),
  ('silent','extra_premium', 1.700, 0.600, 0.065, 3.500, 1.500);
alter table public.pricing_config enable row level security;
create policy "pricing: readable" on public.pricing_config for select using (true);

create table public.fixed_prices (
  mode public.ride_mode not null check (mode in ('night_drive','chauffeur')),
  minutes int not null,
  price numeric(10,3) not null,
  primary key (mode, minutes)
);
insert into public.fixed_prices values
  ('night_drive',  30,  7.000), ('night_drive',  60, 12.000), ('night_drive', 120, 21.000),
  ('chauffeur',    60,  6.000), ('chauffeur',   120, 10.000), ('chauffeur',   300, 22.000);
alter table public.fixed_prices enable row level security;
create policy "fixed prices: readable" on public.fixed_prices for select using (true);

create table public.app_config (
  key text primary key,
  value jsonb not null
);
insert into public.app_config values
  ('dispatch', '{"nearest_drivers":4,"offer_ttl_seconds":20,"search_radius_m":8000,"max_daily_passes_without_penalty":3}'),
  ('payments', '{"driver_take_rate":0.75,"silence_bonus":0.600,"instant_payout_fee":0.500,"currency":"JOD"}');
alter table public.app_config enable row level security;
create policy "config: readable" on public.app_config for select using (true);

-- ─── rides ────────────────────────────────────────────────────────────────
create table public.rides (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles(id),
  driver_id uuid references public.drivers(user_id),
  mode public.ride_mode not null,
  tier public.ride_tier,
  status public.ride_status not null default 'requested',
  open_ride boolean not null default false,          -- pickup only, metered as you go
  pickup geography(point,4326) not null,
  pickup_label text not null,
  dropoff geography(point,4326),
  dropoff_label text,
  booked_for_name text,                              -- "ride for Mom"
  booked_for_phone text,
  playlist_url text,                                 -- extra premium / night drive
  chat_allowed boolean not null default false,       -- night drives may allow talk
  silent_mode boolean not null default true,         -- chauffeur may switch monitoring off
  duration_minutes int,                              -- fixed-price modes
  payment_method public.tx_method not null default 'apple_pay',
  quote jsonb,
  distance_m int,
  duration_s int,
  waiting_s int not null default 0,
  fare_base numeric(10,3), fare_distance numeric(10,3), fare_time numeric(10,3),
  fare_waiting numeric(10,3), fare_music numeric(10,3), fare_total numeric(10,3),
  currency text not null default 'JOD',
  cancel_reason text,
  requested_at timestamptz not null default now(),
  accepted_at timestamptz, started_at timestamptz,
  completed_at timestamptz, cancelled_at timestamptz,
  constraint silent_needs_tier check (mode <> 'silent' or tier is not null),
  constraint fixed_needs_duration check (mode = 'silent' or duration_minutes is not null),
  constraint dropoff_or_open check (open_ride or mode <> 'silent' or dropoff is not null)
);
create index rides_rider_idx on public.rides (rider_id, requested_at desc);
create index rides_driver_idx on public.rides (driver_id, requested_at desc);
alter table public.rides enable row level security;
create policy "rides: rider reads own" on public.rides
  for select using (auth.uid() = rider_id);
-- (driver read policy added below, after ride_offers exists)

create table public.ride_offers (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  driver_id uuid not null references public.drivers(user_id) on delete cascade,
  status public.offer_status not null default 'pending',
  distance_km numeric(6,2),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  unique (ride_id, driver_id)
);
create index ride_offers_driver_idx on public.ride_offers (driver_id, status, sent_at desc);
alter table public.ride_offers enable row level security;
create policy "offers: driver sees own" on public.ride_offers
  for select using (auth.uid() = driver_id);
create policy "offers: rider sees own ride offers" on public.ride_offers
  for select using (exists (select 1 from public.rides r where r.id = ride_id and r.rider_id = auth.uid()));

create policy "rides: driver reads assigned or offered" on public.rides
  for select using (
    auth.uid() = driver_id
    or exists (select 1 from public.ride_offers o where o.ride_id = rides.id and o.driver_id = auth.uid())
  );

-- Rider can watch the assigned driver's live location during an active ride.
create policy "locations: visible to matched rider" on public.driver_locations
  for select using (
    auth.uid() = driver_id
    or exists (
      select 1 from public.rides r
      where r.driver_id = driver_locations.driver_id
        and r.rider_id = auth.uid()
        and r.status in ('accepted','arrived','in_progress')
    )
  );

create table public.driver_daily_stats (
  driver_id uuid not null references public.drivers(user_id) on delete cascade,
  day date not null default current_date,
  passes int not null default 0,
  rides int not null default 0,
  primary key (driver_id, day)
);
alter table public.driver_daily_stats enable row level security;
create policy "daily stats: own" on public.driver_daily_stats
  for select using (auth.uid() = driver_id);

-- ─── fare quote (price appears once the route is known) ───────────────────
create or replace function public.quote_fare(
  p_mode public.ride_mode,
  p_tier public.ride_tier,
  p_distance_m int,
  p_duration_s int,
  p_music boolean default false,
  p_duration_minutes int default null,
  p_open_ride boolean default false
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c record; f record; music numeric(10,3) := 0;
        base numeric(10,3); dist numeric(10,3); tm numeric(10,3); total numeric(10,3);
begin
  if p_mode = 'silent' then
    select * into c from public.pricing_config where mode = 'silent' and tier = p_tier;
    if c is null then raise exception 'NO_PRICING_FOR_TIER'; end if;
    if p_music then music := c.music_fee; end if;
    if p_open_ride or p_distance_m is null then
      return jsonb_build_object('metered', true, 'base', c.base_fare,
        'per_km', c.per_km, 'per_min', c.per_min, 'music_fee', music,
        'waiting_free_min', c.waiting_free_min, 'waiting_per_min', c.waiting_per_min,
        'currency', c.currency);
    end if;
    base := c.base_fare;
    dist := round(c.per_km * p_distance_m / 1000.0, 3);
    tm   := round(c.per_min * p_duration_s / 60.0, 3);
    total := greatest(base + dist + tm, c.min_fare) + music;
    return jsonb_build_object('metered', false, 'base', base, 'distance', dist,
      'time', tm, 'music_fee', music, 'total', total, 'currency', c.currency,
      'waiting_free_min', c.waiting_free_min, 'waiting_per_min', c.waiting_per_min);
  else
    select * into f from public.fixed_prices where mode = p_mode and minutes = p_duration_minutes;
    if f is null then raise exception 'NO_FIXED_PRICE_FOR_DURATION'; end if;
    return jsonb_build_object('metered', false, 'fixed', true,
      'total', f.price, 'minutes', f.minutes, 'currency', 'JOD');
  end if;
end $$;

-- ─── dispatch: offer to the K nearest eligible drivers ────────────────────
create or replace function public.dispatch_offers(p_ride uuid) returns int
language plpgsql security definer set search_path = public as $$
declare cfg jsonb; k int; ttl int; radius int; n int := 0; r record; d record;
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
    insert into public.ride_offers (ride_id, driver_id, distance_km, expires_at)
    values (p_ride, d.user_id, round((d.dist_m/1000.0)::numeric, 2),
            now() + make_interval(secs => ttl));
    n := n + 1;
  end loop;
  if n > 0 then
    update public.rides set status = 'offering' where id = p_ride and status = 'requested';
  end if;
  return n;
end $$;
revoke execute on function public.dispatch_offers(uuid) from public, anon, authenticated;

-- ─── request a ride (phone-verified riders only) ──────────────────────────
create or replace function public.request_ride(
  p_mode public.ride_mode,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_pickup_label text,
  p_tier public.ride_tier default null,
  p_dropoff_lat double precision default null,
  p_dropoff_lng double precision default null,
  p_dropoff_label text default null,
  p_open_ride boolean default false,
  p_duration_minutes int default null,
  p_playlist_url text default null,
  p_chat_allowed boolean default false,
  p_silent_mode boolean default true,
  p_booked_for_name text default null,
  p_booked_for_phone text default null,
  p_payment public.tx_method default 'apple_pay',
  p_est_distance_m int default null,
  p_est_duration_s int default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ride uuid; v_quote jsonb; v_dropoff geography;
begin
  perform public.assert_phone_verified();
  if p_mode = 'silent' and p_tier is null then raise exception 'TIER_REQUIRED'; end if;
  if p_mode <> 'silent' and p_duration_minutes is null then raise exception 'DURATION_REQUIRED'; end if;
  if p_mode = 'silent' and not p_open_ride and p_dropoff_lat is null then
    raise exception 'DROPOFF_OR_OPEN_RIDE_REQUIRED';
  end if;
  if p_playlist_url is not null and p_mode = 'silent' and p_tier <> 'extra_premium' then
    raise exception 'PLAYLIST_NEEDS_EXTRA_PREMIUM';
  end if;
  if p_dropoff_lat is not null then
    v_dropoff := st_setsrid(st_makepoint(p_dropoff_lng, p_dropoff_lat), 4326)::geography;
  end if;
  v_quote := public.quote_fare(p_mode, p_tier, p_est_distance_m, p_est_duration_s,
                               p_playlist_url is not null, p_duration_minutes, p_open_ride);
  insert into public.rides
    (rider_id, mode, tier, open_ride, pickup, pickup_label, dropoff, dropoff_label,
     booked_for_name, booked_for_phone, playlist_url, chat_allowed, silent_mode,
     duration_minutes, payment_method, quote, distance_m, duration_s, status)
  values
    (auth.uid(), p_mode, p_tier, p_open_ride,
     st_setsrid(st_makepoint(p_pickup_lng, p_pickup_lat), 4326)::geography, p_pickup_label,
     v_dropoff, p_dropoff_label, p_booked_for_name, p_booked_for_phone, p_playlist_url,
     (p_mode = 'night_drive' and p_chat_allowed),
     case when p_mode = 'chauffeur' then p_silent_mode
          when p_mode = 'night_drive' then not p_chat_allowed
          else true end,
     p_duration_minutes, p_payment, v_quote, p_est_distance_m, p_est_duration_s, 'requested')
  returning id into v_ride;
  perform public.dispatch_offers(v_ride);
  return v_ride;
end $$;

-- ─── driver responses ─────────────────────────────────────────────────────
create or replace function public.accept_offer(p_offer uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare o record; r record;
begin
  select * into o from public.ride_offers
   where id = p_offer and driver_id = auth.uid() for update;
  if o is null then raise exception 'OFFER_NOT_FOUND'; end if;
  if o.status <> 'pending' or o.expires_at < now() then raise exception 'OFFER_EXPIRED'; end if;
  select * into r from public.rides where id = o.ride_id for update;
  if r.status not in ('requested','offering') then raise exception 'RIDE_ALREADY_TAKEN'; end if;
  update public.rides
     set driver_id = auth.uid(), status = 'accepted', accepted_at = now()
   where id = r.id;
  update public.ride_offers set status = 'accepted', responded_at = now() where id = p_offer;
  update public.ride_offers set status = 'expired'
   where ride_id = r.id and id <> p_offer and status = 'pending';
  insert into public.driver_daily_stats (driver_id, rides) values (auth.uid(), 1)
    on conflict (driver_id, day) do update set rides = public.driver_daily_stats.rides + 1;
  perform public.notify(r.rider_id, 'ride', 'Driver on the way',
    'Your driver accepted and is heading to you — silently.', r.id);
  return r.id;
end $$;

create or replace function public.pass_offer(p_offer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ride_offers set status = 'passed', responded_at = now()
   where id = p_offer and driver_id = auth.uid() and status = 'pending';
  insert into public.driver_daily_stats (driver_id, passes) values (auth.uid(), 1)
    on conflict (driver_id, day) do update set passes = public.driver_daily_stats.passes + 1;
end $$;

create or replace function public.mark_arrived(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.rides set status = 'arrived'
   where id = p_ride and driver_id = auth.uid() and status = 'accepted';
  if not found then raise exception 'RIDE_NOT_IN_ACCEPTED_STATE'; end if;
end $$;

create or replace function public.start_ride(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.rides set status = 'in_progress', started_at = now()
   where id = p_ride and driver_id = auth.uid() and status in ('accepted','arrived');
  if not found then raise exception 'RIDE_NOT_READY_TO_START'; end if;
end $$;

-- Founder rule: cancelling belongs to the DRIVER. Riders may only abandon
-- a request BEFORE any driver has accepted it.
create or replace function public.driver_cancel_ride(p_ride uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if p_reason not in ('rider_no_show','wrong_pickup','safety_concern','car_issue','other') then
    raise exception 'INVALID_CANCEL_REASON';
  end if;
  select * into r from public.rides
   where id = p_ride and driver_id = auth.uid() for update;
  if r is null then raise exception 'NOT_YOUR_RIDE'; end if;
  if r.status not in ('accepted','arrived','in_progress') then
    raise exception 'RIDE_NOT_CANCELLABLE';
  end if;
  update public.rides
     set status = 'cancelled_by_driver', cancel_reason = p_reason, cancelled_at = now()
   where id = p_ride;
  perform public.notify(r.rider_id, 'ride', 'Your driver cancelled',
    'Reason: ' || replace(p_reason, '_', ' ') || '. We are finding you a new driver.', p_ride);
end $$;

create or replace function public.rider_abandon_request(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.rides set status = 'abandoned_by_rider', cancelled_at = now()
   where id = p_ride and rider_id = auth.uid() and status in ('requested','offering');
  if not found then
    raise exception 'CANNOT_CANCEL_AFTER_ACCEPT'
      using hint = 'Once a driver accepts, only the driver can cancel.';
  end if;
  update public.ride_offers set status = 'expired'
   where ride_id = p_ride and status = 'pending';
end $$;

-- ─── complete & bill (settlement + silence bonus live in 0004/0005) ───────
create or replace function public.complete_ride(
  p_ride uuid, p_distance_m int, p_duration_s int, p_waiting_s int default 0
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; c record;
        v_base numeric(10,3) := 0; v_dist numeric(10,3) := 0; v_time numeric(10,3) := 0;
        v_wait numeric(10,3) := 0; v_music numeric(10,3) := 0; v_total numeric(10,3) := 0;
begin
  select * into r from public.rides
   where id = p_ride and driver_id = auth.uid() for update;
  if r is null then raise exception 'NOT_YOUR_RIDE'; end if;
  if r.status not in ('accepted','arrived','in_progress') then
    raise exception 'RIDE_NOT_ACTIVE';
  end if;
  if r.mode = 'silent' then
    select * into c from public.pricing_config where mode = 'silent' and tier = r.tier;
    v_base  := c.base_fare;
    v_dist  := round(c.per_km * coalesce(p_distance_m, r.distance_m, 0) / 1000.0, 3);
    v_time  := round(c.per_min * coalesce(p_duration_s, r.duration_s, 0) / 60.0, 3);
    v_wait  := round(c.waiting_per_min * greatest(coalesce(p_waiting_s,0)/60.0 - c.waiting_free_min, 0)::numeric, 3);
    v_music := case when r.playlist_url is not null then c.music_fee else 0 end;
    v_total := greatest(v_base + v_dist + v_time, c.min_fare) + v_wait + v_music;
  else
    select price into v_total from public.fixed_prices
     where mode = r.mode and minutes = r.duration_minutes;
    v_base := v_total;
  end if;
  update public.rides
     set status = 'completed', completed_at = now(),
         distance_m = coalesce(p_distance_m, distance_m),
         duration_s = coalesce(p_duration_s, duration_s),
         waiting_s = coalesce(p_waiting_s, 0),
         fare_base = v_base, fare_distance = v_dist, fare_time = v_time,
         fare_waiting = v_wait, fare_music = v_music, fare_total = v_total
   where id = p_ride;
  perform public.settle_ride(p_ride);
  perform public.finalize_ride_silence(p_ride);
  update public.drivers set total_rides = total_rides + 1 where user_id = auth.uid();
  perform public.notify(r.rider_id, 'ride', 'Ride complete',
    'Total ' || v_total || ' JOD. Your silence report is ready.', p_ride);
  return jsonb_build_object('base', v_base, 'distance', v_dist, 'time', v_time,
    'waiting', v_wait, 'music', v_music, 'total', v_total, 'currency', 'JOD');
end $$;
