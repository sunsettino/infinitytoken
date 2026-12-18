-- Who can resolve a dispute (run after 056). Safe to run again.
--  * Owner: every disputed match, including matches they play in.
--  * Admin (staff): every disputed match except their own (they can resolve other staff members' matches).

create or replace function public.admin_resolve(p_match uuid, p_winner int) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; v_admin text;
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  if not is_owner() and exists(select 1 from match_players where match_id = p_match and user_id = auth.uid()) then
    raise exception 'You can''t resolve a match you play in. Ask another staff member.';
  end if;
  select * into m from matches where id = p_match for update;
  if m.status is distinct from 'disputed' then raise exception 'Only disputed matches can be resolved by staff.'; end if;
  select username into v_admin from profiles where id = auth.uid();
  if p_winner = 0 then perform _refund_all(p_match, 'Resolved by staff (' || v_admin || ').');
  else
    perform _sysmsg(p_match, 'Staff (' || v_admin || ') resolved the match.');
    perform _settle(p_match, p_winner);
  end if;
  update match_reports set handled_at = now(), handled_by = auth.uid() where match_id = p_match and handled_at is null;
  perform _admin_log('match_resolved', null, coalesce(m.team1_name, '?') || ' vs ' || coalesce(m.team2_name, '?') || ' · '
    || case p_winner when 0 then 'refund' when 1 then coalesce(m.team1_name, 'team 1') || ' wins' else coalesce(m.team2_name, 'team 2') || ' wins' end);
end $$;

-- staff see the reports of the matches they can resolve (the owner: all of them)
create or replace function public.admin_match_reports(p_matches uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_admin() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'match_id', r.match_id, 'side', r.side, 'category', r.category, 'details', r.details,
             'created_at', r.created_at, 'reporter', pr.username, 'handled', r.handled_at is not null) order by r.created_at)
    from match_reports r join profiles pr on pr.id = r.reporter_id
    where r.match_id = any(p_matches)
      and (is_owner() or not exists (select 1 from match_players mp where mp.match_id = r.match_id and mp.user_id = auth.uid()))
  ), '[]'::jsonb) end
$$;
grant execute on function public.admin_match_reports(uuid[]) to authenticated;
