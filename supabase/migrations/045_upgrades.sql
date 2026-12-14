-- 045: Shop -> Upgrades. Snipe (see the host of an open match), Anti Snipe (used when creating a match),
-- Streak Shield (a loss on a win streak keeps the streak), Reset Stats / Reset Earnings / Reset All.
-- Run once in Supabase -> SQL Editor. Safe to run again (perks.sql + leaderboard.sql + match_privacy.sql).

-- =====================================================================
-- ClutchVS – Match / profile upgrades (Shop → Upgrades). Run AFTER schema.sql and BEFORE match_privacy.sql
-- (the match_feed view reads matches.anti_snipe and match_snipes). Safe to re-run.
--
--   Snipe          : see who hosts an open match before joining (1 per match; looking again is free)
--   Anti Snipe     : used when creating a match, nobody can snipe it
--   Streak Shield  : used automatically when you lose while on a win streak: the streak carries on
--                    (the loss still counts as a loss)
--   Resets         : stats (W/L, streaks, Wins board) and/or earnings (earned, wagered, profit, money boards)
--                    start again from zero. Match history stays.
-- Packs and prices must match src/shop/perks.ts. Upgrades are not giftable and not refundable.
-- =====================================================================

create table if not exists public.user_perks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  snipes int not null default 0 check (snipes >= 0),
  antisnipes int not null default 0 check (antisnipes >= 0),
  shields int not null default 0 check (shields >= 0)
);
alter table public.user_perks enable row level security;
revoke all on public.user_perks from anon, authenticated;
grant all on public.user_perks to service_role;

-- who sniped which open match (so looking again is free, and the feed reveals the host to them)
create table if not exists public.match_snipes (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (match_id, user_id)
);
alter table public.match_snipes enable row level security;
revoke all on public.match_snipes from anon, authenticated;
grant all on public.match_snipes to service_role;

alter table public.matches add column if not exists anti_snipe boolean not null default false;
alter table public.match_players add column if not exists shielded boolean not null default false;
alter table public.profiles add column if not exists stats_reset_at timestamptz;
alter table public.profiles add column if not exists earnings_reset_at timestamptz;

-- ---------- prices (token cents) ----------
create or replace function public._perk_price(p_perk text, p_qty int) returns bigint
language sql immutable as $$
  select (case p_perk
    when 'snipes'     then case p_qty when 5 then 200 when 10 then 300 when 25 then 500 when 50 then 700 end
    when 'antisnipes' then case p_qty when 5 then 400 when 10 then 600 when 25 then 1000 when 50 then 1400 end
    when 'shields'    then case p_qty when 1 then 100 when 2 then 200 when 5 then 400 when 10 then 800 end
  end)::bigint;
$$;
create or replace function public._reset_price(p_kind text) returns bigint
language sql immutable as $$
  select (case p_kind when 'stats' then 200 when 'earnings' then 300 when 'all' then 400 end)::bigint;
$$;

create or replace function public._perks_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('snipes', coalesce(max(snipes), 0), 'antisnipes', coalesce(max(antisnipes), 0), 'shields', coalesce(max(shields), 0))
  from user_perks where user_id = p_user;
$$;
revoke all on function public._perks_json(uuid) from public, anon, authenticated;

create or replace function public.my_perks() returns jsonb
language sql stable security definer set search_path = public as $$
  select public._perks_json(auth.uid());
$$;
revoke all on function public.my_perks() from public, anon;
grant execute on function public.my_perks() to authenticated;

