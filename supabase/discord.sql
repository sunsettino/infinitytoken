-- Discord bot: players who log in with Discord are added to the ClutchVS server, get the Verified role,
-- the VIP / VIP+ role while their plan is active, and their Epic name as server nickname once Epic is linked.
-- Safe to run again. Latest version: supabase/migrations/053_discord_bot.sql. Run after 050_vip.sql.
--
-- How it works
--   * Login with Discord asks for the "guilds.join" permission. Right after it the site calls the "discord" Edge Function
--     (action 'join'), which adds the player to the server (discord_joined / discord_applied).
--   * Linking / unlinking Epic and buying / gifting VIP put the player in discord_sync_queue (triggers below);
--     VIP expiring is found by discord_cron(). Every minute pg_cron runs discord_cron(), which calls the function
--     (action 'sync') when the queue has work. The function fixes nickname and roles for each queued player.
--   * The bot only touches its own three roles and only clears a nickname it set itself.

-- ---------- tables (server only: players read their own status through discord_status()) ----------
create table if not exists public.discord_members (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  discord_id text not null,
  in_guild boolean not null default true,      -- false: left the server (or was never added)
  bot_nick text,                               -- nickname the bot set last (null = none)
  vip_tier text not null default '',           -- VIP role the bot applied last: '', 'vip' or 'vip_plus'
  joined_at timestamptz not null default now(),
  synced_at timestamptz,
  last_error text
);
create unique index if not exists discord_members_discord_id on public.discord_members (discord_id);
alter table public.discord_members enable row level security;
revoke all on public.discord_members from anon, authenticated;
grant all on public.discord_members to service_role;

create table if not exists public.discord_sync_queue (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  queued_at timestamptz not null default now(),   -- not before this time (retries wait a bit)
  tries int not null default 0
);
alter table public.discord_sync_queue enable row level security;
revoke all on public.discord_sync_queue from anon, authenticated;
grant all on public.discord_sync_queue to service_role;

-- ---------- helpers ----------
-- what the player should have on the server: Epic name as nickname (null = leave it) and the VIP role
create or replace function public._discord_want(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'nick', case when p.epic_account_id is not null and p.epic_name <> '' then left(p.epic_name, 32) end,
    'tier', coalesce(_vip_tier(p.id), ''))
  from profiles p where p.id = p_user
$$;

