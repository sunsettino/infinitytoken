import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { Avatar } from '../components'
import { Copy } from '../checkout'
import { BRAND } from '../config'
import { ago, errMsg, useAuth, useLive, useToast } from '../lib'
import { LoginButton } from '../loginModal'
import { TokenIcon } from '../token'
import type { ReferralInfo } from '../types'
import { PerkIcon } from './Upgrades'

/* Referrals: one permanent invite link, friends who link Discord + Epic Games count, milestone rewards (given automatically). */

export const referralLink = (code: string) => `https://${BRAND.domain}/r/${code}`

const WheelGlyph = () => (
  <svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" /><path d="M12 3v7M12 14v7M3 12h7M14 12h7M5.6 5.6l5 5M13.4 13.4l5 5M18.4 5.6l-5 5M10.6 13.4l-5 5" />
  </svg>
)
const LockGlyph = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
)

type Milestone = { at: number; name: string; icon: ReactNode; color: string; soon?: boolean }
const MILESTONES: Milestone[] = [
  { at: 1, name: '5 Snipes', icon: <PerkIcon id="snipes" size={54} />, color: '#ff4d6a' },
  { at: 3, name: '0.50 Tokens', icon: <span className="ref-tile"><TokenIcon size={34} /></span>, color: '#ffc439' },
  { at: 5, name: 'Legend Wheel spin', icon: <span className="ref-tile wheel"><WheelGlyph /></span>, color: '#ffb547' },
  { at: 10, name: 'Coming soon', icon: <span className="ref-tile soon">?</span>, color: '#8c93a8', soon: true },
]
/** fill of the track, lined up with the centres of the milestone tiles below it */
function trackFill(q: number) {
  const n = MILESTONES.length
  const stops = [0, ...MILESTONES.map((m) => m.at)]
  const pos = [0, ...MILESTONES.map((_, i) => ((i + 0.5) / n) * 100)]
  for (let i = 1; i < stops.length; i++) {
    if (q < stops[i]) return pos[i - 1] + ((q - stops[i - 1]) / (stops[i] - stops[i - 1])) * (pos[i] - pos[i - 1])
  }
  return 100
}

const EMPTY: ReferralInfo = { code: null, waiting: 0, qualified: 0, rewards: [], friends: [] }

