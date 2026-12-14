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
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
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

      <section className="ref-pass">
        <div className="ref-pass-head">
          <h2>Your progress</h2>
          <small className="muted"><b className="ref-count">{Math.min(q, 10)}/10</b> · {next ? `${next.at - q} more ${next.at - q === 1 ? 'friend' : 'friends'} for ${next.name}` : 'All rewards unlocked, more coming soon'}</small>
        </div>
        <div className="ref-track" role="progressbar" aria-valuemin={0} aria-valuemax={10} aria-valuenow={q} aria-label="Qualified friends">
          <div className="ref-track-bar"><i style={{ width: `${trackFill(q)}%` }} /></div>
        </div>
        <ol className="ref-nodes">
          {MILESTONES.map((m) => {
            const got = data.rewards.includes(m.at) || (!m.soon && q >= m.at)
            const isNext = next?.at === m.at
            const state = m.soon ? 'soon' : got ? 'got' : isNext ? 'next' : 'locked'
            return (
              <li key={m.at} className={`ref-node ${state}`} style={{ ['--mc' as string]: m.color }}>
                <span className="ref-node-icon">{m.icon}{!got && !isNext && <span className="ref-lock"><LockGlyph /></span>}{got && <span className="ref-check">✓</span>}</span>
                <small className="ref-node-at">{m.at} {m.at === 1 ? 'friend' : 'friends'}</small>
                <b>{m.name}</b>
                <small className="ref-node-state">{m.soon ? 'Soon' : got ? 'Unlocked' : isNext ? `${m.at - q} more to invite` : 'Locked'}</small>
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

      <section className="ref-how">
        <h2>How it works</h2>
        <ol>
          <li>Press <b>Generate referral</b> and share your link.</li>
          <li>Your friend opens it and creates a <b>new</b> ClutchVS account.</li>
          <li>They link <b>Discord</b> and <b>Epic Games</b> in their profile: now they count as a qualified friend.</li>
          <li>Rewards land on your account by themselves: Snipes in your Upgrades, tokens on your balance, the Legend spin in the Shop wheels.</li>
        </ol>
        <p className="muted small">One invite per account. Your own accounts don't count: each Discord and Epic Games account can be linked to one ClutchVS account only.</p>
      </section>
    </>
  )
}
