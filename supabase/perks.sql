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
