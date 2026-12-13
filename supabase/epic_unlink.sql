-- Epic Games unlink: costs 1.49 tokens (paid from the wallet). Run after shop.sql.
-- A linked Epic account can't be swapped for a different one without unlinking first:
-- re-linking the SAME Epic account (expired session) stays free.

create or replace function public._epic_unlink_price() returns bigint
language sql immutable as $$ select 149::bigint $$;

create or replace function public._epic_no_swap() returns trigger
language plpgsql as $$
begin
  if old.epic_account_id is not null and new.epic_account_id is not null
     and new.epic_account_id <> old.epic_account_id then
    raise exception 'You already have an Epic Games account linked. Unlink it first (Dashboard → Linked accounts, 1.49 tokens) to link a different one.';
  end if;
  return new;
end $$;

drop trigger if exists profiles_epic_no_swap on public.profiles;
create trigger profiles_epic_no_swap before update of epic_account_id on public.profiles
  for each row execute function public._epic_no_swap();

create or replace function public.unlink_epic() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_acc text; v_name text;
begin
  select epic_account_id, epic_name into v_acc, v_name from profiles where id = me for update;
  if v_acc is null then raise exception 'No Epic Games account is linked.'; end if;
  if _busy(me) then raise exception 'Finish or cancel your active match before unlinking Epic Games.'; end if;
  perform _tx(me, -_epic_unlink_price(), 'shop', null, 'Unlink Epic Games (' || coalesce(nullif(v_name, ''), 'account') || ')');
  update profiles set epic_account_id = null, epic_name = '', epic_synced_at = null where id = me;
  delete from epic_tokens where user_id = me;
end $$;

revoke all on function public.unlink_epic() from public, anon;
grant execute on function public.unlink_epic() to authenticated;
