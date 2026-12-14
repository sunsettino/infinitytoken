-- 038: new admin & owner panel (withdrawals queue with Solana address, payment review, staff log, overview).
-- Self-contained: includes 037 (live mode + token payments), so running only this one is enough. Safe to run again.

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
alter table public.crypto_orders add constraint crypto_orders_status_check check (status in ('awaiting', 'confirming', 'underpaid', 'paid', 'partial', 'review', 'closed'));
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


-- Admins (staff): overview, matches, users (read only). Owner: everything, including money.

-- ---------- action log: every staff action is recorded ----------
create table if not exists public.admin_log (
  id bigint generated always as identity primary key,
  actor uuid references public.profiles(id) on delete set null,
  action text not null,
  target_user uuid references public.profiles(id) on delete set null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists admin_log_time on public.admin_log (created_at desc);
alter table public.admin_log enable row level security;
revoke all on public.admin_log from anon, authenticated;
grant all on public.admin_log to service_role;

create or replace function public._admin_log(p_action text, p_target uuid, p_detail text) returns void
language sql security definer set search_path = public as $$
  insert into admin_log (actor, action, target_user, detail) values (auth.uid(), p_action, p_target, coalesce(p_detail, ''));
$$;
revoke all on function public._admin_log(text, uuid, text) from public, anon, authenticated;

-- ---------- withdrawals: a real queue (amount + USDC address on Solana) ----------
create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount bigint not null check (amount > 0),        -- token cents (1 token = €1)
  address text not null,                            -- the user's USDC (Solana) address
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  txid text,                                        -- Solana transaction of the payout
  note text,                                        -- reason when rejected
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by uuid references public.profiles(id) on delete set null
);
create index if not exists withdrawals_status on public.withdrawals (status, created_at);
create index if not exists withdrawals_user on public.withdrawals (user_id, created_at desc);
alter table public.withdrawals enable row level security;
revoke all on public.withdrawals from anon, authenticated;
grant select on public.withdrawals to authenticated;
grant all on public.withdrawals to service_role;
drop policy if exists "own withdrawals" on public.withdrawals;
create policy "own withdrawals" on public.withdrawals for select to authenticated using (user_id = auth.uid());

