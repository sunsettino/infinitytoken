-- Run once in Supabase SQL Editor: only the owner can adjust balances; q7i becomes owner.
create or replace function public.admin_adjust_balance(p_user uuid, p_amount bigint, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_admin text;
begin
  if not is_owner() then raise exception 'Only the owner can adjust balances.'; end if;
  if p_amount = 0 then raise exception 'Invalid amount.'; end if;
  select username into v_admin from profiles where id = auth.uid();
  perform _tx(p_user, p_amount, 'admin', null, coalesce(nullif(p_note,''), 'Manual adjustment') || ' (by ' || v_admin || ')');
end $$;

update public.profiles set role = 'owner' where lower(username) = 'q7i';
