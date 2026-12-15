-- Referrals: invite links, qualified friends and milestone rewards. Safe to run again.
-- Run after schema.sql, shop.sql and perks.sql. Latest version: supabase/migrations/047_referrals.sql.
--
--   * every player can generate one personal link (clutchvs.com/r/CODE); it never changes;
--   * a new account opened from that link (within 72 hours of signing up) becomes that player's friend;
--   * a friend is QUALIFIED once they have linked both Discord and Epic Games (each can be linked to one account only);
--   * rewards per qualified friends, given once and automatically:
--       1 → 5 Snipes · 3 → 0.50 tokens · 5 → 1 free Legend Wheel spin · 10 → 30 days of VIP (vip.sql).
-- Checked when Epic is linked, when the player opens Referrals, and every 5 minutes (pg_cron).

alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check
  check (type in ('deposit','withdraw','entry','refund','payout','admin','shop','bonus'));

create table if not exists public.referral_codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);
create table if not exists public.referrals (
  referred_id uuid primary key references public.profiles(id) on delete cascade,  -- one inviter per account, ever
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  qualified_at timestamptz
);
create index if not exists referrals_referrer on public.referrals (referrer_id, qualified_at);
create table if not exists public.referral_rewards (
  user_id uuid not null references public.profiles(id) on delete cascade,
  milestone int not null,
  granted_at timestamptz not null default now(),
  primary key (user_id, milestone)
);
-- free wheel spins (Legend Wheel from referrals)
create table if not exists public.free_spins (
  user_id uuid not null references public.profiles(id) on delete cascade,
  wheel_id text not null,
  n int not null default 0 check (n >= 0),
  primary key (user_id, wheel_id)
);
alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;
alter table public.referral_rewards enable row level security;
alter table public.free_spins enable row level security;
revoke all on public.referral_codes, public.referrals, public.referral_rewards, public.free_spins from anon, authenticated;

create or replace function public._has_discord(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'discord');
exception when others then return false;
end $$;

-- rewards the referrer has reached and not received yet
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

-- a friend qualifies once Discord and Epic Games are both linked
create or replace function public._referral_check(p_friend uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare r referrals; v_name text;
begin
  select * into r from referrals where referred_id = p_friend and qualified_at is null for update;
  if not found then return false; end if;
  if not exists (select 1 from profiles where id = p_friend and epic_account_id is not null) or not _has_discord(p_friend) then return false; end if;
  update referrals set qualified_at = now() where referred_id = p_friend;
  select username into v_name from profiles where id = p_friend;
  perform _notify(r.referrer_id, v_name || ' joined with your link and linked Discord and Epic Games: qualified friend!', '/referrals');
  perform _referral_grant(r.referrer_id);
  return true;
end $$;

create or replace function public._referral_epic_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.epic_account_id is not null and old.epic_account_id is distinct from new.epic_account_id then
    begin perform _referral_check(new.id);
    exception when others then raise warning 'referral check failed: %', sqlerrm; end; -- never block the Epic link
  end if;
  return new;
end $$;
drop trigger if exists referral_epic on public.profiles;
create trigger referral_epic after update of epic_account_id on public.profiles for each row execute function public._referral_epic_trigger();

-- your link: created once, then always the same
create or replace function public.referral_generate() returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_code text;
begin
  select code into v_code from referral_codes where user_id = me;
  if v_code is not null then return v_code; end if;
  loop
    v_code := upper(substr(md5(gen_random_uuid()::text), 1, 10));
    begin
      insert into referral_codes (user_id, code) values (me, v_code);
      return v_code;
    exception when unique_violation then
      select code into v_code from referral_codes where user_id = me; -- generated twice at once
      if v_code is not null then return v_code; end if;
    end;
  end loop;
end $$;

-- a new account opened from a link: called by the site right after sign-up. Quietly does nothing when it doesn't apply.
create or replace function public.referral_attach(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_ref uuid;
begin
  select user_id into v_ref from referral_codes where code = upper(trim(coalesce(p_code, '')));
  if v_ref is null or v_ref = me then return false; end if;
  if exists (select 1 from referrals where referred_id = me) then return false; end if;
  if (select created_at from profiles where id = me) < now() - interval '72 hours' then return false; end if;  -- new accounts only
  if exists (select 1 from referrals where referred_id = v_ref and referrer_id = me) then return false; end if; -- no swaps
  insert into referrals (referred_id, referrer_id) values (me, v_ref) on conflict do nothing;
  perform _referral_check(me);
  return true;
end $$;

-- the Referrals page
create or replace function public.my_referrals() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); r record;
begin
  for r in select referred_id from referrals where referrer_id = me and qualified_at is null loop perform _referral_check(r.referred_id); end loop;
  perform _referral_grant(me);
  return jsonb_build_object(
    'code', (select code from referral_codes where user_id = me),
    'waiting', (select count(*) from referrals where referrer_id = me and qualified_at is null),
    'qualified', (select count(*) from referrals where referrer_id = me and qualified_at is not null),
    'rewards', coalesce((select jsonb_agg(milestone order by milestone) from referral_rewards where user_id = me), '[]'::jsonb),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'avatar', p.avatar, 'joined_at', x.created_at, 'qualified_at', x.qualified_at,
        'epic', p.epic_account_id is not null, 'discord', _has_discord(p.id)) order by x.created_at desc)
      from referrals x join profiles p on p.id = x.referred_id where x.referrer_id = me), '[]'::jsonb));
