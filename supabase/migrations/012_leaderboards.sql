-- Run once in Supabase SQL Editor: new leaderboards.
-- =====================================================================
-- ClutchVS – Leaderboards (top 50). Safe to re-run.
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
      from (select t.user_id, sum(t.amount)::bigint as v from transactions t
            where t.type = 'payout' and t.created_at >= v_since group by t.user_id) x
      join profiles p on p.id = x.user_id
      where x.v > 0
      order by x.v desc, p.username limit 50;
  elsif p_board = 'profit' then
    -- entries paid vs payouts + returned covers/refunds of cancelled matches
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select t.user_id, sum(t.amount)::bigint as v from transactions t
            where t.created_at >= v_since and (t.type in ('entry','payout') or (t.type = 'refund' and t.match_id is not null))
            group by t.user_id) x
      join profiles p on p.id = x.user_id
      order by x.v desc, p.username limit 50;
  elsif p_board = 'wins' then
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select mp.user_id, count(*)::bigint as v from match_players mp join matches m on m.id = mp.match_id
            where m.status = 'completed' and m.winner_side = mp.side and m.completed_at >= v_since group by mp.user_id) x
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
