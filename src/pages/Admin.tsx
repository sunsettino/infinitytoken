import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar, Empty } from '../components'
import { PLATFORM_FEE, sizeLabel } from '../config'
import { ago, prizeFor, useAction, useAuth, useLive } from '../lib'
import { isStaff, type MatchReport, type AdminCryptoOrder, type AdminPaypalOrder, type AdminLogRow, type AdminOverview, type AdminUserDetail, type Match, type Profile, type Withdrawal } from '../types'
import { Select } from '../ui/Select'
import { Tok } from '../token'
import { Copy } from '../checkout'
import { KindIcon, TX_META, txKind, txNote } from '../notify'
import { SupportMail } from './AdminMail'
import { ReportList } from '../matchResult'
import { PagedFoot, usePaged } from '../paging'
import { useVipList } from '../vip'

/**
 * Admin & owner panel. Admins: overview, matches, users (read only). Owner: also roles, balances,
 * token payments, withdrawals and the log of every staff action. Every rule is enforced again on the server.
 */
type Tab = 'overview' | 'matches' | 'users' | 'mail' | 'payments' | 'withdrawals' | 'log'
const OWNER_TABS: Tab[] = ['mail', 'payments', 'withdrawals', 'log']

const I = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  swords: 'M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 6.5 14 2h3v3l-4.5 4.5M5 14l-2 2M8 17l-3 3',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9.5c0-1.4 1.3-2 3-2s3 .7 3 2-1.3 1.8-3 2.2-3 .9-3 2.3 1.3 2 3 2 3-.6 3-2M12 6v1.5M12 16.5V18',
  out: 'M12 19V5M5 12l7-7 7 7M4 21h16',
  log: 'M4 6h16M4 12h16M4 18h10',
  alert: 'M12 8v5M12 16h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  mail: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 6l9 7 9-7',
  live: 'M12 12m-3 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M9 6l6 6-6 6',
}
const Ico = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const usdc = (cents: number) => (cents / 100).toFixed(2)
const short = (a: string, n = 6) => (a.length > n * 2 + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a)

/* ---------------- confirm dialog (optional text field) ---------------- */
interface Ask { title: string; body: ReactNode; confirm: string; danger?: boolean; field?: { label: string; placeholder?: string; min?: number }; run: (value: string) => Promise<unknown>; ok: string }
function ConfirmModal({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [value, setValue] = useState('')
  const { busy, run } = useAction()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [busy, onClose])
  const ready = !ask.field || value.trim().length >= (ask.field.min ?? 1)
  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <form className="modal adm-confirm" role="dialog" aria-modal="true" aria-labelledby="adm-confirm-title" onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => { e.preventDefault(); if (ready && await run(() => ask.run(value.trim()), ask.ok)) onClose() }}>
        <div className="modal-head"><h2 id="adm-confirm-title">{ask.title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="adm-confirm-body">{ask.body}</div>
        {ask.field && (
          <label className="adm-field">{ask.field.label}
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={ask.field.placeholder} spellCheck={false} />
          </label>
        )}
        <div className="row gap-sm end">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className={`btn ${ask.danger ? 'btn-danger-solid' : 'btn-primary'}`} disabled={busy || !ready}>{busy ? 'Working…' : ask.confirm}</button>
        </div>
      </form>
    </div>
  )
}

