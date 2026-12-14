-- 039: players' titles (the tag under the username) shown in matches.
-- Run once in Supabase -> SQL Editor. Safe to run again. Only changes what the match view returns for each player.

create or replace view public.match_feed with (security_barrier = true) as
select
  m.id, m.game, m.mode, m.team_size, m.region, m.platform, m.first_to, m.entry_fee, m.map_code, m.notes, m.status,
  case when v.revealed then m.creator_id end as creator_id,
  case when v.revealed then m.team1_id end as team1_id,
  m.team2_id,
  case when v.revealed then m.team1_name else '' end as team1_name,
  m.team2_name,
  m.report1, m.report2, m.cancel1, m.cancel2, m.winner_side, m.created_at, m.accepted_at, m.completed_at,
  v.revealed,
  coalesce(case when v.revealed then p.players else p.hidden end, '[]'::jsonb) as players,
  case when v.revealed then coalesce(p.ids, '{}') else '{}'::uuid[] end as player_ids
from public.matches m
cross join lateral (
  select (m.status <> 'open' or public.is_admin() or public._is_match_member(m.id)) as revealed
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

grant select on public.match_feed to anon, authenticated;
