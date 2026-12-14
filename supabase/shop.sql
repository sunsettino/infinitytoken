-- =====================================================================
-- ClutchVS – Shop (cosmetics, inventory, wheels). Safe to re-run.
-- Item data is seeded from src/shop/catalog.ts by `npm run gen:shop` (shop_seed.sql).
-- =====================================================================

alter table public.profiles add column if not exists avatar text;
alter table public.profiles add column if not exists decoration text;
-- equipped title: a shop item id, or 'custom' (then title_text/title_color hold the player's own title)
alter table public.profiles add column if not exists title text;
alter table public.profiles add column if not exists title_text text;
alter table public.profiles add column if not exists title_color text;
alter table public.profiles add column if not exists title_glow boolean;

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

alter table public.shop_items drop constraint if exists shop_items_kind_check;
alter table public.shop_items add constraint shop_items_kind_check check (kind in ('avatar','decoration','title','sticker'));
alter table public.shop_items drop constraint if exists shop_items_rarity_check;
alter table public.shop_items add constraint shop_items_rarity_check check (rarity in ('common','rare','epic','mythic','legendary','special','fan'));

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
  if p_kind not in ('avatar','decoration','title') then raise exception 'Invalid slot.'; end if;
  if p_item is not null and not exists(
    select 1 from user_items u join shop_items s on s.id = u.item_id where u.user_id = me and u.item_id = p_item and s.kind = p_kind
  ) then raise exception 'You don''t own this item.'; end if;
  if p_kind = 'avatar' then update profiles set avatar = p_item where id = me;
  elsif p_kind = 'title' then update profiles set title = p_item, title_text = null, title_color = null, title_glow = null where id = me;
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
  -- scaled by 33 so the Legend Wheel's special slot is exactly 1% (16 of 1600)
  select case p_rarity when 'common' then 1320 when 'rare' then 792 when 'epic' then 330 when 'mythic' then 198 when 'special' then 16 when 'fan' then 0 else 132 end;
$$;
create or replace function public._rarity_rank(p_rarity text) returns int
language sql immutable as $$
  select case p_rarity when 'common' then 1 when 'rare' then 2 when 'epic' then 3 when 'mythic' then 4 when 'special' then 6 when 'fan' then 7 else 5 end;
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
  -- "where true": Supabase blocks DELETE without WHERE for API calls (pg_safeupdate)
  delete from wheel_slots where true;
  insert into wheel_slots(wheel_id, item_id, weight)
    select r.wheel_id, x.id, _rarity_weight(r.rarity)
    from wheel_rules r
    join wheels w on w.id = r.wheel_id and w.active
    cross join lateral (
      select s.id from shop_items s
      where s.active and s.price > 0 and s.rarity = r.rarity and s.kind not in ('title','sticker')   -- titles and stickers are never in wheels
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

-- ---------- word filter (custom titles + match chat) ----------
-- The lists live in src/moderation.ts; `npm run gen:shop` copies them here (shop_seed.sql).
-- Owners can also add words directly: insert into public.banned_words values ('word', 'contains'|'exact');
create table if not exists public.banned_words (
  word text primary key,
  mode text not null check (mode in ('contains','exact','reserved'))
);
alter table public.banned_words enable row level security;   -- no policies: only server functions read it
grant all on public.banned_words to service_role;

-- must match normalize() in src/moderation.ts
create or replace function public._mod_norm(p text) returns text
language sql immutable as $$
  select regexp_replace(translate(lower(coalesce(p, '')), '013457@$!|', 'oieastasii'), '[^a-z]', '', 'g');
$$;
create or replace function public._mod_collapse(p text) returns text
language sql immutable as $$ select regexp_replace(p, '(.)\1+', '\1', 'g'); $$;

create or replace function public._mod_word_banned(p_norm text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare c text := _mod_collapse(p_norm);
begin
  if coalesce(p_norm, '') = '' then return false; end if;
  return exists(
    select 1 from banned_words b
    where (b.mode = 'contains' and (position(b.word in p_norm) > 0 or position(_mod_collapse(b.word) in c) > 0))
       or (b.mode = 'exact' and (p_norm = b.word or (length(_mod_collapse(b.word)) >= 3 and c = _mod_collapse(b.word)))));
end $$;

create or replace function public._mod_has_banned(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select _mod_word_banned(_mod_norm(p)) or exists(select 1 from regexp_split_to_table(coalesce(p, ''), '\s+') t where _mod_word_banned(_mod_norm(t)));
$$;

-- replaces banned words with asterisks, also when spelled across words ("porco dio"); must match censor() in src/moderation.ts
create or replace function public._mod_censor(p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare toks text[] := string_to_array(coalesce(p, ''), ' '); n int; hit boolean[]; i int; j int; k int; out text[] := '{}';
begin
  n := coalesce(array_length(toks, 1), 0);
  if n = 0 then return p; end if;
  hit := array_fill(false, array[n]);
  for i in 1..n loop
    for j in i..least(i + 7, n) loop
      -- only the smallest run of words that spells it, so "you n1gg3r" hides one word, not two
      if _mod_word_banned(_mod_norm(array_to_string(toks[i:j], '')))
         and not (j > i and _mod_word_banned(_mod_norm(array_to_string(toks[i+1:j], ''))))
         and not (j > i and _mod_word_banned(_mod_norm(array_to_string(toks[i:j-1], '')))) then
        for k in i..j loop hit[k] := true; end loop;
      end if;
    end loop;
  end loop;
  for i in 1..n loop
    out := out || case when hit[i] then repeat('*', char_length(toks[i])) else toks[i] end;
  end loop;
  return array_to_string(out, ' ');
end $$;

-- ---------- custom titles (only the buyer owns them) ----------
create table if not exists public.custom_titles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  text text not null,
  color text not null,
  created_at timestamptz not null default now()
);
alter table public.custom_titles add column if not exists glow boolean not null default false;
alter table public.custom_titles enable row level security;
drop policy if exists "own custom titles" on public.custom_titles;
create policy "own custom titles" on public.custom_titles for select using (user_id = auth.uid());
grant select on public.custom_titles to authenticated;
grant all on public.custom_titles to service_role;

-- price: 5 tokens, +1 token with glow (must match customTitlePrice() / titleProblem() in the site)
create or replace function public._custom_title_price(p_glow boolean) returns bigint
language sql immutable as $$ select 500 + case when coalesce(p_glow, false) then 100 else 0 end; $$;

-- checks a custom title and returns it trimmed (raises a readable error otherwise)
create or replace function public._custom_title_check(p_text text, p_color text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_text text := trim(coalesce(p_text, ''));
begin
  if v_text = '' then raise exception 'Write your title.'; end if;
  if char_length(v_text) > 9 then raise exception 'Max 9 characters.'; end if;
  if v_text !~ '^[A-Za-z0-9 #!?._-]+$' then raise exception 'Use letters, numbers, spaces and # ! ? . _ - only.'; end if;
  if coalesce(p_color, '') !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Pick a colour like #FF3B3B.'; end if;
  if _mod_has_banned(v_text) then raise exception 'That word is not allowed.'; end if;
  if exists(select 1 from banned_words where mode = 'reserved' and word = _mod_norm(v_text)) then raise exception 'That title is reserved.'; end if;
  return v_text;
end $$;

drop function if exists public.buy_custom_title(text, text);
create or replace function public.buy_custom_title(p_text text, p_color text, p_glow boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_text text := _custom_title_check(p_text, p_color); v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('ctitle:' || me::text));
  if (select count(*) from custom_titles where user_id = me) >= 20 then raise exception 'You can have max 20 custom titles.'; end if;
  perform _tx(me, -_custom_title_price(p_glow), 'shop', null, 'Shop: custom title "' || v_text || '"' || case when p_glow then ' (glow)' else '' end);
  insert into custom_titles(user_id, text, color, glow) values (me, v_text, upper(p_color), coalesce(p_glow, false)) returning id into v_id;
  return v_id;
end $$;

-- you design and pay, your friend gets the title (only they own it)
create or replace function public.gift_custom_title(p_text text, p_color text, p_glow boolean, p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_text text := _custom_title_check(p_text, p_color); v_to uuid; v_to_name text; v_me text;
begin
  select id, username into v_to, v_to_name from profiles where lower(username) = lower(trim(coalesce(p_username, '')));
  if v_to is null then raise exception 'Player not found.'; end if;
  if v_to = me then raise exception 'You can''t gift yourself — use "For me".'; end if;
  perform pg_advisory_xact_lock(hashtext('ctitle:' || v_to::text));
  if (select count(*) from custom_titles where user_id = v_to) >= 20 then raise exception '% already has 20 custom titles.', v_to_name; end if;
  perform _tx(me, -_custom_title_price(p_glow), 'shop', null, 'Gift: custom title "' || v_text || '" to ' || v_to_name);
  insert into custom_titles(user_id, text, color, glow) values (v_to, v_text, upper(p_color), coalesce(p_glow, false));
  select username into v_me from profiles where id = me;
  perform _notify(v_to, '🎁 ' || v_me || ' gifted you the custom title "' || v_text || '"!', '/shop?tab=locker');
end $$;

create or replace function public.equip_custom_title(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); ct custom_titles;
begin
  select * into ct from custom_titles where id = p_id and user_id = me;
  if ct.id is null then raise exception 'You don''t own this title.'; end if;
  update profiles set title = 'custom', title_text = ct.text, title_color = ct.color, title_glow = ct.glow where id = me;
end $$;

revoke all on function public._mod_word_banned(text), public._mod_has_banned(text), public._mod_censor(text) from public, anon, authenticated;
revoke all on function public._custom_title_check(text, text) from public, anon, authenticated;
revoke all on function public.buy_custom_title(text, text, boolean), public.gift_custom_title(text, text, boolean, text), public.equip_custom_title(uuid) from public, anon;
grant execute on function public.buy_custom_title(text, text, boolean), public.gift_custom_title(text, text, boolean, text), public.equip_custom_title(uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.user_items; exception when duplicate_object then null; end;
  end if;
end $$;

-- ---------- chat stickers ----------
-- Bought in the shop (shop_items kind 'sticker', owned via user_items), sent in match chats any number of times.
alter table public.match_messages add column if not exists sticker text;

create or replace function public.send_sticker(p_match uuid, p_item text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_role text; v_player boolean; v_tag text;
begin
  if not exists(select 1 from shop_items where id = p_item and kind = 'sticker') then raise exception 'Sticker not found.'; end if;
  if not exists(select 1 from user_items where user_id = me and item_id = p_item) then raise exception 'You don''t own this sticker. Get it in the Shop → Stickers.'; end if;
  select username, role into v_name, v_role from profiles where id = me;
  v_player := exists(select 1 from match_players where match_id = p_match and user_id = me);
  if not v_player and v_role not in ('admin','owner') then raise exception 'You are not in this match.'; end if;
  -- light anti-spam: one sticker every 2 seconds per player and match
  if exists(select 1 from match_messages where match_id = p_match and user_id = me and sticker is not null and created_at > now() - interval '2 seconds') then
    raise exception 'Slow down: one sticker every 2 seconds.';
  end if;
  v_tag := case when v_role = 'owner' then 'owner' when v_role = 'admin' and not v_player then 'mod' end;
  insert into match_messages(match_id, user_id, username, body, tag, sticker) values (p_match, me, v_name, '', v_tag, p_item);
end $$;

revoke all on function public.send_sticker(uuid, text) from public, anon;
grant execute on function public.send_sticker(uuid, text) to authenticated;