/* ---------------- overview ---------------- */
function Stat({ icon, label, value, sub, tone }: { icon: string; label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="adm-stat" style={tone ? { ['--tone' as string]: tone } : undefined}>
      <span className="adm-stat-ico"><Ico d={icon} size={20} /></span>
      <div className="adm-stat-main"><small>{label}</small><b>{value}</b>{sub && <span className="muted small">{sub}</span>}</div>
    </div>
  )
}
function Overview({ o, owner, go }: { o: AdminOverview | null; owner: boolean; go: (t: Tab, q?: string) => void }) {
  if (!o) return <div className="loading">Loading…</div>
  const todo: { n: number; text: string; tab: Tab; q?: string; tone: string }[] = [
    { n: o.disputed, text: o.disputed === 1 ? 'dispute to resolve' : 'disputes to resolve', tab: 'matches' as Tab, tone: '#ff9f1c' },
    ...(owner ? [
      { n: o.withdrawals_pending ?? 0, text: (o.withdrawals_pending ?? 0) === 1 ? 'withdrawal to pay' : 'withdrawals to pay', tab: 'withdrawals' as Tab, tone: '#35a2ff' },
      { n: o.payments_review ?? 0, text: (o.payments_review ?? 0) === 1 ? 'payment under review' : 'payments under review', tab: 'payments' as Tab, q: 'review', tone: '#ff4d6a' },
      { n: o.payments_underpaid ?? 0, text: (o.payments_underpaid ?? 0) === 1 ? 'incomplete payment' : 'incomplete payments', tab: 'payments' as Tab, q: 'underpaid', tone: '#ffb547' },
    ] : []),
  ].filter((x) => x.n > 0)
  return (
    <>
      <div className="adm-stats">
        <Stat icon={I.users} label="Players" value={o.users} sub={`+${o.users_24h} in the last 24 h`} tone="#7c5cff" />
        <Stat icon={I.live} label="Live matches" value={o.live} sub={`${o.open} open · ${o.matches_24h} created today`} tone="#4ade80" />
        <Stat icon={I.alert} label="Disputes" value={o.disputed} sub={o.disputed ? 'waiting for staff' : 'all clear'} tone={o.disputed ? '#ff9f1c' : '#8c93a8'} />
        {owner && <>
          <Stat icon={I.coin} label="Tokens in circulation" value={<Tok v={o.tokens ?? 0} size={18} />} sub="sum of all balances" tone="#ffd23f" />
          <Stat icon={I.plus} label="USDC deposits" value={<Tok v={o.deposits_24h ?? 0} size={18} />} sub={<>today · <Tok v={o.deposits_7d ?? 0} size={12} /> in 7 days</>} tone="#4ade80" />
          <Stat icon={I.out} label="Withdrawals to pay" value={<Tok v={o.withdrawals_pending_amount ?? 0} size={18} />} sub={`${o.withdrawals_pending ?? 0} request${o.withdrawals_pending === 1 ? '' : 's'}`} tone="#35a2ff" />
        </>}
      </div>
      <section className="dash-card">
        <div className="dash-card-head"><span className="dash-ico"><Ico d={I.alert} size={20} /></span><h2>Needs attention</h2></div>
        {todo.length === 0 ? (
          <div className="adm-clear"><span className="adm-clear-ico">✓</span><b>Nothing to do right now</b><span className="muted small">New disputes{owner ? ', withdrawals and payment problems' : ''} show up here.</span></div>
        ) : (
          <div className="adm-todo">
            {todo.map((t) => (
              <button key={t.text} className="adm-todo-row" style={{ ['--tone' as string]: t.tone }} onClick={() => go(t.tab, t.q)}>
                <b className="adm-todo-n">{t.n}</b><span>{t.text}</span><Ico d={I.arrow} />
              </button>
            ))}
          </div>
        )}
      </section>
    </>
  )
}

