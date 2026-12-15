-- VIP: two monthly plans bought with tokens in the Shop. Safe to run again. Run after perks.sql, tips.sql and referrals.sql.
-- Latest version: supabase/migrations/050_vip.sql.
--
--   VIP   3 tokens / 30 days: purple VIP tag, 5 Snipes, 5% fee on tips you send, priority support.
--   VIP+  8 tokens / 30 days: gold shining name + gold VIP+ tag, 10 Snipes, 5 Streak Shields, 1% fee on tips you send, priority support.
--
--   * every purchase adds 30 days; the monthly Snipes / Shields arrive when the plan starts and then every 30 days
--     while it is active (buying several months doesn't give them all at once) — vip_monthly(), hourly;
--   * nothing renews by itself: buy again to extend (a reminder arrives 1 day before the end);
--   * upgrading VIP -> VIP+ keeps the value of the VIP days you had left (converted at the price ratio 3:8)
--     and tops up the current month to VIP+ perks (+5 Snipes, +5 Shields);
--   * VIP+ can't be "downgraded" to VIP while it is active (VIP+ already includes VIP);
--   * at most 180 days ahead;
--   * gifts: you pay, another player gets 30 days of the plan (gift_vip);
--   * referrals: 10 qualified friends = 30 days of VIP (see _referral_grant below).

create table if not exists public.vip_subs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  tier text not null check (tier in ('vip','vip_plus')),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  reminded boolean not null default false
);
alter table public.vip_subs add column if not exists next_grant_at timestamptz;  -- next monthly perks
alter table public.vip_subs add column if not exists granted_tier text;          -- plan of the perks given for the current month
update public.vip_subs set next_grant_at = started_at + interval '30 days', granted_tier = tier where next_grant_at is null;
create index if not exists vip_subs_expires on public.vip_subs (expires_at);
alter table public.vip_subs enable row level security;
revoke all on public.vip_subs from anon, authenticated;
grant select (user_id, tier, expires_at, next_grant_at) on public.vip_subs to anon, authenticated;  -- tags are public, like on the site
grant all on public.vip_subs to service_role;
drop policy if exists "vip is public" on public.vip_subs;
create policy "vip is public" on public.vip_subs for select to anon, authenticated using (true);

