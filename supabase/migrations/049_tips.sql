-- Tips: send tokens from your balance to another player (Tip button on the player card and the profile).
-- Safe to run again. Latest version: supabase/migrations/049_tips.sql.
--
--   * 0.10 to 500 tokens per tip, at most 20 tips per hour, never to yourself;
--   * fee: you pay the amount, the player receives the rest; 10%, 5% with VIP, 1% with VIP+ (vip.sql); kept by the site;
--   * optional short message (80 characters, banned words hidden like in the chat);
--   * both sides get a "tip" transaction in their wallet history, the receiver gets a notification;
--   * tips don't count in wins, earnings or leaderboards.

alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check
  check (type in ('deposit','withdraw','entry','refund','payout','admin','shop','bonus','tip'));

create or replace function public.send_tip(p_to uuid, p_amount bigint, p_message text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_me text; v_to text; v_msg text; v_amt text; v_fee bigint; v_net bigint; v_pct int := 10;
begin
  if p_amount is null or p_amount < 10 then raise exception 'The smallest tip is 0.10 tokens.'; end if;
  if p_amount > 50000 then raise exception 'The biggest tip is 500 tokens.'; end if;
  if p_to = me then raise exception 'You can''t tip yourself.'; end if;
  select username into v_to from profiles where id = p_to;
  if v_to is null then raise exception 'Player not found.'; end if;
  perform pg_advisory_xact_lock(hashtext('tip:' || me::text));
  if (select count(*) from transactions where user_id = me and type = 'tip' and amount < 0 and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You sent 20 tips in the last hour. Try again later.';
  end if;
  if coalesce((select balance from wallets where user_id = me), 0) < p_amount then raise exception 'You don''t have enough tokens for this tip.'; end if;
  v_msg := nullif(left(btrim(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g')), 80), '');
  if v_msg is not null then
    begin v_msg := _mod_censor(v_msg); exception when undefined_function then null; end;
  end if;
  select username into v_me from profiles where id = me;
  begin v_pct := case _vip_tier(me) when 'vip_plus' then 1 when 'vip' then 5 else 10 end;
  exception when undefined_function then v_pct := 10; end;  -- vip.sql not installed yet
  v_fee := round(p_amount * v_pct / 100.0);
  v_net := p_amount - v_fee;
  v_amt := to_char(v_net / 100.0, 'FM999999990.00');
  perform _tx(me, -p_amount, 'tip', null, 'Tip to ' || v_to || ' (' || v_pct || '% fee ' || to_char(v_fee / 100.0, 'FM999999990.00') || ')' || coalesce(': ' || v_msg, ''));
  perform _tx(p_to, v_net, 'tip', null, 'Tip from ' || v_me || coalesce(': ' || v_msg, ''));
  perform _notify(p_to, '💸 ' || v_me || ' tipped you ' || v_amt || ' tokens' || coalesce(': "' || v_msg || '"', '!'), '/dashboard?tab=wallet');
end $$;

revoke all on function public.send_tip(uuid, bigint, text) from public, anon;
grant execute on function public.send_tip(uuid, bigint, text) to authenticated;
