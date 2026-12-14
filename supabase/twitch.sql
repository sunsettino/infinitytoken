-- Twitch: players link Twitch (Supabase Auth "twitch" identity); a red LIVE tag shows while they are streaming.
-- Safe to run again. Latest version: supabase/migrations/048_twitch.sql.
--
-- The "twitch" Edge Function runs every minute (pg_cron): it reads the linked Twitch accounts (twitch_accounts),
-- asks the Twitch API which of them are live right now, and replaces the contents of twitch_live (twitch_set_live).
-- twitch_live is public (anyone can see who is live, like on Twitch itself).

create table if not exists public.twitch_live (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  login text not null,          -- twitch.tv/<login>
  title text,
  viewers int,
  started_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.twitch_live enable row level security;
revoke all on public.twitch_live from anon, authenticated;
grant select on public.twitch_live to anon, authenticated;
grant all on public.twitch_live to service_role;
drop policy if exists "live is public" on public.twitch_live;
create policy "live is public" on public.twitch_live for select to anon, authenticated using (true);

-- one row: when the last sync ran (stops anyone from hammering the Twitch API through the function)
create table if not exists public.twitch_sync (id int primary key default 1 check (id = 1), last_at timestamptz not null default '-infinity');
insert into public.twitch_sync (id) values (1) on conflict do nothing;
alter table public.twitch_sync enable row level security;
revoke all on public.twitch_sync from anon, authenticated;

-- true (and the clock is moved) when the last sync is at least 30 seconds old
create or replace function public.twitch_sync_due() returns boolean
language sql security definer set search_path = public as $$
  with u as (update twitch_sync set last_at = now() where id = 1 and last_at < now() - interval '30 seconds' returning 1)
  select exists (select 1 from u);
$$;

-- every linked Twitch account (Twitch user id = the identity's provider id)
create or replace function public.twitch_accounts() returns table (user_id uuid, twitch_id text)
language sql stable security definer set search_path = public as $$
  select i.user_id, coalesce(i.provider_id, i.identity_data->>'sub', i.identity_data->>'provider_id')
  from auth.identities i join profiles p on p.id = i.user_id
  where i.provider = 'twitch';
$$;

-- p = [{user_id, login, title, viewers, started_at}, …]: exactly who is live now
create or replace function public.twitch_set_live(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  delete from twitch_live where user_id not in (select (x->>'user_id')::uuid from jsonb_array_elements(coalesce(p, '[]'::jsonb)) x);
  insert into twitch_live (user_id, login, title, viewers, started_at, updated_at)
  select (x->>'user_id')::uuid, x->>'login', left(x->>'title', 140), (x->>'viewers')::int, (x->>'started_at')::timestamptz, now()
  from jsonb_array_elements(coalesce(p, '[]'::jsonb)) x
  where exists (select 1 from profiles where id = (x->>'user_id')::uuid)
  on conflict (user_id) do update set login = excluded.login, title = excluded.title, viewers = excluded.viewers, started_at = excluded.started_at, updated_at = now();
  select count(*) into v from twitch_live;
  return v;
end $$;

-- unlinking Twitch removes the LIVE tag straight away
create or replace function public.twitch_unlinked() returns void
language sql security definer set search_path = public as $$
  delete from twitch_live where user_id = auth.uid() and not exists (select 1 from auth.identities where user_id = auth.uid() and provider = 'twitch');
$$;

revoke all on function public.twitch_sync_due(), public.twitch_accounts(), public.twitch_set_live(jsonb), public.twitch_unlinked() from public, anon, authenticated;
grant execute on function public.twitch_sync_due(), public.twitch_accounts(), public.twitch_set_live(jsonb) to service_role;
grant execute on function public.twitch_unlinked() to authenticated;

-- every minute
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.unschedule(jobid) from cron.job where jobname = 'twitch-live';
select cron.schedule('twitch-live', '* * * * *', $cron$
  select net.http_post(
    url := 'https://qygguouphtbpfleyivjt.supabase.co/functions/v1/twitch',
    body := '{"action":"sync"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb
  )
$cron$);
