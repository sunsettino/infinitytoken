import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar, Empty, MatchCard, identityHidden } from '../components'
import { DEMO_MODE, MIN_WITHDRAW } from '../config'
import { ago, level, useAction, useAuth, useLive } from '../lib'
import type { Profile as P } from '../types'
import { TitleText, resolveTitle } from '../shop/title'
import { Tok, TokenIcon } from '../token'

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
      <div className="page-head"><div><h1>Wallet</h1><p className="muted">Your tokens, withdrawals and every transaction. 1 token = €1.</p></div></div>
      <div className="wallet-grid">
        <div className="card balance-card">
          <small className="muted">Available balance</small>
          <div className="balance-big cash"><Tok v={me.balance} /></div>
          <small className="muted">Lifetime net earnings: <Tok v={me.earnings} /></small>
        </div>
        <div className="card">
          <h3>Get tokens</h3>
          <p className="muted small">1 token = €1. Buy token packs in the Shop.</p>
          <Link to="/shop?tab=tokens" className="btn btn-primary btn-block"><TokenIcon size={18} /> Buy tokens</Link>
          {api.isDemo || DEMO_MODE ? (
            <>
              <p className="muted small wallet-test">Test mode: add free test tokens to try matches. Real payments are not connected yet.</p>
              <div className="quick">{['5', '10', '25', '50'].map((v) => <button key={v} className={`chip-btn ${amount === v ? 'on' : ''}`} onClick={() => setAmount(v)}><Tok v={Number(v) * 100} /></button>)}</div>
              <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => run(() => api.demoDeposit(Math.round(Number(amount) * 100)), 'Test tokens added')}>Add <Tok v={Number(amount) * 100} /> test tokens</button>
            </>
          ) : (
            <>
              <p className="muted small wallet-test">Test tokens (only while test mode is enabled on the server).</p>
              <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => run(() => api.demoDeposit(1000), 'Test tokens added')}>Add <Tok v={1000} /> test tokens</button>
            </>
          )}
        </div>
        <form className="card form" onSubmit={(e: FormEvent) => { e.preventDefault(); run(() => api.requestWithdraw(Math.round(Number(wd) * 100)), 'Withdrawal requested').then((ok) => ok && setWd('')) }}>
          <h3>Withdraw</h3>
          <label>Amount (tokens)<input type="number" min={MIN_WITHDRAW / 100} step="0.01" value={wd} onChange={(e) => setWd(e.target.value)} required /></label>
          <small className="muted">Min <Tok v={MIN_WITHDRAW} />. Payouts are reviewed manually (KYC may be required).</small>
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
                  <td className={`right ${t.amount >= 0 ? 'cash' : 'neg'}`}>{t.amount >= 0 ? '+' : ''}<Tok v={t.amount} /></td>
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
          <h1>{p.username} {p.role === 'owner' ? <span className="chip chip-owner">Owner</span> : p.role === 'admin' && <span className="chip">Staff</span>}</h1>
          <TitleText look={resolveTitle(p)} size={15} className="profile-title" />
          <p className="muted">Epic: {p.epic_name || '—'} · {p.region} · joined {ago(p.created_at)}</p>
        </div>
        <div className="lvl"><small className="muted">Level</small><b>{level(p.xp)}</b><small className="muted">{p.xp} XP</small></div>
      </div>
      <div className="info-grid">
        <div><small className="muted">Wins</small><b>{p.wins}</b></div>
        <div><small className="muted">Losses</small><b>{p.losses}</b></div>
        <div><small className="muted">Win rate</small><b>{total ? Math.round((p.wins / total) * 100) : 0}%</b></div>
        <div><small className="muted">Net earnings</small><b className={p.earnings >= 0 ? 'cash' : 'neg'}><Tok v={p.earnings} /></b></div>
      </div>
      <h2 className="section-title">Match history</h2>
      {matches.length ? <div className="grid-cards">{matches.map((m) => <MatchCard key={m.id} m={m} />)}</div> : <p className="muted">No matches yet.</p>}
    </>
  )
}
