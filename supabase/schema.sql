-- =====================================================================
-- ClutchVS – Supabase schema
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- Clients can only READ tables (RLS). Every write goes through the
-- SECURITY DEFINER functions below, so balances can't be tampered with.
-- Money is stored in integer cents.
-- =====================================================================


-- ---------- settings ----------
create table if not exists public.settings (
  key text primary key,
  value jsonb not null
);
insert into public.settings(key, value) values
  ('platform_fee', '0.10'),
  ('demo_deposits', 'true'),      -- set to false when real payments go live
  ('welcome_bonus', '2500')       -- cents given at signup while demo_deposits = true
on conflict (key) do nothing;

-- ---------- tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  epic_name text not null default '',
  region text not null default 'EU',
  xp int not null default 0,
  wins int not null default 0,
  losses int not null default 0,
  earnings bigint not null default 0,
  role text not null default 'user' check (role in ('user','admin','owner')),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower on public.profiles (lower(username));
-- keep the role constraint up to date when re-running on an existing database
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('user','admin','owner'));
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

create table if not exists public.wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0)
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 24),
  tag text not null check (tag ~ '^[A-Z0-9]{2,5}$'),
  game text not null default 'fortnite',
  max_size int not null check (max_size between 2 and 4),
  captain_id uuid not null references public.profiles(id),
  wins int not null default 0,
  losses int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists teams_name_lower on public.teams (lower(name));

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('captain','member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table if not exists public.team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  from_user uuid not null references public.profiles(id) on delete cascade,
  to_user uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now()
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  game text not null,
  mode text not null,
  team_size int not null check (team_size between 1 and 4),
  region text not null,
  platform text not null default 'Any',
  first_to int not null default 5,
  entry_fee bigint not null default 0 check (entry_fee between 0 and 50000),
  map_code text not null default '',
  notes text not null default '',
  status text not null default 'open' check (status in ('open','in_progress','disputed','completed','cancelled')),
  creator_id uuid not null references public.profiles(id),
  team1_id uuid references public.teams(id) on delete set null,
  team2_id uuid references public.teams(id) on delete set null,
  team1_name text not null default '',
  team2_name text not null default '',
  report1 text check (report1 in ('win','loss')),
  report2 text check (report2 in ('win','loss')),
  cancel1 boolean not null default false,
  cancel2 boolean not null default false,
  winner_side int check (winner_side in (1,2)),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  completed_at timestamptz
);
create index if not exists matches_status_idx on public.matches(status, created_at desc);

create table if not exists public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  side int not null check (side in (1,2)),
  primary key (match_id, user_id)
);
create index if not exists match_players_user_idx on public.match_players(user_id);

create table if not exists public.match_messages (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  username text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists match_messages_idx on public.match_messages(match_id, created_at);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount bigint not null,
  type text not null check (type in ('deposit','withdraw','entry','refund','payout','admin')),
  match_id uuid references public.matches(id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists transactions_user_idx on public.transactions(user_id, created_at desc);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  text text not null,
  link text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);

-- ---------- row level security (read-only for clients) ----------
alter table public.settings enable row level security;
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_messages enable row level security;
alter table public.transactions enable row level security;
alter table public.notifications enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('admin','owner'));
$$;

drop policy if exists "read settings" on public.settings;
create policy "read settings" on public.settings for select using (true);
drop policy if exists "read profiles" on public.profiles;
create policy "read profiles" on public.profiles for select using (true);
drop policy if exists "own wallet" on public.wallets;
create policy "own wallet" on public.wallets for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "read teams" on public.teams;
create policy "read teams" on public.teams for select using (true);
drop policy if exists "read team members" on public.team_members;
create policy "read team members" on public.team_members for select using (true);
drop policy if exists "own invites" on public.team_invites;
create policy "own invites" on public.team_invites for select using (to_user = auth.uid() or from_user = auth.uid());
drop policy if exists "read matches" on public.matches;
create policy "read matches" on public.matches for select using (true);
drop policy if exists "read match players" on public.match_players;
create policy "read match players" on public.match_players for select using (true);
drop policy if exists "match chat participants" on public.match_messages;
create policy "match chat participants" on public.match_messages for select using (
  public.is_admin() or exists(select 1 from public.match_players p where p.match_id = match_messages.match_id and p.user_id = auth.uid())
);
drop policy if exists "own transactions" on public.transactions;
create policy "own transactions" on public.transactions for select using (user_id = auth.uid());
drop policy if exists "own notifications" on public.notifications;
create policy "own notifications" on public.notifications for select using (user_id = auth.uid());

