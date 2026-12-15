-- Player search in the top bar: at least 2 letters, up to 8 players (names that start with the text first). Safe to run again.
-- Latest version: supabase/migrations/052_player_search.sql. Public and read-only: only names, avatars and levels.

create extension if not exists pg_trgm;
create index if not exists profiles_username_trgm on public.profiles using gin (lower(username) gin_trgm_ops);

create or replace function public.search_players(p_query text)
returns table (id uuid, username text, avatar text, decoration text, xp int, role text)
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(btrim(coalesce(p_query, '')));
begin
  if length(q) < 2 or length(q) > 32 then return; end if;
  q := replace(replace(replace(q, '\', '\'), '%', '\%'), '_', '\_');  -- letters only, no wildcards
  return query
    select p.id, p.username, p.avatar, p.decoration, p.xp, p.role
    from profiles p
    where lower(p.username) like '%' || q || '%'
    order by (lower(p.username) = q) desc, (lower(p.username) like q || '%') desc, length(p.username), p.username
    limit 8;
end $$;

revoke all on function public.search_players(text) from public;
grant execute on function public.search_players(text) to anon, authenticated;
