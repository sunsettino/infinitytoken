-- Run once in Supabase SQL Editor: new decorations, "mythic" rarity, old decorations removed (and refunded). Safe to re-run.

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

-- spin a wheel: weighted random pick among the slots you don't own yet (cosmetics only, never credits)
create or replace function public.spin_wheel(p_wheel text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); w wheels; v_total int; v_roll numeric; v_item text; v_name text;
begin
  select * into w from wheels where id = p_wheel and active;
  if w.id is null then raise exception 'Wheel not available.'; end if;
  perform pg_advisory_xact_lock(hashtext('spin:' || me::text));
  select coalesce(sum(s.weight), 0) into v_total from wheel_slots s
    where s.wheel_id = p_wheel and not exists(select 1 from user_items u where u.user_id = me and u.item_id = s.item_id);
  if v_total = 0 then raise exception 'You already own everything on this wheel.'; end if;
  v_roll := random() * v_total;
  select item_id into v_item from (
    select s.item_id, sum(s.weight) over (order by s.item_id) as cum from wheel_slots s
    where s.wheel_id = p_wheel and not exists(select 1 from user_items u where u.user_id = me and u.item_id = s.item_id)
  ) t where cum > v_roll order by cum limit 1;
  perform _tx(me, -w.price, 'shop', null, 'Spin: ' || w.name);
  insert into user_items(user_id, item_id, source) values (me, v_item, 'wheel');
  select name into v_name from shop_items where id = v_item;
  perform _notify(me, 'You won ' || v_name || ' from the ' || w.name || '!', '/shop?tab=locker');
  return v_item;
end $$;

revoke all on function public.buy_item(text), public.equip_item(text, text), public.spin_wheel(text) from public, anon;
grant execute on function public.buy_item(text), public.equip_item(text, text), public.spin_wheel(text) to authenticated;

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
  ('av_thumbs_10', 'avatar', 'Thumb Onyx', 200, 'epic', true),
  ('av_pixelArt_1', 'avatar', 'Pixel Blaze', 0, 'common', true),
  ('av_pixelArt_2', 'avatar', 'Pixel Nova', 0, 'common', true),
  ('av_pixelArt_3', 'avatar', 'Pixel Echo', 50, 'common', true),
  ('av_pixelArt_4', 'avatar', 'Pixel Viper', 50, 'common', true),
  ('av_pixelArt_5', 'avatar', 'Pixel Ghost', 100, 'rare', true),
  ('av_pixelArt_6', 'avatar', 'Pixel Rogue', 100, 'rare', true),
  ('av_pixelArt_7', 'avatar', 'Pixel Zen', 100, 'rare', true),
  ('av_pixelArt_8', 'avatar', 'Pixel Frost', 200, 'epic', true),
  ('av_pixelArt_9', 'avatar', 'Pixel Jinx', 200, 'epic', true),
  ('av_pixelArt_10', 'avatar', 'Pixel Onyx', 350, 'legendary', true),
  ('av_bottts_1', 'avatar', 'Bot Blaze', 0, 'common', true),
  ('av_bottts_2', 'avatar', 'Bot Nova', 0, 'common', true),
  ('av_bottts_3', 'avatar', 'Bot Echo', 50, 'common', true),
  ('av_bottts_4', 'avatar', 'Bot Viper', 100, 'rare', true),
  ('av_bottts_5', 'avatar', 'Bot Ghost', 100, 'rare', true),
  ('av_bottts_6', 'avatar', 'Bot Rogue', 100, 'rare', true),
  ('av_bottts_7', 'avatar', 'Bot Zen', 200, 'epic', true),
  ('av_bottts_8', 'avatar', 'Bot Frost', 200, 'epic', true),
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
  ('av_lorelei_9', 'avatar', 'Lorelei Jinx', 200, 'epic', true),
  ('av_lorelei_10', 'avatar', 'Lorelei Onyx', 350, 'legendary', true),
  ('av_notionists_1', 'avatar', 'Sketch Blaze', 0, 'common', true),
  ('av_notionists_2', 'avatar', 'Sketch Nova', 0, 'common', true),
  ('av_notionists_3', 'avatar', 'Sketch Echo', 50, 'common', true),
  ('av_notionists_4', 'avatar', 'Sketch Viper', 100, 'rare', true),
  ('av_notionists_5', 'avatar', 'Sketch Ghost', 100, 'rare', true),
  ('av_notionists_6', 'avatar', 'Sketch Rogue', 200, 'epic', true),
  ('av_notionists_7', 'avatar', 'Sketch Zen', 200, 'epic', true),
  ('av_notionists_8', 'avatar', 'Sketch Frost', 200, 'epic', true),
  ('av_notionists_9', 'avatar', 'Sketch Jinx', 350, 'legendary', true),
  ('av_notionists_10', 'avatar', 'Sketch Onyx', 350, 'legendary', true),
  ('av_openPeeps_1', 'avatar', 'Peep Blaze', 0, 'common', true),
  ('av_openPeeps_2', 'avatar', 'Peep Nova', 0, 'common', true),
  ('av_openPeeps_3', 'avatar', 'Peep Echo', 100, 'rare', true),
  ('av_openPeeps_4', 'avatar', 'Peep Viper', 100, 'rare', true),
  ('av_openPeeps_5', 'avatar', 'Peep Ghost', 100, 'rare', true),
  ('av_openPeeps_6', 'avatar', 'Peep Rogue', 200, 'epic', true),
  ('av_openPeeps_7', 'avatar', 'Peep Zen', 200, 'epic', true),
  ('av_openPeeps_8', 'avatar', 'Peep Frost', 200, 'epic', true),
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

insert into public.wheels (id, name, price, active) values
  ('wheel_starter', 'Starter Wheel', 100, true),
  ('wheel_elite', 'Elite Wheel', 250, true),
  ('wheel_legend', 'Legend Wheel', 500, true)
on conflict (id) do update set name = excluded.name, price = excluded.price, active = true;
update public.wheels set active = false where id not in ('wheel_starter', 'wheel_elite', 'wheel_legend');

delete from public.wheel_slots;
insert into public.wheel_slots (wheel_id, item_id, weight) values
  ('wheel_starter', 'av_thumbs_3', 40),
  ('wheel_starter', 'av_pixelArt_3', 40),
  ('wheel_starter', 'av_bottts_3', 40),
  ('wheel_starter', 'av_lorelei_3', 40),
  ('wheel_starter', 'av_thumbs_7', 24),
  ('wheel_starter', 'av_pixelArt_5', 24),
  ('wheel_starter', 'dec_neon_arcs', 40),
  ('wheel_starter', 'dec_sticker_party', 40),
  ('wheel_elite', 'av_lorelei_4', 24),
  ('wheel_elite', 'av_notionists_4', 24),
  ('wheel_elite', 'av_thumbs_10', 10),
  ('wheel_elite', 'av_pixelArt_8', 10),
  ('wheel_elite', 'dec_pastel_web', 24),
  ('wheel_elite', 'dec_heartbeat', 24),
  ('wheel_elite', 'dec_kitsune', 10),
  ('wheel_elite', 'dec_fairy_lights', 10),
  ('wheel_legend', 'av_bottts_7', 10),
  ('wheel_legend', 'av_pixelArt_10', 4),
  ('wheel_legend', 'av_bottts_9', 4),
  ('wheel_legend', 'dec_black_widow', 10),
  ('wheel_legend', 'dec_wildfire', 6),
  ('wheel_legend', 'dec_ink_blossom', 4),
  ('wheel_legend', 'dec_sakura_tree', 4),
  ('wheel_legend', 'dec_clown_fiesta', 4);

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
