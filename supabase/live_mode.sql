-- Test mode off: tokens can only be bought with real payments (USDC on Solana).
-- Run once in Supabase -> SQL Editor (part of migrations/037_live_mode.sql). Safe to run again.

-- no more free test tokens: neither the "Add test tokens" deposit nor the signup bonus
update public.settings set value = 'false' where key = 'demo_deposits';

-- demo_deposit can never add tokens again, whatever the settings say
create or replace function public.demo_deposit(p_amount bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Test deposits are disabled.';
end $$;
revoke all on function public.demo_deposit(bigint) from public, anon, authenticated;
