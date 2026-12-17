-- Support mailbox: emails to support@clutchvs.com (any @clutchvs.com address) arrive in Admin → Support mail.
-- Only the OWNER can read and answer them (staff/admins can't). Safe to run again.
-- Latest version: supabase/migrations/054_support_mail.sql.
--
-- Resend receives the email and calls the "support-mail" Edge Function (webhook email.received). The function
-- fetches the body from Resend and saves it with support_ingest(). Replies go out through Resend and are saved
-- with support_store_sent(). Messages are grouped in threads (one conversation per contact and subject).

create table if not exists public.support_threads (
  id uuid primary key default gen_random_uuid(),
  subject text not null default '',
  contact_email text not null,              -- the person writing to us (lower case)
  contact_name text not null default '',
  status text not null default 'open' check (status in ('open','archived')),
  unread boolean not null default true,
  message_count int not null default 0,
  last_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists support_threads_last on public.support_threads (status, last_at desc);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads(id) on delete cascade,
  direction text not null check (direction in ('in','out')),
  resend_id text unique,                    -- Resend email id (stops a webhook sent twice from saving twice)
  message_id text,                          -- the email's Message-ID (for In-Reply-To / References)
  from_email text not null,
  from_name text not null default '',
  to_emails text[] not null default '{}',
  cc_emails text[] not null default '{}',
  subject text not null default '',
  body_text text not null default '',
  body_html text,
  attachments jsonb not null default '[]',  -- [{ id, filename, content_type, size }]; files stay on Resend (30 days)
  auth jsonb,                               -- { spf, dkim, dmarc } as checked by Resend
  sent_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists support_messages_thread on public.support_messages (thread_id, created_at);
create index if not exists support_messages_msgid on public.support_messages (message_id);

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
revoke all on public.support_threads, public.support_messages from anon, authenticated;
grant all on public.support_threads, public.support_messages to service_role;

create or replace function public._support_norm_subject(p text) returns text
language sql immutable as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '^(\s*(re|r|fw|fwd|aw|sv|i)\s*(\[\d+\])?\s*:\s*)+', '', 'i')))
$$;

-- ---------- Edge Function (service role) ----------
-- p: { resend_id, message_id, from_email, from_name, to, cc, subject, text, html, attachments, auth, refs: [message ids] }
create or replace function public.support_ingest(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_from text := lower(btrim(coalesce(p->>'from_email', '')));
  v_subject text := left(coalesce(p->>'subject', ''), 300);
  v_thread uuid; v_refs text[]; r record;
begin
  if v_from = '' then raise exception 'Missing sender.'; end if;
  if p->>'resend_id' is not null and exists (select 1 from support_messages where resend_id = p->>'resend_id') then
    select thread_id into v_thread from support_messages where resend_id = p->>'resend_id';
    return v_thread;   -- same webhook twice
  end if;
  -- 1) a reply to one of our messages (In-Reply-To / References)
  select coalesce(array_agg(x), '{}') into v_refs from jsonb_array_elements_text(coalesce(p->'refs', '[]')) x where x <> '';
  if cardinality(v_refs) > 0 then
    select m.thread_id into v_thread from support_messages m where m.message_id = any(v_refs) order by m.created_at desc limit 1;
  end if;
  -- 2) same person, same subject, in the last 30 days
  if v_thread is null then
    select t.id into v_thread from support_threads t
    where t.contact_email = v_from and _support_norm_subject(t.subject) = _support_norm_subject(v_subject)
      and t.last_at > now() - interval '30 days'
    order by t.last_at desc limit 1;
  end if;
  if v_thread is null then
    insert into support_threads (subject, contact_email, contact_name)
    values (case when btrim(v_subject) = '' then '(no subject)' else v_subject end, v_from, left(coalesce(p->>'from_name', ''), 120))
    returning id into v_thread;
  end if;
  insert into support_messages (thread_id, direction, resend_id, message_id, from_email, from_name, to_emails, cc_emails,
                                subject, body_text, body_html, attachments, auth)
  values (v_thread, 'in', p->>'resend_id', nullif(p->>'message_id', ''), v_from, left(coalesce(p->>'from_name', ''), 120),
    coalesce((select array_agg(lower(x)) from jsonb_array_elements_text(coalesce(p->'to', '[]')) x), '{}'),
    coalesce((select array_agg(lower(x)) from jsonb_array_elements_text(coalesce(p->'cc', '[]')) x), '{}'),
    v_subject, left(coalesce(p->>'text', ''), 200000), left(p->>'html', 500000),
    coalesce(p->'attachments', '[]'), p->'auth');
  update support_threads set unread = true, status = 'open', last_at = now(), message_count = message_count + 1,
    contact_name = case when contact_name = '' then left(coalesce(p->>'from_name', ''), 120) else contact_name end
  where id = v_thread;
  -- tell the owners (bell)
  for r in select id from profiles where role = 'owner' loop
    perform _notify(r.id, '📧 Support email from ' || coalesce(nullif(p->>'from_name', ''), v_from) || ': ' || left(coalesce(nullif(v_subject, ''), '(no subject)'), 80),
                    '/admin?tab=mail&t=' || v_thread);
  end loop;
  return v_thread;
end $$;

