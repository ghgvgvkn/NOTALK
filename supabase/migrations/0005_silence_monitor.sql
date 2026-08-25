-- no.talk · 0005 SILENCE MONITOR — the core of the product.
--
-- How it works (nothing here ever stores audio — by construction):
--   The phone runs a 3-stage on-device pipeline:
--     A) voice-activity detection  → "is anyone speaking?"
--     B) music / lyrics rejection  → "is it just the song?"  (rider playlists raise the bar)
--     C) voice-print match         → "is it THE DRIVER?"     (vs the 20s print enrolled
--        at onboarding — a passenger on a phone call never matches, so it never triggers)
--   The phone sends EVENTS (timestamps + confidences) to these tables. This backend is
--   the referee: deep configuration, grace periods, warnings, rider confirmation,
--   scoring, and bonuses.
--
-- Founder rules encoded:
--   · Grace periods: monitoring is OFF for the first minute after pickup and the last
--     minute before drop-off — ON for the whole ride in between.
--   · On detection: notify the driver AND check with the rider ("did your driver speak?").
--   · Passenger speech / phone calls are ignored. Songs with lyrics are filtered.
--   · Emergencies always allowed. Driver can "ask to speak"; rider approves a window.

-- ─── the driver's enrolled voice print ────────────────────────────────────
create table public.driver_voiceprints (
  driver_id uuid primary key references public.drivers(user_id) on delete cascade,
  embedding vector(192) not null,           -- ECAPA-TDNN speaker embedding
  model_version text not null default 'ecapa-tdnn-1.0',
  sample_seconds int not null default 20,
  quality numeric(4,3),
  enrolled_at timestamptz not null default now(),
  re_enroll_required boolean not null default false
);
alter table public.driver_voiceprints enable row level security;
create policy "voiceprints: driver manages own" on public.driver_voiceprints
  for all using (auth.uid() = driver_id) with check (auth.uid() = driver_id);

-- Cosine similarity of a live window against the enrolled print (server-side check).
create or replace function public.match_voiceprint(p_driver uuid, p_embedding vector(192))
returns numeric
language sql stable security definer set search_path = public as $$
  select round((1 - (dv.embedding <=> p_embedding))::numeric, 3)
    from public.driver_voiceprints dv
   where dv.driver_id = p_driver;
$$;

-- ─── the VERY deep configuration ──────────────────────────────────────────
create table public.silence_detector_config (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid unique references public.drivers(user_id) on delete cascade,  -- null row = global default
  -- stage A · voice activity
  vad_engine text not null default 'silero' check (vad_engine in ('silero','cobra','webrtc')),
  vad_sensitivity numeric(3,2) not null default 0.60,
  min_speech_ms int not null default 900,
  -- stage B · music & lyrics rejection
  music_gate_enabled boolean not null default true,
  music_prob_threshold numeric(3,2) not null default 0.55,
  singing_suppression boolean not null default true,
  playlist_boost boolean not null default true,          -- stricter while the rider's playlist plays
  -- stage C · who is speaking (driver voice-print match)
  speaker_match_threshold numeric(3,2) not null default 0.68,
  speaker_window_ms int not null default 2500,
  consecutive_windows_required int not null default 3,
  decision_cooldown_s int not null default 20,
  -- who is ALLOWED to talk
  ignore_passenger_speech boolean not null default true,  -- rider phone calls never trigger
  driver_phone_call_policy text not null default 'violation'
    check (driver_phone_call_policy in ('violation','warn_only','allowed')),
  ask_to_speak_window_s int not null default 120,
  -- grace periods (founder rule): off at pickup, off at drop-off, on in between
  start_grace_s int not null default 60,
  end_grace_s int not null default 60,
  end_grace_radius_m int not null default 150,
  -- what happens on detection
  driver_warning_first boolean not null default true,
  notify_rider_on_violation boolean not null default true,
  rider_confirmation_required boolean not null default true,
  auto_confirm_confidence numeric(3,2) not null default 0.92,
  -- safety
  emergency_auto_unmute boolean not null default true,
  emergency_keywords text[] not null default array['help','ساعدوني','النجدة'],
  -- runtime budget
  sample_rate_hz int not null default 16000,
  max_battery_drain_pct_per_hr numeric(4,1) not null default 6.0,
  updated_at timestamptz not null default now()
);
insert into public.silence_detector_config (driver_id) values (null);  -- global defaults
alter table public.silence_detector_config enable row level security;
create policy "detector config: readable" on public.silence_detector_config
  for select using (true);
-- no insert/update policies: tuning is admin/service-role only

create or replace function public.get_detector_config(p_driver uuid)
returns public.silence_detector_config
language sql stable security definer set search_path = public as $$
  select * from public.silence_detector_config
   where driver_id = p_driver
  union all
  select * from public.silence_detector_config
   where driver_id is null
  limit 1;
$$;

