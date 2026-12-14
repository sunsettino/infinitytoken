-- Token purchases with PayPal (Friends & Family to the site's paypal.me), matched by the payer's email.
-- Safe to run again. Run after schema.sql and admin.sql. Latest version: supabase/migrations/046_paypal.sql.
--
-- How it works:
--   1. the user sends the exact pack price to the site's paypal.me (Friends & Family, no note);
--   2. PayPal sends an IPN notice for every payment to the "paypal" Edge Function, which checks it with PayPal
--      (VERIFIED), checks it was sent to the site's own PayPal account, and records it here (paypal_record);
--   3. the user types the PayPal email they paid from (paypal_claim): unclaimed payments from that email
--      (last 72 hours) are counted towards the pack. Payments add up: too little = "€X missing" until the rest arrives
--      (then it is counted automatically); too much = only the pack (no refunds);
--   4. every PayPal transaction (txn_id) is counted at most once, ever. A PayPal email belongs to the first
--      ClutchVS account that used it. Goods & Services payments, other currencies and refunds are held for staff.
-- Only the Edge Function (service_role) records payments and claims; users can read their own orders.

create table if not exists public.paypal_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tokens int not null check (tokens in (5, 10, 20, 50, 100)),
  price_eur numeric(12,2) not null,
  payer_email text not null,
  status text not null default 'underpaid' check (status in ('underpaid', 'paid', 'review', 'closed')),
  received_eur numeric(12,2) not null default 0,
  credited bigint not null default 0,      -- token cents credited
  review_reason text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists paypal_orders_user on public.paypal_orders (user_id, created_at desc);
create index if not exists paypal_orders_email on public.paypal_orders (payer_email, status);

create table if not exists public.paypal_payments (
  txn_id text primary key,                 -- PayPal transaction: counted once, ever
  payment_status text not null,            -- Completed | Pending | Refunded | Reversed | Canceled_Reversal | …
  txn_type text,
  amount numeric(12,2) not null,           -- mc_gross (negative for refunds/reversals)
  fee numeric(12,2),
  currency text not null,
  ff boolean,                              -- Friends & Family: the receiver paid no fee
  payer_email text,
  payer_name text,
  payer_id text,
  memo text,                               -- the note written by the payer (the rules say: none)
  parent_txn_id text,                      -- refunds/reversals: the original payment
  paid_at timestamptz not null default now(),
  raw jsonb not null,                      -- the whole IPN notice
  state text not null default 'unclaimed' check (state in ('unclaimed', 'counted', 'held', 'ignored', 'reversal')),
  rule text check (rule in ('paid', 'part', 'extra')),
  order_id uuid references public.paypal_orders(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);
create index if not exists paypal_payments_email on public.paypal_payments (lower(payer_email), state, paid_at);
create index if not exists paypal_payments_order on public.paypal_payments (order_id);

-- a PayPal email belongs to one ClutchVS account (the first that used it)
create table if not exists public.paypal_emails (
  email text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.paypal_orders enable row level security;
alter table public.paypal_payments enable row level security;
alter table public.paypal_emails enable row level security;
revoke all on public.paypal_orders, public.paypal_payments, public.paypal_emails from anon, authenticated;
grant select (id, user_id, tokens, price_eur, payer_email, status, received_eur, credited, review_reason, created_at, paid_at) on public.paypal_orders to authenticated;
grant select (txn_id, amount, currency, ff, state, rule, order_id, user_id, paid_at, claimed_at) on public.paypal_payments to authenticated;
grant all on public.paypal_orders, public.paypal_payments, public.paypal_emails to service_role;
drop policy if exists "own paypal orders" on public.paypal_orders;
create policy "own paypal orders" on public.paypal_orders for select to authenticated using (user_id = auth.uid());
drop policy if exists "own paypal payments" on public.paypal_payments;
create policy "own paypal payments" on public.paypal_payments for select to authenticated using (user_id = auth.uid());

create or replace function public._eur(v numeric) returns text language sql stable as $$ select '€' || to_char(v, 'FM999999990.00') $$;

create or replace function public._paypal_order_json(p_order uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', o.id, 'user_id', o.user_id, 'username', pr.username, 'tokens', o.tokens, 'price_eur', o.price_eur,
    'payer_email', o.payer_email, 'status', o.status, 'received_eur', o.received_eur, 'credited', o.credited,
    'missing', greatest(o.price_eur - o.received_eur, 0), 'review_reason', o.review_reason, 'created_at', o.created_at, 'paid_at', o.paid_at,
    'payments', coalesce((select jsonb_agg(jsonb_build_object('txn_id', p.txn_id, 'amount', p.amount, 'currency', p.currency, 'ff', p.ff,
      'state', p.state, 'rule', p.rule, 'paid_at', p.paid_at) order by p.paid_at) from paypal_payments p where p.order_id = o.id), '[]'::jsonb))
  from paypal_orders o join profiles pr on pr.id = o.user_id where o.id = p_order;
$$;

-- count one payment towards an order (both rows must be locked by the caller). Returns the rule or 'held'.
create or replace function public._paypal_apply(p_order uuid, p_txn text) returns text
language plpgsql security definer set search_path = public as $$
declare o paypal_orders; p paypal_payments; v_total numeric; v_rule text; v_cents bigint := 0; v_reason text;
begin
  select * into o from paypal_orders where id = p_order;
  select * into p from paypal_payments where txn_id = p_txn;
  if p.state <> 'unclaimed' then return p.state; end if;
  -- rules that need a human: another currency, or Goods & Services (fee taken, can be disputed)
  v_reason := case when p.currency <> 'EUR' then 'Paid in ' || p.currency || ', not EUR'
                   when p.ff is not true then 'Sent as Goods & Services, not Friends & Family' end;
  if v_reason is not null then
    update paypal_payments set state = 'held', order_id = o.id, user_id = o.user_id, claimed_at = now() where txn_id = p.txn_id;
    if o.status <> 'paid' then
      update paypal_orders set status = 'review', review_reason = v_reason where id = o.id;
      perform _notify(o.user_id, 'PayPal payment on hold: ' || v_reason || '. Staff will check it.', '/shop?tab=tokens');
    end if;
    return 'held';
  end if;

  v_total := o.received_eur + p.amount;
  if o.status = 'paid' or o.credited > 0 then v_rule := 'extra';
  elsif v_total >= o.price_eur then v_rule := 'paid'; v_cents := o.tokens * 100;
  else v_rule := 'part';
  end if;
  update paypal_payments set state = 'counted', rule = v_rule, order_id = o.id, user_id = o.user_id, claimed_at = now() where txn_id = p.txn_id;
  update paypal_orders set received_eur = v_total, credited = credited + v_cents,
    status = case v_rule when 'paid' then 'paid' else status end,
    paid_at = case when v_rule = 'paid' then now() else paid_at end
  where id = o.id;

  if v_rule = 'paid' then
    perform _tx(o.user_id, v_cents, 'deposit', null, 'PayPal payment: ' || _eur(v_total) || ' (' || o.tokens || ' token pack)');
    perform _notify(o.user_id, 'PayPal payment received: +' || o.tokens || ' tokens credited.', '/dashboard?tab=wallet');
  elsif v_rule = 'part' then
    perform _notify(o.user_id, 'PayPal payment incomplete: ' || _eur(o.price_eur - v_total) || ' missing. We received ' || _eur(v_total)
      || ' of ' || _eur(o.price_eur) || ': send the rest from the same PayPal to get your ' || o.tokens || ' tokens.', '/shop?tab=tokens&paypal=' || o.tokens);
  else
    perform _notify(o.user_id, 'Extra PayPal payment of ' || _eur(p.amount) || ' received for an order that was already paid: nothing more is credited.', '/shop?tab=tokens');
  end if;
  return v_rule;
end $$;

-- a verified IPN notice (called by the Edge Function). Returns what happened, for the Discord message.
create or replace function public.paypal_record(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_txn text := nullif(trim(p->>'txn_id'), ''); v_status text := coalesce(p->>'payment_status', '');
  v_email text := lower(nullif(trim(p->>'payer_email'), '')); v_amount numeric := (p->>'amount')::numeric;
  old paypal_payments; o paypal_orders; v_owner uuid; v_rule text; v_parent paypal_payments; v_new boolean := false;
begin
  if v_txn is null or v_amount is null then raise exception 'Bad payment data.'; end if;
  select * into old from paypal_payments where txn_id = v_txn for update;
  if found then
    if old.payment_status = v_status then return jsonb_build_object('result', 'duplicate'); end if;
    update paypal_payments set payment_status = v_status, raw = p->'raw' where txn_id = v_txn;
  else
    v_new := true;
    insert into paypal_payments (txn_id, payment_status, txn_type, amount, fee, currency, ff, payer_email, payer_name, payer_id, memo, parent_txn_id, paid_at, raw, state)
    values (v_txn, v_status, p->>'txn_type', v_amount, (p->>'fee')::numeric, upper(coalesce(p->>'currency', '')), (p->>'ff')::boolean, v_email,
      p->>'payer_name', p->>'payer_id', nullif(trim(p->>'memo'), ''), nullif(p->>'parent_txn_id', ''), coalesce((p->>'paid_at')::timestamptz, now()), p->'raw',
      case when v_amount < 0 or v_status in ('Refunded', 'Reversed', 'Canceled_Reversal') then 'reversal' else 'unclaimed' end);
  end if;

  -- refunds, reversals (chargebacks/disputes): flag the original order for staff
  if v_amount < 0 or v_status in ('Refunded', 'Reversed', 'Canceled_Reversal') then
    update paypal_payments set state = 'reversal' where txn_id = v_txn;
    select * into v_parent from paypal_payments where txn_id = coalesce(p->>'parent_txn_id', v_txn);
    if v_parent.order_id is not null then
      update paypal_orders set status = 'review', review_reason = 'PayPal ' || lower(v_status) || ' of ' || v_parent.txn_id where id = v_parent.order_id and status <> 'closed';
      update paypal_payments set user_id = v_parent.user_id, order_id = v_parent.order_id where txn_id = v_txn;
    end if;
    return jsonb_build_object('result', 'reversal', 'order', case when v_parent.order_id is null then null else _paypal_order_json(v_parent.order_id) end);
  end if;

  if v_status <> 'Completed' then return jsonb_build_object('result', 'pending'); end if;
  -- an email already linked to an account with an unfinished order: count it now (the rest of a partial payment)
  if v_email is not null then
    select user_id into v_owner from paypal_emails where email = v_email;
    if v_owner is not null then
      select * into o from paypal_orders where user_id = v_owner and payer_email = v_email and status = 'underpaid'
        order by created_at desc limit 1 for update;
      if found then
        perform 1 from paypal_payments where txn_id = v_txn for update;
        v_rule := _paypal_apply(o.id, v_txn);
        return jsonb_build_object('result', v_rule, 'order', _paypal_order_json(o.id));
      end if;
    end if;
  end if;
  return jsonb_build_object('result', 'unclaimed', 'linked_user', (select username from profiles where id = v_owner));
end $$;

-- the user tells us which PayPal email they paid from (called by the Edge Function with the user's id)
create or replace function public.paypal_claim(p_user uuid, p_tokens int, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(coalesce(p_email, ''))); v_owner uuid; o paypal_orders; r record; v_applied jsonb := '[]'::jsonb; v_rule text;
begin
  if p_tokens not in (5, 10, 20, 50, 100) then raise exception 'Choose a token pack.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then raise exception 'Enter the email of your PayPal account.'; end if;
  select user_id into v_owner from paypal_emails where email = v_email;
  if v_owner is not null and v_owner <> p_user then
    raise exception 'This PayPal email is linked to another ClutchVS account. If it is yours, contact support.';
  end if;
  -- one PayPal order at a time: an incomplete or held one must be finished first
  select * into o from paypal_orders where user_id = p_user and status in ('underpaid', 'review') order by created_at desc limit 1 for update;
  if found and (o.tokens <> p_tokens or o.payer_email <> v_email) then
    if o.status = 'review' then raise exception 'Your previous PayPal payment is being checked by staff. Wait for it before starting a new one.'; end if;
    raise exception 'You have an incomplete PayPal payment for the % token pack (% missing, from %). Send the rest first.', o.tokens, _eur(o.price_eur - o.received_eur), o.payer_email;
  end if;

  -- payments from this email that nobody has claimed yet (last 72 hours), oldest first
  perform 1 from paypal_payments where lower(payer_email) = v_email and state = 'unclaimed' and payment_status = 'Completed'
    and paid_at > now() - interval '72 hours' for update;
  if not found and o.id is null then
    return jsonb_build_object('status', 'waiting');   -- nothing yet: PayPal's notice may still be on its way
  end if;
  if o.id is null then
    insert into paypal_orders (user_id, tokens, price_eur, payer_email) values (p_user, p_tokens, p_tokens, v_email) returning * into o;
  end if;
  insert into paypal_emails (email, user_id) values (v_email, p_user) on conflict (email) do nothing;
  if (select user_id from paypal_emails where email = v_email) <> p_user then raise exception 'This PayPal email is linked to another ClutchVS account.'; end if;

  for r in select txn_id, amount from paypal_payments where lower(payer_email) = v_email and state = 'unclaimed' and payment_status = 'Completed'
      and paid_at > now() - interval '72 hours' order by paid_at, created_at loop
    v_rule := _paypal_apply(o.id, r.txn_id);
    v_applied := v_applied || jsonb_build_object('txn_id', r.txn_id, 'amount', r.amount, 'rule', v_rule);
    exit when v_rule in ('paid', 'held'); -- pack done (or on hold): later payments stay for the next purchase
  end loop;
  return _paypal_order_json(o.id) || jsonb_build_object('applied', v_applied);
end $$;

revoke all on function public._paypal_apply(uuid, text), public._paypal_order_json(uuid), public.paypal_record(jsonb), public.paypal_claim(uuid, int, text) from public, anon, authenticated;
grant execute on function public._paypal_order_json(uuid), public.paypal_record(jsonb), public.paypal_claim(uuid, int, text) to service_role;

-- ---------- owner: PayPal orders and reviews ----------
create or replace function public.admin_paypal_orders(p_status text)
returns table (id uuid, user_id uuid, username text, tokens int, price_eur numeric, payer_email text, received_eur numeric, credited bigint,
  status text, review_reason text, created_at timestamptz, paid_at timestamptz, payments int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  return query select o.id, o.user_id, p.username, o.tokens, o.price_eur, o.payer_email, o.received_eur, o.credited, o.status, o.review_reason,
      o.created_at, o.paid_at, (select count(*)::int from paypal_payments x where x.order_id = o.id)
    from paypal_orders o join profiles p on p.id = o.user_id
    where coalesce(p_status, '') = '' or o.status = p_status
    order by o.created_at desc limit 200;
end $$;

create or replace function public.admin_paypal_review(p_order uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare o paypal_orders;
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  select * into o from paypal_orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if o.status not in ('review', 'underpaid') then raise exception 'This order is already closed or paid.'; end if;
  if p_action = 'credit' then
    if o.credited > 0 then raise exception 'This order was already credited.'; end if;
    perform _tx(o.user_id, o.tokens * 100, 'deposit', null, 'PayPal payment approved by staff (' || o.tokens || ' token pack)');
    update paypal_orders set status = 'paid', credited = o.tokens * 100, paid_at = now() where id = o.id;
    update paypal_payments set state = 'counted' where order_id = o.id and state = 'held';
    perform _notify(o.user_id, 'PayPal payment approved: +' || o.tokens || ' tokens credited.', '/dashboard?tab=wallet');
    perform _admin_log('payment_credited', o.user_id, 'PayPal · ' || o.tokens || ' tokens · received ' || _eur(o.received_eur) || ' of ' || _eur(o.price_eur));
  elsif p_action = 'close' then
    update paypal_orders set status = 'closed' where id = o.id;
    perform _admin_log('payment_closed', o.user_id, 'PayPal · ' || o.tokens || ' token order closed · received ' || _eur(o.received_eur));
  else
    raise exception 'Unknown action.';
  end if;
end $$;

revoke all on function public.admin_paypal_orders(text), public.admin_paypal_review(uuid, text) from public, anon;
grant execute on function public.admin_paypal_orders(text), public.admin_paypal_review(uuid, text) to authenticated;
