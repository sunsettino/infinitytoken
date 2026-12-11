-- Run once in Supabase SQL Editor: Epic Games linking (required to play), Epic name synced by the "epic" Edge Function.

-- Epic Games link (set only by the "epic" Edge Function). One Epic account per ClutchVS account.
alter table public.profiles add column if not exists epic_account_id text;
alter table public.profiles add column if not exists epic_synced_at timestamptz;
create unique index if not exists profiles_epic_account on public.profiles (epic_account_id) where epic_account_id is not null;
-- Epic refresh tokens: private (RLS on, no policies) – only the Edge Function (service role) can read them.
create table if not exists public.epic_tokens (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  account_id text not null,
  refresh_token text,
  refresh_expires_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.epic_tokens enable row level security;
revoke all on public.epic_tokens from anon, authenticated;
grant all on public.epic_tokens to service_role;

create or replace function public._check_roster(p_me uuid, p_size int, p_team uuid, p_roster uuid[], p_fee bigint, p_covers uuid[])
returns text language plpgsql security definer set search_path = public as $$
declare v_name text; v_ids uuid[]; v_id uuid; r record; v_covers uuid[]; v_need bigint;
begin
  select username into v_name from profiles where id = p_me;
  v_ids := array[p_me];
  select coalesce(array_agg(distinct x), '{}') into v_covers from unnest(coalesce(p_covers, '{}')) x;
  if p_size > 1 then
    if p_team is null then raise exception 'A %v% match needs a team.', p_size, p_size; end if;
    select name into v_name from teams where id = p_team;
    if v_name is null then raise exception 'Team not found.'; end if;
    if not exists(select 1 from team_members where team_id = p_team and user_id = p_me) then raise exception 'You are not in this team.'; end if;
    select array_agg(distinct x) into v_ids from unnest(p_roster) x;
    if not (p_me = any(v_ids)) then raise exception 'You must be part of the roster.'; end if;
    if coalesce(array_length(v_ids,1),0) <> p_size then raise exception 'Select exactly % players.', p_size; end if;
    foreach v_id in array v_ids loop
      if not exists(select 1 from team_members where team_id = p_team and user_id = v_id) then
        raise exception 'Roster players must be members of the team.';
      end if;
    end loop;
  elsif cardinality(v_covers) > 0 then raise exception 'Cover is only for team matches.';
  end if;
  if p_me = any(v_covers) then raise exception 'You can''t cover yourself.'; end if;
  if exists(select 1 from unnest(v_covers) c where not (c = any(v_ids))) then raise exception 'You can only cover players in your roster.'; end if;
  for r in select p.id, p.username, p.epic_name, p.epic_account_id, w.balance from profiles p join wallets w on w.user_id = p.id where p.id = any(v_ids) loop
    if _busy(r.id) then raise exception '% is already in an active match.', r.username; end if;
    v_need := case when r.id = p_me then p_fee * (1 + cardinality(v_covers)) when r.id = any(v_covers) then 0 else p_fee end;
    if r.balance < v_need then raise exception '% doesn''t have enough balance.', r.username; end if;
    if r.epic_account_id is null then raise exception '% must link Epic Games first (Settings → Connected accounts).', r.username; end if;
  end loop;
  return v_name;
end $$;

create or replace function public.update_profile(p_epic text, p_region text) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- the Epic name is synced from Epic Games and can't be edited by hand
  update profiles set region = p_region where id = _uid();
end $$;

create or replace function public.complete_profile(p_username text, p_epic text, p_region text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_current text; v_new text := trim(coalesce(p_username, ''));
begin
  select username into v_current from profiles where id = me;
  if v_new <> '' and v_new <> v_current then
    if v_current !~ '^player_[0-9a-f]{8}$' then raise exception 'Username can only be chosen once.'; end if;
    if v_new !~ '^[A-Za-z0-9_]{3,16}$' then raise exception 'Username: 3-16 letters, numbers or _.'; end if;
    if v_new ~* '^player_' then raise exception 'Choose a different username.'; end if;
    if exists(select 1 from profiles where lower(username) = lower(v_new) and id <> me) then raise exception 'Username already taken.'; end if;
    update profiles set username = v_new where id = me;
  end if;
  update profiles set region = coalesce(nullif(p_region, ''), region) where id = me;
end $$;

revoke all on function public._check_roster(uuid, int, uuid, uuid[], bigint, uuid[]) from public, anon, authenticated;

