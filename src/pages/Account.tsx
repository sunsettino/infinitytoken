import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar, Empty, MatchCard, identityHidden } from '../components'
import { DEMO_MODE, MIN_WITHDRAW, REGIONS } from '../config'
import { EpicButton, EpicLogo, startEpicLink } from '../epic'
import { ago, level, money, useAction, useAuth, useLive } from '../lib'
import type { Profile as P } from '../types'
import { Select, opts } from '../ui/Select'
import { TitleText, resolveTitle } from '../shop/title'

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
        <div><small className="muted">Net earnings</small><b className={p.earnings >= 0 ? 'cash' : 'neg'}>{money(p.earnings)}</b></div>
      </div>
      <h2 className="section-title">Match history</h2>
      {matches.length ? <div className="grid-cards">{matches.map((m) => <MatchCard key={m.id} m={m} />)}</div> : <p className="muted">No matches yet.</p>}
    </>
  )
}

function ConnectedAccounts() {
  const { me } = useAuth()
  const { data: providers, loading } = useLive(() => api.linkedProviders(), [me?.id], [] as string[])
  const { busy, run } = useAction()
  const discord = providers.includes('discord')
  return (
    <div className="card">
      <h3>Connected accounts</h3>
      <div className="conn-row">
        <span className="conn-icon conn-discord" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 2.8l-.7 1.3a18.3 18.3 0 0 0-5.4 0l-.7-1.3a19.7 19.7 0 0 0-4.9 1.6C.5 9-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-1.9-.9l.4-.3c3.9 1.8 8.2 1.8 12.1 0l.4.3c-.6.4-1.2.7-1.9.9l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z" /></svg>
        </span>
        <div className="grow"><b>Discord</b><small className="muted">{discord ? 'Connected — you log in with Discord.' : 'Required to log in. Link it now so you never lose access.'}</small></div>
        {loading ? null : discord ? <span className="owned-chip">Linked</span>
          : <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.linkDiscord())}>Link Discord</button>}
      </div>
      <div className="conn-row">
        <span className="conn-icon conn-epic" aria-hidden="true"><EpicLogo /></span>
        <div className="grow"><b>Epic Games</b><small className="muted">{me?.epic_account_id ? <>Linked as <b>{me.epic_name}</b> · name synced automatically</> : 'Required to play matches. Your Fortnite name comes from Epic.'}</small></div>
        {me?.epic_account_id ? <span className="row gap-sm"><span className="owned-chip">Linked</span><button className="btn btn-ghost btn-sm" onClick={startEpicLink} title="Use if your Epic session expired">Re-link</button></span> : <EpicButton />}
      </div>
    </div>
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
        <label>Epic Games name<input value={me.epic_account_id ? me.epic_name : DEMO_MODE ? f.epic_name : 'Not linked'} disabled={!DEMO_MODE} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, epic_name: v })) }} maxLength={32} /><small className="muted">{DEMO_MODE ? 'Demo: typed by hand.' : 'Synced automatically from Epic Games.'}</small></label>
        <label>Region<Select ariaLabel="Region" value={f.region} onChange={(v) => setF((p) => ({ ...p, region: v }))} options={opts(REGIONS)} /></label>
        <button className="btn btn-primary" disabled={busy}>Save</button>
      </form>
      <ConnectedAccounts />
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
