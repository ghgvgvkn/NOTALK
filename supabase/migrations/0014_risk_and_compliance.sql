-- no.talk · 0014 FRAUD & ABUSE + COMPLIANCE & INSURANCE

-- ─── risk ─────────────────────────────────────────────────────────
create type public.risk_severity as enum ('low','medium','high','critical');
create type public.risk_decision as enum ('allow','review','block');
create type public.risk_status as enum ('open','cleared','confirmed');

create table public.risk_flags (
  id uuid primary key default gen_random_uuid(),
  subject text not null,                 -- user id, device, ip, or "driver ↔ rider"
  code text not null,
  severity public.risk_severity not null,
  detail text not null,
  score int not null,
  ride_id uuid references public.rides(id) on delete set null,
  created_at timestamptz not null default now()
);
create index risk_flags_subject_idx on public.risk_flags (subject, created_at desc);
alter table public.risk_flags enable row level security;
create policy "risk flags: staff" on public.risk_flags
  for select using (public.is_staff('view_live'));

create table public.risk_cases (
  subject text primary key,
  score numeric(6,2) not null default 0,
  decision public.risk_decision not null default 'allow',
  status public.risk_status not null default 'open',
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.staff(user_id),
  note text
);
alter table public.risk_cases enable row level security;
create policy "risk cases: staff" on public.risk_cases
  for select using (public.is_staff('view_live'));

-- Physics check on the driver ping stream: an impossible jump raises a flag.
create or replace function public.check_gps_integrity() returns trigger
language plpgsql security definer set search_path = public as $$
declare prev record; dist_m numeric; dt_s numeric; kmh numeric;
begin
  select location, updated_at into prev
    from public.driver_locations where driver_id = new.driver_id;
  if prev.location is null then return new; end if;
  dt_s := extract(epoch from (now() - prev.updated_at));
  if dt_s <= 0 then return new; end if;
  dist_m := st_distance(prev.location, new.location);
  kmh := (dist_m / dt_s) * 3.6;
  if kmh > 160 then
    insert into public.risk_flags (subject, code, severity, detail, score)
    values (new.driver_id::text, 'gps_teleport', 'critical',
            round(dist_m) || ' m in ' || round(dt_s) || ' s (' || round(kmh) || ' km/h)', 60);
  end if;
  return new;
end $$;
drop trigger if exists driver_locations_gps_check on public.driver_locations;
create trigger driver_locations_gps_check
  before update of location on public.driver_locations
  for each row execute function public.check_gps_integrity();

-- Fold flags into one case per subject. Never auto-bans — opens a case.
create or replace function public.recompute_risk_cases() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select subject, sum(score)::numeric as score
      from public.risk_flags
     where created_at > now() - interval '30 days'
     group by subject
  loop
    insert into public.risk_cases (subject, score, decision)
    values (r.subject, least(r.score, 100),
            case when r.score >= 70 then 'block'
                 when r.score >= 30 then 'review' else 'allow' end)
    on conflict (subject) do update
      set score = least(excluded.score, 100),
          decision = excluded.decision
      where public.risk_cases.status = 'open';
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.recompute_risk_cases() from public, anon, authenticated;

create or replace function public.ops_resolve_risk(p_subject text, p_verdict public.risk_status, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff('suspend_driver') then raise exception 'PERMISSION_DENIED'; end if;
  update public.risk_cases
     set status = p_verdict, resolved_at = now(), resolved_by = auth.uid(), note = p_note
   where subject = p_subject;
  perform public.ops_log('risk.' || p_verdict, p_subject, p_note);
end $$;

-- ─── compliance ───────────────────────────────────────────────────
create type public.doc_kind as enum
  ('licence','registration','insurance','police_clearance','ltrc_permit');

create table public.driver_documents (
  driver_id uuid not null references public.drivers(user_id) on delete cascade,
  kind public.doc_kind not null,
  reference text not null,
  expires_at timestamptz,
  verified_at timestamptz,
  primary key (driver_id, kind)
);
alter table public.driver_documents enable row level security;
create policy "docs: own or staff" on public.driver_documents
  for select using (auth.uid() = driver_id or public.is_staff('view_live'));

-- The gate: expired or missing paperwork means no dispatch, full stop.
create or replace function public.driver_compliant(p_driver uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from unnest(array['licence','registration','insurance','police_clearance']::public.doc_kind[]) k
     where not exists (
       select 1 from public.driver_documents d
        where d.driver_id = p_driver and d.kind = k
          and d.verified_at is not null
          and (d.expires_at is null or d.expires_at > now())))
  and coalesce((select car_year >= extract(year from now())::int - 5
                  from public.drivers where user_id = p_driver), false);
$$;

create or replace function public.expiring_documents(p_days int default 30)
returns table (driver_id uuid, driver_name text, kind public.doc_kind, expires_at timestamptz, days_left int)
language sql stable security definer set search_path = public as $$
  select d.driver_id, p.full_name, d.kind, d.expires_at,
         floor(extract(epoch from (d.expires_at - now())) / 86400)::int
    from public.driver_documents d
    join public.profiles p on p.id = d.driver_id
   where d.expires_at is not null
     and d.expires_at < now() + make_interval(days => p_days)
   order by d.expires_at asc;
$$;

-- ─── per-trip insurance ───────────────────────────────────────────
create table public.trip_insurance (
  ride_id uuid primary key references public.rides(id) on delete cascade,
  ride_code text not null,
  driver_id uuid not null references public.drivers(user_id),
  policy_ref text not null,
  insurer text not null,
  coverage_jod numeric(12,2) not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
alter table public.trip_insurance enable row level security;
create policy "trip insurance: participants or staff" on public.trip_insurance
  for select using (public.is_staff('view_live')
    or exists (select 1 from public.rides r
                where r.id = ride_id and (r.rider_id = auth.uid() or r.driver_id = auth.uid())));

-- Every started ride gets a cover record stamped automatically.
create or replace function public.attach_trip_insurance() returns trigger
language plpgsql security definer set search_path = public as $$
declare pol record;
begin
  if new.status <> 'in_progress' or old.status = 'in_progress' then return new; end if;
  select reference into pol from public.driver_documents
   where driver_id = new.driver_id and kind = 'insurance';
  insert into public.trip_insurance (ride_id, ride_code, driver_id, policy_ref, insurer, coverage_jod)
  values (new.id, new.code, new.driver_id, coalesce(pol.reference,'UNKNOWN'), 'On file', 50000)
  on conflict (ride_id) do nothing;
  return new;
end $$;
drop trigger if exists rides_insurance on public.rides;
create trigger rides_insurance after update of status on public.rides
  for each row execute function public.attach_trip_insurance();

-- ─── LTRC report ──────────────────────────────────────────────────
create or replace function public.ltrc_report(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff('export_data') then raise exception 'PERMISSION_DENIED'; end if;
  return (select jsonb_build_object(
    'period_start', p_from, 'period_end', p_to,
    'total_rides', count(*),
    'completed_rides', count(*) filter (where status = 'completed'),
    'cancelled_rides', count(*) filter (where status = 'cancelled_by_driver'),
    'total_distance_km', round(coalesce(sum(distance_m) filter (where status='completed'),0)/1000.0, 3),
    'gross_revenue_jod', round(coalesce(sum(fare_total) filter (where status='completed'),0), 3),
    'active_vehicles', (select count(*) from public.drivers where not suspended),
    'active_drivers', (select count(*) from public.drivers where not suspended),
    'incidents_reported', (select count(*) from public.incidents
                            where created_at between p_from and p_to))
    from public.rides where requested_at between p_from and p_to);
end $$;