create or replace function public._discord_queue(p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into discord_sync_queue (user_id)
  select p_user where exists (select 1 from discord_members where user_id = p_user and in_guild)
  on conflict (user_id) do update set queued_at = least(discord_sync_queue.queued_at, now()), tries = 0
$$;

-- ---------- called by the Edge Function (service role) ----------
-- 'join': the player authorised the bot; remember their Discord id and return what to apply
create or replace function public.discord_joined(p_user uuid, p_discord_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m discord_members;
begin
  if p_discord_id !~ '^[0-9]{5,25}$' then raise exception 'Bad Discord id.'; end if;
  delete from discord_members where discord_id = p_discord_id and user_id <> p_user;  -- Discord moved to another account
  insert into discord_members (user_id, discord_id, in_guild, joined_at) values (p_user, p_discord_id, true, now())
  on conflict (user_id) do update set discord_id = excluded.discord_id, in_guild = true,
    joined_at = case when discord_members.in_guild then discord_members.joined_at else now() end
  returning * into m;
  delete from discord_sync_queue where user_id = p_user;
  return _discord_want(p_user) || jsonb_build_object('bot_nick', m.bot_nick, 'vip_tier', m.vip_tier);
end $$;

-- 'sync': take up to p_limit queued players (removed from the queue; discord_applied puts failures back)
create or replace function public.discord_claim(p_limit int default 25) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_out jsonb := '[]'::jsonb;
begin
  delete from discord_sync_queue q
  where not exists (select 1 from discord_members m where m.user_id = q.user_id and m.in_guild);
  for r in
    select q.user_id, q.tries, m.discord_id, m.bot_nick, m.vip_tier
    from discord_sync_queue q join discord_members m on m.user_id = q.user_id
    where q.queued_at <= now()
    order by q.queued_at
    limit greatest(1, least(coalesce(p_limit, 25), 50))
    for update of q skip locked
  loop
    delete from discord_sync_queue where user_id = r.user_id;
    v_out := v_out || jsonb_build_array(
      jsonb_build_object('user_id', r.user_id, 'discord_id', r.discord_id, 'bot_nick', r.bot_nick,
                         'vip_tier', r.vip_tier, 'tries', r.tries) || _discord_want(r.user_id));
  end loop;
  return v_out;
end $$;

-- result of a join / sync for one player; p_retry puts them back in the queue (at most 5 tries, waiting longer each time)
create or replace function public.discord_applied(p_user uuid, p_in_guild boolean, p_bot_nick text, p_vip_tier text,
  p_error text default null, p_retry boolean default false, p_tries int default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  update discord_members set in_guild = p_in_guild, bot_nick = p_bot_nick, vip_tier = coalesce(p_vip_tier, ''),
    synced_at = now(), last_error = left(p_error, 300)
  where user_id = p_user;
  if p_retry and p_in_guild and coalesce(p_tries, 0) < 5 then
    insert into discord_sync_queue (user_id, queued_at, tries)
    values (p_user, now() + make_interval(mins => power(2, coalesce(p_tries, 0))::int), coalesce(p_tries, 0) + 1)
    on conflict (user_id) do nothing;
  end if;
end $$;

-- ---------- for the logged-in player (Dashboard) ----------
create or replace function public.discord_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('in_guild', m.in_guild, 'joined_at', m.joined_at)
  from discord_members m where m.user_id = auth.uid()
$$;

-- ---------- triggers: changes that move the nickname or a role ----------
create or replace function public._discord_profile_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.epic_account_id is distinct from old.epic_account_id or new.epic_name is distinct from old.epic_name then
    perform _discord_queue(new.id);
  end if;
  return null;
end $$;
drop trigger if exists discord_profile on public.profiles;
create trigger discord_profile after update of epic_account_id, epic_name on public.profiles
  for each row execute function public._discord_profile_trg();

create or replace function public._discord_vip_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform _discord_queue(case when tg_op = 'DELETE' then old.user_id else new.user_id end);
  return null;
end $$;
drop trigger if exists discord_vip on public.vip_subs;
create trigger discord_vip after insert or delete or update of tier, expires_at on public.vip_subs
  for each row execute function public._discord_vip_trg();

-- ---------- every minute: queue expired VIP roles, then call the function if there is work ----------
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.discord_cron() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  -- a plan expiring changes no row, so compare the role the bot gave with the plan the player has now
  -- (players whose last sync failed are checked again after an hour, not every minute)
  insert into discord_sync_queue (user_id)
  select m.user_id from discord_members m
  where m.in_guild and m.vip_tier <> coalesce(_vip_tier(m.user_id), '')
    and (m.last_error is null or m.synced_at is null or m.synced_at < now() - interval '1 hour')
  on conflict (user_id) do nothing;
  if exists (select 1 from discord_sync_queue where queued_at <= now()) then
    perform net.http_post(
      url := 'https://qygguouphtbpfleyivjt.supabase.co/functions/v1/discord',
      body := '{"action":"sync"}'::jsonb,
      headers := '{"Content-Type":"application/json"}'::jsonb);
  end if;
end $$;

revoke all on function public._discord_want(uuid), public._discord_queue(uuid), public.discord_joined(uuid, text),
  public.discord_claim(int), public.discord_applied(uuid, boolean, text, text, text, boolean, int),
  public._discord_profile_trg(), public._discord_vip_trg(), public.discord_cron() from public, anon, authenticated;
grant execute on function public.discord_joined(uuid, text), public.discord_claim(int),
  public.discord_applied(uuid, boolean, text, text, text, boolean, int) to service_role;
revoke all on function public.discord_status() from public, anon;
grant execute on function public.discord_status() to authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'discord-sync';
select cron.schedule('discord-sync', '* * * * *', $cron$ select public.discord_cron() $cron$);
