-- Home page: site totals, #1 player per mode and the latest wins (the scrolling winners bar). Safe to run again.
-- Latest version: supabase/migrations/051_home.sql. Read-only and public: only names, avatars, amounts and modes.

create index if not exists transactions_payout_recent on public.transactions (created_at desc) where type = 'payout';

-- totals for the hero card + the player with the most wins in each mode
create or replace function public.home_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'paid_out', coalesce((select sum(amount) from transactions where type = 'payout'), 0),
    'players', (select count(*) from profiles),
    'matches', (select count(*) from matches where status = 'completed'),
    'live', (select count(*) from matches where status in ('in_progress', 'disputed')),
    'open', (select count(*) from matches where status = 'open'),
    'top_by_mode', coalesce((
      select jsonb_object_agg(mode, jsonb_build_object('username', username, 'avatar', avatar, 'decoration', decoration, 'user_id', user_id, 'wins', wins))
      from (
        select distinct on (m.mode) m.mode, p.id as user_id, p.username, p.avatar, p.decoration, count(*) as wins
        from matches m
        join match_players mp on mp.match_id = m.id and mp.side = m.winner_side
        join profiles p on p.id = mp.user_id
        where m.status = 'completed'
        group by m.mode, p.id, p.username, p.avatar, p.decoration
        order by m.mode, count(*) desc, p.username
      ) t), '{}'::jsonb)
  );
$$;

-- the latest prizes paid (newest first)
create or replace function public.recent_wins(p_limit int default 20)
returns table (user_id uuid, username text, avatar text, decoration text, amount bigint, mode text, team_size int, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.avatar, p.decoration, t.amount, m.mode, m.team_size, t.created_at
  from transactions t
  join matches m on m.id = t.match_id
  join profiles p on p.id = t.user_id
  where t.type = 'payout' and m.status = 'completed'
  order by t.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.home_stats(), public.recent_wins(int) from public;
grant execute on function public.home_stats(), public.recent_wins(int) to anon, authenticated;
