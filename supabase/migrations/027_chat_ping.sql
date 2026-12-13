-- 027: chat messages show up for the other player right away (live ping on every new chat message).
-- Run once in Supabase -> SQL Editor. Safe to run again. Needs 021_match_privacy (live_pings).

-- chat: realtime with row security on match_messages may not reach every player, so each new message
-- also touches live_pings (public, no content) and the site refetches the chat it has open
create or replace function public._ping_chat() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into live_pings(topic, at) values ('chat', now())
    on conflict (topic) do update set at = excluded.at;
  return null;
end $$;
revoke all on function public._ping_chat() from public, anon, authenticated;
drop trigger if exists ping_chat on public.match_messages;
create trigger ping_chat after insert on public.match_messages
  for each statement execute function public._ping_chat();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.live_pings; exception when duplicate_object then null; end;
  end if;
end $$;
