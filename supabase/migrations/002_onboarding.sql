-- Run once in Supabase SQL Editor (adds social-login onboarding). Already included in schema.sql.
-- First-login onboarding (e.g. Discord sign-in): pick a username once (only while it is
-- still the auto-generated player_xxxxxxxx) and set Epic name / region.
create or replace function public.complete_profile(p_username text, p_epic text, p_region text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_current text; v_new text := trim(coalesce(p_username, ''));
begin
  select username into v_current from profiles where id = me;
  if coalesce(trim(p_epic), '') = '' then raise exception 'Epic username is required.'; end if;
  if v_new <> '' and v_new <> v_current then
    if v_current !~ '^player_[0-9a-f]{8}$' then raise exception 'Username can only be chosen once.'; end if;
    if v_new !~ '^[A-Za-z0-9_]{3,16}$' then raise exception 'Username: 3-16 letters, numbers or _.'; end if;
    if v_new ~* '^player_' then raise exception 'Choose a different username.'; end if;
    if exists(select 1 from profiles where lower(username) = lower(v_new) and id <> me) then raise exception 'Username already taken.'; end if;
    update profiles set username = v_new where id = me;
  end if;
  update profiles set epic_name = left(trim(p_epic), 32), region = coalesce(nullif(p_region, ''), region) where id = me;
end $$;

grant execute on function public.complete_profile(text, text, text) to authenticated;
