-- Run once in Supabase SQL Editor: Cover / Take win, chat OWNER/MOD tags,

-- admins can't resolve their own matches, Build Fight 1v1 only, min entry 0.50.


-- cover / take win + chat staff tags (added later; safe to re-run)
alter table public.match_players add column if not exists paid_by uuid references public.profiles(id) on delete set null;
alter table public.match_players add column if not exists take_win boolean not null default false;
alter table public.match_messages add column if not exists tag text check (tag in ('owner','mod'));



-- old signatures (replaced by versions with cover parameters)
drop function if exists public._check_roster(uuid, int, uuid, uuid[], bigint);
drop function if exists public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[]);
drop function if exists public.join_match(uuid, uuid, uuid[]);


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
  for r in select p.id, p.username, p.epic_name, w.balance from profiles p join wallets w on w.user_id = p.id where p.id = any(v_ids) loop
    if _busy(r.id) then raise exception '% is already in an active match.', r.username; end if;
    v_need := case when r.id = p_me then p_fee * (1 + cardinality(v_covers)) when r.id = any(v_covers) then 0 else p_fee end;
    if r.balance < v_need then raise exception '% doesn''t have enough balance.', r.username; end if;
    if r.epic_name = '' then raise exception '% must set an Epic username first.', r.username; end if;
  end loop;
  return v_name;
end $$;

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

create or replace function public.create_match(
  p_game text, p_mode text, p_team_size int, p_region text, p_platform text, p_first_to int,
  p_entry_fee bigint, p_map_code text, p_notes text, p_team uuid, p_roster uuid[],
  p_covers uuid[] default '{}', p_take_win uuid[] default '{}'
) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_id uuid; v_ids uuid[]; v_map text := _map_code(p_mode, p_team_size);
begin
  if p_game <> 'fortnite' then raise exception 'This game is not available yet.'; end if;
  if p_team_size not between 1 and 4 then raise exception 'Invalid team size.'; end if;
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
  perform _sysmsg(p_match, v_name || ' accepted the match. ' || m.team1_name || ' hosts the lobby: open map ' || m.map_code || ' and share the private match here. First to ' || m.first_to || '. Good luck!');
  for p in select user_id from match_players where match_id = p_match loop
    perform _notify(p.user_id, 'Match found: ' || m.team1_name || ' vs ' || v_name || ' (' || m.mode || '). Go to the match room.', '/match/' || p_match);
  end loop;
end $$;

create or replace function public.send_message(p_match uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_role text; v_player boolean; v_tag text; v_body text := left(trim(coalesce(p_body,'')), 500);
begin
  if v_body = '' then return; end if;
  select username, role into v_name, v_role from profiles where id = me;
  v_player := exists(select 1 from match_players where match_id = p_match and user_id = me);
  if not v_player and v_role not in ('admin','owner') then raise exception 'You are not in this match.'; end if;
  v_tag := case when v_role = 'owner' then 'owner' when v_role = 'admin' and not v_player then 'mod' end;
  insert into match_messages(match_id, user_id, username, body, tag) values (p_match, me, v_name, v_body, v_tag);
end $$;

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

revoke all on function public._check_roster(uuid, int, uuid, uuid[], bigint, uuid[]), public._add_players(uuid, uuid[], int, uuid, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[], uuid[], uuid[]), public.join_match(uuid, uuid, uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.create_match(text, text, int, text, text, int, bigint, text, text, uuid, uuid[], uuid[], uuid[]), public.join_match(uuid, uuid, uuid[], uuid[], uuid[]) to authenticated;