-- what a reply needs: who to write to, the subject, and the Message-IDs for threading
create or replace function public.support_reply_info(p_thread uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('contact_email', t.contact_email, 'contact_name', t.contact_name, 'subject', t.subject,
    'refs', coalesce((select jsonb_agg(m.message_id order by m.created_at) from support_messages m
                      where m.thread_id = t.id and m.message_id is not null), '[]'))
  from support_threads t where t.id = p_thread
$$;

-- an email we sent (reply, or a new email when p_thread is null)
create or replace function public.support_store_sent(p_thread uuid, p_by uuid, p_resend_id text, p_message_id text, p_to text,
  p_subject text, p_text text, p_from text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_thread uuid := p_thread;
begin
  if v_thread is null then
    insert into support_threads (subject, contact_email, unread, message_count) values (left(p_subject, 300), lower(btrim(p_to)), false, 0)
    returning id into v_thread;
  end if;
  insert into support_messages (thread_id, direction, resend_id, message_id, from_email, from_name, to_emails, subject, body_text, sent_by)
  values (v_thread, 'out', p_resend_id, p_message_id, p_from, 'ClutchVS Support', array[lower(btrim(p_to))], left(p_subject, 300), left(p_text, 200000), p_by);
  update support_threads set last_at = now(), message_count = message_count + 1, unread = false where id = v_thread;
  return v_thread;
end $$;

-- ---------- owner only (Admin → Support mail) ----------
create or replace function public.support_threads_list(p_status text default 'open', p_search text default '', p_page int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_q text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%'; v_rows jsonb; v_total int;
begin
  if not is_owner() then raise exception 'Only the owner can read support emails.'; end if;
  with f as (
    select t.* from support_threads t
    where (p_status = 'all' or t.status = p_status)
      and (btrim(coalesce(p_search, '')) = '' or t.subject ilike v_q or t.contact_email ilike v_q or t.contact_name ilike v_q)
  )
  select (select count(*) from f),
         coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'subject', x.subject, 'contact_email', x.contact_email,
             'contact_name', x.contact_name, 'status', x.status, 'unread', x.unread, 'message_count', x.message_count, 'last_at', x.last_at,
             'preview', (select left(regexp_replace(m.body_text, '\s+', ' ', 'g'), 140) from support_messages m
                         where m.thread_id = x.id order by m.created_at desc limit 1),
             'last_dir', (select m.direction from support_messages m where m.thread_id = x.id order by m.created_at desc limit 1))
             order by x.last_at desc)
           from (select * from f order by last_at desc limit 25 offset greatest(coalesce(p_page, 0), 0) * 25) x), '[]')
    into v_total, v_rows;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $$;

create or replace function public.support_thread_get(p_thread uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not is_owner() then raise exception 'Only the owner can read support emails.'; end if;
  update support_threads set unread = false where id = p_thread and unread;
  select jsonb_build_object('id', t.id, 'subject', t.subject, 'contact_email', t.contact_email, 'contact_name', t.contact_name,
    'status', t.status, 'created_at', t.created_at,
    'user', (select jsonb_build_object('id', pr.id, 'username', pr.username) from auth.users u join profiles pr on pr.id = u.id
             where lower(u.email) = t.contact_email limit 1),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'direction', m.direction, 'from_email', m.from_email,
        'from_name', m.from_name, 'to', m.to_emails, 'cc', m.cc_emails, 'subject', m.subject, 'text', m.body_text, 'html', m.body_html,
        'attachments', m.attachments, 'auth', m.auth, 'created_at', m.created_at,
        'sent_by', (select username from profiles where id = m.sent_by)) order by m.created_at)
      from support_messages m where m.thread_id = t.id), '[]'))
  into v from support_threads t where t.id = p_thread;
  if v is null then raise exception 'Conversation not found.'; end if;
  return v;
end $$;

create or replace function public.support_thread_set(p_thread uuid, p_status text default null, p_unread boolean default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Only the owner can change support emails.'; end if;
  if p_status is not null and p_status not in ('open','archived') then raise exception 'Bad status.'; end if;
  update support_threads set status = coalesce(p_status, status), unread = coalesce(p_unread, unread) where id = p_thread;
end $$;

create or replace function public.support_thread_delete(p_thread uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Only the owner can delete support emails.'; end if;
  delete from support_threads where id = p_thread;
end $$;

create or replace function public.support_unread() returns int
language sql stable security definer set search_path = public as $$
  select case when is_owner() then (select count(*)::int from support_threads where unread and status = 'open') else 0 end
$$;

revoke all on function public.support_ingest(jsonb), public.support_reply_info(uuid),
  public.support_store_sent(uuid, uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.support_ingest(jsonb), public.support_reply_info(uuid),
  public.support_store_sent(uuid, uuid, text, text, text, text, text, text) to service_role;
revoke all on function public.support_threads_list(text, text, int), public.support_thread_get(uuid),
  public.support_thread_set(uuid, text, boolean), public.support_thread_delete(uuid), public.support_unread() from public, anon;
grant execute on function public.support_threads_list(text, text, int), public.support_thread_get(uuid),
  public.support_thread_set(uuid, text, boolean), public.support_thread_delete(uuid), public.support_unread() to authenticated;
