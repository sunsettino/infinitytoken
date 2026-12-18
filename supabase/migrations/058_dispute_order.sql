-- Admin panel order (run after 056 and 057). Safe to run again.
--  * matches.disputed_at: when the match went into dispute (Admin → Matches lists the newest dispute first,
--    VIP+ players' disputes on top).
--  * Staff log: up to 1000 entries (the page shows 10, then pages of 25).

alter table public.matches add column if not exists disputed_at timestamptz;

create or replace function public._match_disputed_at() returns trigger
language plpgsql as $$
begin
  if new.status = 'disputed' and (tg_op = 'INSERT' or old.status is distinct from 'disputed') then new.disputed_at := now(); end if;
  return new;
end $$;
drop trigger if exists match_disputed_at on public.matches;
create trigger match_disputed_at before insert or update of status on public.matches
  for each row execute function public._match_disputed_at();

-- disputes already open: best guess (latest report, else when the match started)
update public.matches m set disputed_at = coalesce((select max(r.created_at) from public.match_reports r where r.match_id = m.id), m.accepted_at, m.created_at)
where m.status = 'disputed' and m.disputed_at is null;

-- staff: when each of these matches went into dispute
create or replace function public.admin_dispute_times(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_admin() then '{}'::jsonb
    else coalesce((select jsonb_object_agg(id, disputed_at) from matches where id = any(p_ids) and disputed_at is not null), '{}'::jsonb) end
$$;
revoke all on function public.admin_dispute_times(uuid[]) from public, anon;
grant execute on function public.admin_dispute_times(uuid[]) to authenticated;

-- staff log: more history (the panel pages through it)
create or replace function public.admin_log_list()
returns table (id bigint, actor text, action text, target text, detail text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Owner only.'; end if;
  return query select l.id, a.username, l.action, t.username, l.detail, l.created_at
    from admin_log l left join profiles a on a.id = l.actor left join profiles t on t.id = l.target_user
    order by l.created_at desc limit 1000;
end $$;
