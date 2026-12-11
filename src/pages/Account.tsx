import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar, Empty, MatchCard } from '../components'
import { DEMO_MODE, MIN_WITHDRAW, REGIONS } from '../config'
import { ago, level, money, useAction, useAuth, useLive } from '../lib'
import type { Profile as P } from '../types'
import { Select, opts } from '../ui/Select'

const TX_LABEL: Record<string, string> = { deposit: 'Deposit', withdraw: 'Withdrawal', entry: 'Match entry', refund: 'Refund', payout: 'Winnings', admin: 'Adjustment' }

export function Wallet() {
  const { me } = useAuth()
  const { data: txs } = useLive(() => api.transactions(), [me?.id], [])
  const [amount, setAmount] = useState('10')
  const [wd, setWd] = useState('')
  const { busy, run } = useAction()
  if (!me) return null
  return (
    <>
      <div className="page-head"><h1>Wallet</h1></div>
      <div className="wallet-grid">
        <div className="card balance-card">
          <small className="muted">Available balance</small>
          <div className="balance-big cash">{money(me.balance)}</div>
          <small className="muted">Lifetime net earnings: {money(me.earnings)}</small>
        </div>
        <div className="card">
          <h3>Deposit</h3>
          {api.isDemo || DEMO_MODE ? (
            <>
              <p className="muted small">Test mode: add fake credits to try matches. Real payments are not connected yet.</p>
              <div className="quick">{['5', '10', '25', '50'].map((v) => <button key={v} className={`chip-btn ${amount === v ? 'on' : ''}`} onClick={() => setAmount(v)}>{money(Number(v) * 100)}</button>)}</div>
              <button className="btn btn-primary btn-block" disabled={busy} onClick={() => run(() => api.demoDeposit(Math.round(Number(amount) * 100)), 'Test credits added')}>Add {money(Number(amount) * 100)} test credits</button>
            </>
          ) : (
            <>
              <p className="muted small">Test credits (only while test mode is enabled on the server).</p>
              <button className="btn btn-primary btn-block" disabled={busy} onClick={() => run(() => api.demoDeposit(1000), 'Test credits added')}>Add {money(1000)} test credits</button>
            </>
          )}
        </div>
        <form className="card form" onSubmit={(e: FormEvent) => { e.preventDefault(); run(() => api.requestWithdraw(Math.round(Number(wd) * 100)), 'Withdrawal requested').then((ok) => ok && setWd('')) }}>
          <h3>Withdraw</h3>
          <label>Amount<input type="number" min={MIN_WITHDRAW / 100} step="0.01" value={wd} onChange={(e) => setWd(e.target.value)} required /></label>
          <small className="muted">Min {money(MIN_WITHDRAW)}. Payouts are reviewed manually (KYC may be required).</small>
          <button className="btn btn-ghost btn-block" disabled={busy}>Request withdrawal</button>
        </form>
      </div>
      <h2 className="section-title">History</h2>
      {txs.length === 0 ? <p className="muted">No transactions yet.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Type</th><th>Details</th><th>When</th><th className="right">Amount</th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td>{TX_LABEL[t.type]}</td>
                  <td>{t.match_id ? <Link to={`/match/${t.match_id}`} className="link">{t.note}</Link> : t.note}</td>
                  <td className="muted">{ago(t.created_at)}</td>
                  <td className={`right ${t.amount >= 0 ? 'cash' : 'neg'}`}>{t.amount >= 0 ? '+' : ''}{money(t.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export function Profile() {
  const { username = '' } = useParams()
  const { data: p, loading } = useLive(() => api.getProfile(username), [username], null as P | null)
  const { data: matches } = useLive(async () => (p ? api.listMatches({ user_id: p.id }) : []), [p?.id], [])
  if (loading && !p) return <div className="loading">Loading…</div>
  if (!p) return <Empty title="Player not found" />
  const total = p.wins + p.losses
  return (
    <>
      <div className="profile-head card">
        <Avatar name={p.username} size={84} avatar={p.avatar} decoration={p.decoration} />
        <div className="grow">
          <h1>{p.username} {p.role === 'owner' ? <span className="chip chip-owner">Owner</span> : p.role === 'admin' && <span className="chip">Staff</span>}</h1>
          <p className="muted">Epic: {p.epic_name || '—'} · {p.region} · joined {ago(p.created_at)}</p>
        </div>
        <div className="lvl"><small className="muted">Level</small><b>{level(p.xp)}</b><small className="muted">{p.xp} XP</small></div>
      </div>
      <div className="info-grid">
        <div><small className="muted">Wins</small><b>{p.wins}</b></div>
        <div><small className="muted">Losses</small><b>{p.losses}</b></div>
        <div><small className="muted">Win rate</small><b>{total ? Math.round((p.wins / total) * 100) : 0}%</b></div>
        <div><small className="muted">Net earnings</small><b className={p.earnings >= 0 ? 'cash' : 'neg'}>{money(p.earnings)}</b></div>
      </div>
      <h2 className="section-title">Match history</h2>
      {matches.length ? <div className="grid-cards">{matches.map((m) => <MatchCard key={m.id} m={m} />)}</div> : <p className="muted">No matches yet.</p>}
    </>
  )
}

export function Leaderboard() {
  const [sort, setSort] = useState<'earnings' | 'wins' | 'xp'>('earnings')
  const { data } = useLive(() => api.leaderboard(sort), [sort], [])
  return (
    <>
      <div className="page-head">
        <h1>Leaderboard</h1>
        <div className="seg" role="radiogroup" aria-label="Sort by">
          {(['earnings', 'wins', 'xp'] as const).map((s) => <button key={s} role="radio" aria-checked={sort === s} className={sort === s ? 'on' : ''} onClick={() => setSort(s)}>{s === 'xp' ? 'XP' : s[0].toUpperCase() + s.slice(1)}</button>)}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>#</th><th>Player</th><th className="right">Wins</th><th className="right hide-sm">Losses</th><th className="right">Level</th><th className="right">Earnings</th></tr></thead>
          <tbody>
            {data.map((p, i) => (
              <tr key={p.id} className={i < 3 ? `top${i + 1}` : ''}>
                <td className="rank">{i + 1}</td>
                <td><Link to={`/u/${p.username}`} className="row gap"><Avatar name={p.username} size={28} avatar={p.avatar} decoration={p.decoration} />{p.username}</Link></td>
                <td className="right">{p.wins}</td>
                <td className="right hide-sm">{p.losses}</td>
                <td className="right">{level(p.xp)}</td>
                <td className="right cash">{money(p.earnings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function Settings() {
  const { me } = useAuth()
  const [f, setF] = useState({ epic_name: me?.epic_name ?? '', region: me?.region ?? 'EU' })
  const { busy, run } = useAction()
  if (!me) return null
  return (
    <div className="narrow">
      <h1>Settings</h1>
      <form className="form card" onSubmit={(e) => { e.preventDefault(); run(() => api.updateProfile(f), 'Profile saved') }}>
        <label>Username<input value={me.username} disabled /></label>
        <label>Email<input value={me.email} disabled /></label>
        <label>Epic Games username<input value={f.epic_name} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, epic_name: v })) }} required maxLength={32} /></label>
        <label>Region<Select ariaLabel="Region" value={f.region} onChange={(v) => setF((p) => ({ ...p, region: v }))} options={opts(REGIONS)} /></label>
        <button className="btn btn-primary" disabled={busy}>Save</button>
      </form>
      {api.isDemo && (
        <div className="card">
          <h3>Demo tools</h3>
          <p className="muted small">Only in demo mode. On the real site admins are set in the database.</p>
          <div className="row gap wrap-row">
            {me.role !== 'owner' && <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.demoMakeOwner!(), 'You are now owner (demo)')}>Make me owner</button>}
            <button className="btn btn-danger" disabled={busy} onClick={() => { if (confirm('Delete all demo data in this browser?')) run(() => api.demoReset!(), 'Demo data reset') }}>Reset demo data</button>
          </div>
        </div>
      )}
    </div>
  )
}
