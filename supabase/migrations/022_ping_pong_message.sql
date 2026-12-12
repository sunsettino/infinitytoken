-- 022: the system message when a match is accepted mentions ping pong (+2: win by 2).
-- Run once in Supabase -> SQL Editor. Safe to run again.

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
