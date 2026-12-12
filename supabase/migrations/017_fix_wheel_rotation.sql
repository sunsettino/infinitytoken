-- 017: fix empty wheels after the daily rotation ("DELETE requires a WHERE clause").
-- Run once in Supabase -> SQL Editor. Safe to run again.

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
      where s.active and s.price > 0 and s.rarity = r.rarity
      order by random() limit r.slots
    ) x;
  insert into wheel_state(id, day) values (1, v_today) on conflict (id) do update set day = excluded.day;
end $$;

revoke all on function public._rotate_wheels(boolean) from public, anon, authenticated;

-- draw today's wheels now
select public._rotate_wheels(true);
