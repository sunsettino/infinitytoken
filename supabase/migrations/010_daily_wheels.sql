-- Run once in Supabase SQL Editor: wheels rotate daily at 00:00 UTC (owned = lose on Starter/Elite, 1.00 back on Legend),
-- gifts, mythic avatars. Safe to re-run.

-- =====================================================================
-- ClutchVS – Shop (cosmetics, inventory, wheels). Safe to re-run.
-- Item data is seeded from src/shop/catalog.ts by `npm run gen:shop` (shop_seed.sql).
-- =====================================================================

alter table public.profiles add column if not exists avatar text;
alter table public.profiles add column if not exists decoration text;

-- allow shop purchases in the transaction log
alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check
  check (type in ('deposit','withdraw','entry','refund','payout','admin','shop'));

create table if not exists public.shop_items (
  id text primary key,
  kind text not null check (kind in ('avatar','decoration')),
  name text not null,
  price bigint not null check (price >= 0),
  rarity text not null,
  active boolean not null default true
);

alter table public.shop_items drop constraint if exists shop_items_rarity_check;
alter table public.shop_items add constraint shop_items_rarity_check check (rarity in ('common','rare','epic','mythic','legendary'));

create table if not exists public.wheels (
  id text primary key,
  name text not null,
  price bigint not null check (price > 0),
  active boolean not null default true
);

create table if not exists public.wheel_slots (
  wheel_id text not null references public.wheels(id) on delete cascade,
  item_id text not null references public.shop_items(id) on delete cascade,
  weight int not null check (weight > 0),
  primary key (wheel_id, item_id)
);

