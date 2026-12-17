import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { ago, errMsg, useAction, useLive, useToast } from '../lib'
import type { SupportMessage, SupportStatus, SupportThread, SupportThreadRow } from '../types'

/* Admin → Support mail (owner only): emails to support@clutchvs.com, answered from the site through Resend. */

const SUPPORT_ADDRESS = 'support@clutchvs.com'
const Ico = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const P = {
  pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z',
  archive: 'M3 4h18v4H3zM5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z',
  dot: 'M12 12m-4 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  clip: 'M21.4 11.1 12.2 20.3a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5',
  back: 'M15 18l-6-6 6-6',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
}
const when = (iso: string) => {
  const d = new Date(iso)
  return Date.now() - d.getTime() < 20 * 3600_000 ? ago(iso) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
const fullDate = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const sizeOf = (n: number | null) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`)
const initials = (name: string, email: string) => (name || email).replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '@'

type Ask = { title: string; body: ReactNode; confirm: string; danger?: boolean; run: (v: string) => Promise<unknown>; ok: string }

export function SupportMail({ threadId, open, ask, onUnreadChange }: {
  threadId: string | null; open: (id: string | null) => void; ask: (a: Ask) => void; onUnreadChange: () => void
}) {
  const [status, setStatus] = useState<SupportStatus | 'all'>('open')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [compose, setCompose] = useState(false)
  useEffect(() => { const t = setTimeout(() => { setSearch(q.trim()); setPage(0) }, 250); return () => clearTimeout(t) }, [q])
  const list = useLive(() => api.supportThreads(status, search, page), [status, search, page], { total: 0, rows: [] as SupportThreadRow[] })
  const pages = Math.max(1, Math.ceil(list.data.total / 25))
  const refreshAll = () => { list.reload(); onUnreadChange() }
  const showing = compose ? 'compose' : threadId ? 'thread' : 'list'

  return (
    <div className="mail-wrap">
    <div className={`mail show-${showing}`}>
      <section className="mail-list" aria-label="Conversations">
        <div className="mail-tools">
          <div className="adm-search mail-search">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input placeholder="Search name, email or subject…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search support emails" />
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => { setCompose(true); open(null) }}><Ico d={P.pen} /> New email</button>
        </div>
        <div className="mail-filter" role="tablist" aria-label="Filter">
          {(['open', 'archived', 'all'] as const).map((s) => (
            <button key={s} role="tab" aria-selected={status === s} className={status === s ? 'on' : ''} onClick={() => { setStatus(s); setPage(0) }}>
              {s === 'open' ? 'Inbox' : s === 'archived' ? 'Archived' : 'All'}
            </button>
          ))}
        </div>
        <ul className="mail-rows">
          {list.data.rows.map((t) => (
            <li key={t.id}>
              <button className={`mail-row ${t.unread ? 'unread' : ''} ${t.id === threadId ? 'on' : ''}`} onClick={() => { setCompose(false); open(t.id) }}>
                <span className="mail-av" aria-hidden="true">{initials(t.contact_name, t.contact_email)}</span>
                <span className="mail-row-main">
                  <span className="mail-row-top"><b className="mail-who">{t.contact_name || t.contact_email}</b><small className="mail-when">{when(t.last_at)}</small></span>
                  <span className="mail-subj">{t.unread && <span className="mail-dot" aria-label="Unread" />}{t.subject}{t.message_count > 1 && <span className="mail-count">{t.message_count}</span>}</span>
                  <span className="mail-prev">{t.last_dir === 'out' && <span className="mail-you">You: </span>}{t.preview || '—'}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!list.loading && list.data.rows.length === 0 && (
          <div className="mail-empty">
            <Ico d={P.inbox} size={28} />
            <b>{search ? `Nothing found for “${search}”` : status === 'archived' ? 'No archived emails' : 'Inbox zero'}</b>
            <small className="muted">{search || status !== 'open' ? 'Try another filter.' : <>Emails sent to <b>{SUPPORT_ADDRESS}</b> show up here.</>}</small>
          </div>
        )}
        {list.error && <p className="form-error pad">{list.error}</p>}
        {pages > 1 && (
          <div className="mail-pager">
            <button className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Newer</button>
            <small className="muted">{page + 1} / {pages}</small>
            <button className="btn btn-ghost btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Older ›</button>
          </div>
        )}
      </section>

      <section className="mail-pane" aria-label="Conversation">
        {compose ? <Compose onClose={() => setCompose(false)} onSent={(id) => { setCompose(false); refreshAll(); open(id) }} />
          : threadId ? <Conversation key={threadId} id={threadId} back={() => open(null)} ask={ask} changed={refreshAll} />
          : <div className="mail-empty mail-pick"><Ico d={P.inbox} size={34} /><b>Pick a conversation</b><small className="muted">Only the owner can see this mailbox.</small></div>}
      </section>
    </div>
    </div>
  )
}

function Conversation({ id, back, ask, changed }: { id: string; back: () => void; ask: (a: Ask) => void; changed: () => void }) {
  const { data: t, loading, error, reload } = useLive(() => api.supportThread(id), [id], null as SupportThread | null)
  const { busy, run } = useAction()
  const marked = useRef(false)
  // opening it marked it read on the server: refresh the list and the badge once
  useEffect(() => { if (t && !marked.current) { marked.current = true; changed() } }, [t, changed])
  if (loading && !t) return <p className="muted pad">Loading…</p>
  if (error || !t) return <div className="pad"><p className="form-error">{error ?? 'Conversation not found.'}</p><button className="btn btn-ghost btn-sm" onClick={back}>‹ Back</button></div>
  const act = (fn: () => Promise<unknown>, ok: string, after?: () => void) => run(async () => { await fn(); changed(); after ? after() : reload() }, ok)
  return (
    <div className="mail-conv">
      <header className="mail-conv-head">
        <button className="icon-btn mail-back" onClick={back} aria-label="Back to inbox"><Ico d={P.back} size={18} /></button>
        <div className="grow mail-conv-title">
          <h2>{t.subject}</h2>
          <small className="muted">
            {t.contact_name ? <>{t.contact_name} · </> : null}<a href={`mailto:${t.contact_email}`}>{t.contact_email}</a>
            {t.user && <> · ClutchVS: <Link to={`/u/${encodeURIComponent(t.user.username)}`}>{t.user.username}</Link></>}
          </small>
        </div>
        <div className="row gap-sm mail-conv-actions">
          {t.status === 'open'
            ? <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => act(() => api.supportSetThread(t.id, { status: 'archived' }), 'Archived', back)}><Ico d={P.archive} /> Archive</button>
            : <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => act(() => api.supportSetThread(t.id, { status: 'open' }), 'Moved to inbox')}><Ico d={P.inbox} /> Move to inbox</button>}
          <button className="btn btn-ghost btn-sm" disabled={busy} title="Mark unread" onClick={() => act(() => api.supportSetThread(t.id, { unread: true }), 'Marked unread', back)}><Ico d={P.dot} /> <span className="hide-sm">Unread</span></button>
          <button className="btn btn-ghost btn-sm danger-text" disabled={busy} aria-label="Delete conversation" onClick={() => ask({
            title: 'Delete this conversation?', danger: true, confirm: 'Delete', ok: 'Conversation deleted',
            body: <p>All {t.messages.length} email{t.messages.length === 1 ? '' : 's'} with <b>{t.contact_email}</b> are removed from the site for good. Archive it instead if you may need it later.</p>,
            run: async () => { await api.supportDeleteThread(t.id); changed(); back() },
          })}><Ico d={P.trash} /></button>
        </div>
      </header>
      <ol className="mail-msgs">
        {t.messages.map((m) => <li key={m.id}><Message m={m} /></li>)}
      </ol>
      <Reply thread={t} onSent={() => { changed(); reload() }} />
    </div>
  )
}

function Message({ m }: { m: SupportMessage }) {
  const [html, setHtml] = useState(false)
  const toast = useToast()
  const out = m.direction === 'out'
  const failed = m.auth && ['spf', 'dkim', 'dmarc'].filter((k) => m.auth?.[k as 'spf'] === 'fail')
  const openAtt = async (attId: string) => {
    try { window.open(await api.supportAttachmentUrl(m.id, attId), '_blank', 'noopener,noreferrer') } catch (e) { toast(errMsg(e), 'err') }
  }
  return (
    <article className={`mail-msg ${out ? 'out' : 'in'}`}>
      <header className="mail-msg-head">
        <span className="mail-av sm" aria-hidden="true">{out ? 'CV' : initials(m.from_name, m.from_email)}</span>
        <div className="grow">
          <b>{out ? `ClutchVS Support${m.sent_by ? ` · ${m.sent_by}` : ''}` : m.from_name || m.from_email}</b>
          <small className="muted">{out ? `to ${m.to.join(', ')}` : m.from_name ? m.from_email : `to ${m.to.join(', ')}`}{m.cc.length ? ` · cc ${m.cc.join(', ')}` : ''}</small>
        </div>
        <small className="muted nowrap" title={fullDate(m.created_at)}>{when(m.created_at)}</small>
      </header>
      {failed && failed.length > 0 && (
        <p className="mail-warn"><Ico d={P.warn} size={15} /> Sender check failed ({failed.join(', ').toUpperCase()}): this email may not really come from {m.from_email}. Don't trust links or payment requests in it.</p>
      )}
      {html && m.html ? <HtmlBody html={m.html} /> : <div className="mail-text">{m.text || (m.html ? 'This email has no plain-text version.' : '(empty)')}</div>}
      {m.html && <button className="link-btn mail-toggle" onClick={() => setHtml(!html)}>{html ? 'Show plain text' : 'Show formatted email'}</button>}
      {m.attachments.length > 0 && (
        <div className="mail-atts">
          {m.attachments.map((a) => (
            <button key={a.id} className="mail-att" onClick={() => openAtt(a.id)} title="Open (links last 30 days)">
              <Ico d={P.clip} size={14} /> <span>{a.filename}</span>{a.size != null && <small className="muted">{sizeOf(a.size)}</small>}
            </button>
          ))}
        </div>
      )}
    </article>
  )
}

/** the sender's HTML in a locked iframe: no scripts, no forms, no access to the site; links open in a new tab */
function HtmlBody({ html }: { html: string }) {
  const [h, setH] = useState(240)
  const doc = useMemo(() => `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; font-src data: https:">
<base target="_blank"><style>body{margin:0;padding:14px;font:14px/1.5 Arial,sans-serif;color:#111;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style>
</head><body>${html}</body></html>`, [html])
  return (
    <iframe className="mail-html" title="Email content" sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin" srcDoc={doc} style={{ height: h }}
      onLoad={(e) => { try { const b = e.currentTarget.contentDocument?.body; if (b) setH(Math.min(Math.max(b.scrollHeight + 30, 120), 1600)) } catch { /* ignore */ } }} />
  )
}

function Reply({ thread, onSent }: { thread: SupportThread; onSent: () => void }) {
  const draftKey = `clutchvs_mail_draft_${thread.id}`
  const [text, setText] = useState(() => { try { return localStorage.getItem(draftKey) ?? '' } catch { return '' } })
  const { busy, run } = useAction()
  useEffect(() => { try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey) } catch { /* ignore */ } }, [text, draftKey])
  const send = () => run(async () => { await api.supportReply(thread.id, text); setText(''); onSent() }, `Reply sent to ${thread.contact_email}`)
  return (
    <form className="mail-reply" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send() }}>
      <label className="sr-only" htmlFor="mail-reply-text">Reply</label>
      <textarea id="mail-reply-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={20000}
        placeholder={`Reply to ${thread.contact_name || thread.contact_email}…`}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) { e.preventDefault(); send() } }} />
      <div className="row gap-sm mail-reply-foot">
        <small className="muted grow">From <b>{SUPPORT_ADDRESS}</b> · Ctrl+Enter to send</small>
        <button className="btn btn-primary btn-sm" disabled={busy || !text.trim()}><Ico d={P.send} /> {busy ? 'Sending…' : 'Send reply'}</button>
      </div>
    </form>
  )
}

function Compose({ onClose, onSent }: { onClose: () => void; onSent: (id: string) => void }) {
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [text, setText] = useState('')
  const { busy, run } = useAction()
  return (
    <form className="mail-compose" onSubmit={(e) => { e.preventDefault(); run(async () => onSent(await api.supportCompose(to, subject, text)), 'Email sent') }}>
      <header className="mail-conv-head">
        <button type="button" className="icon-btn mail-back" onClick={onClose} aria-label="Back to inbox"><Ico d={P.back} size={18} /></button>
        <h2 className="grow">New email</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
      </header>
      <label className="adm-field">From<input value={SUPPORT_ADDRESS} readOnly /></label>
      <label className="adm-field">To<input type="email" required value={to} onChange={(e) => setTo(e.target.value)} placeholder="player@example.com" autoFocus spellCheck={false} /></label>
      <label className="adm-field">Subject<input required value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} /></label>
      <label className="adm-field">Message<textarea required rows={10} value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} /></label>
      <div className="row gap-sm end">
        <button className="btn btn-primary" disabled={busy || !to.trim() || !subject.trim() || !text.trim()}><Ico d={P.send} /> {busy ? 'Sending…' : 'Send'}</button>
      </div>
    </form>
  )
}
