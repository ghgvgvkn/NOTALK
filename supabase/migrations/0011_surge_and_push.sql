-- no.talk · 0011 SURGE PRICING + PUSH NOTIFICATIONS

-- ─── surge ────────────────────────────────────────────────────────
create table public.surge_config (
  id boolean primary key default true check (id),      -- single row
  enabled boolean not null default true,
  trigger_ratio numeric(4,2) not null default 1.50,
  max_multiplier numeric(4,2) not null default 2.00 check (max_multiplier <= 3.00),
  steps numeric(4,2)[] not null default '{1.0,1.2,1.5,1.8,2.0}',
  smoothing numeric(3,2) not null default 0.50,
  min_demand int not null default 3,
  exempt_modes text[] not null default '{night_drive,chauffeur}',
  updated_at timestamptz not null default now()
);
insert into public.surge_config default values;
alter table public.surge_config enable row level security;
create policy "surge config: readable" on public.surge_config for select using (true);

create table public.surge_cells (
  cell text primary key,
  demand int not null default 0,
  supply int not null default 0,
  ratio numeric(6,2) not null default 0,
  multiplier numeric(4,2) not null default 1.00,
  /** Ops pin — overrides the computed value while set. */
  override_multiplier numeric(4,2),
  updated_at timestamptz not null default now()
);
alter table public.surge_cells enable row level security;
create policy "surge cells: readable" on public.surge_cells for select using (true);

-- Recompute every cell from live open requests vs idle drivers. pg_cron ~60s.
create or replace function public.recompute_surge() returns int
language plpgsql security definer set search_path = public as $$
declare cfg record; n int := 0; c record; target numeric; smoothed numeric; snapped numeric;
begin
  select * into cfg from public.surge_config where id;
  for c in
    with demand as (
      select public.cell_of(pickup) as cell, count(*)::int as d
        from public.rides
       where status in ('requested','offering')
         and requested_at > now() - interval '15 minutes'
       group by 1
    ), supply as (
      select dl.cell, count(*)::int as s
        from public.driver_locations dl
        join public.drivers dr on dr.user_id = dl.driver_id
       where dr.online
         and dl.updated_at > now() - interval '2 minutes'
         and not exists (select 1 from public.rides ar
                          where ar.driver_id = dr.user_id
                            and ar.status in ('accepted','arrived','in_progress'))
       group by 1
    )
    select demand.cell, demand.d, coalesce(supply.s,0) as s
      from demand left join supply on supply.cell = demand.cell
  loop
    target := 1.0;
    if cfg.enabled and c.d >= cfg.min_demand then
      if c.s = 0 then
        target := cfg.max_multiplier;
      elsif (c.d::numeric / c.s) >= cfg.trigger_ratio then
        target := least(cfg.max_multiplier,
                        1 + ((c.d::numeric / c.s) - cfg.trigger_ratio) * 0.5 + 0.2);
      end if;
    end if;
    smoothed := coalesce((select multiplier from public.surge_cells where cell = c.cell), 1.0)
                * cfg.smoothing + target * (1 - cfg.smoothing);
    select s into snapped from unnest(cfg.steps) s
     order by abs(s - smoothed) asc limit 1;
    insert into public.surge_cells (cell, demand, supply, ratio, multiplier, updated_at)
    values (c.cell, c.d, c.s,
            case when c.s = 0 then 999 else round(c.d::numeric / c.s, 2) end,
            least(snapped, cfg.max_multiplier), now())
    on conflict (cell) do update
      set demand = excluded.demand, supply = excluded.supply, ratio = excluded.ratio,
          multiplier = excluded.multiplier, updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.recompute_surge() from public, anon, authenticated;

-- What a rider standing at a point pays right now.
create or replace function public.surge_multiplier_at(p geography, p_mode public.ride_mode)
returns numeric
language plpgsql stable security definer set search_path = public as $$
declare cfg record; m numeric;
begin
  select * into cfg from public.surge_config where id;
  if not cfg.enabled or p_mode::text = any(cfg.exempt_modes) then return 1.0; end if;
  select coalesce(override_multiplier, multiplier) into m
    from public.surge_cells
   where cell = public.cell_of(p)
     and updated_at > now() - interval '10 minutes';
  return least(coalesce(m, 1.0), cfg.max_multiplier);
end $$;

alter table public.rides
  add column if not exists surge_multiplier numeric(4,2) not null default 1.00;

-- ─── push notifications ───────────────────────────────────────────
create table public.device_tokens (
  token text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('ios','android','web')),
  registered_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index device_tokens_user_idx on public.device_tokens (user_id);
alter table public.device_tokens enable row level security;
create policy "tokens: own" on public.device_tokens
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.profiles
  add column if not exists push_muted boolean not null default false;

create table public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  notification_id uuid references public.notifications(id) on delete set null,
  kind text not null,
  priority text not null default 'normal',
  sent int not null default 0,
  failed int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.push_deliveries enable row level security;
create policy "deliveries: own" on public.push_deliveries
  for select using (auth.uid() = user_id);

-- Every new notification becomes an outbound push job (an Edge Function drains
-- this via Realtime and calls Expo/FCM/APNs).
create or replace function public.enqueue_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles where id = new.user_id and push_muted)
     and new.kind not in ('safety','driver_warning') then
    return new;
  end if;
  insert into public.push_deliveries (user_id, notification_id, kind, priority)
  values (new.user_id, new.id, new.kind::text,
          case when new.kind in ('ride','violation_check','driver_warning','safety','speak_request')
               then 'high' else 'normal' end);
  return new;
end $$;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.enqueue_push();

alter publication supabase_realtime add table public.push_deliveries;