create table if not exists public.user_items (
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id text not null references public.shop_items(id) on delete cascade,
  source text not null default 'shop' check (source in ('shop','wheel','gift','admin')),
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table public.shop_items enable row level security;
alter table public.wheels enable row level security;
alter table public.wheel_slots enable row level security;
alter table public.user_items enable row level security;
drop policy if exists "read shop items" on public.shop_items;
create policy "read shop items" on public.shop_items for select using (true);
drop policy if exists "read wheels" on public.wheels;
create policy "read wheels" on public.wheels for select using (true);
drop policy if exists "read wheel slots" on public.wheel_slots;
create policy "read wheel slots" on public.wheel_slots for select using (true);
drop policy if exists "own items" on public.user_items;
create policy "own items" on public.user_items for select using (user_id = auth.uid());
grant select on public.shop_items, public.wheels, public.wheel_slots, public.user_items to anon, authenticated;
grant all on public.shop_items, public.wheels, public.wheel_slots, public.user_items to service_role;

-- buy (or claim, when free) an item
create or replace function public.buy_item(p_item text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); it shop_items;
begin
  select * into it from shop_items where id = p_item and active;
  if it.id is null then raise exception 'Item not available.'; end if;
  if exists(select 1 from user_items where user_id = me and item_id = p_item) then raise exception 'You already own this item.'; end if;
  if it.price > 0 then perform _tx(me, -it.price, 'shop', null, 'Shop: ' || it.name); end if;
  insert into user_items(user_id, item_id, source) values (me, p_item, 'shop');
end $$;

-- equip an owned item (null = back to default)
create or replace function public.equip_item(p_kind text, p_item text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid();
begin
  if p_kind not in ('avatar','decoration') then raise exception 'Invalid slot.'; end if;
  if p_item is not null and not exists(
    select 1 from user_items u join shop_items s on s.id = u.item_id where u.user_id = me and u.item_id = p_item and s.kind = p_kind
  ) then raise exception 'You don''t own this item.'; end if;
  if p_kind = 'avatar' then update profiles set avatar = p_item where id = me;
  else update profiles set decoration = p_item where id = me; end if;
end $$;

-- ---------- daily wheels (rotate at 00:00 UTC) ----------
alter table public.wheels add column if not exists owned_refund bigint not null default 0;
create table if not exists public.wheel_rules (
  wheel_id text not null references public.wheels(id) on delete cascade,
  rarity text not null,
  slots int not null check (slots > 0),
  primary key (wheel_id, rarity)
);
create table if not exists public.wheel_state (id int primary key default 1 check (id = 1), day date not null);
alter table public.wheel_rules enable row level security;
alter table public.wheel_state enable row level security;
drop policy if exists "read wheel rules" on public.wheel_rules;
create policy "read wheel rules" on public.wheel_rules for select using (true);
drop policy if exists "read wheel state" on public.wheel_state;
create policy "read wheel state" on public.wheel_state for select using (true);
grant select on public.wheel_rules, public.wheel_state to anon, authenticated;
grant all on public.wheel_rules, public.wheel_state to service_role;

-- must match WEIGHT in src/shop/catalog.ts
create or replace function public._rarity_weight(p_rarity text) returns int
language sql immutable as $$
  select case p_rarity when 'common' then 40 when 'rare' then 24 when 'epic' then 10 when 'mythic' then 6 else 4 end;
$$;
create or replace function public._rarity_rank(p_rarity text) returns int
language sql immutable as $$
  select case p_rarity when 'common' then 1 when 'rare' then 2 when 'epic' then 3 when 'mythic' then 4 else 5 end;
$$;

-- draws today's wheel contents (once per UTC day; p_force = redraw now)
create or replace function public._rotate_wheels(p_force boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'utc')::date; v_day date;
begin
  select day into v_day from wheel_state where id = 1;
  if not p_force and v_day = v_today then return; end if;
  perform pg_advisory_xact_lock(hashtext('rotate_wheels'));
  select day into v_day from wheel_state where id = 1;          -- re-check after the lock
  if not p_force and v_day = v_today then return; end if;
  delete from wheel_slots;
  insert into wheel_slots(wheel_id, item_id, weight)
    select r.wheel_id, x.id, _rarity_weight(r.rarity)
    from wheel_rules r
    join wheels w on w.id = r.wheel_id and w.active
    cross join lateral (
      select s.id from shop_items s
      where s.active and s.price > 0 and s.rarity = r.rarity
      order by random() limit r.slots
    ) x;
  insert into wheel_state(id, day) values (1, v_today) on conflict (id) do update set day = excluded.day;
end $$;

-- today's wheels for the shop page (anyone can call it; rotates first if a new UTC day started)
create or replace function public.wheels_today() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _rotate_wheels(false);
  return jsonb_build_object(
    'day', (select day from wheel_state where id = 1),
    'slots', coalesce((
      select jsonb_object_agg(wheel_id, slots) from (
        select ws.wheel_id, jsonb_agg(jsonb_build_object('item', ws.item_id, 'weight', ws.weight) order by _rarity_rank(si.rarity), ws.item_id) as slots
        from wheel_slots ws join shop_items si on si.id = ws.item_id
        group by ws.wheel_id
      ) t), '{}'::jsonb));
end $$;

-- spin: weighted pick among ALL of today's slots.
-- New item -> you get it. Already owned -> 'lost', or 'refund' (owned_refund cents back, e.g. Legend Wheel).
drop function if exists public.spin_wheel(text);
create or replace function public.spin_wheel(p_wheel text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); w wheels; v_total int; v_roll numeric; v_item text; v_name text; v_result text;
begin
  perform _rotate_wheels(false);
  select * into w from wheels where id = p_wheel and active;
  if w.id is null then raise exception 'Wheel not available.'; end if;
  perform pg_advisory_xact_lock(hashtext('spin:' || me::text));
  select coalesce(sum(weight), 0) into v_total from wheel_slots where wheel_id = p_wheel;
  if v_total = 0 then raise exception 'This wheel is empty today.'; end if;
  v_roll := random() * v_total;
  select item_id into v_item from (
    select item_id, sum(weight) over (order by item_id) as cum from wheel_slots where wheel_id = p_wheel
  ) t where cum > v_roll order by cum limit 1;
  perform _tx(me, -w.price, 'shop', null, 'Spin: ' || w.name);
  select name into v_name from shop_items where id = v_item;
  if exists(select 1 from user_items where user_id = me and item_id = v_item) then
    if w.owned_refund > 0 then
      perform _tx(me, w.owned_refund, 'refund', null, w.name || ': already owned ' || v_name || ' (refund)');
      v_result := 'refund';
    else
      v_result := 'lost';
    end if;
  else
    insert into user_items(user_id, item_id, source) values (me, v_item, 'wheel');
    perform _notify(me, 'You won ' || v_name || ' from the ' || w.name || '!', '/shop?tab=locker');
    v_result := 'won';
  end if;
  return jsonb_build_object('item', v_item, 'result', v_result, 'refund', case when v_result = 'refund' then w.owned_refund else 0 end);
end $$;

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
revoke all on function public._rotate_wheels(boolean) from public, anon, authenticated;
grant execute on function public.wheels_today() to anon, authenticated;
grant execute on function public.buy_item(text), public.equip_item(text, text), public.spin_wheel(text), public.gift_search(text, text), public.gift_item(text, text) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.user_items; exception when duplicate_object then null; end;
  end if;
end $$;

-- GENERATED by scripts/gen-shop-sql.mjs from src/shop/catalog.ts — do not edit by hand.
insert into public.shop_items (id, kind, name, price, rarity, active) values
  ('av_thumbs_1', 'avatar', 'Thumb Blaze', 0, 'common', true),
  ('av_thumbs_2', 'avatar', 'Thumb Nova', 0, 'common', true),
  ('av_thumbs_3', 'avatar', 'Thumb Echo', 50, 'common', true),
  ('av_thumbs_4', 'avatar', 'Thumb Viper', 50, 'common', true),
  ('av_thumbs_5', 'avatar', 'Thumb Ghost', 50, 'common', true),
  ('av_thumbs_6', 'avatar', 'Thumb Rogue', 50, 'common', true),
  ('av_thumbs_7', 'avatar', 'Thumb Zen', 100, 'rare', true),
  ('av_thumbs_8', 'avatar', 'Thumb Frost', 100, 'rare', true),
  ('av_thumbs_9', 'avatar', 'Thumb Jinx', 100, 'rare', true),
  ('av_thumbs_10', 'avatar', 'Thumb Onyx', 275, 'mythic', true),
  ('av_pixelArt_1', 'avatar', 'Pixel Blaze', 0, 'common', true),
  ('av_pixelArt_2', 'avatar', 'Pixel Nova', 0, 'common', true),
  ('av_pixelArt_3', 'avatar', 'Pixel Echo', 50, 'common', true),
  ('av_pixelArt_4', 'avatar', 'Pixel Viper', 50, 'common', true),
  ('av_pixelArt_5', 'avatar', 'Pixel Ghost', 100, 'rare', true),
  ('av_pixelArt_6', 'avatar', 'Pixel Rogue', 100, 'rare', true),
  ('av_pixelArt_7', 'avatar', 'Pixel Zen', 100, 'rare', true),
  ('av_pixelArt_8', 'avatar', 'Pixel Frost', 200, 'epic', true),
  ('av_pixelArt_9', 'avatar', 'Pixel Jinx', 275, 'mythic', true),
  ('av_pixelArt_10', 'avatar', 'Pixel Onyx', 350, 'legendary', true),
  ('av_bottts_1', 'avatar', 'Bot Blaze', 0, 'common', true),
  ('av_bottts_2', 'avatar', 'Bot Nova', 0, 'common', true),
  ('av_bottts_3', 'avatar', 'Bot Echo', 50, 'common', true),
  ('av_bottts_4', 'avatar', 'Bot Viper', 100, 'rare', true),
  ('av_bottts_5', 'avatar', 'Bot Ghost', 100, 'rare', true),
  ('av_bottts_6', 'avatar', 'Bot Rogue', 100, 'rare', true),
  ('av_bottts_7', 'avatar', 'Bot Zen', 200, 'epic', true),
  ('av_bottts_8', 'avatar', 'Bot Frost', 275, 'mythic', true),
  ('av_bottts_9', 'avatar', 'Bot Jinx', 350, 'legendary', true),
  ('av_bottts_10', 'avatar', 'Bot Onyx', 350, 'legendary', true),
  ('av_lorelei_1', 'avatar', 'Lorelei Blaze', 0, 'common', true),
  ('av_lorelei_2', 'avatar', 'Lorelei Nova', 0, 'common', true),
  ('av_lorelei_3', 'avatar', 'Lorelei Echo', 50, 'common', true),
  ('av_lorelei_4', 'avatar', 'Lorelei Viper', 100, 'rare', true),
  ('av_lorelei_5', 'avatar', 'Lorelei Ghost', 100, 'rare', true),
  ('av_lorelei_6', 'avatar', 'Lorelei Rogue', 100, 'rare', true),
  ('av_lorelei_7', 'avatar', 'Lorelei Zen', 200, 'epic', true),
  ('av_lorelei_8', 'avatar', 'Lorelei Frost', 200, 'epic', true),
  ('av_lorelei_9', 'avatar', 'Lorelei Jinx', 275, 'mythic', true),
  ('av_lorelei_10', 'avatar', 'Lorelei Onyx', 350, 'legendary', true),
  ('av_notionists_1', 'avatar', 'Sketch Blaze', 0, 'common', true),
  ('av_notionists_2', 'avatar', 'Sketch Nova', 0, 'common', true),
  ('av_notionists_3', 'avatar', 'Sketch Echo', 50, 'common', true),
  ('av_notionists_4', 'avatar', 'Sketch Viper', 100, 'rare', true),
  ('av_notionists_5', 'avatar', 'Sketch Ghost', 100, 'rare', true),
  ('av_notionists_6', 'avatar', 'Sketch Rogue', 200, 'epic', true),
  ('av_notionists_7', 'avatar', 'Sketch Zen', 200, 'epic', true),
  ('av_notionists_8', 'avatar', 'Sketch Frost', 275, 'mythic', true),
  ('av_notionists_9', 'avatar', 'Sketch Jinx', 350, 'legendary', true),
  ('av_notionists_10', 'avatar', 'Sketch Onyx', 350, 'legendary', true),
  ('av_openPeeps_1', 'avatar', 'Peep Blaze', 0, 'common', true),
  ('av_openPeeps_2', 'avatar', 'Peep Nova', 0, 'common', true),
  ('av_openPeeps_3', 'avatar', 'Peep Echo', 100, 'rare', true),
  ('av_openPeeps_4', 'avatar', 'Peep Viper', 100, 'rare', true),
  ('av_openPeeps_5', 'avatar', 'Peep Ghost', 100, 'rare', true),
  ('av_openPeeps_6', 'avatar', 'Peep Rogue', 200, 'epic', true),
  ('av_openPeeps_7', 'avatar', 'Peep Zen', 200, 'epic', true),
  ('av_openPeeps_8', 'avatar', 'Peep Frost', 275, 'mythic', true),
  ('av_openPeeps_9', 'avatar', 'Peep Jinx', 350, 'legendary', true),
  ('av_openPeeps_10', 'avatar', 'Peep Onyx', 350, 'legendary', true),
  ('dec_neon_arcs', 'decoration', 'Neon Arcs', 100, 'common', true),
  ('dec_sticker_party', 'decoration', 'Sticker Party', 100, 'common', true),
  ('dec_golden_crown', 'decoration', 'Golden Crown', 100, 'common', true),
  ('dec_pastel_web', 'decoration', 'Pastel Web', 200, 'rare', true),
  ('dec_void_beast', 'decoration', 'Void Beast', 200, 'rare', true),
  ('dec_heartbeat', 'decoration', 'Heartbeat', 200, 'rare', true),
  ('dec_kitsune', 'decoration', 'Kitsune', 300, 'epic', true),
  ('dec_fairy_lights', 'decoration', 'Fairy Lights', 300, 'epic', true),
  ('dec_black_widow', 'decoration', 'Black Widow', 300, 'epic', true),
  ('dec_wildfire', 'decoration', 'Wildfire', 400, 'mythic', true),
  ('dec_ink_blossom', 'decoration', 'Ink Blossom', 550, 'legendary', true),
  ('dec_sakura_tree', 'decoration', 'Sakura Tree', 550, 'legendary', true),
  ('dec_clown_fiesta', 'decoration', 'Clown Fiesta', 550, 'legendary', true)
on conflict (id) do update set kind = excluded.kind, name = excluded.name, price = excluded.price, rarity = excluded.rarity, active = true;

insert into public.wheels (id, name, price, owned_refund, active) values
  ('wheel_starter', 'Starter Wheel', 100, 0, true),
  ('wheel_elite', 'Elite Wheel', 250, 0, true),
  ('wheel_legend', 'Legend Wheel', 500, 100, true)
on conflict (id) do update set name = excluded.name, price = excluded.price, owned_refund = excluded.owned_refund, active = true;
update public.wheels set active = false where id not in ('wheel_starter', 'wheel_elite', 'wheel_legend');

-- daily recipes: how many random items of each rarity every wheel gets
delete from public.wheel_rules;
insert into public.wheel_rules (wheel_id, rarity, slots) values
  ('wheel_starter', 'common', 5),
  ('wheel_starter', 'rare', 3),
  ('wheel_elite', 'rare', 4),
  ('wheel_elite', 'epic', 3),
  ('wheel_elite', 'mythic', 1),
  ('wheel_legend', 'epic', 3),
  ('wheel_legend', 'mythic', 1),
  ('wheel_legend', 'legendary', 4);

-- items no longer in the catalog: refund shop purchases, unequip, then delete
do $$ declare r record; begin
  for r in select u.user_id, s.name, s.price from public.user_items u join public.shop_items s on s.id = u.item_id
           where u.source = 'shop' and s.price > 0 and s.id not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta') loop
    perform public._tx(r.user_id, r.price, 'refund', null, 'Refund: ' || r.name || ' was removed from the shop');
  end loop;
end $$;
update public.profiles set avatar = null where avatar is not null and avatar not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta');
update public.profiles set decoration = null where decoration is not null and decoration not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta');
delete from public.shop_items where id not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta');

-- draw today's wheels with the current catalog
select public._rotate_wheels(true);
