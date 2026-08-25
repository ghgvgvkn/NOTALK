-- no.talk · 0007 SECURITY HARDENING + RIDER-FIRST CONVERSATION + APP PARITY
--
-- Founder round (2026-07-06):
--   · NEW RULE — the rider may open the conversation: if the RIDER speaks
--     first, the driver may answer inside a reply window. If the DRIVER
--     speaks first → the alarm (warning → rider confirmation → auto).
--   · Voice upload hardening: one print per driver; ride-start verification
--     events; re-enrollment is support-only (no quiet print swaps).
--   · Anti-framing: only the driver's own device can accuse the driver.
--   · Payout race fix (row lock). Tips, promo codes, driver-rates-rider,
--     scheduled rides, multi-stop — parity with the international apps.

-- ─── enum extensions ──────────────────────────────────────────────
alter type public.audio_event_kind add value if not exists 'voiceprint_verified';
alter type public.audio_event_kind add value if not exists 'voiceprint_mismatch';
alter type public.tx_type add value if not exists 'tip';
alter type public.ride_status add value if not exists 'scheduled';

-- ─── detector config: rider-first + ride-start voice check ────────
alter table public.silence_detector_config
  add column if not exists allow_rider_initiated boolean not null default true,
  add column if not exists rider_reply_window_s int not null default 30,
  add column if not exists verify_print_at_start boolean not null default true,
  add column if not exists block_ride_on_print_mismatch boolean not null default false;

-- ─── rides: scheduling, stops, promos ─────────────────────────────
alter table public.rides
  add column if not exists scheduled_for timestamptz,
  add column if not exists stops jsonb not null default '[]'::jsonb,
  add column if not exists promo_code text,
  add column if not exists discount_pct numeric(4,3) not null default 0
    check (discount_pct >= 0 and discount_pct <= 0.5);

-- ─── promo codes ──────────────────────────────────────────────────
create table public.promo_codes (
  code text primary key,
  pct numeric(4,3) not null check (pct > 0 and pct <= 0.5),
  active boolean not null default true,
  max_uses int,
  used int not null default 0,
  created_at timestamptz not null default now()
);
insert into public.promo_codes (code, pct) values ('QUIET10', 0.10);
alter table public.promo_codes enable row level security;
create policy "promos: readable" on public.promo_codes for select using (true);

create table public.promo_redemptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null references public.promo_codes(code),
  pct numeric(4,3) not null,
  redeemed_at timestamptz not null default now()
);
alter table public.promo_redemptions enable row level security;
create policy "redemptions: own" on public.promo_redemptions
  for select using (auth.uid() = user_id);

-- Redeem a promo for the rider's NEXT ride (consumed by request_ride below).
create or replace function public.redeem_promo(p_code text) returns numeric
language plpgsql security definer set search_path = public as $$
declare pr record;
begin
  select * into pr from public.promo_codes
   where code = upper(p_code) and active
     and (max_uses is null or used < max_uses);
  if pr is null then raise exception 'INVALID_PROMO'; end if;
  insert into public.promo_redemptions (user_id, code, pct)
  values (auth.uid(), pr.code, pr.pct)
  on conflict (user_id) do update set code = excluded.code, pct = excluded.pct, redeemed_at = now();
  update public.promo_codes set used = used + 1 where code = pr.code;
  return pr.pct;
end $$;

-- ─── voice-print hardening: no quiet swaps ────────────────────────
drop policy if exists "voiceprints: driver manages own" on public.driver_voiceprints;
create policy "voiceprints: driver reads own" on public.driver_voiceprints
  for select using (auth.uid() = driver_id);
create policy "voiceprints: driver enrolls once" on public.driver_voiceprints
  for insert with check (auth.uid() = driver_id);
-- no UPDATE/DELETE policy → re-enrollment is service-role (support) only

