-- no.talk · 0001 CORE — extensions, enums, profiles, auth rules
-- Rules encoded here (founder requirements):
--   1. Every signup is a CUSTOMER (rider) by default. Driver only via approved application.
--   2. OTP verification: email or phone confirmed via Supabase Auth; phone verification is
--      synced into profiles and is REQUIRED before a ride can be ordered.
--   3. Users can never self-promote their role or fake phone verification.

create extension if not exists postgis;
create extension if not exists vector;
create extension if not exists pgcrypto;

-- ─── enums ────────────────────────────────────────────────────────────────
create type public.user_role as enum ('rider','driver','admin');
create type public.ride_mode as enum ('silent','night_drive','chauffeur');
create type public.ride_tier as enum ('standard','premium','extra_premium');
create type public.ride_status as enum
  ('requested','offering','accepted','arrived','in_progress','completed',
   'cancelled_by_driver','abandoned_by_rider','expired');
create type public.offer_status as enum ('pending','accepted','passed','expired');
create type public.application_status as enum ('submitted','meeting_booked','approved','declined');
create type public.meeting_mode as enum ('in_person','video');
create type public.meeting_outcome as enum ('pending','approved','declined','no_show');
create type public.tx_type as enum
  ('topup','ride_charge','ride_earning','silence_bonus','weekly_bonus',
   'payout','payout_fee','commission','cash_collected','refund','adjustment');
create type public.tx_method as enum ('balance','card','apple_pay','cash','bank');
create type public.audio_event_kind as enum
  ('driver_speech','unknown_speech','music_vocals','rider_speech_ignored',
   'ask_to_speak','speak_approved','speak_denied','emergency_unmute',
   'monitor_started','monitor_gap','monitor_ended');
create type public.violation_status as enum
  ('pending_rider_confirmation','confirmed','auto_confirmed','dismissed','overturned');
create type public.payout_status as enum ('requested','processing','paid','rejected');
create type public.notification_kind as enum
  ('ride','violation_check','driver_warning','speak_request','wallet','system');

-- ─── profiles ─────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'rider',   -- DEFAULT = customer
  full_name text,
  email text,
  phone text,
  phone_verified boolean not null default false,
  language text not null default 'en',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "profiles: read own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles: update own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Users cannot change their own role / phone_verified / email through the API.
-- Internal functions set the transaction-local bypass flag before writing.
create or replace function public.guard_profile_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('notalk.bypass_guard', true) = 'on'
     or coalesce(auth.jwt()->>'role','') = 'service_role'
     or public.is_admin() then
    new.updated_at := now();
    return new;
  end if;
  new.role := old.role;
  new.phone_verified := old.phone_verified;
  new.email := old.email;
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_columns();

-- New signup → rider (customer) profile, always. Any client-sent role is ignored.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, role, full_name, email, phone, phone_verified)
  values (
    new.id,
    'rider',
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email,''), '@', 1)),
    new.email,
    new.phone,
    new.phone_confirmed_at is not null
  )
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- When the user completes phone/email OTP in Supabase Auth, mirror it into profiles.
create or replace function public.sync_phone_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('notalk.bypass_guard', 'on', true);
  update public.profiles
     set phone = new.phone,
         email = coalesce(new.email, email),
         phone_verified = (new.phone_confirmed_at is not null),
         updated_at = now()
   where id = new.id;
  return new;
end $$;
create trigger on_auth_user_updated
  after update of phone, phone_confirmed_at, email on auth.users
  for each row execute function public.sync_phone_verified();

-- Hard rule: no ride without a verified phone number.
create or replace function public.assert_phone_verified() returns void
language plpgsql stable security definer set search_path = public as $$
declare v_phone text; v_ok boolean;
begin
  select phone, phone_verified into v_phone, v_ok
    from public.profiles where id = auth.uid();
  if v_phone is null or v_phone = '' or not coalesce(v_ok, false) then
    raise exception 'PHONE_VERIFICATION_REQUIRED'
      using hint = 'Add and verify a phone number (OTP) before ordering a ride.';
  end if;
end $$;

-- ─── notifications (violations, dispatch, wallet, speak requests) ─────────
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind public.notification_kind not null default 'system',
  title text not null,
  body text,
  ride_id uuid,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy "notifications: read own" on public.notifications
  for select using (auth.uid() = user_id);
create policy "notifications: mark own read" on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.notify(
  p_user uuid, p_kind public.notification_kind, p_title text, p_body text,
  p_ride uuid default null, p_data jsonb default '{}'::jsonb
) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, ride_id, data)
  values (p_user, p_kind, p_title, p_body, p_ride, p_data);
$$;
revoke execute on function public.notify(uuid, public.notification_kind, text, text, uuid, jsonb)
  from public, anon, authenticated;
