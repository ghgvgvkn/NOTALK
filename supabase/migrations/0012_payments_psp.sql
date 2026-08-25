-- no.talk · 0012 PSP — real money movement.
--
-- authorize (hold at request) → capture (true fare at completion)
--                             → void (cancelled) / refund (dispute).
-- Card numbers never reach us: the app tokenizes with the PSP SDK and we store
-- only a token reference. Idempotency keys make retries safe.

create type public.intent_status as enum
  ('requires_auth','authorized','captured','voided','refunded','failed');

create table public.payment_intents (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  authorized_amount numeric(12,3) not null default 0,
  captured_amount numeric(12,3) not null default 0,
  refunded_amount numeric(12,3) not null default 0,
  currency text not null default 'JOD',
  status public.intent_status not null default 'requires_auth',
  method public.tx_method not null,
  psp_ref text,
  failure_reason text,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint capture_within_auth check (captured_amount <= authorized_amount),
  constraint refund_within_capture check (refunded_amount <= captured_amount)
);
create index payment_intents_ride_idx on public.payment_intents (ride_id);
create index payment_intents_psp_idx on public.payment_intents (psp_ref);
alter table public.payment_intents enable row level security;
create policy "intents: rider reads own" on public.payment_intents
  for select using (auth.uid() = user_id);
-- writes are service-role only: an Edge Function talks to the PSP, never the client

-- The hold carries headroom so waiting time or a detour never fails capture.
create or replace function public.auth_buffer() returns numeric
language sql immutable as $$ select 1.25::numeric $$;

-- Called by the payment Edge Function after the PSP confirms each step.
create or replace function public.record_payment_event(
  p_ride uuid,
  p_status public.intent_status,
  p_psp_ref text default null,
  p_amount numeric default null,
  p_failure text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pi record;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' and not public.is_admin() then
    raise exception 'SERVICE_ROLE_ONLY';
  end if;
  select * into pi from public.payment_intents where ride_id = p_ride
   order by created_at desc limit 1 for update;
  if pi is null then raise exception 'NO_PAYMENT_INTENT'; end if;

  update public.payment_intents
     set status = p_status,
         psp_ref = coalesce(p_psp_ref, psp_ref),
         failure_reason = p_failure,
         authorized_amount = case when p_status = 'authorized' then coalesce(p_amount, authorized_amount)
                                  when p_status = 'voided' then 0
                                  else authorized_amount end,
         captured_amount = case when p_status = 'captured' then coalesce(p_amount, captured_amount)
                                else captured_amount end,
         refunded_amount = case when p_status = 'refunded'
                                then refunded_amount + coalesce(p_amount, 0)
                                else refunded_amount end,
         updated_at = now()
   where id = pi.id;

  -- A captured card ride settles the ledger that 0004 left marked 'external'.
  if p_status = 'captured' then
    update public.wallet_transactions
       set meta = meta || jsonb_build_object('capture','settled','psp_ref',coalesce(p_psp_ref,''))
     where ride_id = p_ride and type = 'ride_charge';
  end if;

  return jsonb_build_object('ride_id', p_ride, 'status', p_status);
end $$;

-- Ops refund: money back to the rider AND a reversal on the ledger.
create or replace function public.ops_refund_ride(p_ride uuid, p_amount numeric, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  select * into r from public.rides where id = p_ride;
  if r is null or r.status <> 'completed' then raise exception 'RIDE_NOT_REFUNDABLE'; end if;
  if p_amount <= 0 or p_amount > r.fare_total then raise exception 'INVALID_REFUND_AMOUNT'; end if;
  perform public.wallet_apply(r.rider_id, 'refund', r.payment_method, p_amount, p_ride,
    coalesce(p_reason, 'Ops refund'), r.payment_method = 'balance');
  perform public.notify(r.rider_id, 'wallet', 'Refund issued',
    p_amount || ' JOD returned — ' || coalesce(p_reason, 'goodwill'), p_ride);
end $$;
