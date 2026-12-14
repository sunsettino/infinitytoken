-- 037: LIVE MODE. Test tokens off for good + clearer "payment incomplete" notification.
-- Self-contained: includes the token payment setup (035/036), so running only this one is enough. Safe to run again.

-- Test mode off: tokens can only be bought with real payments (USDC on Solana).
-- Run once in Supabase -> SQL Editor (part of migrations/037_live_mode.sql). Safe to run again.

-- no more free test tokens: neither the "Add test tokens" deposit nor the signup bonus
update public.settings set value = 'false' where key = 'demo_deposits';

-- demo_deposit can never add tokens again, whatever the settings say
create or replace function public.demo_deposit(p_amount bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Test deposits are disabled.';
end $$;
revoke all on function public.demo_deposit(bigint) from public, anon, authenticated;


--
-- How a payment is trusted (nothing a user or a fake webhook sends is believed):
--   1. the "crypto" Edge Function asks CryptAPI for a unique deposit address per order (forwarding to the site wallet);
--   2. it reads the payments for that address from CryptAPI's own API (logs endpoint, HTTPS) — webhooks are not used;
--   3. a payment is credited only when CryptAPI reports it forwarded AND the Solana blockchain shows the USDC
--      arriving in the site wallet (finalized transaction);
--   4. crypto_credit() credits each incoming transaction (txid_in) at most once, under a row lock.
-- Rules: payments to an order's address add up. When the total reaches the order amount (1% tolerance) the pack is
-- credited, once. Too little = nothing until the rest is sent; too much or extra payments = only the pack (no refunds).
-- (Terms of Service → Token purchases.)

create table if not exists public.crypto_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tokens int not null check (tokens in (5, 10, 20, 50, 100)),
  price_eur numeric(12,2) not null,
  coin text not null default 'sol_usdc',
  address_in text,
  address_out text not null,
  callback_url text not null,               -- contains a secret key: never readable by users
  qr text,
  quote_usdc numeric(18,6) not null,        -- amount the user must send (refreshed while waiting)
  rate_eur numeric(18,10) not null,         -- EUR value of 1 USDC at the last quote
  quoted_at timestamptz not null default now(),
  status text not null default 'awaiting', -- awaiting | confirming | underpaid | paid | review
  received_usdc numeric(18,6) not null default 0, -- confirmed USDC received for this order (all payments)
  credited bigint not null default 0,       -- token cents credited so far
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  paid_at timestamptz
);
create index if not exists crypto_orders_user on public.crypto_orders (user_id, created_at desc);
create index if not exists crypto_orders_open on public.crypto_orders (status, checked_at);

