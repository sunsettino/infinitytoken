-- Run once in Supabase SQL Editor: Gift to Friend.

-- gifts: search players and see who already owns the item
create or replace function public.gift_search(p_item text, p_query text)
returns table(id uuid, username text, avatar text, decoration text, owned boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _uid();
  if length(trim(coalesce(p_query, ''))) < 2 then return; end if;
  return query
    select p.id, p.username, p.avatar, p.decoration,
           exists(select 1 from user_items u where u.user_id = p.id and u.item_id = p_item)
    from profiles p
    where p.username ilike '%' || trim(p_query) || '%' and p.id <> auth.uid()
    order by (lower(p.username) = lower(trim(p_query))) desc, p.username
    limit 10;
end $$;

-- buy an item for another player (you pay, they get it)
create or replace function public.gift_item(p_item text, p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); it shop_items; v_to uuid; v_to_name text; v_me text;
begin
  select * into it from shop_items where id = p_item and active;
  if it.id is null then raise exception 'Item not available.'; end if;
  if it.price = 0 then raise exception 'Free items can''t be gifted — your friend can claim it.'; end if;
  select id, username into v_to, v_to_name from profiles where lower(username) = lower(trim(p_username));
  if v_to is null then raise exception 'Player not found.'; end if;
  if v_to = me then raise exception 'You can''t gift yourself.'; end if;
  perform pg_advisory_xact_lock(hashtext('gift:' || v_to::text || p_item));
  if exists(select 1 from user_items where user_id = v_to and item_id = p_item) then raise exception '% already owns %.', v_to_name, it.name; end if;
  perform _tx(me, -it.price, 'shop', null, 'Gift: ' || it.name || ' to ' || v_to_name);
  insert into user_items(user_id, item_id, source) values (v_to, p_item, 'gift');
  select username into v_me from profiles where id = me;
  perform _notify(v_to, '🎁 ' || v_me || ' gifted you ' || it.name || '!', '/shop?tab=locker');
end $$;

revoke all on function public.buy_item(text), public.equip_item(text, text), public.spin_wheel(text), public.gift_search(text, text), public.gift_item(text, text) from public, anon;
grant execute on function public.buy_item(text), public.equip_item(text, text), public.spin_wheel(text), public.gift_search(text, text), public.gift_item(text, text) to authenticated;