create or replace function public.buy_perk(p_perk text, p_qty int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_price bigint := _perk_price(p_perk, p_qty); v_label text;
begin
  if v_price is null then raise exception 'This pack is not available.'; end if;
  v_label := case p_perk when 'snipes' then 'Snipes' when 'antisnipes' then 'Anti Snipes'
                else case when p_qty = 1 then 'Streak Shield' else 'Streak Shields' end end;
  perform _tx(me, -v_price, 'shop', null, 'Upgrade: ' || p_qty || ' ' || v_label);
  insert into user_perks(user_id) values (me) on conflict (user_id) do nothing;
  update user_perks set
    snipes = snipes + case when p_perk = 'snipes' then p_qty else 0 end,
    antisnipes = antisnipes + case when p_perk = 'antisnipes' then p_qty else 0 end,
    shields = shields + case when p_perk = 'shields' then p_qty else 0 end
  where user_id = me;
  return _perks_json(me);
end $$;
revoke all on function public.buy_perk(text, int) from public, anon;
grant execute on function public.buy_perk(text, int) to authenticated;

create or replace function public.buy_reset(p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_price bigint := _reset_price(p_kind);
begin
  if v_price is null then raise exception 'Unknown reset.'; end if;
  perform _tx(me, -v_price, 'shop', null, 'Upgrade: ' || case p_kind when 'stats' then 'Reset Stats' when 'earnings' then 'Reset Earnings' else 'Reset All' end);
  if p_kind in ('stats', 'all') then update profiles set stats_reset_at = now(), wins = 0, losses = 0 where id = me; end if;
  if p_kind in ('earnings', 'all') then update profiles set earnings_reset_at = now(), earnings = 0 where id = me; end if;
end $$;
revoke all on function public.buy_reset(text) from public, anon;
grant execute on function public.buy_reset(text) to authenticated;

-- ---------- snipe ----------
-- Reveals the host of an open match to the caller. Free if already revealed (your match, staff, not open any more,
-- or sniped before). Refused on Anti Snipe matches.
create or replace function public.snipe_match(p_match uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); m matches; v_left int;
begin
  select * into m from matches where id = p_match;
  if m.id is null then raise exception 'Match not found.'; end if;
  if m.status <> 'open' or is_admin() or _is_match_member(p_match)
     or exists(select 1 from match_snipes where match_id = p_match and user_id = me) then
    return jsonb_build_object('creator_id', m.creator_id, 'charged', false) || _perks_json(me);
  end if;
  if m.anti_snipe then raise exception 'This match is protected by Anti Snipe.'; end if;
  update user_perks set snipes = snipes - 1 where user_id = me and snipes > 0 returning snipes into v_left;
  if v_left is null then raise exception 'You don''t have any snipes. Get them in the Shop → Upgrades.'; end if;
  insert into match_snipes(match_id, user_id) values (p_match, me);
  return jsonb_build_object('creator_id', m.creator_id, 'charged', true) || _perks_json(me);
end $$;
revoke all on function public.snipe_match(uuid) from public, anon;
grant execute on function public.snipe_match(uuid) to authenticated;

-- ---------- streak shield ----------
-- current win streak (since the last stats reset); shielded losses don't break it
create or replace function public._win_streak(p_user uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare r record; v_run int := 0; v_since timestamptz;
begin
  select coalesce(stats_reset_at, '-infinity') into v_since from profiles where id = p_user;
  for r in select (m.winner_side = mp.side) as won, mp.shielded from match_players mp join matches m on m.id = mp.match_id
           where mp.user_id = p_user and m.status = 'completed' and m.completed_at >= v_since order by m.completed_at loop
    if r.won then v_run := v_run + 1; elsif not r.shielded then v_run := 0; end if;
  end loop;
  return v_run;
end $$;
revoke all on function public._win_streak(uuid) from public, anon, authenticated;

-- Pays the winners (same as schema.sql) + a loser on a win streak with a Streak Shield keeps the streak.
-- For a covered player: "take win" -> the whole share goes to the payer;
-- otherwise the payer gets the covered entry back and the player keeps the profit.
create or replace function public._settle(p_match uuid, p_winner int) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; pot bigint; fee bigint; prize bigint; p record; xp_win int := 25; xp_play int := 10; v_label text; v_name text;
        v_streak int; v_left int;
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
      v_streak := _win_streak(p.user_id);   -- this match isn't completed yet, so it's the streak before this loss
      v_left := null;
      if v_streak > 0 then
        update user_perks set shields = shields - 1 where user_id = p.user_id and shields > 0 returning shields into v_left;
      end if;
      if v_left is not null then
        update match_players set shielded = true where match_id = p_match and user_id = p.user_id;
        perform _notify(p.user_id, 'Match lost, but your Streak Shield saved your ' || v_streak || '-win streak (' || v_left || ' shield' || case when v_left = 1 then '' else 's' end || ' left).', '/match/' || p_match);
      else
        perform _notify(p.user_id, 'Match lost. Shake it off and queue again.', '/match/' || p_match);
      end if;
    end if;
  end loop;
  update teams set wins = wins + 1 where id = case when p_winner = 1 then m.team1_id else m.team2_id end;
  update teams set losses = losses + 1 where id = case when p_winner = 1 then m.team2_id else m.team1_id end;
  update matches set status = 'completed', winner_side = p_winner, completed_at = now() where id = p_match;
  perform _sysmsg(p_match, 'Match completed. Winner: ' || case when p_winner = 1 then m.team1_name else m.team2_name end || '.'
    || ' Each winner share: ' || to_char(prize / 100.0, 'FM999999990.00') || '.');
end $$;

-- ---------- anti snipe: create_match gets p_anti_snipe (uses 1 Anti Snipe) ----------
drop function if exists public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[], uuid[], uuid[]);
create or replace function public.create_match(
  p_game text, p_mode text, p_team_size int, p_region text, p_platform text, p_first_to int,
  p_entry_fee bigint, p_map_code text, p_notes text, p_team uuid, p_roster uuid[],
  p_covers uuid[] default '{}', p_take_win uuid[] default '{}', p_anti_snipe boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_id uuid; v_ids uuid[]; v_map text := _map_code(p_mode, p_team_size); v_left int;
begin
  if p_game <> 'fortnite' then raise exception 'This game is not available yet.'; end if;
  if p_team_size not between 1 and 4 then raise exception 'Invalid team size.'; end if;
  if p_first_to not in (3, 5, 7) then raise exception 'First to must be 3, 5 or 7.'; end if;  -- must match GAMES.firstTo in src/config.ts
  if p_entry_fee < 50 or p_entry_fee > 50000 then raise exception 'Entry fee must be between 0.50 and 500.00.'; end if;
  if v_map = '' then raise exception 'This mode is not available for this team size.'; end if;
  perform pg_advisory_xact_lock(hashtext('player_lock'));
  v_name := _check_roster(me, p_team_size, p_team, p_roster, p_entry_fee, p_covers);
  if coalesce(p_anti_snipe, false) then
    update user_perks set antisnipes = antisnipes - 1 where user_id = me and antisnipes > 0 returning antisnipes into v_left;
    if v_left is null then raise exception 'You don''t have any Anti Snipes. Get them in the Shop → Upgrades.'; end if;
  end if;
  if p_team_size > 1 then select array_agg(distinct x) into v_ids from unnest(p_roster) x; else v_ids := array[me]; end if;
  insert into matches(game, mode, team_size, region, platform, first_to, entry_fee, map_code, notes, creator_id, team1_id, team1_name, anti_snipe)
  values (p_game, p_mode, p_team_size, p_region, p_platform, p_first_to, p_entry_fee, v_map,
          left(trim(coalesce(p_notes,'')),300), me, case when p_team_size > 1 then p_team end, v_name, coalesce(p_anti_snipe, false))
  returning id into v_id;
  perform _add_players(v_id, v_ids, 1, me, p_covers, p_take_win);
  perform _sysmsg(v_id, 'Match created by ' || v_name || '. Waiting for an opponent…' || case when p_anti_snipe then ' (Anti Snipe on)' else '' end);
  return v_id;
end $$;
revoke execute on function public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[], uuid[], uuid[], boolean) from public, anon;
grant execute on function public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[], uuid[], uuid[], boolean) to authenticated;

-- =====================================================================
-- ClutchVS – Leaderboards (top 50). Safe to re-run (after perks.sql: bought resets move a player's start date).
--   p_board : 'earned' (total winnings) | 'profit' (winnings - entries) | 'wins' | 'teams' (team winnings)
--   p_period: 'all' | 'week' (since Monday 00:00 UTC) | 'month' (since the 1st, 00:00 UTC)
-- =====================================================================
create or replace function public.leaderboard_v2(p_board text, p_period text)
returns table(rank int, id uuid, name text, tag text, avatar text, decoration text, value bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := case p_period
    when 'week' then date_trunc('week', now() at time zone 'utc') at time zone 'utc'
    when 'month' then date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    else '-infinity'::timestamptz end;
  v_fee numeric := (_setting('platform_fee'))::text::numeric;
begin
  if p_board = 'earned' then
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select t.user_id, sum(t.amount)::bigint as v from transactions t join profiles pr on pr.id = t.user_id
            where t.type = 'payout' and t.created_at >= greatest(v_since, coalesce(pr.earnings_reset_at, '-infinity')) group by t.user_id) x
      join profiles p on p.id = x.user_id
      where x.v > 0
      order by x.v desc, p.username limit 50;
  elsif p_board = 'profit' then
    -- entries paid vs payouts + returned covers/refunds of cancelled matches
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select t.user_id, sum(t.amount)::bigint as v from transactions t join profiles pr on pr.id = t.user_id
            where t.created_at >= greatest(v_since, coalesce(pr.earnings_reset_at, '-infinity')) and (t.type in ('entry','payout') or (t.type = 'refund' and t.match_id is not null))
              and exists (select 1 from matches mm where mm.id = t.match_id and mm.status = 'completed') -- finished matches only
            group by t.user_id) x
      join profiles p on p.id = x.user_id
      order by x.v desc, p.username limit 50;
  elsif p_board = 'wins' then
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select mp.user_id, count(*)::bigint as v from match_players mp join matches m on m.id = mp.match_id join profiles pr on pr.id = mp.user_id
            where m.status = 'completed' and m.winner_side = mp.side and m.completed_at >= greatest(v_since, coalesce(pr.stats_reset_at, '-infinity')) group by mp.user_id) x
      join profiles p on p.id = x.user_id
      order by x.v desc, p.username limit 50;
  elsif p_board = 'teams' then
    -- what the winning team took home (pot minus the platform fee)
    return query
      select (row_number() over (order by x.v desc, t.name))::int, t.id, t.name, t.tag, null::text, null::text, x.v
      from (select case when m.winner_side = 1 then m.team1_id else m.team2_id end as team_id,
                   sum(m.entry_fee * m.team_size * 2 - round(m.entry_fee * m.team_size * 2 * v_fee))::bigint as v
            from matches m
            where m.status = 'completed' and m.team_size > 1 and m.completed_at >= v_since
            group by 1) x
      join teams t on t.id = x.team_id
      where x.v > 0
      order by x.v desc, t.name limit 50;
  else
    raise exception 'Unknown leaderboard.';
  end if;
