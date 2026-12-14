-- Admin & owner panel: overview numbers, user sheet, withdrawals queue (USDC on Solana), payment review, action log.
-- Safe to run again. Also in supabase/migrations/038_admin_panel.sql.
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