/* ---------------- matches ---------------- */
function Matches({ ask }: { ask: (a: Ask) => void }) {
  const { me } = useAuth()
  const { data: list, loading } = useLive(() => api.adminDisputes(), [], [] as Match[])
  const disputedIds = list.filter((m) => m.status === 'disputed').map((m) => m.id)
  const { data: reports } = useLive(() => api.adminMatchReports(disputedIds), [disputedIds.join(',')], [] as MatchReport[])
  const [show, setShow] = useState<'disputed' | 'in_progress'>('disputed')
  const vips = useVipList()
  const vipPlus = (m: Match) => m.players.some((p) => vips[p.user_id]?.tier === 'vip_plus')
  const since = (m: Match) => m.disputed_at ?? m.accepted_at ?? m.created_at
  // disputes: VIP+ players first, then newest first (each group by when it went into dispute)
  const disputed = list.filter((m) => m.status === 'disputed')
    .sort((a, b) => Number(vipPlus(b)) - Number(vipPlus(a)) || since(b).localeCompare(since(a)))
  const live = list.filter((m) => m.status === 'in_progress').sort((a, b) => (b.accepted_at ?? b.created_at).localeCompare(a.accepted_at ?? a.created_at))
  const all = show === 'disputed' ? disputed : live
  const pg = usePaged(all, 5, 10)
  const rows = pg.rows
  const top = useRef<HTMLDivElement>(null)
  const resolve = (m: Match, w: 1 | 2 | 'refund') => ask({
    title: w === 'refund' ? 'Refund everyone?' : `${w === 1 ? m.team1_name : m.team2_name} wins?`,
    body: w === 'refund'
      ? <p>Every player of <b>{m.team1_name}</b> and <b>{m.team2_name}</b> gets their entry back. This can't be undone.</p>
      : <p><b>{w === 1 ? m.team1_name : m.team2_name}</b> receives the prize (<Tok v={prizeFor(m.entry_fee, m.team_size, PLATFORM_FEE)} /> per player). This can't be undone.</p>,
    confirm: w === 'refund' ? 'Refund all' : 'Confirm winner', danger: w === 'refund',
    run: () => api.adminResolve(m.id, w), ok: w === 'refund' ? 'Match refunded' : 'Match resolved',
  })
  return (
    <>
      <div className="seg adm-seg" role="radiogroup" aria-label="Matches" ref={top}>
        <button role="radio" aria-checked={show === 'disputed'} className={show === 'disputed' ? 'on' : ''} onClick={() => { setShow('disputed'); pg.reset() }}>Disputed <span className="adm-count">{disputed.length}</span></button>
        <button role="radio" aria-checked={show === 'in_progress'} className={show === 'in_progress' ? 'on' : ''} onClick={() => { setShow('in_progress'); pg.reset() }}>Live <span className="adm-count">{live.length}</span></button>
      </div>
      {loading && !list.length ? <div className="loading">Loading…</div> : rows.length === 0 ? (
        <div className="dash-card adm-clear"><span className="adm-clear-ico">✓</span><b>{show === 'disputed' ? 'No disputes' : 'No live matches'}</b><span className="muted small">{show === 'disputed' ? 'When both teams claim the win, or a player reports the match, it lands here.' : 'Matches being played right now show up here. Staff can act only once a match is disputed.'}</span></div>
      ) : (
        <div className="adm-matches">
          {rows.map((m) => (
            <article key={m.id} className={`adm-match ${m.status}`}>
              <header>
                <span className={`status status-${m.status}`}>{m.status === 'disputed' ? 'Disputed' : 'Live'}</span>
                {m.status === 'disputed' && vipPlus(m) && <span className="adm-vipplus" title="A VIP+ player is in this match: priority support">VIP+ priority</span>}
                <span className="muted small">{sizeLabel(m.team_size)} · {m.mode} · {m.status === 'disputed' ? `disputed ${ago(since(m))}` : `started ${ago(m.accepted_at ?? m.created_at)}`}</span>
                <Link to={`/match/${m.id}`} className="adm-open">Open room <Ico d={I.arrow} size={14} /></Link>
              </header>
              <div className="adm-vs">
                <div className="adm-team"><small>Team 1</small><b>{m.team1_name}</b><span className={`adm-report ${m.report1 ?? 'none'}`}>{m.report1 ? (m.report1 === 'win' ? 'says: we won' : 'says: we lost') : 'no report'}</span></div>
                <span className="adm-vs-mid">VS</span>
                <div className="adm-team right"><small>Team 2</small><b>{m.team2_name}</b><span className={`adm-report ${m.report2 ?? 'none'}`}>{m.report2 ? (m.report2 === 'win' ? 'says: we won' : 'says: we lost') : 'no report'}</span></div>
              </div>
              {m.status === 'disputed' && <div className="adm-reports"><ReportList reports={reports.filter((r) => r.match_id === m.id)} m={m} /></div>}
              <div className="adm-match-foot">
                <span className="muted small">Entry <Tok v={m.entry_fee} size={12} /> per player · pot <Tok v={m.entry_fee * m.team_size * 2} size={12} /></span>
                {m.status !== 'disputed' ? <span className="muted small">Live · nothing to do yet</span>
                  : me?.role !== 'owner' && m.players.some((p) => p.user_id === me?.id) ? <span className="muted small">You play in this match: another staff member must resolve it</span> : (
                  <div className="row gap-sm wrap-row">
                    <button className="btn btn-ghost btn-sm" onClick={() => resolve(m, 1)}>{m.team1_name} wins</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => resolve(m, 2)}>{m.team2_name} wins</button>
                    <button className="btn btn-danger btn-sm" onClick={() => resolve(m, 'refund')}>Refund all</button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {rows.length > 0 && <PagedFoot pg={pg} top={top} label="Match pages" />}
    </>
  )
}

/* ---------------- users ---------------- */
type UserRow = Profile & { balance: number }
function Users({ owner, ask }: { owner: boolean; ask: (a: Ask) => void }) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t) }, [q])
  const { data: users, loading } = useLive(() => api.adminUsers(debounced), [debounced], [] as UserRow[])
  const [open, setOpen] = useState<UserRow | null>(null)
  const current = open ? users.find((u) => u.id === open.id) ?? open : null
  return (
    <>
      <div className="adm-search">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input placeholder="Search by username…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
      </div>
      <div className="table-wrap">
        <table className="table adm-users">
          <thead><tr><th>Player</th><th>Role</th><th className="right">Balance</th><th className="right">W / L</th><th>Joined</th><th aria-label="Open" /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="clickable" onClick={() => setOpen(u)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(u) }}>
                <td><span className="adm-user"><Avatar name={u.username} size={32} avatar={u.avatar} /><span><b>{u.username}</b><small className="muted">{u.epic_name || 'Epic not linked'}</small></span></span></td>
                <td><span className={`adm-role ${u.role}`}>{u.role}</span></td>
                <td className="right"><Tok v={u.balance} /></td>
                <td className="right">{u.wins} / {u.losses}</td>
                <td className="muted nowrap">{ago(u.created_at)}</td>
                <td className="right"><Ico d={I.arrow} size={16} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && users.length === 0 && <p className="muted pad">No players match “{debounced}”.</p>}
      </div>
      <p className="muted small">Showing the newest 50{debounced ? ' matches' : ' players'}. Search to find anyone else.</p>
      {current && <UserSheet u={current} owner={owner} ask={ask} onClose={() => setOpen(null)} />}
    </>
  )
}

