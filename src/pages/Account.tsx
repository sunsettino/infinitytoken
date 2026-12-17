import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar, Empty, identityHidden } from '../components'
import { afterStatsReset, MatchRow, resetDate, rowResult, type RowResult } from '../matchRow'
import { MIN_WITHDRAW } from '../config'
import { ago, level, useAction, useAuth, useLive } from '../lib'
import type { Match, Profile as P, Transaction, Withdrawal } from '../types'
import { KindIcon, TX_META, txKind, txNote } from '../notify'
import { TitleText, resolveTitle } from '../shop/title'
import { LiveTag } from '../live'
import { VipName, VipTag } from '../vip'
import { Tok, TokenIcon } from '../token'
import { TipButton } from '../tip'

const PREVIEW = 10
const PAGE_SIZE = 25

/** Wallet history: the last 10, then "Show more" opens pages of 25. */
function TxHistory({ txs }: { txs: Transaction[] }) {
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(0)
  const top = useRef<HTMLDivElement>(null)
  const pages = Math.max(1, Math.ceil(txs.length / PAGE_SIZE))
  const p = Math.min(page, pages - 1)
  const rows = expanded ? txs.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE) : txs.slice(0, PREVIEW)
  const go = (n: number) => { setPage(n); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  return (
    <>
      <div className="section-head history-head" ref={top}>
        <h2 className="section-title">History</h2>
        {txs.length > 0 && <small className="muted">{txs.length} transaction{txs.length === 1 ? '' : 's'}</small>}
      </div>
      {txs.length === 0 ? (
        <div className="card tx-empty"><KindIcon icon={TX_META.deposit.icon} color="#7c5cff" size={44} /><b>No transactions yet</b><span className="muted small">Buy tokens or join a match and it shows up here.</span></div>
      ) : (
        <div className="table-wrap">
          <table className="table tx-table">
            <thead><tr><th>Type</th><th>Details</th><th>When</th><th className="right">Amount</th></tr></thead>
            <tbody>
              {rows.map((t) => {
                const m = TX_META[txKind(t)]
                return (
                  <tr key={t.id}>
                    <td><span className="tx-badge" style={{ ['--kc' as string]: m.color }}>{m.icon}{m.label}</span></td>
                    <td>{t.match_id ? <Link to={`/match/${t.match_id}`} className="link">{txNote(t.note)}</Link> : txNote(t.note)}</td>
                    <td className="muted nowrap" title={new Date(t.created_at).toLocaleString()}>{ago(t.created_at)}</td>
                    <td className={`right ${t.amount >= 0 ? 'cash' : 'neg'}`}><Tok v={t.amount} signed /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {(txs.length > PREVIEW || expanded) && (
            <div className="tx-foot">
              {expanded && pages > 1 ? (
                <>
                  <small className="muted">{p * PAGE_SIZE + 1}–{Math.min(txs.length, (p + 1) * PAGE_SIZE)} of {txs.length}</small>
                  <Pager page={p} pages={pages} onPage={go} />
                </>
              ) : <small className="muted">{expanded ? `All ${txs.length}` : `Last ${Math.min(PREVIEW, txs.length)} of ${txs.length}`}</small>}
              <button className="btn btn-ghost btn-sm" onClick={() => { setExpanded(!expanded); setPage(0); if (expanded) top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>
                {expanded ? 'Show less' : 'Show more'}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

/** 1 … 4 5 [6] 7 8 … 20 */
function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) {
  const nums: (number | '…')[] = []
  for (let i = 0; i < pages; i++) {
    if (i === 0 || i === pages - 1 || Math.abs(i - page) <= 1) nums.push(i)
    else if (nums[nums.length - 1] !== '…') nums.push('…')
  }
  return (
    <nav className="pager" aria-label="History pages">
      <button className="pg" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
      {nums.map((n, i) => n === '…'
        ? <span key={`e${i}`} className="pg-gap">…</span>
        : <button key={n} className={`pg ${n === page ? 'on' : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n + 1}</button>)}
      <button className="pg" disabled={page === pages - 1} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
    </nav>
  )
}

const ResetIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" /></svg>
)

/** Profile match history: compact rows, filters, last 10 then pages of 25 (like the wallet history). */
type HistFilter = 'all' | 'win' | 'loss' | 'dispute'
function MatchHistory({ matches, userId, username, resetAt }: { matches: Match[]; userId: string; username: string; resetAt?: string | null }) {
  const [filter, setFilter] = useState<HistFilter>('all')
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(0)
  const top = useRef<HTMLDivElement>(null)
  // only results: won, lost, or disputed (waiting for staff). Open, live and cancelled matches are left out.
  // and after a "Reset Stats" only matches finished since then
  const sorted = matches.filter((m) => ((m.status === 'completed' && m.winner_side) || m.status === 'disputed') && afterStatsReset(m, resetAt)).sort((a, b) => (b.completed_at ?? b.created_at).localeCompare(a.completed_at ?? a.created_at))
  const results = new Map<string, RowResult>(sorted.map((m) => [m.id, rowResult(m, userId)]))
  const count = (f: HistFilter) => (f === 'all' ? sorted.length : sorted.filter((m) => results.get(m.id) === f).length)
  const list = filter === 'all' ? sorted : sorted.filter((m) => results.get(m.id) === filter)
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const p = Math.min(page, pages - 1)
  const rows = expanded ? list.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE) : list.slice(0, PREVIEW)
  const form = sorted.filter((m) => { const r = results.get(m.id); return r === 'win' || r === 'loss' }).slice(0, 10)
  const go = (n: number) => { setPage(n); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const pick = (f: HistFilter) => { setFilter(f); setPage(0); setExpanded(false) }
  const TABS: { id: HistFilter; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'win', label: 'Won' }, { id: 'loss', label: 'Lost' }, { id: 'dispute', label: 'Disputed' }]
  return (
    <section className="mh" ref={top}>
      <div className="mh-head">
        <h2 className="section-title">Match history</h2>
        {form.length > 0 && (
          <div className="mh-form" aria-label={`Last ${form.length} results`}>
            <small className="muted">Form</small>
            {[...form].reverse().map((m) => { const w = results.get(m.id) === 'win'; return <i key={m.id} className={w ? 'w' : 'l'} title={w ? 'Win' : 'Loss'}>{w ? 'W' : 'L'}</i> })}
          </div>
        )}
      </div>
      {resetAt && <p className="mh-reset muted small"><ResetIcon /> Stats reset on {resetDate(resetAt)} · older matches are hidden</p>}
      {sorted.length === 0 ? (
        <div className="card mh-empty"><b>{resetAt ? 'No matches since the reset' : 'No matches yet'}</b><span className="muted small">{username}'s matches will show up here.</span></div>
      ) : (
        <>
          <div className="seg mh-tabs" role="radiogroup" aria-label="Show">
            {TABS.map((t) => (
              <button key={t.id} role="radio" aria-checked={filter === t.id} className={filter === t.id ? 'on' : ''} onClick={() => pick(t.id)}>
                {t.label} <span className="mh-count">{count(t.id)}</span>
              </button>
            ))}
          </div>
          {list.length === 0 ? <p className="muted small mh-none">Nothing here.</p> : (
            <ul className="mh-list">{rows.map((m) => <li key={m.id}><MatchRow m={m} userId={userId} /></li>)}</ul>
          )}
          {(list.length > PREVIEW || expanded) && (
            <div className="tx-foot">
              {expanded && pages > 1 ? (
                <>
                  <small className="muted">{p * PAGE_SIZE + 1}–{Math.min(list.length, (p + 1) * PAGE_SIZE)} of {list.length}</small>
                  <Pager page={p} pages={pages} onPage={go} />
                </>
              ) : <small className="muted">{expanded ? `All ${list.length}` : `Last ${Math.min(PREVIEW, list.length)} of ${list.length}`}</small>}
              <button className="btn btn-ghost btn-sm" onClick={() => { setExpanded(!expanded); setPage(0); if (expanded) top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>
                {expanded ? 'Show less' : 'View all'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

export function Wallet() {
  const { me } = useAuth()
  const { data: txs } = useLive(() => api.transactions(), [me?.id], [])
  const [amount, setAmount] = useState('10')
  const [wd, setWd] = useState('')
  const [addr, setAddr] = useState('')
  const { data: withdrawals, reload: reloadWd } = useLive(() => api.myWithdrawals(), [me?.id], [] as Withdrawal[])
  const { busy, run } = useAction()
  // totals for the balance card (deposits incl. token purchases, match winnings, paid / in-review withdrawals)
  const sums = {
    deposited: txs.filter((t) => t.type === 'deposit' && t.amount > 0).reduce((a, t) => a + t.amount, 0),
    won: txs.filter((t) => t.type === 'payout').reduce((a, t) => a + t.amount, 0),
    withdrawn: withdrawals.filter((w) => w.status === 'paid').reduce((a, w) => a + w.amount, 0),
    pending: withdrawals.filter((w) => w.status === 'pending').reduce((a, w) => a + w.amount, 0),
  }
  if (!me) return null
  return (
    <>
      <div className="page-head"><div><h1>Wallet</h1><p className="muted">Your tokens, withdrawals and every transaction. 1 token = €1.</p></div></div>
      <div className="wallet-grid">
        <div className="card balance-card">
          <TokenIcon size={150} className="bal-watermark" />
          <span className="bal-chip"><i /> Available balance</span>
          <div className="balance-big cash"><Tok v={me.balance} size={40} /></div>
          <small className="muted">≈ €{(me.balance / 100).toFixed(2)} · 1 token = €1</small>
          <div className="bal-stats">
            <div><small>Deposited</small><b><Tok v={sums.deposited} size={13} /></b></div>
            <div><small>Winnings</small><b className="cash"><Tok v={sums.won} size={13} /></b></div>
            <div><small>Withdrawn</small><b><Tok v={sums.withdrawn} size={13} /></b>{sums.pending > 0 && <em><Tok v={sums.pending} size={10} /> in review</em>}</div>
          </div>
          <div className="bal-net"><span className="muted">Lifetime net earnings</span><b className={me.earnings >= 0 ? 'cash' : 'neg'}><Tok v={me.earnings} signed size={14} /></b></div>
        </div>
        <div className="card">
          <h3>Get tokens</h3>
          <p className="muted small">1 token = €1. Buy token packs in the Shop.</p>
          <Link to="/shop?tab=tokens" className="btn btn-primary btn-block"><TokenIcon size={18} /> Buy tokens</Link>
          {api.isDemo && (
            <>
              <p className="muted small wallet-test">Local demo only: add free test tokens to try matches.</p>
              <div className="quick">{['5', '10', '25', '50'].map((v) => <button key={v} className={`chip-btn ${amount === v ? 'on' : ''}`} onClick={() => setAmount(v)}><Tok v={Number(v) * 100} /></button>)}</div>
              <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => run(() => api.demoDeposit(Math.round(Number(amount) * 100)), 'Test tokens added')}>Add <Tok v={Number(amount) * 100} /> test tokens</button>
            </>
          )}
          {!api.isDemo && <p className="muted small wallet-test">Pay with USDC on the Solana network. Tokens arrive automatically once your payment reaches our wallet.</p>}
        </div>
        <form className="card form" onSubmit={(e: FormEvent) => {
          e.preventDefault()
          run(() => api.requestWithdraw(Math.round(Number(wd) * 100), addr), 'Withdrawal requested').then((ok) => { if (ok) { setWd(''); reloadWd() } })
        }}>
          <h3>Withdraw</h3>
          <label>Amount (tokens)<input type="number" min={MIN_WITHDRAW / 100} max={me.balance / 100} step="0.01" value={wd} onChange={(e) => setWd(e.target.value)} required /></label>
          <label>Your USDC address (Solana)
            <input value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="e.g. 7xKX…9fQp" spellCheck={false} autoComplete="off" required
              pattern="[1-9A-HJ-NP-Za-km-z]{32,44}" title="A Solana address: 32-44 letters and numbers" />
          </label>
          <small className="muted">Paid as <b>USDC on Solana</b> (1 token = €1, converted at the day's rate). Min <Tok v={MIN_WITHDRAW} />. Reviewed by hand, usually within 48 h (KYC may be required). Double-check the address: payouts can't be reversed.</small>
          <button className="btn btn-ghost btn-block" disabled={busy}>Request withdrawal</button>
        </form>
      </div>
      {withdrawals.length > 0 && (
        <>
          <h2 className="section-title">Your withdrawals</h2>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Status</th><th>To</th><th>Requested</th><th className="right">Amount</th></tr></thead>
              <tbody>
                {withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td><span className={`wd-status wd-${w.status}`}>{w.status === 'pending' ? 'In review' : w.status === 'paid' ? 'Paid' : 'Rejected'}</span>
                      {w.status === 'rejected' && w.note && <><br /><small className="muted">{w.note}</small></>}
                      {w.status === 'paid' && w.txid && <><br /><a className="link small" href={`https://solscan.io/tx/${w.txid}`} target="_blank" rel="noreferrer">View transaction ↗</a></>}</td>
                    <td><code className="small">{w.address.slice(0, 6)}…{w.address.slice(-6)}</code></td>
                    <td className="muted nowrap" title={new Date(w.created_at).toLocaleString()}>{ago(w.created_at)}</td>
                    <td className="right"><Tok v={w.amount} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <TxHistory txs={txs} />
    </>
  )
}

export function Profile() {
  const { username = '' } = useParams()
  const { me } = useAuth()
  const { data: p, loading } = useLive(() => api.getProfile(username), [username], null as P | null)
  const { data: allMatches } = useLive(async () => (p ? api.listMatches({ user_id: p.id }) : []), [p?.id], [])
  // open matches stay anonymous until someone joins: don't reveal them on the profile
  const matches = allMatches.filter((x) => !identityHidden(x, me))
  if (loading && !p) return <div className="loading">Loading…</div>
  if (!p) return <Empty title="Player not found" />
  const total = p.wins + p.losses
  return (
    <>
      <div className="profile-head card">
        <Avatar name={p.username} size={84} avatar={p.avatar} decoration={p.decoration} />
        <div className="grow">
          <h1><VipName userId={p.id}>{p.username}</VipName> {p.role === 'owner' ? <span className="chip chip-owner">Owner</span> : p.role === 'admin' && <span className="chip">Staff</span>} <VipTag userId={p.id} /> <LiveTag userId={p.id} /></h1>
          <TitleText look={resolveTitle(p)} size={15} className="profile-title" />
          <p className="muted">Epic: {p.epic_name || '—'} · {p.region} · joined {ago(p.created_at)}</p>
        </div>
        <div className="profile-side">
          <TipButton to={p} />
          <div className="lvl"><small className="muted">Level</small><b>{level(p.xp)}</b><small className="muted">{p.xp} XP</small></div>
        </div>
      </div>
      <div className="info-grid">
        <div><small className="muted">Wins</small><b>{p.wins}</b></div>
        <div><small className="muted">Losses</small><b>{p.losses}</b></div>
        <div><small className="muted">Win rate</small><b>{total ? Math.round((p.wins / total) * 100) : 0}%</b></div>
        <div><small className="muted">Net earnings</small><b className={p.earnings >= 0 ? 'cash' : 'neg'}><Tok v={p.earnings} /></b></div>
      </div>
      <MatchHistory matches={matches} userId={p.id} username={p.username} resetAt={p.stats_reset_at} />
    </>
  )
}
