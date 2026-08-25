-- no.talk · 0002 DRIVERS — applications, approval meetings, driver records,
-- live locations, document storage. Drivers choose which of the three services
-- they offer (silent rides / night drives / your-car chauffeur).

create table public.driver_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null,
  car_make text not null,
  car_model text not null,
  car_year int not null check (car_year >= 2000),
  plate text not null,
  services text[] not null default '{silent}'::text[]
    check (services <@ array['silent','night_drive','chauffeur'] and array_length(services,1) >= 1),
  licence_path text,
  registration_path text,
  insurance_path text,
  clearance_path text,
  status public.application_status not null default 'submitted',
  admin_notes text,
  created_at timestamptz not null default now(),
  unique (user_id)
);
alter table public.driver_applications enable row level security;
create policy "applications: read own or admin" on public.driver_applications
  for select using (auth.uid() = user_id or public.is_admin());
create policy "applications: create own" on public.driver_applications
  for insert with check (auth.uid() = user_id);
create policy "applications: edit own while pending" on public.driver_applications
  for update using (auth.uid() = user_id and status in ('submitted','meeting_booked'))
  with check (auth.uid() = user_id);

-- Every driver is interviewed before approval.
create table public.approval_meetings (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.driver_applications(id) on delete cascade,
  scheduled_at timestamptz not null,
  mode public.meeting_mode not null default 'in_person',
  location text not null default 'Abdali office',
  outcome public.meeting_outcome not null default 'pending',
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.approval_meetings enable row level security;
create policy "meetings: read own or admin" on public.approval_meetings
  for select using (
    public.is_admin()
    or exists (select 1 from public.driver_applications a
               where a.id = application_id and a.user_id = auth.uid())
  );
create policy "meetings: book for own application" on public.approval_meetings
  for insert with check (
    exists (select 1 from public.driver_applications a
            where a.id = application_id and a.user_id = auth.uid())
  );

create or replace function public.book_approval_meeting(
  p_application uuid, p_at timestamptz, p_mode public.meeting_mode default 'in_person'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.driver_applications
                 where id = p_application and user_id = auth.uid()) then
    raise exception 'NOT_YOUR_APPLICATION';
  end if;
  insert into public.approval_meetings (application_id, scheduled_at, mode)
  values (p_application, p_at, p_mode) returning id into v_id;
  update public.driver_applications set status = 'meeting_booked' where id = p_application;
  return v_id;
end $$;

-- ─── approved drivers ─────────────────────────────────────────────────────
create table public.drivers (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  car_make text not null,
  car_model text not null,
  car_year int not null,
  plate text not null,
  services text[] not null default '{silent}',
  tier_eligible public.ride_tier not null default 'standard',
  online boolean not null default false,
  silence_score numeric(5,2) not null default 100.00,
  silence_streak int not null default 0,
  total_rides int not null default 0,
  rating_driving numeric(3,2) not null default 5.00,
  rating_silence numeric(3,2) not null default 5.00,
  approved_at timestamptz not null default now()
);
alter table public.drivers enable row level security;
create policy "drivers: readable (matching needs it)" on public.drivers
  for select using (true);
create policy "drivers: self manage presence" on public.drivers
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Admin / back-office approval: flips the profile to driver, creates the record.
create or replace function public.approve_driver_application(p_application uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if not (public.is_admin() or coalesce(auth.jwt()->>'role','') = 'service_role') then
    raise exception 'ADMIN_ONLY';
  end if;
  select * into a from public.driver_applications where id = p_application;
  if a is null then raise exception 'APPLICATION_NOT_FOUND'; end if;
  update public.driver_applications set status = 'approved' where id = a.id;
  update public.approval_meetings
     set outcome = 'approved', decided_at = now()
   where application_id = a.id and outcome = 'pending';
  insert into public.drivers (user_id, car_make, car_model, car_year, plate, services)
  values (a.user_id, a.car_make, a.car_model, a.car_year, a.plate, a.services)
  on conflict (user_id) do update set services = excluded.services;
  perform set_config('notalk.bypass_guard', 'on', true);
  update public.profiles set role = 'driver' where id = a.user_id;
  perform public.notify(a.user_id, 'system', 'Approved — welcome to no.talk',
    'Sign in to see ride requests. Stay quiet, earn more.');
end $$;

create or replace function public.decline_driver_application(p_application uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if not (public.is_admin() or coalesce(auth.jwt()->>'role','') = 'service_role') then
    raise exception 'ADMIN_ONLY';
  end if;
  select * into a from public.driver_applications where id = p_application;
  if a is null then raise exception 'APPLICATION_NOT_FOUND'; end if;
  update public.driver_applications set status = 'declined', admin_notes = p_reason where id = a.id;
  update public.approval_meetings
     set outcome = 'declined', decided_at = now()
   where application_id = a.id and outcome = 'pending';
  perform public.notify(a.user_id, 'system', 'Application update',
    coalesce(p_reason, 'We cannot approve your application at this time.'));
end $$;

-- ─── live locations (dispatch + rider tracking) ───────────────────────────
create table public.driver_locations (
  driver_id uuid primary key references public.drivers(user_id) on delete cascade,
  location geography(point, 4326) not null,
  heading numeric(5,1),
  updated_at timestamptz not null default now()
);
create index driver_locations_gix on public.driver_locations using gist (location);
alter table public.driver_locations enable row level security;
create policy "locations: driver inserts own" on public.driver_locations
  for insert with check (auth.uid() = driver_id);
create policy "locations: driver updates own" on public.driver_locations
  for update using (auth.uid() = driver_id) with check (auth.uid() = driver_id);
-- (rider visibility policy is added in 0003, after rides exists)

create or replace function public.publish_location(p_lat double precision, p_lng double precision, p_heading numeric default null)
returns void
language sql security definer set search_path = public as $$
  insert into public.driver_locations (driver_id, location, heading, updated_at)
  values (auth.uid(), st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_heading, now())
  on conflict (driver_id) do update
    set location = excluded.location, heading = excluded.heading, updated_at = now();
$$;

-- ─── private bucket for driver documents ──────────────────────────────────
insert into storage.buckets (id, name, public)
values ('driver-docs', 'driver-docs', false)
on conflict (id) do nothing;

create policy "driver docs: upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'driver-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "driver docs: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'driver-docs' and (storage.foldername(name))[1] = auth.uid()::text);