create table if not exists public.crypto_payments (
  txid_in text primary key,                 -- the user's transaction: credited once, ever
  order_id uuid not null references public.crypto_orders(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  value_usdc numeric(18,6) not null,
  forwarded_usdc numeric(18,6),
  txid_out text unique,                     -- CryptAPI → site wallet transaction (checked on-chain)
  status text not null default 'pending' check (status in ('pending', 'credited', 'review')),
  rule text, -- paid: completed the order · part: counted, order still short · extra: order already paid, nothing credited
  credited bigint not null default 0,
  created_at timestamptz not null default now(),
  credited_at timestamptz
);
create index if not exists crypto_payments_order on public.crypto_payments (order_id);
-- status/rule values (also updates tables created by an older version of this file)
alter table public.crypto_orders drop constraint if exists crypto_orders_status_check;
alter table public.crypto_orders add constraint crypto_orders_status_check check (status in ('awaiting', 'confirming', 'underpaid', 'paid', 'partial', 'review'));
alter table public.crypto_payments drop constraint if exists crypto_payments_rule_check;
alter table public.crypto_payments add constraint crypto_payments_rule_check check (rule in ('paid', 'part', 'extra', 'full', 'half'));

-- users read their own orders/payments (without the secret callback URL); only the server writes
alter table public.crypto_orders enable row level security;
alter table public.crypto_payments enable row level security;
revoke all on public.crypto_orders from anon, authenticated;
revoke all on public.crypto_payments from anon, authenticated;
grant select (id, user_id, tokens, price_eur, coin, address_in, qr, quote_usdc, rate_eur, quoted_at, status, received_usdc, credited, created_at, paid_at)
  on public.crypto_orders to authenticated;
grant select (txid_in, order_id, user_id, value_usdc, status, rule, credited, created_at, credited_at) on public.crypto_payments to authenticated;
grant all on public.crypto_orders, public.crypto_payments to service_role;
drop policy if exists "own crypto orders" on public.crypto_orders;
create policy "own crypto orders" on public.crypto_orders for select to authenticated using (user_id = auth.uid());
drop policy if exists "own crypto payments" on public.crypto_payments;
create policy "own crypto payments" on public.crypto_payments for select to authenticated using (user_id = auth.uid());

-- a payment seen by CryptAPI but not yet confirmed/forwarded: shown to the user, nothing credited
create or replace function public.crypto_record_pending(p_order uuid, p_txid_in text, p_value numeric) returns void
language plpgsql security definer set search_path = public as $$
declare o crypto_orders;
begin
  select * into o from crypto_orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  insert into crypto_payments (txid_in, order_id, user_id, value_usdc, status)
  values (p_txid_in, o.id, o.user_id, p_value, 'pending')
  on conflict (txid_in) do nothing;
  if o.status = 'awaiting' then update crypto_orders set status = 'confirming' where id = o.id; end if;
end $$;

-- a payment confirmed by CryptAPI AND verified on the Solana chain by the Edge Function: count it exactly once.
-- Payments to the same order add up; the pack is credited (once) when the total reaches the order amount.
create or replace function public.crypto_credit(p_order uuid, p_txid_in text, p_value numeric, p_txid_out text, p_forwarded numeric) returns text
language plpgsql security definer set search_path = public as $$
declare
  o crypto_orders; p crypto_payments;
  v_total numeric; v_need numeric; v_rule text; v_cents bigint := 0; v_missing numeric;
begin
  if p_value is null or p_value <= 0 or coalesce(p_txid_in, '') = '' or coalesce(p_txid_out, '') = '' then raise exception 'Bad payment data.'; end if;
  -- one order at a time: concurrent calls for the same order wait here
  select * into o from crypto_orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  select * into p from crypto_payments where txid_in = p_txid_in for update;
  if found then
    if p.order_id <> o.id then raise exception 'Transaction belongs to another order.'; end if;
    if p.status <> 'pending' then return p.status; end if; -- already counted (or held): never twice
  end if;
  -- the same forwarding transaction can't pay two different incoming payments: hold for staff
  if exists (select 1 from crypto_payments where txid_out = p_txid_out and txid_in <> p_txid_in) then
    insert into crypto_payments (txid_in, order_id, user_id, value_usdc, forwarded_usdc, status)
    values (p_txid_in, o.id, o.user_id, p_value, p_forwarded, 'review')
    on conflict (txid_in) do update set status = 'review', value_usdc = excluded.value_usdc, forwarded_usdc = excluded.forwarded_usdc;
    update crypto_orders set status = 'review' where id = o.id;
    return 'review';
  end if;

  v_total := o.received_usdc + p_value;
  v_need := o.quote_usdc - greatest(o.quote_usdc * 0.01, 0.02); -- 1% tolerance (rounding, exchange rate)
  if o.status in ('paid', 'partial') or o.credited > 0 then
    v_rule := 'extra';                       -- order already paid: too much, nothing more (no refunds)
  elsif v_total >= v_need then
    v_rule := 'paid'; v_cents := o.tokens * 100;
  else
    v_rule := 'part';                        -- not enough yet: wait for the rest
  end if;

  insert into crypto_payments (txid_in, order_id, user_id, value_usdc, forwarded_usdc, txid_out, status, rule, credited, credited_at)
  values (p_txid_in, o.id, o.user_id, p_value, p_forwarded, p_txid_out, 'credited', v_rule, v_cents, now())
  on conflict (txid_in) do update set value_usdc = excluded.value_usdc, forwarded_usdc = excluded.forwarded_usdc, txid_out = excluded.txid_out,
    status = 'credited', rule = excluded.rule, credited = excluded.credited, credited_at = now();

  update crypto_orders set
    received_usdc = v_total,
    credited = credited + v_cents,
    status = case v_rule when 'paid' then 'paid' when 'part' then 'underpaid' else status end,
    paid_at = case when v_rule = 'paid' then now() else paid_at end
  where id = o.id;

  if v_rule = 'paid' then
    perform _tx(o.user_id, v_cents, 'deposit', null,
      'USDC payment: ' || trim_scale(v_total)::text || ' USDC (' || o.tokens || ' token pack)');
    perform _notify(o.user_id, 'Payment received: +' || o.tokens || ' tokens credited.', '/dashboard?tab=wallet');
  elsif v_rule = 'part' then
    v_missing := ceil((o.quote_usdc - v_total) * 100) / 100;
    perform _notify(o.user_id, 'Payment incomplete: ' || to_char(v_missing, 'FM999999990.00') || ' USDC missing. We received '
      || trim_scale(v_total)::text || ' of ' || trim_scale(o.quote_usdc)::text || ' USDC: send the rest to the same address to get your '
      || o.tokens || ' tokens.', '/shop?tab=tokens&pay=' || o.tokens);
  else
    perform _notify(o.user_id, 'Extra payment of ' || trim_scale(p_value)::text || ' USDC received for an order that was already paid: nothing more is credited.', '/shop?tab=tokens');
  end if;
  return 'credited';
end $$;

revoke all on function public.crypto_record_pending(uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.crypto_credit(uuid, text, numeric, text, numeric) from public, anon, authenticated;
grant execute on function public.crypto_record_pending(uuid, text, numeric) to service_role;
grant execute on function public.crypto_credit(uuid, text, numeric, text, numeric) to service_role;

-- check open payments every minute, even when nobody has the payment page open
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.unschedule(jobid) from cron.job where jobname = 'crypto-reconcile';
select cron.schedule('crypto-reconcile', '* * * * *', $cron$
  select net.http_post(
    url := 'https://qygguouphtbpfleyivjt.supabase.co/functions/v1/crypto',
    body := '{"action":"reconcile"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb
  )
$cron$);
