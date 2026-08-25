-- no.talk · 0013 THE CONTROL ROOM — staff, incidents, support desk, audit,
-- driver quests, and the live board the founder and their team work from.

-- ─── staff & permissions ──────────────────────────────────────────
create type public.staff_role as enum
  ('owner','ops_manager','dispatcher','support_agent','finance','viewer');

create table public.staff (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  name text not null,
  role public.staff_role not null default 'viewer',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.staff enable row level security;
create policy "staff: readable by staff" on public.staff
  for select using (exists (select 1 from public.staff s where s.user_id = auth.uid() and s.active));

create or replace function public.is_staff(p_perm text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff s
     where s.user_id = auth.uid() and s.active
       and (p_perm is null or case p_perm
              when 'view_live'        then s.role in ('owner','ops_manager','dispatcher','support_agent','viewer')
              when 'view_finance'     then s.role in ('owner','ops_manager','finance')
              when 'edit_pricing'     then s.role in ('owner','ops_manager')
              when 'edit_surge'       then s.role in ('owner','ops_manager')
              when 'refund'           then s.role in ('owner','ops_manager','support_agent','finance')
              when 'suspend_driver'   then s.role in ('owner','ops_manager')
              when 'reassign_ride'    then s.role in ('owner','ops_manager','dispatcher')
              when 'cancel_ride'      then s.role in ('owner','ops_manager','dispatcher')
              when 'resolve_incident' then s.role in ('owner','ops_manager','dispatcher','support_agent')
              when 'manage_staff'     then s.role = 'owner'
              when 'export_data'      then s.role in ('owner','ops_manager','finance')
              else false end));
$$;

-- ─── incidents ────────────────────────────────────────────────────
create type public.incident_kind as enum
  ('sos','route_deviation','silence_violation','accident','dispute','other');
create type public.incident_severity as enum ('critical','high','normal');
create type public.incident_status as enum ('open','acknowledged','resolved');

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid references public.rides(id) on delete set null,
  ride_code text,
  kind public.incident_kind not null,
  severity public.incident_severity not null default 'normal',
  status public.incident_status not null default 'open',
  summary text not null,
  assigned_to uuid references public.staff(user_id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index incidents_open_idx on public.incidents (status, severity, created_at desc);
alter table public.incidents enable row level security;
create policy "incidents: staff" on public.incidents
  for select using (public.is_staff('view_live'));

create table public.incident_notes (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  staff_id uuid not null references public.staff(user_id),
  text text not null,
  created_at timestamptz not null default now()
);
alter table public.incident_notes enable row level security;
create policy "incident notes: staff" on public.incident_notes
  for select using (public.is_staff('view_live'));

-- SOS and route deviation raise an incident automatically.
create or replace function public.raise_incident_from_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.kind <> 'emergency_unmute' then return new; end if;
  select * into r from public.rides where id = new.ride_id;
  insert into public.incidents (ride_id, ride_code, kind, severity, summary)
  values (new.ride_id, r.code, 'sos', 'critical',
          'Emergency unmute pressed during ' || coalesce(r.code,'ride'));
  return new;
end $$;
drop trigger if exists audio_events_incident on public.ride_audio_events;
create trigger audio_events_incident after insert on public.ride_audio_events
  for each row execute function public.raise_incident_from_event();

-- ─── support desk ─────────────────────────────────────────────────
create type public.ticket_channel as enum ('chat','phone','email');
create type public.ticket_status as enum ('open','pending_customer','resolved');

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  ride_code text,
  channel public.ticket_channel not null default 'chat',
  subject text not null,
  status public.ticket_status not null default 'open',
  /** When a call needs returning — the queue sorts by this. */
  follow_up_at timestamptz,
  assigned_to uuid references public.staff(user_id),
  created_at timestamptz not null default now()
);
create index support_tickets_queue_idx on public.support_tickets (status, follow_up_at, created_at);
alter table public.support_tickets enable row level security;
create policy "tickets: own or staff" on public.support_tickets
  for select using (auth.uid() = user_id or public.is_staff('view_live'));
create policy "tickets: open own" on public.support_tickets
  for insert with check (auth.uid() = user_id);

create table public.ticket_notes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  staff_id uuid not null references public.staff(user_id),
  text text not null,
  created_at timestamptz not null default now()
);
alter table public.ticket_notes enable row level security;
create policy "ticket notes: staff" on public.ticket_notes
  for select using (public.is_staff('view_live'));

