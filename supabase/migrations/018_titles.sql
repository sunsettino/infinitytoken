-- 018: Titles (shop titles + custom titles) and banned-word filter (custom titles + match chat).
-- Run once in Supabase -> SQL Editor. Safe to run again.

-- ===== shop (titles, custom titles, word filter) =====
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
alter table public.shop_items add constraint shop_items_kind_check check (kind in ('avatar','decoration','title'));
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
  if p_kind not in ('avatar','decoration','title') then raise exception 'Invalid slot.'; end if;
  if p_item is not null and not exists(
    select 1 from user_items u join shop_items s on s.id = u.item_id where u.user_id = me and u.item_id = p_item and s.kind = p_kind
  ) then raise exception 'You don''t own this item.'; end if;
  if p_kind = 'avatar' then update profiles set avatar = p_item where id = me;
  elsif p_kind = 'title' then update profiles set title = p_item, title_text = null, title_color = null where id = me;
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
  -- "where true": Supabase blocks DELETE without WHERE for API calls (pg_safeupdate)
  delete from wheel_slots where true;
  insert into wheel_slots(wheel_id, item_id, weight)
    select r.wheel_id, x.id, _rarity_weight(r.rarity)
    from wheel_rules r
    join wheels w on w.id = r.wheel_id and w.active
    cross join lateral (
      select s.id from shop_items s
      where s.active and s.price > 0 and s.rarity = r.rarity and s.kind <> 'title'   -- titles are never in wheels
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
alter table public.custom_titles enable row level security;
drop policy if exists "own custom titles" on public.custom_titles;
create policy "own custom titles" on public.custom_titles for select using (user_id = auth.uid());
grant select on public.custom_titles to authenticated;
grant all on public.custom_titles to service_role;

-- €5.00 (must match CUSTOM_TITLE_PRICE / titleProblem() in the site)
create or replace function public.buy_custom_title(p_text text, p_color text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_text text := trim(coalesce(p_text, '')); v_id uuid;
begin
  if v_text = '' then raise exception 'Write your title.'; end if;
  if char_length(v_text) > 9 then raise exception 'Max 9 characters.'; end if;
  if v_text !~ '^[A-Za-z0-9 #!?._-]+$' then raise exception 'Use letters, numbers, spaces and # ! ? . _ - only.'; end if;
  if coalesce(p_color, '') !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Pick a colour like #FF3B3B.'; end if;
  if _mod_has_banned(v_text) then raise exception 'That word is not allowed.'; end if;
  if exists(select 1 from banned_words where mode = 'reserved' and word = _mod_norm(v_text)) then raise exception 'That title is reserved.'; end if;
  if (select count(*) from custom_titles where user_id = me) >= 20 then raise exception 'You can have max 20 custom titles.'; end if;
  perform pg_advisory_xact_lock(hashtext('ctitle:' || me::text));
  perform _tx(me, -500, 'shop', null, 'Shop: custom title "' || v_text || '"');
  insert into custom_titles(user_id, text, color) values (me, v_text, upper(p_color)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.equip_custom_title(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); ct custom_titles;
begin
  select * into ct from custom_titles where id = p_id and user_id = me;
  if ct.id is null then raise exception 'You don''t own this title.'; end if;
  update profiles set title = 'custom', title_text = ct.text, title_color = ct.color where id = me;
end $$;

revoke all on function public._mod_word_banned(text), public._mod_has_banned(text), public._mod_censor(text) from public, anon, authenticated;
revoke all on function public.buy_custom_title(text, text), public.equip_custom_title(uuid) from public, anon;
grant execute on function public.buy_custom_title(text, text), public.equip_custom_title(uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.user_items; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== match chat: banned words -> *** =====
create or replace function public.send_message(p_match uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := _uid(); v_name text; v_role text; v_player boolean; v_tag text; v_body text := left(trim(coalesce(p_body,'')), 500);
begin
  if v_body = '' then return; end if;
  select username, role into v_name, v_role from profiles where id = me;
  v_player := exists(select 1 from match_players where match_id = p_match and user_id = me);
  if not v_player and v_role not in ('admin','owner') then raise exception 'You are not in this match.'; end if;
  v_tag := case when v_role = 'owner' then 'owner' when v_role = 'admin' and not v_player then 'mod' end;
  insert into match_messages(match_id, user_id, username, body, tag) values (p_match, me, v_name, _mod_censor(v_body), v_tag);  -- banned words -> *** (shop.sql)
end $$;
grant execute on function public.send_message(uuid, text) to authenticated;

-- ===== leaderboard + player card (title) =====
-- =====================================================================
-- ClutchVS – Leaderboards (top 50). Safe to re-run.
--   p_board : 'earned' (total winnings) | 'profit' (winnings - entries) | 'wins' | 'teams' (team winnings)
--   p_period: 'all' | 'week' (since Monday 00:00 UTC) | 'month' (since the 1st, 00:00 UTC)
-- =====================================================================
create or replace function public.leaderboard_v2(p_board text, p_period text)
returns table(rank int, id uuid, name text, tag text, avatar text, decoration text, value bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := case p_period
    when 'week' then date_trunc('week', now() at time zone 'utc') at time zone 'utc'
    when 'month' then date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    else '-infinity'::timestamptz end;
  v_fee numeric := (_setting('platform_fee'))::text::numeric;
begin
  if p_board = 'earned' then
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select t.user_id, sum(t.amount)::bigint as v from transactions t
            where t.type = 'payout' and t.created_at >= v_since group by t.user_id) x
      join profiles p on p.id = x.user_id
      where x.v > 0
      order by x.v desc, p.username limit 50;
  elsif p_board = 'profit' then
    -- entries paid vs payouts + returned covers/refunds of cancelled matches
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select t.user_id, sum(t.amount)::bigint as v from transactions t
            where t.created_at >= v_since and (t.type in ('entry','payout') or (t.type = 'refund' and t.match_id is not null))
            group by t.user_id) x
      join profiles p on p.id = x.user_id
      order by x.v desc, p.username limit 50;
  elsif p_board = 'wins' then
    return query
      select (row_number() over (order by x.v desc, p.username))::int, p.id, p.username, null::text, p.avatar, p.decoration, x.v
      from (select mp.user_id, count(*)::bigint as v from match_players mp join matches m on m.id = mp.match_id
            where m.status = 'completed' and m.winner_side = mp.side and m.completed_at >= v_since group by mp.user_id) x
      join profiles p on p.id = x.user_id
      order by x.v desc, p.username limit 50;
  elsif p_board = 'teams' then
    -- what the winning team took home (pot minus the platform fee)
    return query
      select (row_number() over (order by x.v desc, t.name))::int, t.id, t.name, t.tag, null::text, null::text, x.v
      from (select case when m.winner_side = 1 then m.team1_id else m.team2_id end as team_id,
                   sum(m.entry_fee * m.team_size * 2 - round(m.entry_fee * m.team_size * 2 * v_fee))::bigint as v
            from matches m
            where m.status = 'completed' and m.team_size > 1 and m.completed_at >= v_since
            group by 1) x
      join teams t on t.id = x.team_id
      where x.v > 0
      order by x.v desc, t.name limit 50;
  else
    raise exception 'Unknown leaderboard.';
  end if;
end $$;

grant execute on function public.leaderboard_v2(text, text) to anon, authenticated;

-- ---------- player card (leaderboard popup) ----------
-- p_period: 'all' | 'week' | 'month'. Head-to-head is from the caller's point of view.
create or replace function public.player_stats(p_user uuid, p_period text default 'all') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := case p_period
    when 'week' then date_trunc('week', now() at time zone 'utc') at time zone 'utc'
    when 'month' then date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    else '-infinity'::timestamptz end;
  p profiles; r record; v_run int := 0; v_best int := 0;
  v_wins int := 0; v_losses int := 0; v_earned bigint; v_wagered bigint; v_profit bigint;
  v_me uuid := auth.uid(); h_w int := 0; h_l int := 0; h_profit bigint := 0; v_discord boolean := false; v_discord_id text; v_discord_name text; v_discord_user text;
begin
  select * into p from profiles where id = p_user;
  if p.id is null then raise exception 'Player not found.'; end if;
  -- results in time order -> W/L and win streaks
  for r in select (m.winner_side = mp.side) as won from match_players mp join matches m on m.id = mp.match_id
           where mp.user_id = p_user and m.status = 'completed' and m.completed_at >= v_since order by m.completed_at loop
    if r.won then v_wins := v_wins + 1; v_run := v_run + 1; v_best := greatest(v_best, v_run);
    else v_losses := v_losses + 1; v_run := 0; end if;
  end loop;
  select coalesce(sum(amount) filter (where type = 'payout'), 0),
         coalesce(-sum(amount) filter (where type = 'entry'), 0),
         coalesce(sum(amount) filter (where type in ('entry','payout') or (type = 'refund' and match_id is not null)), 0)
    into v_earned, v_wagered, v_profit
  from transactions where user_id = p_user and created_at >= v_since;
  -- you vs them: completed matches where you were on opposite sides
  if v_me is not null and v_me <> p_user then
    select count(*) filter (where m.winner_side = a.side), count(*) filter (where m.winner_side <> a.side)
      into h_w, h_l
    from match_players a join match_players b on b.match_id = a.match_id and b.user_id = p_user and b.side <> a.side
    join matches m on m.id = a.match_id
    where a.user_id = v_me and m.status = 'completed' and m.completed_at >= v_since;
    select coalesce(sum(t.amount), 0) into h_profit
    from transactions t
    where t.user_id = v_me and t.created_at >= v_since and t.type in ('entry','payout','refund')
      and t.match_id in (select a.match_id from match_players a join match_players b on b.match_id = a.match_id and b.user_id = p_user and b.side <> a.side
                         join matches m on m.id = a.match_id where a.user_id = v_me and m.status = 'completed');
  end if;
  -- Discord user id (public) so the popup can link to discord.com/users/<id>
  begin
    select coalesce(i.provider_id, i.identity_data->>'sub', i.identity_data->>'provider_id'),
           coalesce(i.identity_data->'custom_claims'->>'global_name', i.identity_data->>'full_name', i.identity_data->>'name'),
           coalesce(i.identity_data->>'full_name', i.identity_data->>'name', i.identity_data->>'user_name')
      into v_discord_id, v_discord_name, v_discord_user
    from auth.identities i where i.user_id = p_user and i.provider = 'discord' limit 1;
    v_discord := v_discord_id is not null;
  exception when others then v_discord := false; v_discord_id := null; v_discord_name := null; v_discord_user := null;
  end;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'role', p.role, 'avatar', p.avatar, 'decoration', p.decoration, 'title', p.title, 'title_text', p.title_text, 'title_color', p.title_color,
    'epic_name', case when p.epic_account_id is not null then p.epic_name end, 'discord', v_discord, 'discord_id', v_discord_id, 'discord_name', v_discord_name, 'discord_username', regexp_replace(coalesce(v_discord_user, ''), '#0$', ''),
    'xp', p.xp, 'joined', p.created_at,
    'wins', v_wins, 'losses', v_losses, 'best_streak', v_best, 'current_streak', v_run,
    'earned', v_earned, 'wagered', v_wagered, 'profit', v_profit,
    'h2h', case when v_me is null then null when v_me = p_user then jsonb_build_object('self', true)
           else jsonb_build_object('wins', h_w, 'losses', h_l, 'profit', h_profit) end);
end $$;
grant execute on function public.player_stats(uuid, text) to anon, authenticated;


-- ===== catalog: the 9 titles + banned words =====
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
  ('dec_royal_throne', 'decoration', 'Royal Throne', 400, 'mythic', true),
  ('dec_frostbite', 'decoration', 'Frostbite', 400, 'mythic', true),
  ('dec_ink_blossom', 'decoration', 'Ink Blossom', 550, 'legendary', true),
  ('dec_sakura_tree', 'decoration', 'Sakura Tree', 550, 'legendary', true),
  ('dec_clown_fiesta', 'decoration', 'Clown Fiesta', 550, 'legendary', true),
  ('title_apple_pie', 'title', 'Apple Pie', 50, 'common', true),
  ('title_clutch', 'title', 'Clutch', 50, 'common', true),
  ('title_wager', 'title', 'Wager', 50, 'common', true),
  ('title_easy', 'title', 'Easy', 150, 'rare', true),
  ('title_esp', 'title', 'ESP', 150, 'rare', true),
  ('title_clown', 'title', 'Clown', 150, 'rare', true),
  ('title_ez', 'title', 'EZ', 175, 'legendary', true),
  ('title_dma', 'title', 'DMA', 250, 'legendary', true),
  ('title_aimbot', 'title', 'Aimbot', 250, 'legendary', true)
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

-- word filter (src/moderation.ts)
delete from public.banned_words where true;
insert into public.banned_words (word, mode) values
  ('nigger', 'contains'),
  ('nigga', 'contains'),
  ('niggah', 'contains'),
  ('negroes', 'contains'),
  ('wetback', 'contains'),
  ('beaner', 'contains'),
  ('chinky', 'contains'),
  ('raghead', 'contains'),
  ('towelhead', 'contains'),
  ('sandnigger', 'contains'),
  ('porchmonkey', 'contains'),
  ('junglebunny', 'contains'),
  ('faggot', 'contains'),
  ('fagot', 'contains'),
  ('tranny', 'contains'),
  ('shemale', 'contains'),
  ('hitler', 'contains'),
  ('heilhitler', 'contains'),
  ('siegheil', 'contains'),
  ('whitepower', 'contains'),
  ('whitepride', 'contains'),
  ('gaschamber', 'contains'),
  ('holocaustwasfake', 'contains'),
  ('frocio', 'contains'),
  ('froci', 'contains'),
  ('ricchione', 'contains'),
  ('culattone', 'contains'),
  ('negraccio', 'contains'),
  ('terrone', 'contains'),
  ('mongoloide', 'contains'),
  ('porcodio', 'contains'),
  ('porcoddio', 'contains'),
  ('diocane', 'contains'),
  ('diomerda', 'contains'),
  ('dioporco', 'contains'),
  ('porcamadonna', 'contains'),
  ('madonnaputtana', 'contains'),
  ('diobestia', 'contains'),
  ('cristodio', 'contains'),
  ('cunt', 'contains'),
  ('puttana', 'contains'),
  ('mignotta', 'contains'),
  ('whore', 'contains'),
  ('retarded', 'contains'),
  ('nig', 'exact'),
  ('nigs', 'exact'),
  ('negro', 'exact'),
  ('negri', 'exact'),
  ('negra', 'exact'),
  ('negre', 'exact'),
  ('coon', 'exact'),
  ('coons', 'exact'),
  ('kike', 'exact'),
  ('kikes', 'exact'),
  ('spic', 'exact'),
  ('spics', 'exact'),
  ('chink', 'exact'),
  ('chinks', 'exact'),
  ('gook', 'exact'),
  ('gooks', 'exact'),
  ('jap', 'exact'),
  ('japs', 'exact'),
  ('fag', 'exact'),
  ('fags', 'exact'),
  ('dyke', 'exact'),
  ('dykes', 'exact'),
  ('nazi', 'exact'),
  ('nazis', 'exact'),
  ('kkk', 'exact'),
  ('paki', 'exact'),
  ('pakis', 'exact'),
  ('retard', 'exact'),
  ('retards', 'exact'),
  ('zingaro', 'exact'),
  ('zingari', 'exact'),
  ('zingara', 'exact'),
  ('troia', 'exact'),
  ('troie', 'exact'),
  ('slut', 'exact'),
  ('owner', 'reserved'),
  ('admin', 'reserved'),
  ('admins', 'reserved'),
  ('mod', 'reserved'),
  ('mods', 'reserved'),
  ('moderator', 'reserved'),
  ('staff', 'reserved'),
  ('support', 'reserved'),
  ('official', 'reserved'),
  ('clutchvs', 'reserved'),
  ('system', 'reserved')
on conflict (word) do update set mode = excluded.mode;

-- items no longer in the catalog: refund shop purchases, unequip, then delete
do $$ declare r record; begin
  for r in select u.user_id, s.name, s.price from public.user_items u join public.shop_items s on s.id = u.item_id
           where u.source = 'shop' and s.price > 0 and s.id not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_royal_throne', 'dec_frostbite', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta', 'title_apple_pie', 'title_clutch', 'title_wager', 'title_easy', 'title_esp', 'title_clown', 'title_ez', 'title_dma', 'title_aimbot') loop
    perform public._tx(r.user_id, r.price, 'refund', null, 'Refund: ' || r.name || ' was removed from the shop');
  end loop;
end $$;
update public.profiles set avatar = null where avatar is not null and avatar not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_royal_throne', 'dec_frostbite', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta', 'title_apple_pie', 'title_clutch', 'title_wager', 'title_easy', 'title_esp', 'title_clown', 'title_ez', 'title_dma', 'title_aimbot');
update public.profiles set decoration = null where decoration is not null and decoration not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_royal_throne', 'dec_frostbite', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta', 'title_apple_pie', 'title_clutch', 'title_wager', 'title_easy', 'title_esp', 'title_clown', 'title_ez', 'title_dma', 'title_aimbot');
update public.profiles set title = null, title_text = null, title_color = null where title is not null and title <> 'custom' and title not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_royal_throne', 'dec_frostbite', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta', 'title_apple_pie', 'title_clutch', 'title_wager', 'title_easy', 'title_esp', 'title_clown', 'title_ez', 'title_dma', 'title_aimbot');
delete from public.shop_items where id not in ('av_thumbs_1', 'av_thumbs_2', 'av_thumbs_3', 'av_thumbs_4', 'av_thumbs_5', 'av_thumbs_6', 'av_thumbs_7', 'av_thumbs_8', 'av_thumbs_9', 'av_thumbs_10', 'av_pixelArt_1', 'av_pixelArt_2', 'av_pixelArt_3', 'av_pixelArt_4', 'av_pixelArt_5', 'av_pixelArt_6', 'av_pixelArt_7', 'av_pixelArt_8', 'av_pixelArt_9', 'av_pixelArt_10', 'av_bottts_1', 'av_bottts_2', 'av_bottts_3', 'av_bottts_4', 'av_bottts_5', 'av_bottts_6', 'av_bottts_7', 'av_bottts_8', 'av_bottts_9', 'av_bottts_10', 'av_lorelei_1', 'av_lorelei_2', 'av_lorelei_3', 'av_lorelei_4', 'av_lorelei_5', 'av_lorelei_6', 'av_lorelei_7', 'av_lorelei_8', 'av_lorelei_9', 'av_lorelei_10', 'av_notionists_1', 'av_notionists_2', 'av_notionists_3', 'av_notionists_4', 'av_notionists_5', 'av_notionists_6', 'av_notionists_7', 'av_notionists_8', 'av_notionists_9', 'av_notionists_10', 'av_openPeeps_1', 'av_openPeeps_2', 'av_openPeeps_3', 'av_openPeeps_4', 'av_openPeeps_5', 'av_openPeeps_6', 'av_openPeeps_7', 'av_openPeeps_8', 'av_openPeeps_9', 'av_openPeeps_10', 'dec_neon_arcs', 'dec_sticker_party', 'dec_golden_crown', 'dec_pastel_web', 'dec_void_beast', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights', 'dec_black_widow', 'dec_wildfire', 'dec_royal_throne', 'dec_frostbite', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta', 'title_apple_pie', 'title_clutch', 'title_wager', 'title_easy', 'title_esp', 'title_clown', 'title_ez', 'title_dma', 'title_aimbot');

-- draw today's wheels with the current catalog
select public._rotate_wheels(true);
