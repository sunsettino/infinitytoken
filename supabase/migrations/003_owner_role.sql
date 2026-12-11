-- Run once in Supabase SQL Editor. Allows the 'owner' role on existing databases
-- (the original profiles table was created when only 'user'/'admin' existed).
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('user','admin','owner'));
revoke execute on function public.complete_profile(text, text, text) from public, anon;

-- make the site owner
update public.profiles set role = 'owner' where lower(username) = 'sunset';