end $$;

grant execute on function public.leaderboard_v2(text, text) to anon, authenticated;

-- ---------- player card (leaderboard popup) ----------
-- p_period: 'all' | 'week' | 'month'. Head-to-head is from the caller's point of view.
create or replace function public.player_stats(p_user uuid, p_period text default 'all') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := case p_period
    when 'week' then date_trunc('week', now() at time zone 'utc') at time zone 'utc'
    when 'month' then date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    else '-infinity'::timestamptz end;
  p profiles; r record; v_run int := 0; v_best int := 0; v_since_s timestamptz; v_since_m timestamptz;
  v_wins int := 0; v_losses int := 0; v_earned bigint; v_wagered bigint; v_profit bigint;
  v_me uuid := auth.uid(); h_w int := 0; h_l int := 0; h_profit bigint := 0; v_discord boolean := false; v_discord_id text; v_discord_name text; v_discord_user text;
begin
  select * into p from profiles where id = p_user;
  if p.id is null then raise exception 'Player not found.'; end if;
  -- bought resets (perks.sql): stats / earnings count from the reset on
  v_since_s := greatest(v_since, coalesce(p.stats_reset_at, '-infinity'));
  v_since_m := greatest(v_since, coalesce(p.earnings_reset_at, '-infinity'));
  -- results in time order -> W/L and win streaks (a loss covered by a Streak Shield doesn't break the streak)
  for r in select (m.winner_side = mp.side) as won, mp.shielded from match_players mp join matches m on m.id = mp.match_id
           where mp.user_id = p_user and m.status = 'completed' and m.completed_at >= v_since_s order by m.completed_at loop
    if r.won then v_wins := v_wins + 1; v_run := v_run + 1; v_best := greatest(v_best, v_run);
    else v_losses := v_losses + 1; if not r.shielded then v_run := 0; end if; end if;
  end loop;
  -- money of FINISHED matches only: an open / live / disputed match is a "ghost" until it ends (its entry isn't a loss yet),
  -- and a cancelled match doesn't count at all
  select coalesce(sum(t.amount) filter (where t.type = 'payout'), 0),
         coalesce(-sum(t.amount) filter (where t.type = 'entry'), 0),
         coalesce(sum(t.amount) filter (where t.type in ('entry','payout') or (t.type = 'refund' and t.match_id is not null)), 0)
    into v_earned, v_wagered, v_profit
  from transactions t
  where t.user_id = p_user and t.created_at >= v_since_m
    and exists (select 1 from matches mm where mm.id = t.match_id and mm.status = 'completed');
  -- you vs them: completed matches where you were on opposite sides
  if v_me is not null and v_me <> p_user then
    select count(*) filter (where m.winner_side = a.side), count(*) filter (where m.winner_side <> a.side)
      into h_w, h_l
    from match_players a join match_players b on b.match_id = a.match_id and b.user_id = p_user and b.side <> a.side
    join matches m on m.id = a.match_id
    where a.user_id = v_me and m.status = 'completed' and m.completed_at >= v_since;
    select coalesce(sum(t.amount), 0) into h_profit
    from transactions t
    where t.user_id = v_me and t.created_at >= v_since and t.type in ('entry','payout','refund')
      and t.match_id in (select a.match_id from match_players a join match_players b on b.match_id = a.match_id and b.user_id = p_user and b.side <> a.side
                         join matches m on m.id = a.match_id where a.user_id = v_me and m.status = 'completed');
  end if;
  -- Discord user id (public) so the popup can link to discord.com/users/<id>
  begin
    select coalesce(i.provider_id, i.identity_data->>'sub', i.identity_data->>'provider_id'),
           coalesce(i.identity_data->'custom_claims'->>'global_name', i.identity_data->>'full_name', i.identity_data->>'name'),
           coalesce(i.identity_data->>'full_name', i.identity_data->>'name', i.identity_data->>'user_name')
      into v_discord_id, v_discord_name, v_discord_user
    from auth.identities i where i.user_id = p_user and i.provider = 'discord' limit 1;
    v_discord := v_discord_id is not null;
  exception when others then v_discord := false; v_discord_id := null; v_discord_name := null; v_discord_user := null;
  end;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'role', p.role, 'avatar', p.avatar, 'decoration', p.decoration, 'title', p.title, 'title_text', p.title_text, 'title_color', p.title_color, 'title_glow', p.title_glow,
    'epic_name', case when p.epic_account_id is not null then p.epic_name end, 'discord', v_discord, 'discord_id', v_discord_id, 'discord_name', v_discord_name, 'discord_username', regexp_replace(coalesce(v_discord_user, ''), '#0$', ''),
    'xp', p.xp, 'joined', p.created_at,
    'wins', v_wins, 'losses', v_losses, 'best_streak', v_best, 'current_streak', v_run,
    'earned', v_earned, 'wagered', v_wagered, 'profit', v_profit,
    'h2h', case when v_me is null then null when v_me = p_user then jsonb_build_object('self', true)
           else jsonb_build_object('wins', h_w, 'losses', h_l, 'profit', h_profit) end);
end $$;
grant execute on function public.player_stats(uuid, text) to anon, authenticated;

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
