-- no.talk · 0004 WALLETS — rider + driver money. Top-ups, Apple Pay / card /
-- cash methods, ride settlement with configurable take rate, cash-commission
-- reconciliation, and driver payouts (free weekly / instant with fee).
-- PSP capture (card charging) is intentionally a stub: the founder will
-- "connect it to another piece" — every external charge is ledgered with
-- meta.capture = 'external' so a webhook can reconcile later.

create table public.wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance numeric(12,3) not null default 0,
  currency text not null default 'JOD',
  updated_at timestamptz not null default now()
);
alter table public.wallets enable row level security;
create policy "wallets: own" on public.wallets for select using (auth.uid() = user_id);

create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  ride_id uuid references public.rides(id) on delete set null,
  type public.tx_type not null,
  method public.tx_method not null default 'balance',
  amount numeric(12,3) not null,          -- signed: + in, − out
  balance_after numeric(12,3),
  note text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index wtx_user_idx on public.wallet_transactions (user_id, created_at desc);
alter table public.wallet_transactions enable row level security;
create policy "transactions: own" on public.wallet_transactions
  for select using (auth.uid() = user_id);

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind public.tx_method not null check (kind in ('apple_pay','card','cash')),
  label text not null,
  is_default boolean not null default false,
  psp_token text,                          -- filled when the PSP is wired
  created_at timestamptz not null default now()
);
alter table public.payment_methods enable row level security;
create policy "payment methods: own" on public.payment_methods
  for select using (auth.uid() = user_id);
create policy "payment methods: manage own" on public.payment_methods
  for insert with check (auth.uid() = user_id);
create policy "payment methods: update own" on public.payment_methods
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "payment methods: delete own" on public.payment_methods
  for delete using (auth.uid() = user_id);

-- ─── internal ledger primitive (atomic: ledger row + balance) ─────────────
create or replace function public.ensure_wallet(p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.wallets (user_id) values (p_user) on conflict (user_id) do nothing;
$$;
revoke execute on function public.ensure_wallet(uuid) from public, anon, authenticated;

create or replace function public.wallet_apply(
  p_user uuid, p_type public.tx_type, p_method public.tx_method,
  p_amount numeric, p_ride uuid default null, p_note text default null,
  p_affects_balance boolean default true, p_meta jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare b numeric(12,3);
begin
  perform public.ensure_wallet(p_user);
  if p_affects_balance then
    update public.wallets
       set balance = balance + p_amount, updated_at = now()
     where user_id = p_user
     returning balance into b;
  else
    select balance into b from public.wallets where user_id = p_user;
  end if;
  insert into public.wallet_transactions
    (user_id, ride_id, type, method, amount, balance_after, note, meta)
  values (p_user, p_ride, p_type, p_method, p_amount, b, p_note, p_meta);
end $$;
revoke execute on function public.wallet_apply(uuid, public.tx_type, public.tx_method, numeric, uuid, text, boolean, jsonb)
  from public, anon, authenticated;

-- ─── rider top-up ─────────────────────────────────────────────────────────
create or replace function public.topup_wallet(p_amount numeric, p_method public.tx_method default 'apple_pay')
returns numeric
language plpgsql security definer set search_path = public as $$
begin
  if p_amount <= 0 or p_amount > 500 then raise exception 'INVALID_TOPUP_AMOUNT'; end if;
  if p_method not in ('apple_pay','card') then raise exception 'TOPUP_NEEDS_CARD_OR_APPLE_PAY'; end if;
  perform public.wallet_apply(auth.uid(), 'topup', p_method, p_amount, null,
    'Wallet top-up', true, '{"capture":"external"}'::jsonb);
  return (select balance from public.wallets where user_id = auth.uid());
end $$;

-- ─── driver payouts ───────────────────────────────────────────────────────
create table public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(user_id) on delete cascade,
  amount numeric(12,3) not null check (amount > 0),
  instant boolean not null default false,
  fee numeric(12,3) not null default 0,
  status public.payout_status not null default 'requested',
  iban text,
  requested_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.payout_requests enable row level security;
create policy "payouts: driver sees own" on public.payout_requests
  for select using (auth.uid() = driver_id);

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
  select balance into v_balance from public.wallets where user_id = auth.uid();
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

-- ─── ride settlement (called by complete_ride) ────────────────────────────
create or replace function public.settle_ride(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; cfg jsonb; take_rate numeric; earning numeric(12,3); commission numeric(12,3);
begin
  select * into r from public.rides where id = p_ride;
  if r is null or r.status <> 'completed' or r.fare_total is null then return; end if;
  select value into cfg from public.app_config where key = 'payments';
  take_rate  := coalesce((cfg->>'driver_take_rate')::numeric, 0.75);
  earning    := round(r.fare_total * take_rate, 3);
  commission := r.fare_total - earning;

  -- rider side
  if r.payment_method = 'balance' then
    perform public.wallet_apply(r.rider_id, 'ride_charge', 'balance', -r.fare_total, p_ride, 'Ride fare');
  elsif r.payment_method = 'cash' then
    perform public.wallet_apply(r.rider_id, 'ride_charge', 'cash', -r.fare_total, p_ride,
      'Paid in cash to driver', false);
  else
    perform public.wallet_apply(r.rider_id, 'ride_charge', r.payment_method, -r.fare_total, p_ride,
      'Card capture handled by PSP', false, '{"capture":"external"}'::jsonb);
  end if;

  -- driver side
  if r.payment_method = 'cash' then
    perform public.wallet_apply(r.driver_id, 'cash_collected', 'cash', r.fare_total, p_ride,
      'Cash collected from rider', false);
    perform public.wallet_apply(r.driver_id, 'commission', 'balance', -commission, p_ride,
      'Platform commission on cash ride');
  else
    perform public.wallet_apply(r.driver_id, 'ride_earning', 'balance', earning, p_ride,
      'Your share of the fare');
  end if;
end $$;
revoke execute on function public.settle_ride(uuid) from public, anon, authenticated;