-- ─── audit: who changed what ──────────────────────────────────────
create table public.ops_audit (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(user_id),
  action text not null,
  target text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index ops_audit_idx on public.ops_audit (created_at desc);
alter table public.ops_audit enable row level security;
create policy "audit: staff read" on public.ops_audit
  for select using (public.is_staff('view_live'));

create or replace function public.ops_log(p_action text, p_target text, p_detail text default null)
returns void
language sql security definer set search_path = public as $$
  insert into public.ops_audit (staff_id, action, target, detail)
  values (auth.uid(), p_action, p_target, p_detail);
$$;

-- ─── driver suspension ────────────────────────────────────────────
alter table public.drivers
  add column if not exists suspended boolean not null default false,
  add column if not exists suspension_reason text;

create or replace function public.ops_suspend_driver(p_driver uuid, p_reason text, p_suspend boolean default true)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff('suspend_driver') then raise exception 'PERMISSION_DENIED'; end if;
  update public.drivers
     set suspended = p_suspend,
         suspension_reason = case when p_suspend then p_reason else null end,
         online = case when p_suspend then false else online end
   where user_id = p_driver;
  perform public.ops_log(case when p_suspend then 'driver.suspend' else 'driver.reinstate' end,
                         p_driver::text, p_reason);
  perform public.notify(p_driver, 'system',
    case when p_suspend then 'Account suspended' else 'Account reinstated' end,
    coalesce(p_reason, ''));
end $$;

-- ─── driver quests (supply incentives) ────────────────────────────
create table public.quests (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  metric text not null check (metric in ('rides','silent_rides','peak_rides','silence_streak')),
  target int not null check (target > 0),
  reward numeric(10,3) not null check (reward > 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  active boolean not null default true
);
alter table public.quests enable row level security;
create policy "quests: readable" on public.quests for select using (true);

create table public.quest_claims (
  quest_id uuid not null references public.quests(id) on delete cascade,
  driver_id uuid not null references public.drivers(user_id) on delete cascade,
  paid_amount numeric(10,3) not null,
  claimed_at timestamptz not null default now(),
  primary key (quest_id, driver_id)
);
alter table public.quest_claims enable row level security;
create policy "claims: own" on public.quest_claims
  for select using (auth.uid() = driver_id or public.is_staff('view_finance'));

-- ─── the live board + rankings + places ───────────────────────────
create or replace function public.ops_live_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff('view_live') then raise exception 'PERMISSION_DENIED'; end if;
  return jsonb_build_object(
    'liveRides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'rideId', r.id, 'code', r.code, 'status', r.status, 'mode', r.mode,
        'riderName', pr.full_name, 'driverName', pd.full_name, 'driverId', r.driver_id,
        'pickupLabel', r.pickup_label, 'dropoffLabel', r.dropoff_label,
        'lat', st_y(dl.location::geometry), 'lng', st_x(dl.location::geometry),
        'fare', coalesce(r.fare_total, (r.quote->>'total')::numeric),
        'hasIncident', exists (select 1 from public.incidents i
                                where i.ride_id = r.id and i.status <> 'resolved'),
        'startedAt', r.started_at))
        from public.rides r
        left join public.profiles pr on pr.id = r.rider_id
        left join public.profiles pd on pd.id = r.driver_id
        left join public.driver_locations dl on dl.driver_id = r.driver_id
       where r.status in ('accepted','arrived','in_progress')), '[]'::jsonb),
    'openIncidents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'rideCode', i.ride_code, 'kind', i.kind,
        'severity', i.severity, 'status', i.status, 'summary', i.summary,
        'createdAt', i.created_at) order by
          case i.severity when 'critical' then 0 when 'high' then 1 else 2 end,
          i.created_at desc)
        from public.incidents i where i.status <> 'resolved'), '[]'::jsonb),
    'supportQueue', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'userName', p.full_name, 'rideCode', t.ride_code,
        'channel', t.channel, 'subject', t.subject,
        'followUpAt', t.follow_up_at, 'createdAt', t.created_at)
        order by (t.follow_up_at is not null and t.follow_up_at <= now()) desc, t.created_at)
        from public.support_tickets t
        join public.profiles p on p.id = t.user_id
       where t.status <> 'resolved'), '[]'::jsonb),
    'fleet', (
      select jsonb_build_object(
        'totalDrivers', count(*),
        'onlineNow', count(*) filter (where online),
        'suspended', count(*) filter (where suspended),
        'onRideNow', (select count(distinct driver_id) from public.rides
                       where status in ('accepted','arrived','in_progress')))
        from public.drivers),
    'surge', coalesce((
      select jsonb_agg(jsonb_build_object('cell', cell, 'multiplier',
             coalesce(override_multiplier, multiplier), 'demand', demand, 'supply', supply))
        from public.surge_cells
       where coalesce(override_multiplier, multiplier) > 1
         and updated_at > now() - interval '10 minutes'), '[]'::jsonb)
  );