export default function Referrals() {
  const { me, refresh } = useAuth()
  const toast = useToast()
  const { data, loading, error, reload } = useLive(() => (me ? api.myReferrals() : Promise.resolve(EMPTY)), [me?.id], EMPTY)
  const [busy, setBusy] = useState(false)
  const generate = async () => {
    setBusy(true)
    try { await api.referralGenerate(); await reload(); toast('Your referral link is ready: share it!') } catch (e) { toast(errMsg(e), 'err') } finally { setBusy(false) }
  }
  const simulate = async (q: boolean) => {
    if (!api.referralSimulate) return
    try { await api.referralSimulate(q); await reload(); refresh() } catch (e) { toast(errMsg(e), 'err') }
  }
  const q = data.qualified
  const next = MILESTONES.find((m) => !m.soon && q < m.at)
  const stateOf = (m: Milestone) => (m.soon ? 'soon' : data.rewards.includes(m.at) || q >= m.at ? 'got' : next?.at === m.at ? 'next' : 'locked')

  return (
    <>
      <div className="shop-head">
        <span className="shop-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6" /></svg>
        </span>
        <div>
          <p className="eyebrow">Invite friends</p>
          <h1>Referrals</h1>
        </div>
      </div>

      <section className="ref-hero">
        <div className="ref-hero-text">
          <h2>Bring your friends.<br /><span>Unlock rewards.</span></h2>
          <p className="muted">Share your link. A friend counts once they've signed up from it and linked <b>Discord</b> and <b>Epic Games</b> on their account.</p>
        </div>
        <div className="ref-link-card">
          <small className="ref-label">Your referral link</small>
          {!me ? (
            <LoginButton next="/referrals" className="btn ref-gen">Log in to get your link</LoginButton>
          ) : loading && !data.code ? (
            <div className="ref-link-row"><span className="ref-link skeleton">Loading…</span></div>
          ) : data.code ? (
            <div className="ref-link-row">
              <code className="ref-link">{referralLink(data.code)}</code>
              <Copy text={referralLink(data.code)} label="Referral link" />
            </div>
          ) : (
            <button className="btn ref-gen" disabled={busy} onClick={generate}>{busy ? 'Generating…' : 'Generate referral'}</button>
          )}
          {data.code && <small className="muted">Your link never changes. Rewards arrive automatically.</small>}
        </div>
      </section>
      {error && <p className="form-error">{error}</p>}

      <section className="ref-stats" aria-label="Your friends">
        <div><b>{data.waiting}</b><small>Waiting for Discord + Epic</small></div>
        <div><b className="gold">{q}</b><small>Qualified friends</small></div>
        <div><b>{data.rewards.length}<span className="muted">/3</span></b><small>Rewards unlocked</small></div>
      </section>

      <section className="rp">
        <div className="rp-head">
          <div>
            <h2>Your progress</h2>
            <small className="muted">{next
              ? <>Next reward: <b style={{ color: next.color }}>{next.name}</b> · {next.at - q} more {next.at - q === 1 ? 'friend' : 'friends'}</>
              : 'All rewards unlocked, more coming soon'}</small>
          </div>
          <div className="rp-count" aria-label={`${q} qualified friends`}><b>{Math.min(q, 10)}</b><span>/10</span></div>
        </div>

        <div className="rp-road" role="progressbar" aria-valuemin={0} aria-valuemax={10} aria-valuenow={q} aria-label="Qualified friends">
          <div className="rp-rail"><i className="rp-fill" style={{ width: `${trackFill(q)}%` }} /></div>
          {MILESTONES.map((m, i) => {
            const st = stateOf(m)
            return <span key={m.at} className={`rp-dot ${st}`} style={{ left: `${((i + 0.5) / MILESTONES.length) * 100}%`, ['--mc' as string]: m.color }}>{st === 'got' ? '✓' : m.at}</span>
          })}
          {me && <span className="rp-you" style={{ left: `${trackFill(q)}%` }}><Avatar name={me.username} size={26} avatar={me.avatar} /></span>}
        </div>

        <ol className="rp-cards">
          {MILESTONES.map((m, i) => {
            const st = stateOf(m)
            const from = i === 0 ? 0 : MILESTONES[i - 1].at
            return (
              <li key={m.at} className={`rp-card ${st}`} style={{ ['--mc' as string]: m.color }}>
                <span className="rp-glow" aria-hidden="true" />
                <span className="rp-icon">{m.icon}</span>
                <b>{m.name}</b>
                <small className="rp-at">{m.at} {m.at === 1 ? 'friend' : 'friends'}</small>
                {st === 'next' && <span className="rp-mini" aria-hidden="true"><i style={{ width: `${Math.max(6, ((q - from) / (m.at - from)) * 100)}%` }} /></span>}
                <span className="rp-pill">{st === 'got' ? '✓ Unlocked' : st === 'next' ? `${m.at - q} to go` : st === 'soon' ? 'Soon' : <><LockGlyph /> Locked</>}</span>
              </li>
            )
          })}
        </ol>
      </section>

      {me && (
        <section className="ref-friends">
          <h2>Your friends</h2>
          {data.friends.length === 0 ? (
            <p className="muted small">Nobody has joined with your link yet. {data.code ? 'Share it on Discord, in your team or with your duo.' : 'Generate your link above to start.'}</p>
          ) : (
            <ul>
              {data.friends.map((f) => (
                <li key={f.username + f.joined_at}>
                  <Avatar name={f.username} size={34} avatar={f.avatar} />
                  <div className="grow"><b>{f.username}</b><small className="muted">joined {ago(f.joined_at)}</small></div>
                  <span className={`ref-chip ${f.discord ? 'ok' : ''}`}>{f.discord ? '✓' : '✗'} Discord</span>
                  <span className={`ref-chip ${f.epic ? 'ok' : ''}`}>{f.epic ? '✓' : '✗'} Epic</span>
                  <span className={`ref-status ${f.qualified_at ? 'ok' : ''}`}>{f.qualified_at ? 'Qualified' : 'Waiting'}</span>
                </li>
              ))}
            </ul>
          )}
          {api.isDemo && api.referralSimulate && data.code && (
            <div className="pay-demo">
              <small className="muted">Demo: no real friends. Try what happens:</small>
              <div className="row gap-sm wrap-row">
                <button className="btn btn-ghost btn-sm" onClick={() => simulate(false)}>A friend signs up</button>
                <button className="btn btn-ghost btn-sm" onClick={() => simulate(true)}>A friend links Discord + Epic</button>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  )
}
