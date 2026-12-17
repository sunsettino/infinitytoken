-- Announcements: the site's Info → Announcements page mirrors the Discord announcements channel.
-- Safe to run again. Latest version: supabase/migrations/055_announcements.sql.
--
-- Every minute pg_cron calls the "discord" Edge Function (action 'feed'). It reads the latest messages of the channel
-- (secret DISCORD_ADS_CHANNEL_ID), copies their images to the public Storage bucket "announcements" (Discord image
-- links expire after a day) and saves them with announcements_apply(): new and edited messages are updated,
-- messages deleted on Discord are deleted here too. The table is public (anyone can read it, like the channel).

create table if not exists public.announcements (
  id text primary key,                        -- Discord message id (snowflake: newer = bigger)
  author_id text not null,
  author_name text not null,                  -- server nickname, else Discord display name
  author_avatar text,
  content text not null default '',           -- Discord markdown
  attachments jsonb not null default '[]',    -- [{ id, url, filename, content_type, width, height }]
  embeds jsonb not null default '[]',         -- Discord embeds (cards), image links already copied
  mentions jsonb not null default '{}',       -- { users: {id: name}, roles: {id: {name, color}}, channels: {id: name} }
  files text[] not null default '{}',         -- Storage paths of the copied images (deleted with the message)
  created_at timestamptz not null,
  edited_at timestamptz,
  synced_at timestamptz not null default now()
);
alter table public.announcements add column if not exists files text[] not null default '{}';
create index if not exists announcements_created on public.announcements (created_at desc);
alter table public.announcements enable row level security;
revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to anon, authenticated;
grant all on public.announcements to service_role;
drop policy if exists "announcements are public" on public.announcements;
create policy "announcements are public" on public.announcements for select using (true);

-- live updates on the page (new posts show up without reloading)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'announcements') then
    alter publication supabase_realtime add table public.announcements;
  end if;
end $$;

-- public bucket for the copied images
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('announcements', 'announcements', true) on conflict (id) do update set public = true;
  end if;
end $$;

-- one row: when the last sync ran (the function is public, this stops anyone from hammering Discord through it)
create table if not exists public.announcements_sync (id int primary key default 1 check (id = 1), last_at timestamptz);
insert into public.announcements_sync (id, last_at) values (1, null) on conflict do nothing;
alter table public.announcements_sync enable row level security;
revoke all on public.announcements_sync from anon, authenticated;

create or replace function public.announcements_sync_due() returns boolean
language plpgsql security definer set search_path = public as $$
declare v boolean;
begin
  update announcements_sync set last_at = now() where id = 1 and (last_at is null or last_at < now() - interval '45 seconds')
  returning true into v;
  return coalesce(v, false);
end $$;

-- what we already have for these messages (the function skips copying images again)
create or replace function public.announcements_known(p_ids text[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(id, jsonb_build_object('author_name', author_name, 'author_avatar', author_avatar, 'content', content,
    'attachments', attachments, 'embeds', embeds, 'mentions', mentions, 'files', files, 'edited_at', edited_at)), '{}')
  from announcements where id = any(p_ids)
$$;

-- p_ids: ids of the newest messages of the channel (up to 100); p_rows: the new or changed ones among them.
-- p_complete: the channel has no older messages. Messages in that range that are no longer on Discord were deleted there, so they go here too.
-- p_keep: only the newest p_keep posts stay on the site (older ones are removed, so the page doesn't fill up).
-- Returns the Storage paths that are no longer used (the function deletes those files).
drop function if exists public.announcements_apply(jsonb, boolean);
drop function if exists public.announcements_apply(text[], jsonb, boolean);
create or replace function public.announcements_apply(p_ids text[], p_rows jsonb, p_complete boolean default false, p_keep int default 30) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ids text[] := coalesce(p_ids, '{}'); v_oldest numeric; v_gone text[];
begin
  select min(x::numeric) into v_oldest from unnest(v_ids) x;
  -- deleted on Discord
  with d as (
    delete from announcements a
    where not (a.id = any(v_ids))
      and ((v_oldest is not null and a.id::numeric >= v_oldest) or p_complete)
    returning a.files
  )
  select coalesce(array_agg(f), '{}') into v_gone from d, unnest(d.files) f;
  -- edited messages: files they no longer use
  v_gone := v_gone || coalesce((
    select array_agg(f) from announcements a
    join jsonb_array_elements(coalesce(p_rows, '[]')) r on r->>'id' = a.id, unnest(a.files) f
    where not (f = any(coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(r->'files', '[]')) x), '{}')))
  ), '{}');
  insert into announcements (id, author_id, author_name, author_avatar, content, attachments, embeds, mentions, files, created_at, edited_at, synced_at)
  select r->>'id', coalesce(r->>'author_id', ''), left(coalesce(r->>'author_name', '?'), 80), r->>'author_avatar', left(coalesce(r->>'content', ''), 6000),
         coalesce(r->'attachments', '[]'), coalesce(r->'embeds', '[]'), coalesce(r->'mentions', '{}'),
         coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(r->'files', '[]')) x), '{}'),
         (r->>'created_at')::timestamptz, nullif(r->>'edited_at', '')::timestamptz, now()
  from jsonb_array_elements(coalesce(p_rows, '[]')) r
  on conflict (id) do update set author_name = excluded.author_name, author_avatar = excluded.author_avatar, content = excluded.content,
    attachments = excluded.attachments, embeds = excluded.embeds, mentions = excluded.mentions, files = excluded.files,
    edited_at = excluded.edited_at, synced_at = now();
  -- keep only the newest posts
  with d as (
    delete from announcements a
    where a.id not in (select id from announcements order by created_at desc, id::numeric desc limit greatest(coalesce(p_keep, 30), 1))
    returning a.files
  )
  select v_gone || coalesce(array_agg(f), '{}') into v_gone from d, unnest(d.files) f;
  return to_jsonb(v_gone);
end $$;

revoke all on function public.announcements_sync_due(), public.announcements_known(text[]), public.announcements_apply(text[], jsonb, boolean, int) from public, anon, authenticated;
grant execute on function public.announcements_sync_due(), public.announcements_known(text[]), public.announcements_apply(text[], jsonb, boolean, int) to service_role;

-- every minute
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.unschedule(jobid) from cron.job where jobname = 'discord-feed';
select cron.schedule('discord-feed', '* * * * *', $cron$
  select net.http_post(
    url := 'https://qygguouphtbpfleyivjt.supabase.co/functions/v1/discord',
    body := '{"action":"feed"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb
  )
$cron$);