-- ---------- internal helpers (not callable by clients) ----------
create or replace function public._uid() returns uuid
language plpgsql stable as $$
begin
  if auth.uid() is null then raise exception 'You must be logged in.'; end if;
  return auth.uid();
end $$;

create or replace function public._setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from settings where key = k;
$$;

create or replace function public._tx(p_user uuid, p_amount bigint, p_type text, p_match uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare bal bigint; uname text;
begin
  select balance into bal from wallets where user_id = p_user for update;
  if bal is null then raise exception 'Wallet not found.'; end if;
  if bal + p_amount < 0 then
    select username into uname from profiles where id = p_user;
    raise exception '% has insufficient balance.', uname;
  end if;
  update wallets set balance = balance + p_amount where user_id = p_user;
  insert into transactions(user_id, amount, type, match_id, note) values (p_user, p_amount, p_type, p_match, p_note);
end $$;

create or replace function public._notify(p_user uuid, p_text text, p_link text) returns void
language sql security definer set search_path = public as $$
  insert into notifications(user_id, text, link) values (p_user, p_text, p_link);
$$;

create or replace function public._sysmsg(p_match uuid, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into match_messages(match_id, user_id, username, body) values (p_match, null, 'SYSTEM', p_body);
$$;

create or replace function public._busy(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from match_players p join matches m on m.id = p.match_id
    where p.user_id = p_user and m.status in ('open','in_progress')
  );
$$;

-- validates a roster and returns the side's display name

-- cover / take win + chat staff tags (added later; safe to re-run)
alter table public.match_players add column if not exists paid_by uuid references public.profiles(id) on delete set null;
alter table public.match_players add column if not exists take_win boolean not null default false;
alter table public.match_messages add column if not exists tag text check (tag in ('owner','mod'));

-- old signatures (replaced by versions with cover parameters)
drop function if exists public._check_roster(uuid, int, uuid, uuid[], bigint);
drop function if exists public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[]);
drop function if exists public.join_match(uuid, uuid, uuid[]);

-- validates a roster and returns the side's display name.
-- p_covers = teammates whose entry p_me pays (2v2+ only).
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

create or replace function public._refund_all(p_match uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; p record;
begin
  select * into m from matches where id = p_match;
  for p in select user_id, coalesce(paid_by, user_id) as payer from match_players where match_id = p_match loop
    if m.entry_fee > 0 then perform _tx(p.payer, m.entry_fee, 'refund', p_match, 'Refund: ' || p_reason); end if;
    perform _notify(p.user_id, 'Match ' || m.team1_name || coalesce(nullif(' vs ' || m.team2_name, ' vs '), '') || ' cancelled. Entry refunded.', '/match/' || p_match);
  end loop;
  update matches set status = 'cancelled', completed_at = now() where id = p_match;
  perform _sysmsg(p_match, p_reason || ' All entries refunded.');
end $$;

-- Pays the winners. For a covered player: "take win" -> the whole share goes to the payer;
-- otherwise the payer gets the covered entry back and the player keeps the profit.
create or replace function public._settle(p_match uuid, p_winner int) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; pot bigint; fee bigint; prize bigint; p record; xp_win int := 25; xp_play int := 10; v_label text; v_name text;
begin
  select * into m from matches where id = p_match;
  pot := m.entry_fee * m.team_size * 2;
  fee := round(pot * (_setting('platform_fee'))::text::numeric);
  prize := floor((pot - fee)::numeric / m.team_size);
  v_label := 'Won ' || m.team_size || 'v' || m.team_size || ' ' || m.mode;
  for p in select user_id, side, coalesce(paid_by, user_id) as payer, take_win from match_players where match_id = p_match loop
    select username into v_name from profiles where id = p.user_id;
    if p.side = p_winner then
      update profiles set wins = wins + 1, xp = xp + xp_win + xp_play where id = p.user_id;
      if p.payer = p.user_id then
        perform _tx(p.user_id, prize, 'payout', p_match, v_label);
        update profiles set earnings = earnings + prize - m.entry_fee where id = p.user_id;
        perform _notify(p.user_id, 'Victory! +' || to_char(prize / 100.0, 'FM999999990.00') || ' credited.', '/match/' || p_match);
      elsif p.take_win then
        perform _tx(p.payer, prize, 'payout', p_match, v_label || ' (covered ' || v_name || ', took win)');
        update profiles set earnings = earnings + prize - m.entry_fee where id = p.payer;
        perform _notify(p.user_id, 'Victory! Your teammate covered you and took the winnings.', '/match/' || p_match);
      else
        perform _tx(p.payer, m.entry_fee, 'refund', p_match, 'Cover returned for ' || v_name);
        perform _tx(p.user_id, prize - m.entry_fee, 'payout', p_match, v_label || ' (entry was covered)');
        update profiles set earnings = earnings + prize - m.entry_fee where id = p.user_id;
        perform _notify(p.user_id, 'Victory! +' || to_char((prize - m.entry_fee) / 100.0, 'FM999999990.00') || ' credited (your entry was covered).', '/match/' || p_match);
      end if;
    else
      update profiles set losses = losses + 1, xp = xp + xp_play where id = p.user_id;
      update profiles set earnings = earnings - m.entry_fee where id = p.payer;
      perform _notify(p.user_id, 'Match lost. Shake it off and queue again.', '/match/' || p_match);
    end if;
  end loop;
  update teams set wins = wins + 1 where id = case when p_winner = 1 then m.team1_id else m.team2_id end;
  update teams set losses = losses + 1 where id = case when p_winner = 1 then m.team2_id else m.team1_id end;
  update matches set status = 'completed', winner_side = p_winner, completed_at = now() where id = p_match;
  perform _sysmsg(p_match, 'Match completed. Winner: ' || case when p_winner = 1 then m.team1_name else m.team2_name end || '.'
    || ' Each winner share: ' || to_char(prize / 100.0, 'FM999999990.00') || '.');
end $$;

-- ---------- signup trigger ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_username text := new.raw_user_meta_data->>'username';
begin
  if v_username is null or v_username !~ '^[A-Za-z0-9_]{3,16}$' then
    v_username := 'player_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  insert into profiles(id, username, epic_name, region)
  values (new.id, v_username, coalesce(new.raw_user_meta_data->>'epic_name', ''), coalesce(new.raw_user_meta_data->>'region', 'EU'));
  insert into wallets(user_id, balance) values (new.id, 0);
  if (_setting('demo_deposits'))::text = 'true' then
    perform _tx(new.id, (_setting('welcome_bonus'))::text::bigint, 'deposit', null, 'Welcome bonus (test credits)');
  end if;
  perform _notify(new.id, 'Welcome to the arena, ' || v_username || '!', '/wallet');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- public RPCs ----------
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists(select 1 from profiles where lower(username) = lower(p_username));
$$;

create or replace function public.update_profile(p_epic text, p_region text) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- the Epic name is synced from Epic Games and can't be edited by hand
  update profiles set region = p_region where id = _uid();
end $$;

-- Official map code for a mode + team size ('' = mode not available for that size).
-- Must match MAP_CODES in src/config.ts.
create or replace function public._map_code(p_mode text, p_size int) returns text
language sql immutable as $$
  select coalesce(case p_mode
    when 'Build Fight' then case when p_size = 1 then '7835-3901-1999' end  -- 1v1 only
    when 'Realistic' then '9854-1829-8735'
    when 'Zone Wars' then '3537-4087-0888'
    when 'Box Fight' then (array['0153-8328-7526','6562-8953-6567','7686-1102-4551','0667-8789-2959'])[p_size]
    when 'Zero Build Box Fight' then (array['8298-6891-9930','0148-0322-5437','6366-6217-9042'])[p_size]
  end, '');
$$;

-- inserts one side's players and takes their entries (the payer pays for covered teammates)
create or replace function public._add_players(p_match uuid, p_ids uuid[], p_side int, p_me uuid, p_covers uuid[], p_take_win uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; pid uuid; v_cov boolean; v_take boolean; v_me_name text; v_name text;
begin
  select * into m from matches where id = p_match;
  select username into v_me_name from profiles where id = p_me;
  foreach pid in array p_ids loop
    v_cov := pid = any(coalesce(p_covers, '{}'));
    v_take := v_cov and pid = any(coalesce(p_take_win, '{}'));
    insert into match_players(match_id, user_id, side, paid_by, take_win)
      values (p_match, pid, p_side, case when v_cov then p_me else pid end, v_take);
    select username into v_name from profiles where id = pid;
    perform _tx(case when v_cov then p_me else pid end, -m.entry_fee, 'entry', p_match,
      'Entry ' || m.team_size || 'v' || m.team_size || ' ' || m.mode || case when v_cov then ' (covering ' || v_name || ')' else '' end);
    if v_cov then
      perform _notify(pid, v_me_name || ' covered your entry' || case when v_take then ' and takes your share of the win.' else '. If you win you keep your profit.' end, '/match/' || p_match);
    elsif pid <> p_me and p_side = 1 then
      perform _notify(pid, v_me_name || ' entered you in a ' || m.team_size || 'v' || m.team_size || ' ' || m.mode || ' match.', '/match/' || p_match);
    end if;
  end loop;
end $$;

create or replace function public.create_match(
  p_game text, p_mode text, p_team_size int, p_region text, p_platform text, p_first_to int,
  p_entry_fee bigint, p_map_code text, p_notes text, p_team uuid, p_roster uuid[],
  p_covers uuid[] default '{}', p_take_win uuid[] default '{}'
) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_id uuid; v_ids uuid[]; v_map text := _map_code(p_mode, p_team_size);
begin
  if p_game <> 'fortnite' then raise exception 'This game is not available yet.'; end if;
  if p_team_size not between 1 and 4 then raise exception 'Invalid team size.'; end if;
  if p_first_to not in (3, 5, 7) then raise exception 'First to must be 3, 5 or 7.'; end if;  -- must match GAMES.firstTo in src/config.ts
  if p_entry_fee < 50 or p_entry_fee > 50000 then raise exception 'Entry fee must be between 0.50 and 500.00.'; end if;
  if v_map = '' then raise exception 'This mode is not available for this team size.'; end if;
  perform pg_advisory_xact_lock(hashtext('player_lock'));
  v_name := _check_roster(me, p_team_size, p_team, p_roster, p_entry_fee, p_covers);
  if p_team_size > 1 then select array_agg(distinct x) into v_ids from unnest(p_roster) x; else v_ids := array[me]; end if;
  insert into matches(game, mode, team_size, region, platform, first_to, entry_fee, map_code, notes, creator_id, team1_id, team1_name)
  values (p_game, p_mode, p_team_size, p_region, p_platform, p_first_to, p_entry_fee, v_map,
          left(trim(coalesce(p_notes,'')),300), me, case when p_team_size > 1 then p_team end, v_name)
  returning id into v_id;
  perform _add_players(v_id, v_ids, 1, me, p_covers, p_take_win);
  perform _sysmsg(v_id, 'Match created by ' || v_name || '. Waiting for an opponent…');
  return v_id;
end $$;

create or replace function public.join_match(p_match uuid, p_team uuid, p_roster uuid[], p_covers uuid[] default '{}', p_take_win uuid[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); m matches; v_name text; v_ids uuid[]; p record;
begin
  perform pg_advisory_xact_lock(hashtext('player_lock'));
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.'; end if;
  if m.status <> 'open' then raise exception 'This match is no longer open.'; end if;
  if exists(select 1 from match_players where match_id = p_match and user_id = me) then raise exception 'You are already in this match.'; end if;
  v_name := _check_roster(me, m.team_size, p_team, p_roster, m.entry_fee, p_covers);
  if m.team_size > 1 then
    if p_team = m.team1_id then raise exception 'You can''t play against your own team.'; end if;
    select array_agg(distinct x) into v_ids from unnest(p_roster) x;
  else v_ids := array[me]; end if;
  if exists(select 1 from match_players where match_id = p_match and user_id = any(v_ids)) then raise exception 'A player is already on the other side.'; end if;
  perform _add_players(p_match, v_ids, 2, me, p_covers, p_take_win);
  update matches set status = 'in_progress', team2_id = case when m.team_size > 1 then p_team end, team2_name = v_name, accepted_at = now() where id = p_match;
  perform _sysmsg(p_match, v_name || ' accepted the match. ' || m.team1_name || ' hosts the lobby: open map ' || m.map_code || ' and share the private match here. First to ' || m.first_to || ' (+2: win by 2). Good luck!');
  for p in select user_id from match_players where match_id = p_match loop
    perform _notify(p.user_id, 'Match found: ' || m.team1_name || ' vs ' || v_name || ' (' || m.mode || '). Go to the match room.', '/match/' || p_match);
  end loop;
end $$;

create or replace function public.cancel_match(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); m matches;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.'; end if;
  if m.creator_id <> me and not is_admin() then raise exception 'Only the creator can cancel.'; end if;
  if m.status <> 'open' then raise exception 'Only open matches can be cancelled. Use "Request cancel" instead.'; end if;
  perform _refund_all(p_match, 'Match cancelled by creator.');
end $$;

create or replace function public.request_cancel(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); m matches; v_side int; v_name text;
begin
  select * into m from matches where id = p_match for update;
  if m.status is distinct from 'in_progress' then raise exception 'Match is not in progress.'; end if;
  select side into v_side from match_players where match_id = p_match and user_id = me;
  if v_side is null then raise exception 'You are not in this match.'; end if;
  select username into v_name from profiles where id = me;
  if v_side = 1 then update matches set cancel1 = true where id = p_match; else update matches set cancel2 = true where id = p_match; end if;
  perform _sysmsg(p_match, v_name || ' requested to cancel the match.');
  select * into m from matches where id = p_match;
  if m.cancel1 and m.cancel2 then perform _refund_all(p_match, 'Both teams agreed to cancel.'); end if;
end $$;

create or replace function public.report_result(p_match uuid, p_report text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); m matches; v_side int; v_other text; v_name text; v_team text; p record;
begin
  if p_report not in ('win','loss') then raise exception 'Invalid report.'; end if;
  select * into m from matches where id = p_match for update;
  if m.status is distinct from 'in_progress' then raise exception 'Match is not in progress.'; end if;
  select side into v_side from match_players where match_id = p_match and user_id = me;
  if v_side is null then raise exception 'You are not in this match.'; end if;
  if (case when v_side = 1 then m.report1 else m.report2 end) is not null then raise exception 'Your team already reported.'; end if;
  if v_side = 1 then update matches set report1 = p_report where id = p_match; v_other := m.report2;
  else update matches set report2 = p_report where id = p_match; v_other := m.report1; end if;
  select username into v_name from profiles where id = me;
  v_team := case when v_side = 1 then m.team1_name else m.team2_name end;
  perform _sysmsg(p_match, v_name || ' reported: ' || v_team || case when p_report = 'win' then ' WON.' else ' LOST.' end);
  if p_report = 'loss' then perform _settle(p_match, 3 - v_side);
  elsif v_other = 'loss' then perform _settle(p_match, v_side);
  elsif v_other = 'win' then
    update matches set status = 'disputed' where id = p_match;
    perform _sysmsg(p_match, 'Both teams claimed the win. Match is now DISPUTED: upload proof (clips/screenshots) and wait for staff.');
    for p in select user_id from match_players where match_id = p_match loop
      perform _notify(p.user_id, 'Your match is disputed. Staff will review it.', '/match/' || p_match);
    end loop;
  end if;
end $$;

-- OWNER tag always for owners; MOD tag for admins writing in a match they don't play in.
create or replace function public.send_message(p_match uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_role text; v_player boolean; v_tag text; v_body text := left(trim(coalesce(p_body,'')), 500);
begin
  if v_body = '' then return; end if;
  select username, role into v_name, v_role from profiles where id = me;
  v_player := exists(select 1 from match_players where match_id = p_match and user_id = me);
  if not v_player and v_role not in ('admin','owner') then raise exception 'You are not in this match.'; end if;
  v_tag := case when v_role = 'owner' then 'owner' when v_role = 'admin' and not v_player then 'mod' end;
  insert into match_messages(match_id, user_id, username, body, tag) values (p_match, me, v_name, _mod_censor(v_body), v_tag);  -- banned words -> *** (shop.sql)
end $$;

-- teams
create or replace function public.create_team(p_name text, p_tag text, p_max_size int) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_id uuid;
begin
  if (select count(*) from team_members where user_id = me) >= 10 then raise exception 'You can be in max 10 teams.'; end if;
  if exists(select 1 from teams where lower(name) = lower(trim(p_name))) then raise exception 'Team name taken.'; end if;
  insert into teams(name, tag, max_size, captain_id) values (trim(p_name), upper(trim(p_tag)), p_max_size, me) returning id into v_id;
  insert into team_members(team_id, user_id, role) values (v_id, me, 'captain');
  return v_id;
end $$;

create or replace function public.invite_to_team(p_team uuid, p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); t teams; v_target uuid; v_me text;
begin
  select * into t from teams where id = p_team;
  if t.captain_id is distinct from me then raise exception 'Only the captain can invite.'; end if;
  select id into v_target from profiles where lower(username) = lower(trim(p_username));
  if v_target is null then raise exception 'User not found.'; end if;
  if exists(select 1 from team_members where team_id = p_team and user_id = v_target) then raise exception 'Already in the team.'; end if;
  if (select count(*) from team_members where team_id = p_team) >= t.max_size then raise exception 'Team is full.'; end if;
  if exists(select 1 from team_invites where team_id = p_team and to_user = v_target and status = 'pending') then raise exception 'Invite already sent.'; end if;
  insert into team_invites(team_id, from_user, to_user) values (p_team, me, v_target);
  select username into v_me from profiles where id = me;
  perform _notify(v_target, v_me || ' invited you to join ' || t.name || '.', '/teams');
end $$;

create or replace function public.respond_invite(p_invite uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); i team_invites; t teams; v_me text;
begin
  select * into i from team_invites where id = p_invite and to_user = me for update;
  if i.id is null then raise exception 'Invite not found.'; end if;
  if i.status <> 'pending' then raise exception 'Invite already answered.'; end if;
  select * into t from teams where id = i.team_id;
  if p_accept then
    if (select count(*) from team_members where team_id = t.id) >= t.max_size then raise exception 'Team is full.'; end if;
    insert into team_members(team_id, user_id) values (t.id, me);
    select username into v_me from profiles where id = me;
    perform _notify(t.captain_id, v_me || ' joined ' || t.name || '.', '/team/' || t.id);
  end if;
  update team_invites set status = case when p_accept then 'accepted' else 'declined' end where id = p_invite;
end $$;

create or replace function public._team_busy(p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from matches where (team1_id = p_team or team2_id = p_team) and status in ('open','in_progress'));
$$;

create or replace function public.leave_team(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid();
begin
  if (select captain_id from teams where id = p_team) = me then raise exception 'Captains must disband the team (or transfer captain).'; end if;
  if _team_busy(p_team) then raise exception 'Team has an active match.'; end if;
  delete from team_members where team_id = p_team and user_id = me;
end $$;

create or replace function public.kick_member(p_team uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); t teams;
begin
  select * into t from teams where id = p_team;
  if t.captain_id is distinct from me then raise exception 'Only the captain can kick.'; end if;
  if p_user = me then raise exception 'You can''t kick yourself.'; end if;
  if _team_busy(p_team) then raise exception 'Team has an active match.'; end if;
  delete from team_members where team_id = p_team and user_id = p_user;
  perform _notify(p_user, 'You were removed from ' || t.name || '.', '/teams');
end $$;

create or replace function public.disband_team(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid();
begin
  if (select captain_id from teams where id = p_team) is distinct from me then raise exception 'Only the captain can disband.'; end if;
  if _team_busy(p_team) then raise exception 'Team has an active match.'; end if;
  delete from teams where id = p_team;
end $$;

-- wallet
create or replace function public.demo_deposit(p_amount bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if (_setting('demo_deposits'))::text <> 'true' then raise exception 'Test deposits are disabled.'; end if;
  if p_amount <= 0 or p_amount > 100000 then raise exception 'Invalid amount.'; end if;
  perform _tx(_uid(), p_amount, 'deposit', null, 'Test deposit (fake money)');
end $$;

create or replace function public.request_withdraw(p_amount bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_amount < 1500 then raise exception 'Minimum withdrawal is 15.00.'; end if;
  -- TODO: create a payout request row processed by staff / payment provider
  perform _tx(_uid(), -p_amount, 'withdraw', null, 'Withdrawal request (pending manual review)');
end $$;

create or replace function public.mark_notifications_read() returns void
language sql security definer set search_path = public as $$
  update notifications set read = true where user_id = auth.uid() and not read;
$$;

-- admin
-- Admins can't resolve matches they play in; owners can.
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
end $$;

create or replace function public.admin_users(p_q text)
returns table(id uuid, username text, epic_name text, region text, xp int, wins int, losses int, earnings bigint, role text, created_at timestamptz, balance bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  return query select p.id, p.username, p.epic_name, p.region, p.xp, p.wins, p.losses, p.earnings, p.role, p.created_at, w.balance
    from profiles p join wallets w on w.user_id = p.id
    where coalesce(p_q,'') = '' or p.username ilike '%' || p_q || '%'
    order by p.created_at desc limit 50;
end $$;

create or replace function public.admin_adjust_balance(p_user uuid, p_amount bigint, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_admin text;
begin
  if not is_owner() then raise exception 'Only the owner can adjust balances.'; end if;
  if p_amount = 0 then raise exception 'Invalid amount.'; end if;
  select username into v_admin from profiles where id = auth.uid();
  perform _tx(p_user, p_amount, 'admin', null, coalesce(nullif(p_note,''), 'Manual adjustment') || ' (by ' || v_admin || ')');
end $$;

-- First-login onboarding (e.g. Discord sign-in): pick a username once (only while it is
-- still the auto-generated player_xxxxxxxx) and set Epic name / region.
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

-- owner = admin + can promote/demote admins
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role = 'owner');
$$;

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
end $$;

-- ---------- permissions ----------
-- Newer Supabase projects don't grant table access automatically. Clients get read-only
-- access (rows still filtered by the RLS policies above); writes only via the functions below.
grant usage on schema public to anon, authenticated, service_role;
grant select on all tables in schema public to anon, authenticated;
-- matches are read through the masked view public.match_feed (match_privacy.sql); keep the base tables closed
revoke all on public.matches, public.match_players from anon, authenticated;
grant all on all tables in schema public to service_role;
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.is_admin(), public.username_available(text), public.update_profile(text, text),
  public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[], uuid[], uuid[]),
  public.join_match(uuid, uuid, uuid[], uuid[], uuid[]), public.cancel_match(uuid), public.request_cancel(uuid),
  public.report_result(uuid, text), public.send_message(uuid, text),
  public.create_team(text, text, int), public.invite_to_team(uuid, text), public.respond_invite(uuid, boolean),
  public.leave_team(uuid), public.kick_member(uuid, uuid), public.disband_team(uuid),
  public.demo_deposit(bigint), public.request_withdraw(bigint), public.mark_notifications_read(),
  public.admin_resolve(uuid, int), public.admin_users(text), public.admin_adjust_balance(uuid, bigint, text),
  public.is_owner(), public.admin_set_role(uuid, text), public.complete_profile(text, text, text)
to authenticated;
grant execute on function public.username_available(text), public.is_admin() to anon;

-- ---------- realtime ----------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    -- matches / match_players: live updates go through public.live_pings (match_privacy.sql)
    begin alter publication supabase_realtime add table public.match_messages; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.wallets; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.team_members; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.team_invites; exception when duplicate_object then null; end;
  end if;
end $$;

-- To make yourself owner after signing up, run:
--   update public.profiles set role = 'owner' where username = 'YOUR_USERNAME';
-- The owner then promotes admins from the Admin panel.
