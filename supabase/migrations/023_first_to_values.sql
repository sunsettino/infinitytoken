-- 023: matches can only be first to 3, 5 or 7 (first to 10 removed).
-- Run once in Supabase -> SQL Editor. Safe to run again.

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
