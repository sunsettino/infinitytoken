-- Run once in Supabase SQL Editor: Discord name on hover in the player popup.

-- ---------- player card (leaderboard popup) ----------
-- p_period: 'all' | 'week' | 'month'. Head-to-head is from the caller's point of view.
create or replace function public.player_stats(p_user uuid, p_period text default 'all') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := case p_period
    when 'week' then date_trunc('week', now() at time zone 'utc') at time zone 'utc'
    when 'month' then date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    else '-infinity'::timestamptz end;
  p profiles; r record; v_run int := 0; v_best int := 0;
  v_wins int := 0; v_losses int := 0; v_earned bigint; v_wagered bigint; v_profit bigint;
  v_me uuid := auth.uid(); h_w int := 0; h_l int := 0; h_profit bigint := 0; v_discord boolean := false; v_discord_id text; v_discord_name text; v_discord_user text;
begin
  select * into p from profiles where id = p_user;
  if p.id is null then raise exception 'Player not found.'; end if;
  -- results in time order -> W/L and win streaks
  for r in select (m.winner_side = mp.side) as won from match_players mp join matches m on m.id = mp.match_id
           where mp.user_id = p_user and m.status = 'completed' and m.completed_at >= v_since order by m.completed_at loop
    if r.won then v_wins := v_wins + 1; v_run := v_run + 1; v_best := greatest(v_best, v_run);
    else v_losses := v_losses + 1; v_run := 0; end if;
  end loop;
  select coalesce(sum(amount) filter (where type = 'payout'), 0),
         coalesce(-sum(amount) filter (where type = 'entry'), 0),
         coalesce(sum(amount) filter (where type in ('entry','payout') or (type = 'refund' and match_id is not null)), 0)
    into v_earned, v_wagered, v_profit
  from transactions where user_id = p_user and created_at >= v_since;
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
    'id', p.id, 'username', p.username, 'role', p.role, 'avatar', p.avatar, 'decoration', p.decoration,
    'epic_name', case when p.epic_account_id is not null then p.epic_name end, 'discord', v_discord, 'discord_id', v_discord_id, 'discord_name', v_discord_name, 'discord_username', regexp_replace(coalesce(v_discord_user, ''), '#0$', ''),
    'xp', p.xp, 'joined', p.created_at,
    'wins', v_wins, 'losses', v_losses, 'best_streak', v_best, 'current_streak', v_run,
    'earned', v_earned, 'wagered', v_wagered, 'profit', v_profit,
    'h2h', case when v_me is null then null when v_me = p_user then jsonb_build_object('self', true)
           else jsonb_build_object('wins', h_w, 'losses', h_l, 'profit', h_profit) end);
end $$;
grant execute on function public.player_stats(uuid, text) to anon, authenticated;