end $$;

create or replace function public.ops_driver_rankings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff('view_live') then raise exception 'PERMISSION_DENIED'; end if;
  return coalesce((
    select jsonb_agg(row order by (row->>'standing')::numeric desc) from (
      select jsonb_build_object(
        'driverId', d.user_id, 'name', p.full_name,
        'silenceScore', d.silence_score, 'silenceStreak', d.silence_streak,
        'totalRides', d.total_rides, 'ratingDriving', d.rating_driving,
        'online', d.online, 'suspended', d.suspended,
        'violations', (select count(*) from public.silence_violations v
                        where v.driver_id = d.user_id and not v.is_warning
                          and v.status in ('confirmed','auto_confirmed')),
        'cancellations', (select count(*) from public.rides r
                           where r.driver_id = d.user_id and r.status = 'cancelled_by_driver'),
        'standing', greatest(0, least(100,
            d.silence_score * 0.5 + (d.rating_driving / 5) * 100 * 0.3
            + least(d.total_rides, 100) * 0.2
            - (select count(*) * 4 from public.silence_violations v
                where v.driver_id = d.user_id and not v.is_warning
                  and v.status in ('confirmed','auto_confirmed'))
            - (select count(*) * 2 from public.rides r
                where r.driver_id = d.user_id and r.status = 'cancelled_by_driver')))
      ) as row
      from public.drivers d join public.profiles p on p.id = d.user_id
    ) ranked), '[]'::jsonb);
end $$;

create or replace function public.ops_top_places(p_limit int default 10) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff('view_live') then raise exception 'PERMISSION_DENIED'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('label', label, 'pickups', pickups,
             'dropoffs', dropoffs, 'total', pickups + dropoffs, 'revenue', revenue)
           order by pickups + dropoffs desc)
      from (
        select label,
               count(*) filter (where kind = 'pickup')::int as pickups,
               count(*) filter (where kind = 'dropoff')::int as dropoffs,
               round(sum(coalesce(fare,0)), 3) as revenue
          from (
            select pickup_label as label, 'pickup' as kind, fare_total as fare from public.rides
            union all
            select dropoff_label, 'dropoff', 0 from public.rides where dropoff_label is not null
          ) all_stops
         group by label order by count(*) desc limit p_limit
      ) t), '[]'::jsonb);
end $$;

-- Live pricing edits from the console.
create or replace function public.ops_update_pricing(
  p_mode public.ride_mode, p_tier public.ride_tier, p_patch jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare row record;
begin
  if not public.is_staff('edit_pricing') then raise exception 'PERMISSION_DENIED'; end if;
  update public.pricing_config
     set base_fare = coalesce((p_patch->>'base_fare')::numeric, base_fare),
         per_km = coalesce((p_patch->>'per_km')::numeric, per_km),
         per_min = coalesce((p_patch->>'per_min')::numeric, per_min),
         min_fare = coalesce((p_patch->>'min_fare')::numeric, min_fare),
         music_fee = coalesce((p_patch->>'music_fee')::numeric, music_fee),
         waiting_per_min = coalesce((p_patch->>'waiting_per_min')::numeric, waiting_per_min)
   where mode = p_mode and tier = p_tier
   returning * into row;
  if row is null then raise exception 'UNKNOWN_TIER'; end if;
  perform public.ops_log('pricing.update', p_mode::text || '/' || p_tier::text, p_patch::text);
  return to_jsonb(row);
end $$;

create or replace function public.ops_set_surge(p_cell text, p_multiplier numeric)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff('edit_surge') then raise exception 'PERMISSION_DENIED'; end if;
  insert into public.surge_cells (cell, override_multiplier)
  values (p_cell, p_multiplier)
  on conflict (cell) do update set override_multiplier = p_multiplier, updated_at = now();
  perform public.ops_log('surge.override', p_cell,
    coalesce(p_multiplier::text || 'x', 'cleared'));
end $$;

alter publication supabase_realtime add table public.incidents;
alter publication supabase_realtime add table public.support_tickets;
alter publication supabase_realtime add table public.surge_cells;
