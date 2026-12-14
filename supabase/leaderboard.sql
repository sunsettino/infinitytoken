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