end $$;

create or replace function public.my_free_spins() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(wheel_id, n), '{}'::jsonb) from free_spins where user_id = auth.uid() and n > 0;
$$;

-- every 5 minutes: friends who linked Discord after Epic
create or replace function public.referral_sync_all() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v int := 0;
begin
  for r in select referred_id from referrals where qualified_at is null and created_at > now() - interval '90 days' limit 1000 loop
    if _referral_check(r.referred_id) then v := v + 1; end if;
  end loop;
  return v;
end $$;

-- spin_wheel: a free spin (if you have one for this wheel) is used instead of tokens. Same rules otherwise.
create or replace function public.spin_wheel(p_wheel text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); w wheels; v_total int; v_roll numeric; v_item text; v_name text; v_result text; v_free boolean := false;
begin
  perform _rotate_wheels(false);
  select * into w from wheels where id = p_wheel and active;
  if w.id is null then raise exception 'Wheel not available.'; end if;
  perform pg_advisory_xact_lock(hashtext('spin:' || me::text));
  select coalesce(sum(weight), 0) into v_total from wheel_slots where wheel_id = p_wheel;
  if v_total = 0 then raise exception 'This wheel is empty today.'; end if;
  v_roll := random() * v_total;
  select item_id into v_item from (
    select item_id, sum(weight) over (order by item_id) as cum from wheel_slots where wheel_id = p_wheel
  ) t where cum > v_roll order by cum limit 1;
  update free_spins set n = n - 1 where user_id = me and wheel_id = p_wheel and n > 0;
  v_free := found;
  if not v_free then perform _tx(me, -w.price, 'shop', null, 'Spin: ' || w.name); end if;
  select name into v_name from shop_items where id = v_item;
  if exists(select 1 from user_items where user_id = me and item_id = v_item) then
    if w.owned_refund > 0 then
      perform _tx(me, w.owned_refund, 'refund', null, w.name || ': already owned ' || v_name || ' (refund)');
      v_result := 'refund';
    else
      v_result := 'lost';
    end if;
  else
    insert into user_items(user_id, item_id, source) values (me, v_item, 'wheel');
    perform _notify(me, 'You won ' || v_name || ' from the ' || w.name || '!', '/shop?tab=locker');
    v_result := 'won';
  end if;
  return jsonb_build_object('item', v_item, 'result', v_result, 'refund', case when v_result = 'refund' then w.owned_refund else 0 end, 'free', v_free);
end $$;

revoke all on function public._has_discord(uuid), public._referral_grant(uuid), public._referral_check(uuid), public.referral_sync_all() from public, anon, authenticated;
revoke all on function public.referral_generate(), public.referral_attach(text), public.my_referrals(), public.my_free_spins(), public.spin_wheel(text) from public, anon;
grant execute on function public.referral_generate(), public.referral_attach(text), public.my_referrals(), public.my_free_spins(), public.spin_wheel(text) to authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'referral-sync';
select cron.schedule('referral-sync', '*/5 * * * *', 'select public.referral_sync_all()');
