-- Run once in Supabase SQL Editor: preset map codes, no free matches, min withdrawal 15.00.

-- Official map code for a mode + team size ('' = mode not available for that size).
-- Must match MAP_CODES in src/config.ts.
create or replace function public._map_code(p_mode text, p_size int) returns text
language sql immutable as $$
  select coalesce(case p_mode
    when 'Build Fight' then '7835-3901-1999'
    when 'Realistic' then '9854-1829-8735'
    when 'Zone Wars' then '3537-4087-0888'
    when 'Box Fight' then (array['0153-8328-7526','6562-8953-6567','7686-1102-4551','0667-8789-2959'])[p_size]
    when 'Zero Build Box Fight' then (array['8298-6891-9930','0148-0322-5437','6366-6217-9042'])[p_size]
  end, '');
$$;

create or replace function public.create_match(
  p_game text, p_mode text, p_team_size int, p_region text, p_platform text, p_first_to int,
  p_entry_fee bigint, p_map_code text, p_notes text, p_team uuid, p_roster uuid[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_id uuid; v_ids uuid[]; pid uuid; v_me_name text; v_map text := _map_code(p_mode, p_team_size);
begin
  if p_game <> 'fortnite' then raise exception 'This game is not available yet.'; end if;
  if p_team_size not between 1 and 4 then raise exception 'Invalid team size.'; end if;
  if p_entry_fee < 100 or p_entry_fee > 50000 then raise exception 'Entry fee must be between 1.00 and 500.00.'; end if;
  if v_map = '' then raise exception 'This mode is not available for this team size.'; end if;
  perform pg_advisory_xact_lock(hashtext('player_lock'));
  v_name := _check_roster(me, p_team_size, p_team, p_roster, p_entry_fee);
  if p_team_size > 1 then select array_agg(distinct x) into v_ids from unnest(p_roster) x; else v_ids := array[me]; end if;
  insert into matches(game, mode, team_size, region, platform, first_to, entry_fee, map_code, notes, creator_id, team1_id, team1_name)
  values (p_game, p_mode, p_team_size, p_region, p_platform, p_first_to, p_entry_fee, v_map,
          left(trim(coalesce(p_notes,'')),300), me, case when p_team_size > 1 then p_team end, v_name)
  returning id into v_id;
  select username into v_me_name from profiles where id = me;
  foreach pid in array v_ids loop
    insert into match_players(match_id, user_id, side) values (v_id, pid, 1);
    if p_entry_fee > 0 then perform _tx(pid, -p_entry_fee, 'entry', v_id, 'Entry ' || p_team_size || 'v' || p_team_size || ' ' || p_mode); end if;
    if pid <> me then perform _notify(pid, v_me_name || ' entered you in a ' || p_team_size || 'v' || p_team_size || ' ' || p_mode || ' match.', '/match/' || v_id); end if;
  end loop;
  perform _sysmsg(v_id, 'Match created by ' || v_name || '. Waiting for an opponent…');
  return v_id;
end $$;

create or replace function public.request_withdraw(p_amount bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_amount < 1500 then raise exception 'Minimum withdrawal is 15.00.'; end if;
  -- TODO: create a payout request row processed by staff / payment provider
  perform _tx(_uid(), -p_amount, 'withdraw', null, 'Withdrawal request (pending manual review)');
end $$;

revoke all on function public._map_code(text, int) from public, anon, authenticated;

