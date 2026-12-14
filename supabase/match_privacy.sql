-- =====================================================================
-- ClutchVS – match privacy. Run AFTER schema.sql, shop.sql, leaderboard.sql and perks.sql. Safe to re-run.
--
-- While a match is open, only its players (and staff) can see who created it: everyone else gets the
-- host's name, id, team and roster blanked. Once the wager is accepted the match is visible to all.
-- A player who used a Snipe on the match (perks.sql, match_snipes) sees it like a member; Anti Snipe matches can't be sniped.
-- The site reads matches only through public.match_feed; direct reads of matches / match_players are
-- closed for anon/authenticated (server functions are SECURITY DEFINER and are not affected).
-- =====================================================================

-- is the caller a player of this match? (security definer: callers can't read match_players themselves)
create or replace function public._is_match_member(p_match uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from match_players where match_id = p_match and user_id = auth.uid());
$$;

-- match chat: same rule as before, without reading match_players as the caller
drop policy if exists "match chat participants" on public.match_messages;
create policy "match chat participants" on public.match_messages for select using (
  public.is_admin() or public._is_match_member(match_id)
);

-- the public, masked view of matches (runs as its owner, so it can read the closed tables;
-- auth.uid() is still the caller, so the masking is per viewer)
drop view if exists public.match_feed;
create view public.match_feed with (security_barrier = true) as
select
  m.id, m.game, m.mode, m.team_size, m.region, m.platform, m.first_to, m.entry_fee, m.map_code, m.notes, m.status,
  case when v.revealed then m.creator_id end as creator_id,
  case when v.revealed then m.team1_id end as team1_id,
  m.team2_id,
  case when v.revealed then m.team1_name else '' end as team1_name,
  m.team2_name,
  m.report1, m.report2, m.cancel1, m.cancel2, m.winner_side, m.created_at, m.accepted_at, m.completed_at,
  v.revealed,
  m.anti_snipe,
  v.sniped,
  coalesce(case when v.revealed then p.players else p.hidden end, '[]'::jsonb) as players,
  case when v.revealed then coalesce(p.ids, '{}') else '{}'::uuid[] end as player_ids
from public.matches m
cross join lateral (
  select exists(select 1 from public.match_snipes s where s.match_id = m.id and s.user_id = auth.uid()) as sniped
) sn
cross join lateral (
  select (m.status <> 'open' or public.is_admin() or public._is_match_member(m.id) or sn.sniped) as revealed, sn.sniped
) v
left join lateral (
  select
    jsonb_agg(jsonb_build_object(
      'user_id', mp.user_id, 'side', mp.side, 'paid_by', mp.paid_by, 'take_win', mp.take_win,
      'username', pr.username, 'epic_name', pr.epic_name, 'avatar', pr.avatar, 'decoration', pr.decoration,
      'title', pr.title, 'title_text', pr.title_text, 'title_color', pr.title_color, 'title_glow', pr.title_glow
    ) order by mp.side, pr.username) as players,
    jsonb_agg(jsonb_build_object('side', mp.side) order by mp.side) as hidden,   -- how many, not who
    array_agg(mp.user_id) as ids
  from public.match_players mp
  join public.profiles pr on pr.id = mp.user_id
  where mp.match_id = m.id
) p on true;

revoke all on public.matches, public.match_players from anon, authenticated;
grant select on public.match_feed to anon, authenticated;
grant all on public.matches, public.match_players to service_role;

-- live updates: realtime can't deliver the closed tables to the site any more, so every change to them
-- touches a tiny public table that the site listens to, and the site refetches through match_feed
create table if not exists public.live_pings (
  topic text primary key,
  at timestamptz not null default now()
);
alter table public.live_pings enable row level security;
drop policy if exists "read pings" on public.live_pings;
create policy "read pings" on public.live_pings for select using (true);
revoke all on public.live_pings from anon, authenticated;
grant select on public.live_pings to anon, authenticated;
grant all on public.live_pings to service_role;

create or replace function public._ping_matches() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into live_pings(topic, at) values ('matches', now())
    on conflict (topic) do update set at = excluded.at;
  return null;
end $$;
revoke all on function public._ping_matches() from public, anon, authenticated;

drop trigger if exists ping_matches on public.matches;
create trigger ping_matches after insert or update or delete on public.matches
  for each statement execute function public._ping_matches();
drop trigger if exists ping_match_players on public.match_players;
create trigger ping_match_players after insert or update or delete on public.match_players
  for each statement execute function public._ping_matches();

-- chat: realtime with row security on match_messages may not reach every player, so each new message
-- also touches live_pings (public, no content) and the site refetches the chat it has open
create or replace function public._ping_chat() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into live_pings(topic, at) values ('chat', now())
    on conflict (topic) do update set at = excluded.at;
  return null;
end $$;
revoke all on function public._ping_chat() from public, anon, authenticated;
drop trigger if exists ping_chat on public.match_messages;
create trigger ping_chat after insert on public.match_messages
  for each statement execute function public._ping_chat();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.live_pings; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime drop table public.matches; exception when undefined_object then null; end;
    begin alter publication supabase_realtime drop table public.match_players; exception when undefined_object then null; end;
  end if;
end $$;