-- active plan of a player, or null
create or replace function public._vip_tier(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select tier from vip_subs where user_id = p_user and expires_at > now();
$$;

create or replace function public._vip_price(p_tier text) returns bigint
language sql immutable as $$ select case p_tier when 'vip' then 300 when 'vip_plus' then 800 end::bigint $$;

-- one month of perks
create or replace function public._vip_perks(p_user uuid, p_tier text) returns void
language sql security definer set search_path = public as $$
  insert into user_perks (user_id, snipes, shields)
    values (p_user, case p_tier when 'vip_plus' then 10 else 5 end, case p_tier when 'vip_plus' then 5 else 0 end)
    on conflict (user_id) do update set snipes = user_perks.snipes + excluded.snipes, shields = user_perks.shields + excluded.shields;
$$;

-- adds p_days of a plan (purchase, gift or reward). A plan that starts now gives its first month of perks.
create or replace function public._vip_add(p_user uuid, p_tier text, p_days int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare s vip_subs; v_left interval; v_until timestamptz;
begin
  if p_tier not in ('vip','vip_plus') then raise exception 'Unknown VIP plan.'; end if;
  select * into s from vip_subs where user_id = p_user for update;
  if s.user_id is null or s.expires_at <= now() then
    v_until := now() + make_interval(days => p_days);
    insert into vip_subs (user_id, tier, started_at, expires_at, reminded, next_grant_at, granted_tier)
      values (p_user, p_tier, now(), v_until, false, now() + interval '30 days', p_tier)
      on conflict (user_id) do update set tier = excluded.tier, started_at = now(), expires_at = excluded.expires_at, reminded = false,
        next_grant_at = excluded.next_grant_at, granted_tier = excluded.granted_tier;
    perform _vip_perks(p_user, p_tier);
  else
    v_left := s.expires_at - now();
    if s.tier = p_tier then
      v_until := s.expires_at + make_interval(days => p_days);
      update vip_subs set expires_at = v_until, reminded = false where user_id = p_user;
    elsif p_tier = 'vip_plus' then  -- upgrade: the VIP days left are worth 3/8 of VIP+ days
      v_until := now() + make_interval(days => p_days) + v_left * (300.0 / 800.0);
      if coalesce(s.granted_tier, 'vip') = 'vip' then
        insert into user_perks (user_id, snipes, shields) values (p_user, 5, 5)   -- this month: VIP perks -> VIP+ perks
          on conflict (user_id) do update set snipes = user_perks.snipes + 5, shields = user_perks.shields + 5;
      end if;
      update vip_subs set tier = 'vip_plus', expires_at = v_until, reminded = false, granted_tier = 'vip_plus' where user_id = p_user;
    else                           -- VIP given while VIP+ is active: added as VIP+ time of the same value
      v_until := s.expires_at + make_interval(days => p_days) * (300.0 / 800.0);
      update vip_subs set expires_at = v_until, reminded = false where user_id = p_user;
    end if;
  end if;
  return v_until;
end $$;

-- the Shop: buy 30 days of VIP or VIP+
create or replace function public.buy_vip(p_tier text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_cur text; v_price bigint := _vip_price(p_tier); v_until timestamptz; v_name text;
begin
  if v_price is null then raise exception 'Unknown VIP plan.'; end if;
  perform pg_advisory_xact_lock(hashtext('vip:' || me::text));
  v_cur := _vip_tier(me);
  if v_cur = 'vip_plus' and p_tier = 'vip' then raise exception 'You already have VIP+, which includes everything in VIP.'; end if;
  if (select expires_at from vip_subs where user_id = me) > now() + interval '150 days' then
    raise exception 'You can buy at most 180 days ahead.';
  end if;
  if coalesce((select balance from wallets where user_id = me), 0) < v_price then raise exception 'You don''t have enough tokens for this plan.'; end if;
  v_name := case p_tier when 'vip_plus' then 'VIP+' else 'VIP' end;
  perform _tx(me, -v_price, 'shop', null, 'VIP: ' || v_name || case when v_cur = 'vip' and p_tier = 'vip_plus' then ' upgrade' when v_cur = p_tier then ' extended' else '' end || ' (30 days)');
  v_until := _vip_add(me, p_tier, 30);
  perform _notify(me, '👑 ' || v_name || ' is active until ' || to_char(v_until at time zone 'UTC', 'DD Mon YYYY')
    || case when v_cur is null then '. Your first monthly perks were added.' else '.' end, '/shop?vip=1');
  return jsonb_build_object('tier', p_tier, 'expires_at', v_until);
end $$;

-- gift 30 days of a plan to another player (you pay, they get the plan and its perks)
create or replace function public.gift_vip(p_tier text, p_to uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_price bigint := _vip_price(p_tier); v_until timestamptz; v_name text; v_to text; v_me text;
begin
  if v_price is null then raise exception 'Unknown VIP plan.'; end if;
  if p_to = me then raise exception 'To get VIP for yourself, use the buy button.'; end if;
  select username into v_to from profiles where id = p_to;
  if v_to is null then raise exception 'Player not found.'; end if;
  perform pg_advisory_xact_lock(hashtext('vip:' || p_to::text));
  if (select expires_at from vip_subs where user_id = p_to) > now() + interval '150 days' then
    raise exception '% already has VIP for months ahead.', v_to;
  end if;
  if coalesce((select balance from wallets where user_id = me), 0) < v_price then raise exception 'You don''t have enough tokens for this plan.'; end if;
  v_name := case p_tier when 'vip_plus' then 'VIP+' else 'VIP' end;
  select username into v_me from profiles where id = me;
  perform _tx(me, -v_price, 'shop', null, 'VIP: Gift ' || v_name || ' to ' || v_to || ' (30 days)');
  v_until := _vip_add(p_to, p_tier, 30);
  perform _notify(p_to, '👑 ' || v_me || ' gifted you ' || v_name || '! Active until ' || to_char(v_until at time zone 'UTC', 'DD Mon YYYY') || '.', '/shop?vip=1');
  return jsonb_build_object('tier', p_tier, 'expires_at', v_until);
end $$;

-- hourly: monthly perks for plans that reached a new 30-day period
create or replace function public.vip_monthly() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v int := 0;
begin
  for r in select user_id, tier from vip_subs where expires_at > now() and next_grant_at <= now() for update skip locked loop
    perform _vip_perks(r.user_id, r.tier);
    update vip_subs set next_grant_at = next_grant_at + interval '30 days', granted_tier = r.tier where user_id = r.user_id;
    perform _notify(r.user_id, '👑 Your monthly ' || case r.tier when 'vip_plus' then 'VIP+ perks: +10 Snipes, +5 Streak Shields.' else 'VIP perks: +5 Snipes.' end, '/shop?tab=upgrades');
    v := v + 1;
  end loop;
  return v;
end $$;

create or replace function public.vip_tick() returns void
language plpgsql security definer set search_path = public as $$
begin perform vip_monthly(); perform vip_remind(); end $$;

-- hourly: a reminder the day before a plan ends
create or replace function public.vip_remind() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v int := 0;
begin
  for r in update vip_subs set reminded = true
           where not reminded and expires_at > now() and expires_at < now() + interval '1 day'
           returning user_id, tier loop
    perform _notify(r.user_id, '👑 Your ' || case r.tier when 'vip_plus' then 'VIP+' else 'VIP' end || ' ends in less than a day. Renew it in the Shop to keep your perks.', '/shop?vip=1');
    v := v + 1;
  end loop;
  return v;
end $$;

revoke all on function public._vip_tier(uuid), public._vip_price(text), public._vip_perks(uuid, text), public._vip_add(uuid, text, int), public.vip_monthly(), public.vip_remind(), public.vip_tick() from public, anon, authenticated;
revoke all on function public.buy_vip(text), public.gift_vip(text, uuid) from public, anon;
grant execute on function public.buy_vip(text), public.gift_vip(text, uuid) to authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname in ('vip-remind', 'vip-hourly');
select cron.schedule('vip-hourly', '17 * * * *', 'select public.vip_tick()');

-- ---------- tips: fee depends on the plan (same as tips.sql) ----------
create or replace function public.send_tip(p_to uuid, p_amount bigint, p_message text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_me text; v_to text; v_msg text; v_amt text; v_fee bigint; v_net bigint; v_pct int := 10;
begin
  if p_amount is null or p_amount < 10 then raise exception 'The smallest tip is 0.10 tokens.'; end if;
  if p_amount > 50000 then raise exception 'The biggest tip is 500 tokens.'; end if;
  if p_to = me then raise exception 'You can''t tip yourself.'; end if;
  select username into v_to from profiles where id = p_to;
  if v_to is null then raise exception 'Player not found.'; end if;
  perform pg_advisory_xact_lock(hashtext('tip:' || me::text));
  if (select count(*) from transactions where user_id = me and type = 'tip' and amount < 0 and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You sent 20 tips in the last hour. Try again later.';
  end if;
  if coalesce((select balance from wallets where user_id = me), 0) < p_amount then raise exception 'You don''t have enough tokens for this tip.'; end if;
  v_msg := nullif(left(btrim(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g')), 80), '');
  if v_msg is not null then
    begin v_msg := _mod_censor(v_msg); exception when undefined_function then null; end;
  end if;
  select username into v_me from profiles where id = me;
  begin v_pct := case _vip_tier(me) when 'vip_plus' then 1 when 'vip' then 5 else 10 end;
  exception when undefined_function then v_pct := 10; end;  -- vip.sql not installed yet
  v_fee := round(p_amount * v_pct / 100.0);
  v_net := p_amount - v_fee;
  v_amt := to_char(v_net / 100.0, 'FM999999990.00');
  perform _tx(me, -p_amount, 'tip', null, 'Tip to ' || v_to || ' (' || v_pct || '% fee ' || to_char(v_fee / 100.0, 'FM999999990.00') || ')' || coalesce(': ' || v_msg, ''));
  perform _tx(p_to, v_net, 'tip', null, 'Tip from ' || v_me || coalesce(': ' || v_msg, ''));
  perform _notify(p_to, '💸 ' || v_me || ' tipped you ' || v_amt || ' tokens' || coalesce(': "' || v_msg || '"', '!'), '/dashboard?tab=wallet');
end $$;

-- ---------- referrals: 10 friends = 30 days of VIP (same as referrals.sql) ----------
create or replace function public._referral_grant(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  select count(*) into v_n from referrals where referrer_id = p_user and qualified_at is not null;
  if v_n >= 1 and not exists (select 1 from referral_rewards where user_id = p_user and milestone = 1) then
    insert into referral_rewards (user_id, milestone) values (p_user, 1);
    insert into user_perks (user_id, snipes) values (p_user, 5) on conflict (user_id) do update set snipes = user_perks.snipes + 5;
    perform _notify(p_user, 'Referral reward: 1 friend qualified, +5 Snipes!', '/referrals');
  end if;
  if v_n >= 3 and not exists (select 1 from referral_rewards where user_id = p_user and milestone = 3) then
    insert into referral_rewards (user_id, milestone) values (p_user, 3);
    perform _tx(p_user, 50, 'bonus', null, 'Referral reward: 3 friends');
    perform _notify(p_user, 'Referral reward: 3 friends qualified, +0.50 tokens!', '/referrals');
  end if;
  if v_n >= 5 and not exists (select 1 from referral_rewards where user_id = p_user and milestone = 5) then
    insert into referral_rewards (user_id, milestone) values (p_user, 5);
    insert into free_spins (user_id, wheel_id, n) values (p_user, 'wheel_legend', 1) on conflict (user_id, wheel_id) do update set n = free_spins.n + 1;
    perform _notify(p_user, 'Referral reward: 5 friends qualified, 1 free Legend Wheel spin!', '/shop');
  end if;
  if v_n >= 10 and not exists (select 1 from referral_rewards where user_id = p_user and milestone = 10) then
    begin
      perform _vip_add(p_user, 'vip', 30);
      insert into referral_rewards (user_id, milestone) values (p_user, 10);
      perform _notify(p_user, 'Referral reward: 10 friends qualified, 30 days of VIP!', '/shop?vip=1');
    exception when undefined_function then null;  -- vip.sql not installed yet: given once it is
    end;
  end if;
end $$;