function UserSheet({ u, owner, ask, onClose }: { u: UserRow; owner: boolean; ask: (a: Ask) => void; onClose: () => void }) {
  const { me } = useAuth()
  const { data: d } = useLive(() => api.adminUserDetail(u.id), [u.id, u.balance, u.role], null as AdminUserDetail | null)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const { busy } = useAction()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const cents = Math.round(Number(amount) * 100)
  const canAdjust = owner && Number.isFinite(cents) && cents !== 0 && reason.trim().length >= 3
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal adm-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={(e) => e.stopPropagation()}>
        <div className="adm-sheet-head">
          <Avatar name={u.username} size={56} avatar={u.avatar} decoration={u.decoration} />
          <div className="grow">
            <h2 id="sheet-title">{u.username} <span className={`adm-role ${u.role}`}>{u.role}</span></h2>
            <span className="muted small">{u.epic_name ? `Epic: ${u.epic_name}` : 'Epic not linked'} · {u.region} · joined {new Date(u.created_at).toLocaleDateString('en-GB')}</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="adm-mini-stats">
          <div><small>Balance</small><b className="cash"><Tok v={u.balance} /></b></div>
          <div><small>W / L</small><b>{u.wins} / {u.losses}</b></div>
          <div><small>Matches</small><b>{d?.matches ?? '…'}</b></div>
          <div><small>Net earnings</small><b><Tok v={u.earnings} signed /></b></div>
        </div>
        <Link to={`/u/${u.username}`} className="link small" onClick={onClose}>Open public profile ↗</Link>

        {owner && u.role !== 'owner' && u.id !== me?.id && (
          <div className="adm-box">
            <b>Role</b>
            <Select size="sm" ariaLabel={`Role of ${u.username}`} value={u.role as 'user' | 'admin'} disabled={busy}
              onChange={(r) => ask({
                title: r === 'admin' ? `Make ${u.username} an admin?` : `Remove ${u.username} from staff?`,
                body: r === 'admin' ? <p>Admins can resolve disputes, see live matches and look up players. They can't touch balances, payments or withdrawals.</p> : <p>{u.username} loses access to the admin panel.</p>,
                confirm: r === 'admin' ? 'Make admin' : 'Remove admin', danger: r !== 'admin', run: () => api.adminSetRole(u.id, r), ok: `${u.username} is now ${r}`,
              })}
              options={[{ value: 'user', label: 'Player' }, { value: 'admin', label: 'Admin (staff)', color: '#ff4d6a' }]} />
          </div>
        )}
        {owner && (
          <form className="adm-box adm-adjust" onSubmit={(e) => {
            e.preventDefault()
            if (!canAdjust) return
            ask({
              title: `${cents > 0 ? 'Add' : 'Remove'} ${usdc(Math.abs(cents))} tokens?`,
              body: <p>{cents > 0 ? 'Adds' : 'Removes'} <b><Tok v={Math.abs(cents)} /></b> {cents > 0 ? 'to' : 'from'} <b>{u.username}</b>'s balance. The reason “{reason.trim()}” appears in their history and in the log.</p>,
              confirm: 'Apply', danger: cents < 0,
              run: () => api.adminAdjustBalance(u.id, cents, reason.trim()).then(() => { setAmount(''); setReason('') }), ok: 'Balance updated',
            })
          }}>
            <b>Adjust balance</b>
            <div className="adm-adjust-row">
              <input type="number" step="0.01" placeholder="+5 or -2.50" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in tokens" />
              <input placeholder="Reason (shown to the player)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" maxLength={120} />
              <button className="btn btn-primary" disabled={!canAdjust || busy}>Apply</button>
            </div>
          </form>
        )}

        <div className="adm-box">
          <b>Latest transactions</b>
          {!d ? <span className="muted small">Loading…</span> : d.transactions.length === 0 ? <span className="muted small">No transactions.</span> : (
            <ul className="adm-tx">
              {d.transactions.map((t) => {
                const m = TX_META[txKind(t)]
                return (
                  <li key={t.id}>
                    <KindIcon icon={m.icon} color={m.color} size={28} />
                    <span className="grow"><span className="adm-tx-note">{txNote(t.note)}</span><small className="muted">{m.label} · {ago(t.created_at)}</small></span>
                    <b className={t.amount >= 0 ? 'cash' : 'neg'}><Tok v={t.amount} signed size={13} /></b>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        {owner && d?.orders && d.orders.length > 0 && (
          <div className="adm-box">
            <b>Token payments</b>
            <ul className="adm-plain">{d.orders.map((o) => <li key={o.id}><span className={`adm-pay ${o.status}`}>{payLabel[o.status]}</span> {o.tokens} tokens · {o.received_usdc.toFixed(2)} / {o.quote_usdc.toFixed(2)} USDC <small className="muted">· {ago(o.created_at)}</small></li>)}</ul>
          </div>
        )}
        {owner && d?.withdrawals && d.withdrawals.length > 0 && (
          <div className="adm-box">
            <b>Withdrawals</b>
            <ul className="adm-plain">{d.withdrawals.map((w) => <li key={w.id}><span className={`wd-status wd-${w.status}`}>{wdLabel[w.status]}</span> {usdc(w.amount)} USDC → <code className="small">{short(w.address)}</code> <small className="muted">· {ago(w.created_at)}</small></li>)}</ul>
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------- token payments (owner) ---------------- */
const payLabel: Record<string, string> = { awaiting: 'Waiting', confirming: 'Confirming', underpaid: 'Incomplete', paid: 'Paid', review: 'Review', closed: 'Closed', partial: 'Paid' }
function Payments({ ask, initial }: { ask: (a: Ask) => void; initial: string }) {
  const [status, setStatus] = useState(initial)
  const { data: list, loading } = useLive(() => api.adminCryptoOrders(status), [status], [] as AdminCryptoOrder[])
  const FILTERS = [['', 'All'], ['review', 'Review'], ['underpaid', 'Incomplete'], ['awaiting', 'Waiting'], ['paid', 'Paid'], ['closed', 'Closed']]
  const act = (o: AdminCryptoOrder, action: 'credit' | 'close') => ask({
    title: action === 'credit' ? `Credit ${o.tokens} tokens to ${o.username}?` : 'Close this order?',
    body: action === 'credit'
      ? <p>Received <b>{o.received_usdc.toFixed(2)}</b> of <b>{o.quote_usdc.toFixed(2)} USDC</b>. {o.username} gets the full pack (<Tok v={o.tokens * 100} />). Check the payment on the blockchain first.</p>
      : <p>The order stops being watched and nothing is credited. Received so far: <b>{o.received_usdc.toFixed(2)} USDC</b> (no refunds, see the Terms).</p>,
    confirm: action === 'credit' ? 'Credit pack' : 'Close order', danger: action === 'close',
    run: () => api.adminCryptoReview(o.id, action), ok: action === 'credit' ? 'Tokens credited' : 'Order closed',
  })
  return (
    <>
      <div className="adm-chips" role="radiogroup" aria-label="Payment status">
        {FILTERS.map(([v, l]) => <button key={v} role="radio" aria-checked={status === v} className={`chip-btn ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}
      </div>
      {loading && !list.length ? <div className="loading">Loading…</div> : list.length === 0 ? <p className="muted">No payments here.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Status</th><th>Player</th><th>Pack</th><th className="right">Received / due</th><th>Created</th><th>Actions</th></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id}>
                  <td><span className={`adm-pay ${o.status}`}>{payLabel[o.status]}</span></td>
                  <td><b>{o.username}</b><br /><small className="muted">deposit <a className="link" href={`https://solscan.io/account/${o.address_in}`} target="_blank" rel="noreferrer">{short(o.address_in, 4)} ↗</a></small></td>
                  <td><Tok v={o.tokens * 100} /></td>
                  <td className="right nowrap">{o.received_usdc.toFixed(2)} / {o.quote_usdc.toFixed(2)} USDC</td>
                  <td className="muted nowrap">{ago(o.created_at)}</td>
                  <td>{['review', 'underpaid', 'awaiting', 'confirming'].includes(o.status) ? (
                    <div className="row gap-sm wrap-row">
                      <button className="btn btn-ghost btn-sm" onClick={() => act(o, 'credit')}>Credit pack</button>
                      <button className="btn btn-danger btn-sm" onClick={() => act(o, 'close')}>Close</button>
                    </div>
                  ) : <span className="muted small">{o.credited ? <>+<Tok v={o.credited} size={12} /></> : '—'}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">Payments are credited automatically once verified on the blockchain. Use these buttons only for orders in Review or ones you decide to settle by hand.</p>
    </>
  )
}

function PaymentsTabs({ ask, initial }: { ask: (a: Ask) => void; initial: string }) {
  const [kind, setKind] = useState<'paypal' | 'usdc'>('paypal')
  return (
    <>
      <div className="pay-methods" role="radiogroup" aria-label="Payment method">
        <button role="radio" aria-checked={kind === 'paypal'} className={kind === 'paypal' ? 'on' : ''} onClick={() => setKind('paypal')}>PayPal</button>
        <button role="radio" aria-checked={kind === 'usdc'} className={kind === 'usdc' ? 'on' : ''} onClick={() => setKind('usdc')}>USDC</button>
      </div>
      {kind === 'paypal' ? <PaypalPayments ask={ask} initial={initial} /> : <Payments ask={ask} initial={initial} />}
    </>
  )
}

const ppLabel: Record<AdminPaypalOrder['status'], string> = { underpaid: 'Incomplete', paid: 'Paid', review: 'Review', closed: 'Closed' }
function PaypalPayments({ ask, initial }: { ask: (a: Ask) => void; initial: string }) {
  const [status, setStatus] = useState(initial)
  const { data: list, loading } = useLive(() => api.adminPaypalOrders(status), [status], [] as AdminPaypalOrder[])
  const FILTERS = [['', 'All'], ['review', 'Review'], ['underpaid', 'Incomplete'], ['paid', 'Paid'], ['closed', 'Closed']]
  const e = (v: number) => `€${v.toFixed(2)}`
  const act = (o: AdminPaypalOrder, action: 'credit' | 'close') => ask({
    title: action === 'credit' ? `Credit ${o.tokens} tokens to ${o.username}?` : 'Close this order?',
    body: action === 'credit'
      ? <p>Received <b>{e(o.received_eur)}</b> of <b>{e(o.price_eur)}</b> from {o.payer_email}{o.review_reason ? ` (${o.review_reason})` : ''}. {o.username} gets the full pack (<Tok v={o.tokens * 100} />). Check the payment in PayPal first.</p>
      : <p>Nothing is credited. Received so far: <b>{e(o.received_eur)}</b> (no refunds, see the Terms).</p>,
    confirm: action === 'credit' ? 'Credit pack' : 'Close order', danger: action === 'close',
    run: () => api.adminPaypalReview(o.id, action), ok: action === 'credit' ? 'Tokens credited' : 'Order closed',
  })
  return (
    <>
      <div className="adm-chips" role="radiogroup" aria-label="Payment status">
        {FILTERS.map(([v, l]) => <button key={v} role="radio" aria-checked={status === v} className={`chip-btn ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}
      </div>
      {loading && !list.length ? <div className="loading">Loading…</div> : list.length === 0 ? <p className="muted">No PayPal payments here.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Status</th><th>Player</th><th>Pack</th><th className="right">Received / due</th><th>Created</th><th>Actions</th></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id}>
                  <td><span className={`adm-pay ${o.status}`}>{ppLabel[o.status]}</span>{o.review_reason && <><br /><small className="muted">{o.review_reason}</small></>}</td>
                  <td><b>{o.username}</b><br /><small className="muted">{o.payer_email}</small></td>
                  <td><Tok v={o.tokens * 100} /></td>
                  <td className="right nowrap">{e(o.received_eur)} / {e(o.price_eur)}</td>
                  <td className="muted nowrap">{ago(o.created_at)}</td>
                  <td>{['review', 'underpaid'].includes(o.status) ? (
                    <div className="row gap-sm wrap-row">
                      {o.credited === 0 && <button className="btn btn-ghost btn-sm" onClick={() => act(o, 'credit')}>Credit pack</button>}
                      <button className="btn btn-danger btn-sm" onClick={() => act(o, 'close')}>Close</button>
                    </div>
                  ) : <span className="muted small">{o.credited ? <>+<Tok v={o.credited} size={12} /></> : '—'}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">PayPal Friends &amp; Family payments are credited automatically. Review = Goods &amp; Services, another currency, or a refund/chargeback on a paid order: every payment is also posted in the Discord channel.</p>
    </>
  )
}

/* ---------------- withdrawals (owner) ---------------- */
const wdLabel: Record<Withdrawal['status'], string> = { pending: 'To pay', paid: 'Paid', rejected: 'Rejected' }
function Withdrawals({ ask }: { ask: (a: Ask) => void }) {
  const [status, setStatus] = useState<'' | Withdrawal['status']>('pending')
  const { data: list, loading } = useLive(() => api.adminWithdrawals(status), [status], [] as Withdrawal[])
  const total = list.filter((w) => w.status === 'pending').reduce((a, w) => a + w.amount, 0)
  const paid = (w: Withdrawal) => ask({
    title: `Mark ${usdc(w.amount)} USDC as paid?`,
    body: <><p>Send <b>{usdc(w.amount)} USDC</b> on <b>Solana</b> to <b>{w.username}</b>'s address from your wallet, then paste the transaction signature here.</p><code className="adm-addr">{w.address}</code></>,
    field: { label: 'Transaction signature', placeholder: 'e.g. 5Kj3…', min: 60 }, confirm: 'Mark as paid',
    run: (tx) => api.adminWithdrawalPaid(w.id, tx), ok: 'Withdrawal marked as paid',
  })
  const reject = (w: Withdrawal) => ask({
    title: 'Reject and refund?',
    body: <p><b><Tok v={w.amount} /></b> go back to <b>{w.username}</b>'s balance. They see the reason you write.</p>,
    field: { label: 'Reason (shown to the player)', placeholder: 'e.g. identity check failed', min: 3 }, confirm: 'Reject & refund', danger: true,
    run: (reason) => api.adminWithdrawalReject(w.id, reason), ok: 'Withdrawal rejected, tokens refunded',
  })
  return (
    <>
      <div className="adm-chips" role="radiogroup" aria-label="Withdrawal status">
        {([['pending', 'To pay'], ['paid', 'Paid'], ['rejected', 'Rejected'], ['', 'All']] as const).map(([v, l]) =>
          <button key={v} role="radio" aria-checked={status === v} className={`chip-btn ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}
        {status === 'pending' && list.length > 0 && <span className="muted small adm-chips-sum">Total to pay: <b>{usdc(total)} USDC</b></span>}
      </div>
      {loading && !list.length ? <div className="loading">Loading…</div> : list.length === 0 ? (
        <div className="dash-card adm-clear"><span className="adm-clear-ico">✓</span><b>{status === 'pending' ? 'No withdrawals to pay' : 'Nothing here'}</b><span className="muted small">Players' withdrawal requests appear here with their Solana address.</span></div>
      ) : (
        <div className="adm-wds">
          {list.map((w) => (
            <article key={w.id} className={`adm-wd ${w.status}`}>
              <div className="adm-wd-amount"><b>{usdc(w.amount)}</b><small>USDC</small></div>
              <div className="adm-wd-main">
                <div><b>{w.username}</b> <span className={`wd-status wd-${w.status}`}>{wdLabel[w.status]}</span> <small className="muted">· requested {ago(w.created_at)}</small></div>
                <div className="adm-wd-addr"><code>{w.address}</code><Copy text={w.address} label="Address" /><a className="link small" href={`https://solscan.io/account/${w.address}`} target="_blank" rel="noreferrer">Solscan ↗</a></div>
                {w.status === 'paid' && w.txid && <small className="muted">Paid {w.processed_at ? ago(w.processed_at) : ''} by {w.processed_by_name ?? 'owner'} · <a className="link" href={`https://solscan.io/tx/${w.txid}`} target="_blank" rel="noreferrer">tx {short(w.txid, 5)} ↗</a></small>}
                {w.status === 'rejected' && <small className="muted">Rejected by {w.processed_by_name ?? 'owner'}: {w.note}</small>}
              </div>
              {w.status === 'pending' && (
                <div className="adm-wd-actions">
                  <button className="btn btn-primary btn-sm" onClick={() => paid(w)}>Mark as paid</button>
                  <button className="btn btn-danger btn-sm" onClick={() => reject(w)}>Reject & refund</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </>
  )
}

/* ---------------- log (owner) ---------------- */
const LOG_LABEL: Record<string, { label: string; color: string }> = {
  match_resolved: { label: 'Match resolved', color: '#7c5cff' },
  balance_adjusted: { label: 'Balance adjusted', color: '#ffd23f' },
  role_changed: { label: 'Role changed', color: '#ff4d6a' },
  withdrawal_paid: { label: 'Withdrawal paid', color: '#4ade80' },
  withdrawal_rejected: { label: 'Withdrawal rejected', color: '#ff9f1c' },
  payment_credited: { label: 'Payment credited', color: '#35a2ff' },
  payment_closed: { label: 'Payment closed', color: '#8c93a8' },
}
function Log() {
  const { data: all, loading } = useLive(() => api.adminLog(), [], [] as AdminLogRow[])
  const pg = usePaged(all, 10, 25)
  const rows = pg.rows
  const top = useRef<HTMLDivElement>(null)
  if (loading && !all.length) return <div className="loading">Loading…</div>
  if (!all.length) return <p className="muted">No staff actions yet. Resolutions, balance changes, roles, withdrawals and payment decisions are recorded here.</p>
  return (
    <>
    <div className="table-wrap" ref={top}>
      <table className="table">
        <thead><tr><th>When</th><th>Staff</th><th>Action</th><th>Player</th><th>Details</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const l = LOG_LABEL[r.action] ?? { label: r.action, color: '#8c93a8' }
            return (
              <tr key={r.id}>
                <td className="muted nowrap" title={new Date(r.created_at).toLocaleString()}>{ago(r.created_at)}</td>
                <td><b>{r.actor ?? '—'}</b></td>
                <td><span className="adm-tag" style={{ ['--tone' as string]: l.color }}>{l.label}</span></td>
                <td>{r.target ? <Link to={`/u/${r.target}`} className="link">{r.target}</Link> : <span className="muted">—</span>}</td>
                <td className="small">{r.detail}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
    <PagedFoot pg={pg} top={top} label="Staff log pages" />
    </>
  )
}

/* ---------------- page ---------------- */
const HEAD: Record<Tab, [string, string]> = {
  overview: ['Overview', 'How the site is doing and what needs you.'],
  matches: ['Matches', 'Resolve disputes and keep an eye on live matches.'],
  users: ['Players', 'Look up any player. Click a row for details.'],
  mail: ['Support mail', 'Emails to support@clutchvs.com. Only the owner can see them.'],
  payments: ['Token payments', 'PayPal and USDC orders from the Tokens shop.'],
  withdrawals: ['Withdrawals', 'Pay players in USDC on Solana, or reject and refund.'],
  log: ['Staff log', 'Every staff action, newest first.'],
}
export default function Admin() {
  const { me } = useAuth()
  const [sp, setSp] = useSearchParams()
  const staff = isStaff(me?.role)
  const owner = me?.role === 'owner'
  const raw = sp.get('tab') as Tab | null
  const tab: Tab = raw && Object.keys(HEAD).includes(raw) && (owner || !OWNER_TABS.includes(raw)) ? raw : 'overview'
  const { data: ov } = useLive(() => (staff ? api.adminOverview() : Promise.resolve(null)), [staff], null as AdminOverview | null)
  const [askState, setAsk] = useState<Ask | null>(null)
  const { data: mailUnread, reload: reloadUnread } = useLive(() => (owner ? api.supportUnread() : Promise.resolve(0)), [owner], 0)
  const go = (t: Tab, q?: string) => { const n = new URLSearchParams(); if (t !== 'overview') n.set('tab', t); if (q) n.set('q', q); setSp(n, { replace: true }); window.scrollTo({ top: 0 }) }
  if (!staff) return <Empty title="Staff only">This page is for ClutchVS staff.</Empty>
  const Nav = ({ t, icon, label, badge, tone }: { t: Tab; icon: string; label: string; badge?: number | null; tone?: string }) => (
    <button className={`dash-nav-item ${tab === t ? 'on' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => go(t)}>
      <Ico d={icon} /> {label}{badge ? <span className="adm-badge" style={tone ? { background: tone } : undefined}>{badge}</span> : null}
    </button>
  )
  const payTodo = (ov?.payments_review ?? 0) + (ov?.payments_underpaid ?? 0)
  return (
    <div className="dash adm">
      <aside className="dash-side">
        <div className="dash-me">
          <b className="dash-me-name">Staff panel</b>
          <span className={`adm-role ${me?.role}`}>{owner ? 'owner' : 'admin'} · {me?.username}</span>
        </div>
        <nav className="dash-nav" aria-label="Admin">
          <Nav t="overview" icon={I.home} label="Overview" />
          <Nav t="matches" icon={I.swords} label="Matches" badge={ov?.disputed} tone="#ff9f1c" />
          <Nav t="users" icon={I.users} label="Players" />
          {owner && <>
            <span className="adm-nav-sep">Owner</span>
            <Nav t="mail" icon={I.mail} label="Support mail" badge={mailUnread} tone="#7c5cff" />
            <Nav t="payments" icon={I.coin} label="Payments" badge={payTodo} tone="#ff4d6a" />
            <Nav t="withdrawals" icon={I.out} label="Withdrawals" badge={ov?.withdrawals_pending} tone="#35a2ff" />
            <Nav t="log" icon={I.log} label="Staff log" />
          </>}
        </nav>
      </aside>
      <div className="dash-main">
        <div className="dash-head"><h1>{HEAD[tab][0]}</h1><p className="muted">{HEAD[tab][1]}</p></div>
        {tab === 'overview' && <Overview o={ov} owner={owner} go={go} />}
        {tab === 'matches' && <Matches ask={setAsk} />}
        {tab === 'users' && <Users owner={owner} ask={setAsk} />}
        {tab === 'mail' && owner && (
          <SupportMail threadId={sp.get('t')} ask={setAsk} onUnreadChange={reloadUnread}
            open={(id) => { const n = new URLSearchParams({ tab: 'mail' }); if (id) n.set('t', id); setSp(n, { replace: true }) }} />
        )}
        {tab === 'payments' && owner && <PaymentsTabs ask={setAsk} initial={sp.get('q') ?? ''} />}
        {tab === 'withdrawals' && owner && <Withdrawals ask={setAsk} />}
        {tab === 'log' && owner && <Log />}
      </div>
      {askState && <ConfirmModal ask={askState} onClose={() => setAsk(null)} />}
    </div>
  )
}