-- ─── monitoring sessions (audit that monitoring ran; never audio) ─────────
create table public.ride_monitor_sessions (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  device text not null check (device in ('driver','rider')),
  config_snapshot jsonb not null,
  model_versions jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  frames_processed bigint not null default 0,
  audio_stored boolean not null default false check (audio_stored = false)  -- privacy by construction
);
alter table public.ride_monitor_sessions enable row level security;
create policy "monitor sessions: ride participants" on public.ride_monitor_sessions
  for select using (exists (
    select 1 from public.rides r
     where r.id = ride_id and (r.rider_id = auth.uid() or r.driver_id = auth.uid())
  ));

create or replace function public.start_monitor_session(
  p_ride uuid, p_device text, p_models jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare r record; cfg public.silence_detector_config; v_id uuid;
begin
  select * into r from public.rides where id = p_ride;
  if r is null or (r.rider_id <> auth.uid() and r.driver_id <> auth.uid()) then
    raise exception 'NOT_YOUR_RIDE';
  end if;
  if r.status not in ('accepted','arrived','in_progress') then
    raise exception 'RIDE_NOT_ACTIVE';
  end if;
  cfg := public.get_detector_config(r.driver_id);
  insert into public.ride_monitor_sessions (ride_id, device, config_snapshot, model_versions)
  values (p_ride, p_device, to_jsonb(cfg), p_models)
  returning id into v_id;
  insert into public.ride_audio_events (ride_id, session_id, at_offset_ms, kind, source_device)
  values (p_ride, v_id, 0, 'monitor_started', p_device);
  return v_id;
end $$;

-- ─── events (what the on-device pipeline reports) ─────────────────────────
create table public.ride_audio_events (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  session_id uuid references public.ride_monitor_sessions(id) on delete set null,
  at_offset_ms int not null,
  kind public.audio_event_kind not null,
  confidence numeric(4,3),            -- classifier confidence for the kind
  speaker_similarity numeric(4,3),    -- cosine vs the driver's voice print
  windows int not null default 1,     -- consecutive positive windows
  source_device text not null default 'driver' check (source_device in ('driver','rider')),
  created_at timestamptz not null default now()
);
create index audio_events_ride_idx on public.ride_audio_events (ride_id, created_at);
alter table public.ride_audio_events enable row level security;
create policy "audio events: ride participants" on public.ride_audio_events
  for select using (exists (
    select 1 from public.rides r
     where r.id = ride_id and (r.rider_id = auth.uid() or r.driver_id = auth.uid())
  ));

create table public.silence_violations (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  driver_id uuid not null references public.drivers(user_id) on delete cascade,
  event_id uuid references public.ride_audio_events(id) on delete set null,
  status public.violation_status not null,
  rider_response text check (rider_response in ('confirmed','denied')),
  is_warning boolean not null default false,
  bonus_forfeited boolean not null default false,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index violations_driver_idx on public.silence_violations (driver_id, created_at desc);
alter table public.silence_violations enable row level security;
create policy "violations: ride participants" on public.silence_violations
  for select using (exists (
    select 1 from public.rides r
     where r.id = ride_id and (r.rider_id = auth.uid() or r.driver_id = auth.uid())
  ));

-- ─── the referee: every detection flows through here ──────────────────────
create or replace function public.ingest_audio_event(
  p_ride uuid,
  p_session uuid,
  p_offset_ms int,
  p_kind public.audio_event_kind,
  p_confidence numeric default null,
  p_similarity numeric default null,
  p_windows int default 1,
  p_device text default 'driver',
  p_phase text default 'riding'   -- 'pickup_grace' | 'riding' | 'dropoff_grace' (client GPS decides drop-off proximity)
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; cfg public.silence_detector_config; v_evt uuid;
        verdict text := 'logged'; last_decision timestamptz; speak_ok boolean;
        warned boolean;
begin
  select * into r from public.rides where id = p_ride;
  if r is null or (r.rider_id <> auth.uid() and r.driver_id <> auth.uid()) then
    raise exception 'NOT_YOUR_RIDE';
  end if;
  if r.status not in ('accepted','arrived','in_progress') then
    raise exception 'RIDE_NOT_ACTIVE';
  end if;

  insert into public.ride_audio_events
    (ride_id, session_id, at_offset_ms, kind, confidence, speaker_similarity, windows, source_device)
  values (p_ride, p_session, p_offset_ms, p_kind, p_confidence, p_similarity, p_windows, p_device)
  returning id into v_evt;

  -- Only driver speech during an enforced-silence ride can become a violation.
  if p_kind = 'driver_speech'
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
          -- First offense: a warning to the driver, nothing charged yet.
          insert into public.silence_violations (ride_id, driver_id, event_id, status, is_warning)
          values (p_ride, r.driver_id, v_evt, 'dismissed', true);
          verdict := 'driver_warned';
          perform public.notify(r.driver_id, 'driver_warning', 'Voice detected',
            'Stay silent — the next event costs your ride bonus.', p_ride);

        elsif cfg.rider_confirmation_required
              and coalesce(p_confidence, 0) < cfg.auto_confirm_confidence then
          -- Check with the rider: their word decides.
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
          -- Beyond doubt: counts immediately.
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

-- Rider confirms or dismisses a pending violation.
create or replace function public.respond_violation(p_violation uuid, p_confirm boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select sv.*, r.rider_id into v
    from public.silence_violations sv
    join public.rides r on r.id = sv.ride_id
   where sv.id = p_violation for update of sv;
  if v is null or v.rider_id <> auth.uid() then raise exception 'NOT_YOUR_VIOLATION'; end if;
  if v.status <> 'pending_rider_confirmation' then raise exception 'ALREADY_RESOLVED'; end if;
  update public.silence_violations
     set status = case when p_confirm then 'confirmed' else 'dismissed' end,
         rider_response = case when p_confirm then 'confirmed' else 'denied' end,
         bonus_forfeited = p_confirm,
         resolved_at = now()
   where id = p_violation;
  if p_confirm then
    perform public.recompute_silence_score(v.driver_id);
    perform public.notify(v.driver_id, 'driver_warning', 'Rider confirmed the violation',
      'This counts on your silence score.', v.ride_id);
  else
    perform public.notify(v.driver_id, 'system', 'Rider dismissed the event',
      'No harm done. Stay quiet out there.', v.ride_id);
  end if;
end $$;

-- Driver asks for permission to speak; rider decides.
create or replace function public.ask_to_speak(p_ride uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.rides where id = p_ride and driver_id = auth.uid();
  if r is null then raise exception 'NOT_YOUR_RIDE'; end if;
  insert into public.ride_audio_events (ride_id, at_offset_ms, kind, source_device)
  values (p_ride, 0, 'ask_to_speak', 'driver');
  perform public.notify(r.rider_id, 'speak_request', 'Your driver asks to speak',
    coalesce(p_reason, 'No reason given.') || ' — allow it?', p_ride);
end $$;

create or replace function public.respond_speak_request(p_ride uuid, p_allow boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.rides where id = p_ride and rider_id = auth.uid();
  if r is null then raise exception 'NOT_YOUR_RIDE'; end if;
  insert into public.ride_audio_events (ride_id, at_offset_ms, kind, source_device)
  values (p_ride, 0, case when p_allow then 'speak_approved' else 'speak_denied' end, 'rider');
  perform public.notify(r.driver_id, 'speak_request',
    case when p_allow then 'You may speak' else 'Please stay silent' end,
    case when p_allow then 'The rider allowed a short window.' else 'The rider declined.' end,
    p_ride);
end $$;

-- Either side can unmute the cabin in an emergency. Always allowed.
create or replace function public.emergency_unmute(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.rides where id = p_ride
    and (rider_id = auth.uid() or driver_id = auth.uid());
  if r is null then raise exception 'NOT_YOUR_RIDE'; end if;
  insert into public.ride_audio_events (ride_id, at_offset_ms, kind, source_device)
  values (p_ride, 0, 'emergency_unmute',
          case when auth.uid() = r.driver_id then 'driver' else 'rider' end);
  perform public.notify(r.rider_id, 'system', 'Emergency — cabin unmuted',
    'Talking is allowed. Support has been alerted.', p_ride, '{"support_alert":true}'::jsonb);
  perform public.notify(r.driver_id, 'system', 'Emergency — cabin unmuted',
    'Talking is allowed. Support has been alerted.', p_ride, '{"support_alert":true}'::jsonb);
end $$;

-- ─── scoring & the silence bonus ──────────────────────────────────────────
create or replace function public.recompute_silence_score(p_driver uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_rides int; v_viol int; v_score numeric(5,2);
begin
  select count(*) into v_rides from public.rides
   where driver_id = p_driver and status = 'completed'
     and completed_at > now() - interval '90 days';
  select count(*) into v_viol from public.silence_violations
   where driver_id = p_driver and status in ('confirmed','auto_confirmed')
     and created_at > now() - interval '90 days';
  v_score := greatest(0, round(100 - (100.0 * v_viol / greatest(v_rides, 1)), 2));
  update public.drivers set silence_score = v_score where user_id = p_driver;
end $$;
revoke execute on function public.recompute_silence_score(uuid) from public, anon, authenticated;

-- Called by complete_ride: perfect silence earns the configured bonus.
create or replace function public.finalize_ride_silence(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; cfg jsonb; bonus numeric(10,3); dirty boolean;
begin
  select * into r from public.rides where id = p_ride;
  if r is null or r.driver_id is null then return; end if;
  if not (r.silent_mode and not r.chat_allowed) then return; end if;
  select exists (
    select 1 from public.silence_violations
     where ride_id = p_ride and not is_warning
       and status in ('confirmed','auto_confirmed','pending_rider_confirmation')
  ) into dirty;
  if dirty then
    update public.drivers set silence_streak = 0 where user_id = r.driver_id;
  else
    select value into cfg from public.app_config where key = 'payments';
    bonus := coalesce((cfg->>'silence_bonus')::numeric, 0.600);
    perform public.wallet_apply(r.driver_id, 'silence_bonus', 'balance', bonus, p_ride,
      'Silent ride bonus');
    update public.drivers set silence_streak = silence_streak + 1 where user_id = r.driver_id;
  end if;
  perform public.recompute_silence_score(r.driver_id);
end $$;
revoke execute on function public.finalize_ride_silence(uuid) from public, anon, authenticated;