-- the old version (amount only, no address) is gone
drop function if exists public.request_withdraw(bigint);
create or replace function public.request_withdraw(p_amount bigint, p_address text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_addr text := trim(coalesce(p_address, '')); v_id uuid; v_name text;
begin
  if p_amount is null or p_amount < 1500 then raise exception 'Minimum withdrawal is 15.00.'; end if;
  if p_amount > 1000000 then raise exception 'Maximum 10000 per withdrawal.'; end if;
  -- Solana addresses: base58, 32-44 characters
  if v_addr !~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' then raise exception 'Enter a valid Solana address (USDC on Solana).'; end if;
  if (select count(*) from withdrawals where user_id = me and status = 'pending') >= 3 then
    raise exception 'You already have 3 withdrawals waiting. Wait for them to be processed.';
  end if;
  perform _tx(me, -p_amount, 'withdraw', null, 'Withdrawal request: ' || to_char(p_amount / 100.0, 'FM999999990.00') || ' USDC to ' || left(v_addr, 4) || '…' || right(v_addr, 4));
  insert into withdrawals (user_id, amount, address) values (me, p_amount, v_addr) returning id into v_id;
  -- tell the owners
  select username into v_name from profiles where id = me;
  perform _notify(p.id, 'New withdrawal request: ' || v_name || ' · ' || to_char(p_amount / 100.0, 'FM999999990.00') || ' USDC.', '/admin?tab=withdrawals')
    from profiles p where p.role = 'owner';
  return v_id;
end $$;

create or replace function public.admin_withdrawals(p_status text)
returns table (id uuid, user_id uuid, username text, amount bigint, address text, status text, txid text, note text, created_at timestamptz, processed_at timestamptz, processed_by_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  return query select w.id, w.user_id, p.username, w.amount, w.address, w.status, w.txid, w.note, w.created_at, w.processed_at, a.username
    from withdrawals w join profiles p on p.id = w.user_id left join profiles a on a.id = w.processed_by
    where coalesce(p_status, '') = '' or w.status = p_status
    order by (w.status = 'pending') desc, w.created_at desc limit 200;
end $$;

create or replace function public.admin_withdrawal_paid(p_id uuid, p_txid text) returns void
language plpgsql security definer set search_path = public as $$
declare w withdrawals; v_tx text := trim(coalesce(p_txid, ''));
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  if v_tx !~ '^[1-9A-HJ-NP-Za-km-z]{60,100}$' then raise exception 'Paste the Solana transaction signature of the payout.'; end if;
  select * into w from withdrawals where id = p_id for update;
  if not found then raise exception 'Withdrawal not found.'; end if;
  if w.status <> 'pending' then raise exception 'This withdrawal was already processed.'; end if;
  update withdrawals set status = 'paid', txid = v_tx, processed_at = now(), processed_by = auth.uid() where id = p_id;
  perform _notify(w.user_id, 'Withdrawal sent: ' || to_char(w.amount / 100.0, 'FM999999990.00') || ' USDC to your Solana address.', '/dashboard?tab=wallet');
  perform _admin_log('withdrawal_paid', w.user_id, to_char(w.amount / 100.0, 'FM999999990.00') || ' USDC · tx ' || left(v_tx, 10) || '…');
end $$;

create or replace function public.admin_withdrawal_reject(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare w withdrawals; v_reason text := trim(coalesce(p_reason, ''));
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  if length(v_reason) < 3 then raise exception 'Write a reason for the player.'; end if;
  select * into w from withdrawals where id = p_id for update;
  if not found then raise exception 'Withdrawal not found.'; end if;
  if w.status <> 'pending' then raise exception 'This withdrawal was already processed.'; end if;
  update withdrawals set status = 'rejected', note = v_reason, processed_at = now(), processed_by = auth.uid() where id = p_id;
  perform _tx(w.user_id, w.amount, 'refund', null, 'Withdrawal rejected, tokens returned: ' || v_reason);
  perform _notify(w.user_id, 'Withdrawal rejected, the tokens are back on your balance: ' || v_reason, '/dashboard?tab=wallet');
  perform _admin_log('withdrawal_rejected', w.user_id, to_char(w.amount / 100.0, 'FM999999990.00') || ' tokens refunded · ' || v_reason);
end $$;

-- ---------- token payments (USDC): owner review ----------
alter table public.crypto_orders drop constraint if exists crypto_orders_status_check;
alter table public.crypto_orders add constraint crypto_orders_status_check check (status in ('awaiting', 'confirming', 'underpaid', 'paid', 'partial', 'review', 'closed'));

create or replace function public.admin_crypto_orders(p_status text)
returns table (id uuid, user_id uuid, username text, tokens int, price_eur numeric, address_in text, quote_usdc numeric, received_usdc numeric, credited bigint, status text, created_at timestamptz, paid_at timestamptz, payments int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  return query select o.id, o.user_id, p.username, o.tokens, o.price_eur, o.address_in, o.quote_usdc, o.received_usdc, o.credited, o.status, o.created_at, o.paid_at,
      (select count(*)::int from crypto_payments c where c.order_id = o.id)
    from crypto_orders o join profiles p on p.id = o.user_id
    where coalesce(p_status, '') = '' or o.status = p_status
    order by o.created_at desc limit 200;
end $$;

-- review / incomplete orders: credit the pack by hand, or close the order
create or replace function public.admin_crypto_review(p_order uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare o crypto_orders;
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  select * into o from crypto_orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if o.status not in ('review', 'underpaid', 'awaiting', 'confirming') then raise exception 'This order is already closed or paid.'; end if;
  if p_action = 'credit' then
    if o.credited > 0 then raise exception 'This order was already credited.'; end if;
    perform _tx(o.user_id, o.tokens * 100, 'deposit', null, 'USDC payment approved by staff (' || o.tokens || ' token pack)');
    update crypto_orders set status = 'paid', credited = o.tokens * 100, paid_at = now() where id = o.id;
    update crypto_payments set status = 'credited', credited_at = now() where order_id = o.id and status = 'review';
    perform _notify(o.user_id, 'Payment approved: +' || o.tokens || ' tokens credited.', '/dashboard?tab=wallet');
    perform _admin_log('payment_credited', o.user_id, o.tokens || ' tokens · received ' || trim_scale(o.received_usdc)::text || ' of ' || trim_scale(o.quote_usdc)::text || ' USDC');
  elsif p_action = 'close' then
    update crypto_orders set status = 'closed' where id = o.id;
    perform _admin_log('payment_closed', o.user_id, o.tokens || ' token order closed · received ' || trim_scale(o.received_usdc)::text || ' USDC');
  else
    raise exception 'Unknown action.';
  end if;
end $$;

-- ---------- existing staff actions, now logged ----------
create or replace function public.admin_resolve(p_match uuid, p_winner int) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; v_admin text;
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  if not is_owner() and exists(select 1 from match_players where match_id = p_match and user_id = auth.uid()) then
    raise exception 'You can''t resolve your own match. Ask another staff member.';
  end if;
  select * into m from matches where id = p_match for update;
  if m.status not in ('disputed','in_progress') then raise exception 'Match is not resolvable.'; end if;
  select username into v_admin from profiles where id = auth.uid();
  if p_winner = 0 then perform _refund_all(p_match, 'Resolved by staff (' || v_admin || ').');
  else
    perform _sysmsg(p_match, 'Staff (' || v_admin || ') resolved the match.');
    perform _settle(p_match, p_winner);
  end if;
  perform _admin_log('match_resolved', null, coalesce(m.team1_name, '?') || ' vs ' || coalesce(m.team2_name, '?') || ' · '
    || case p_winner when 0 then 'refund' when 1 then coalesce(m.team1_name, 'team 1') || ' wins' else coalesce(m.team2_name, 'team 2') || ' wins' end);
end $$;

create or replace function public.admin_adjust_balance(p_user uuid, p_amount bigint, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_admin text; v_note text := trim(coalesce(p_note, ''));
begin
  if not is_owner() then raise exception 'Only the owner can adjust balances.'; end if;
  if p_amount is null or p_amount = 0 then raise exception 'Invalid amount.'; end if;
  if length(v_note) < 3 then raise exception 'Write a reason (it is shown in the player''s history).'; end if;
  select username into v_admin from profiles where id = auth.uid();
  perform _tx(p_user, p_amount, 'admin', null, v_note || ' (by ' || v_admin || ')');
  perform _admin_log('balance_adjusted', p_user, case when p_amount > 0 then '+' else '' end || to_char(p_amount / 100.0, 'FM999999990.00') || ' · ' || v_note);
end $$;

create or replace function public.admin_set_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v_target text;
begin
  if not is_owner() then raise exception 'Only the owner can change roles.'; end if;
  if p_role not in ('user','admin') then raise exception 'Invalid role.'; end if;
  select role into v_target from profiles where id = p_user;
  if v_target is null then raise exception 'User not found.'; end if;
  if p_user = auth.uid() or v_target = 'owner' then raise exception 'You can''t change an owner''s role.'; end if;
  update profiles set role = p_role where id = p_user;
  perform _notify(p_user, case when p_role = 'admin' then 'You are now a staff member (admin).' else 'Your staff role was removed.' end, '/');
  perform _admin_log('role_changed', p_user, v_target || ' → ' || p_role);
end $$;

-- ---------- overview + user sheet + log ----------
-- money figures only for the owner (null for admins)
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_owner boolean := is_owner(); r jsonb;
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  select jsonb_build_object(
    'users', (select count(*) from profiles),
    'users_24h', (select count(*) from profiles where created_at > now() - interval '24 hours'),
    'open', (select count(*) from matches where status = 'open'),
    'live', (select count(*) from matches where status = 'in_progress'),
    'disputed', (select count(*) from matches where status = 'disputed'),
    'matches_24h', (select count(*) from matches where created_at > now() - interval '24 hours'),
    'tokens', case when v_owner then (select coalesce(sum(balance), 0) from wallets) end,
    'deposits_24h', case when v_owner then (select coalesce(sum(credited), 0) from crypto_orders where paid_at > now() - interval '24 hours') end,
    'deposits_7d', case when v_owner then (select coalesce(sum(credited), 0) from crypto_orders where paid_at > now() - interval '7 days') end,
    'withdrawals_pending', case when v_owner then (select count(*) from withdrawals where status = 'pending') end,
    'withdrawals_pending_amount', case when v_owner then (select coalesce(sum(amount), 0) from withdrawals where status = 'pending') end,
    'payments_review', case when v_owner then (select count(*) from crypto_orders where status = 'review') end,
    'payments_underpaid', case when v_owner then (select count(*) from crypto_orders where status = 'underpaid') end
  ) into r;
  return r;
end $$;

create or replace function public.admin_user_detail(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_owner boolean := is_owner();
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object(
    'transactions', coalesce((select jsonb_agg(t order by t.created_at desc) from (
      select id, amount, type, note, match_id, created_at from transactions where user_id = p_user order by created_at desc limit 25) t), '[]'::jsonb),
    'matches', (select count(*) from match_players where user_id = p_user),
    'withdrawals', case when v_owner then coalesce((select jsonb_agg(w order by w.created_at desc) from (
      select id, amount, address, status, txid, note, created_at, processed_at from withdrawals where user_id = p_user order by created_at desc limit 10) w), '[]'::jsonb) end,
    'orders', case when v_owner then coalesce((select jsonb_agg(o order by o.created_at desc) from (
      select id, tokens, quote_usdc, received_usdc, credited, status, created_at from crypto_orders where user_id = p_user order by created_at desc limit 10) o), '[]'::jsonb) end
  );
end $$;

create or replace function public.admin_log_list()
returns table (id bigint, actor text, action text, target text, detail text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  return query select l.id, a.username, l.action, t.username, l.detail, l.created_at
    from admin_log l left join profiles a on a.id = l.actor left join profiles t on t.id = l.target_user
    order by l.created_at desc limit 200;
end $$;

revoke all on function public.request_withdraw(bigint, text), public.admin_withdrawals(text), public.admin_withdrawal_paid(uuid, text),
  public.admin_withdrawal_reject(uuid, text), public.admin_crypto_orders(text), public.admin_crypto_review(uuid, text),
  public.admin_overview(), public.admin_user_detail(uuid), public.admin_log_list() from public, anon;
grant execute on function public.request_withdraw(bigint, text), public.admin_withdrawals(text), public.admin_withdrawal_paid(uuid, text),
  public.admin_withdrawal_reject(uuid, text), public.admin_crypto_orders(text), public.admin_crypto_review(uuid, text),
  public.admin_overview(), public.admin_user_detail(uuid), public.admin_log_list() to authenticated;
