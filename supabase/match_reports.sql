-- Latest version: supabase/migrations/056_match_reports.sql (same content).
-- Match room rules. Safe to run again.
--  * A LOSS can be reported only 3 minutes after the match started (stops instant win trading).
--  * Staff resolve only DISPUTED matches. Admins never their own match; the owner can resolve any (057).
--  * Players can REPORT a live match (cheating, toxic, match fixing, other): it goes to dispute and staff
--    see the reason in Admin → Matches.

-- ---------- report the result: no loss in the first 3 minutes ----------
create or replace function public.report_result(p_match uuid, p_report text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); m matches; v_side int; v_other text; v_name text; v_team text; p record; v_wait int;
begin
  if p_report not in ('win','loss') then raise exception 'Invalid report.'; end if;
  select * into m from matches where id = p_match for update;
  if m.status is distinct from 'in_progress' then raise exception 'Match is not in progress.'; end if;
  select side into v_side from match_players where match_id = p_match and user_id = me;
  if v_side is null then raise exception 'You are not in this match.'; end if;
  if (case when v_side = 1 then m.report1 else m.report2 end) is not null then raise exception 'Your team already reported.'; end if;
  if p_report = 'loss' then
    v_wait := ceil(extract(epoch from (coalesce(m.accepted_at, m.created_at) + interval '3 minutes' - now())))::int;
    if v_wait > 0 then
      raise exception 'You can report a loss 3 minutes after the match starts (in % s).', v_wait;
    end if;
  end if;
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

-- ---------- staff: only disputes, never their own match ----------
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

-- ---------- player reports ----------
create table if not exists public.match_reports (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  side int not null check (side in (1,2)),
  category text not null check (category in ('cheating','toxic','match_fixing','other')),
  details text not null default '',
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references public.profiles(id) on delete set null,
  unique (match_id, reporter_id)
);
create index if not exists match_reports_match on public.match_reports (match_id);
alter table public.match_reports enable row level security;
revoke all on public.match_reports from anon, authenticated;
grant all on public.match_reports to service_role;

create or replace function public._report_label(p text) returns text
language sql immutable as $$
  select case p when 'cheating' then 'Cheat / hack' when 'toxic' then 'Toxic behaviour' when 'match_fixing' then 'Match fixing / collusion' else 'Other' end
$$;

-- a player reports the match they play in: a live match goes to dispute (funds stay in escrow until staff decide)
create or replace function public.report_match(p_match uuid, p_category text, p_details text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); m matches; v_side int; v_name text; v_details text := left(btrim(coalesce(p_details, '')), 500); p record;
begin
  if p_category not in ('cheating','toxic','match_fixing','other') then raise exception 'Pick a reason.'; end if;
  if p_category = 'other' and length(v_details) < 10 then raise exception 'Tell us what happened (at least 10 characters).'; end if;
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.'; end if;
  select side into v_side from match_players where match_id = p_match and user_id = me;
  if v_side is null then raise exception 'Only the players of this match can report it.'; end if;
  if m.status not in ('in_progress','disputed') then raise exception 'You can report a match only while it is being played or reviewed.'; end if;
  if exists (select 1 from match_reports where match_id = p_match and reporter_id = me) then raise exception 'You already reported this match.'; end if;
  insert into match_reports (match_id, reporter_id, side, category, details) values (p_match, me, v_side, p_category, v_details);
  select username into v_name from profiles where id = me;
  if m.status = 'in_progress' then
    update matches set status = 'disputed' where id = p_match;
    perform _sysmsg(p_match, v_name || ' reported the match (' || _report_label(p_category) || '). Match is now DISPUTED: post your proof (clips/screenshots) and wait for staff.');
    for p in select user_id from match_players where match_id = p_match and user_id <> me loop
      perform _notify(p.user_id, 'Your match was reported and is now under review.', '/match/' || p_match);
    end loop;
  else
    perform _sysmsg(p_match, v_name || ' added a report (' || _report_label(p_category) || ') for the staff.');
  end if;
end $$;

-- staff: the reports of these matches, for the match room and Admin → Matches (never their own match)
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

revoke all on function public.report_match(uuid, text, text), public.admin_match_reports(uuid[]) from public, anon;
grant execute on function public.report_match(uuid, text, text), public.admin_match_reports(uuid[]) to authenticated;