-- ─── driver rates rider (ratings go both ways) ────────────────────
create table public.rider_ratings (
  ride_id uuid primary key references public.rides(id) on delete cascade,
  driver_id uuid not null references public.drivers(user_id),
  rider_id uuid not null references public.profiles(id),
  stars smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now()
);
alter table public.rider_ratings enable row level security;
create policy "rider ratings: participants read" on public.rider_ratings
  for select using (auth.uid() = driver_id or auth.uid() = rider_id);

create or replace function public.rate_rider(p_ride uuid, p_stars int) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if p_stars < 1 or p_stars > 5 then raise exception 'INVALID_RATING'; end if;
  select * into r from public.rides
   where id = p_ride and driver_id = auth.uid() and status = 'completed';
  if r is null then raise exception 'RIDE_NOT_RATEABLE'; end if;
  insert into public.rider_ratings (ride_id, driver_id, rider_id, stars)
  values (p_ride, auth.uid(), r.rider_id, p_stars)
  on conflict (ride_id) do update set stars = excluded.stars;
end $$;

-- ─── tips (silent gratitude) ──────────────────────────────────────
create or replace function public.tip_driver(p_ride uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_balance numeric(12,3);
begin
  if p_amount <= 0 or p_amount > 10 then raise exception 'INVALID_TIP_AMOUNT'; end if;
  select * into r from public.rides
   where id = p_ride and rider_id = auth.uid() and status = 'completed';
  if r is null or r.driver_id is null then raise exception 'RIDE_NOT_COMPLETED'; end if;
  select balance into v_balance from public.wallets where user_id = auth.uid() for update;
  if coalesce(v_balance, 0) < p_amount then raise exception 'INSUFFICIENT_BALANCE'; end if;
  perform public.wallet_apply(auth.uid(), 'tip', 'balance', -p_amount, p_ride, 'Tip for a silent ride');
  perform public.wallet_apply(r.driver_id, 'tip', 'balance', p_amount, p_ride, 'Rider tip — perfectly silent');
  perform public.notify(r.driver_id, 'wallet', 'You were tipped',
    p_amount || ' JOD — for a perfectly silent ride.', p_ride);
end $$;

-- ─── payout race fix: lock the wallet row before checking balance ─
create or replace function public.request_payout(
  p_amount numeric, p_instant boolean default false, p_iban text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare cfg jsonb; v_fee numeric(12,3) := 0; v_balance numeric(12,3); v_id uuid;
begin
  if not exists (select 1 from public.drivers where user_id = auth.uid()) then
    raise exception 'DRIVERS_ONLY';
  end if;
  if p_amount <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  select value into cfg from public.app_config where key = 'payments';
  if p_instant then v_fee := coalesce((cfg->>'instant_payout_fee')::numeric, 0.500); end if;
  select balance into v_balance from public.wallets
   where user_id = auth.uid() for update;                       -- ← race fix
  if coalesce(v_balance, 0) < p_amount + v_fee then raise exception 'INSUFFICIENT_BALANCE'; end if;
  perform public.wallet_apply(auth.uid(), 'payout', 'bank', -p_amount, null, 'Payout to bank');
  if v_fee > 0 then
    perform public.wallet_apply(auth.uid(), 'payout_fee', 'balance', -v_fee, null, 'Instant payout fee');
  end if;
  insert into public.payout_requests (driver_id, amount, instant, fee, iban)
  values (auth.uid(), p_amount, p_instant, v_fee, p_iban)
  returning id into v_id;
  perform public.notify(auth.uid(), 'wallet', 'Payout requested',
    p_amount || ' JOD ' || case when p_instant then '(instant)' else '(Monday batch)' end);
  return v_id;
end $$;

-- ─── the referee v2: anti-framing + rider-first ───────────────────
create or replace function public.ingest_audio_event(
  p_ride uuid,
  p_session uuid,
  p_offset_ms int,
  p_kind public.audio_event_kind,
  p_confidence numeric default null,
  p_similarity numeric default null,
  p_windows int default 1,
  p_device text default 'driver',
  p_phase text default 'riding'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; cfg public.silence_detector_config; v_evt uuid;
        v_kind public.audio_event_kind := p_kind;
        verdict text := 'logged'; last_decision timestamptz;
        last_rider_speech timestamptz; warned boolean;
begin
  select * into r from public.rides where id = p_ride;
  if r is null or (r.rider_id <> auth.uid() and r.driver_id <> auth.uid()) then
    raise exception 'NOT_YOUR_RIDE';
  end if;
  if r.status not in ('accepted','arrived','in_progress') then
    raise exception 'RIDE_NOT_ACTIVE';
  end if;

  -- SECURITY (anti-framing): only the DRIVER's own device can accuse the
  -- driver. Anyone else's "driver_speech" is stored as unknown speech and
  -- can never become a violation — but it does count as the rider speaking,
  -- which merely opens the driver's reply window.
  if p_kind = 'driver_speech' and auth.uid() <> r.driver_id then
    v_kind := 'unknown_speech';
  end if;

  insert into public.ride_audio_events
    (ride_id, session_id, at_offset_ms, kind, confidence, speaker_similarity, windows, source_device)
  values (p_ride, p_session, p_offset_ms, v_kind, p_confidence, p_similarity, p_windows, p_device)
  returning id into v_evt;

  if v_kind = 'driver_speech'
     and r.silent_mode and not r.chat_allowed
     and r.status = 'in_progress' then

    cfg := public.get_detector_config(r.driver_id);

    -- Grace periods: first minute after pickup, last minute before drop-off.
    if p_phase in ('pickup_grace','dropoff_grace')
       or (r.started_at is not null and now() < r.started_at + make_interval(secs => cfg.start_grace_s)) then
      verdict := 'exempt_grace_period';

    -- Rider-approved speaking window ("ask to speak").
    elsif exists (
        select 1 from public.ride_audio_events e
         where e.ride_id = p_ride and e.kind = 'speak_approved'
           and e.created_at > now() - make_interval(secs => cfg.ask_to_speak_window_s)
      ) then
      verdict := 'exempt_speak_approved';

    -- Founder rule: the rider may open the conversation. Recent rider speech
    -- (rider_speech_ignored / unknown_speech) opens the driver's reply window.
    elsif cfg.allow_rider_initiated and exists (
        select 1 from public.ride_audio_events e
         where e.ride_id = p_ride
           and e.kind in ('rider_speech_ignored','unknown_speech')
           and e.created_at > now() - make_interval(secs => cfg.rider_reply_window_s)
           and e.id <> v_evt
      ) then
      verdict := 'exempt_rider_initiated';

    -- Emergency unmute already active on this ride.
    elsif cfg.emergency_auto_unmute and exists (
        select 1 from public.ride_audio_events e
         where e.ride_id = p_ride and e.kind = 'emergency_unmute'
      ) then
      verdict := 'exempt_emergency';

    -- Not confident enough that it was really the driver, really speaking.
    elsif coalesce(p_similarity, 0) < cfg.speaker_match_threshold
       or coalesce(p_windows, 1) < cfg.consecutive_windows_required then
      verdict := 'below_threshold';

    else
      select max(created_at) into last_decision
        from public.silence_violations where ride_id = p_ride;
      if last_decision is not null
         and last_decision > now() - make_interval(secs => cfg.decision_cooldown_s) then
        verdict := 'cooldown';
      else
        select exists (select 1 from public.silence_violations where ride_id = p_ride)
          into warned;

        if cfg.driver_warning_first and not warned
           and coalesce(p_confidence, 0) < cfg.auto_confirm_confidence then
          insert into public.silence_violations (ride_id, driver_id, event_id, status, is_warning)
          values (p_ride, r.driver_id, v_evt, 'dismissed', true);
          verdict := 'driver_warned';
          perform public.notify(r.driver_id, 'driver_warning', 'You spoke first — alarm',
            'The rider did not start this conversation. Next event costs your bonus.', p_ride);

        elsif cfg.rider_confirmation_required
              and coalesce(p_confidence, 0) < cfg.auto_confirm_confidence then
          insert into public.silence_violations (ride_id, driver_id, event_id, status)
          values (p_ride, r.driver_id, v_evt, 'pending_rider_confirmation');
          verdict := 'pending_rider_confirmation';
          if cfg.notify_rider_on_violation then
            perform public.notify(r.rider_id, 'violation_check', 'Did your driver speak?',
              'We detected the driver''s voice. Confirm or dismiss — your call.', p_ride);
          end if;
          perform public.notify(r.driver_id, 'driver_warning', 'Voice detected',
            'This event was sent to the rider to confirm.', p_ride);

        else
          insert into public.silence_violations
            (ride_id, driver_id, event_id, status, bonus_forfeited)
          values (p_ride, r.driver_id, v_evt, 'auto_confirmed', true);
          verdict := 'auto_confirmed';
          perform public.recompute_silence_score(r.driver_id);
          perform public.notify(r.driver_id, 'driver_warning', 'Silence violation recorded',
            'High-confidence voice match. This ride''s bonus is forfeited.', p_ride);
          perform public.notify(r.rider_id, 'violation_check', 'Driver spoke',
            'A high-confidence violation was recorded on your ride.', p_ride);
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object('event_id', v_evt, 'verdict', verdict);
end $$;

-- ─── request_ride v2: scheduled rides, stops, promo consumption ───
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
  p_est_duration_s int default null,
  p_scheduled_for timestamptz default null,
  p_stops jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ride uuid; v_quote jsonb; v_dropoff geography; v_promo record;
        v_status public.ride_status := 'requested';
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
  if p_scheduled_for is not null and p_scheduled_for > now() then
    v_status := 'scheduled';
  end if;
  select * into v_promo from public.promo_redemptions where user_id = auth.uid();
  if v_promo is not null then
    delete from public.promo_redemptions where user_id = auth.uid();
  end if;
  v_quote := public.quote_fare(p_mode, p_tier, p_est_distance_m, p_est_duration_s,
                               p_playlist_url is not null, p_duration_minutes, p_open_ride);
  insert into public.rides
    (rider_id, mode, tier, open_ride, pickup, pickup_label, dropoff, dropoff_label,
     booked_for_name, booked_for_phone, playlist_url, chat_allowed, silent_mode,
     duration_minutes, payment_method, quote, distance_m, duration_s, status,
     scheduled_for, stops, promo_code, discount_pct)
  values
    (auth.uid(), p_mode, p_tier, p_open_ride,
     st_setsrid(st_makepoint(p_pickup_lng, p_pickup_lat), 4326)::geography, p_pickup_label,
     v_dropoff, p_dropoff_label, p_booked_for_name, p_booked_for_phone, p_playlist_url,
     (p_mode = 'night_drive' and p_chat_allowed),
     case when p_mode = 'chauffeur' then p_silent_mode
          when p_mode = 'night_drive' then not p_chat_allowed
          else true end,
     p_duration_minutes, p_payment, v_quote, p_est_distance_m, p_est_duration_s, v_status,
     p_scheduled_for, coalesce(p_stops, '[]'::jsonb),
     v_promo.code, coalesce(v_promo.pct, 0))
  returning id into v_ride;
  if v_status = 'requested' then
    perform public.dispatch_offers(v_ride);
  end if;
  return v_ride;
end $$;

-- Dispatch scheduled rides whose time arrived (call from pg_cron every minute).
create or replace function public.activate_due_rides() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from public.rides
            where status = 'scheduled' and scheduled_for <= now()
  loop
    update public.rides set status = 'requested' where id = r.id;
    perform public.dispatch_offers(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.activate_due_rides() from public, anon, authenticated;

-- ─── complete_ride v2: promo discount applied to the total ────────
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
  if coalesce(r.discount_pct, 0) > 0 then
    v_total := round(v_total * (1 - r.discount_pct), 3);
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
    'waiting', v_wait, 'music', v_music, 'total', v_total,
    'discount_pct', coalesce(r.discount_pct, 0), 'currency', 'JOD');
end $$;
