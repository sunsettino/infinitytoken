import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from './api'
import { DEMO_MODE, EPIC_CLIENT_ID, epicRedirectUri } from './config'
import { errMsg, useAuth, useToast } from './lib'
import type { Me } from './types'

const STATE_KEY = 'clutchvs_epic_state'

/** In demo mode matches don't need Epic; on the live site every player must link it. */
export const epicReady = (me: Me | null) => DEMO_MODE || !!me?.epic_account_id

/** Sends the player to epicgames.com to approve the link (OAuth authorization code flow). */
export function startEpicLink() {
  const state = crypto.randomUUID()
  try { sessionStorage.setItem(STATE_KEY, state) } catch { /* ignore */ }
  const u = new URL('https://www.epicgames.com/id/authorize')
  u.searchParams.set('client_id', EPIC_CLIENT_ID)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('scope', 'basic_profile')
  u.searchParams.set('redirect_uri', epicRedirectUri())
  u.searchParams.set('state', state)
  window.location.href = u.toString()
}

export const EpicLogo = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M3 2h18v16.5L12 22l-9-3.5V2zm3 3v11.4l6 2.3 6-2.3V5H6zm2 2h5v1.6H9.8v2h2.9v1.6H9.8v2.2H13V16H8V7zm6.4 0h1.6v9h-1.6V7z" />
  </svg>
)

export function EpicButton({ label = 'Link Epic Games' }: { label?: string }) {
  if (DEMO_MODE) return <button className="btn btn-ghost" disabled title="Live site only">{label}</button>
  return <button className="btn epic-btn" onClick={startEpicLink}><EpicLogo />{label}</button>
}

/** Shown instead of create/join when the player hasn't linked Epic yet. */
export function EpicGate({ children }: { children: React.ReactNode }) {
  const { me } = useAuth()
  if (!me || epicReady(me)) return <>{children}</>
  return (
    <div className="epic-gate">
      <EpicLogo size={28} />
      <div>
        <b>Link your Epic Games account to play</b>
        <p className="muted small">Your Fortnite name is taken from Epic and kept in sync automatically, so opponents always add the right account.</p>
      </div>
      <EpicButton />
    </div>
  )
}

/** Route /epic-callback: receives ?epic_code&state from public/epic-callback.html. */
export function EpicCallback() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const toast = useToast()
  const { me, ready, refresh } = useAuth()
  const [error, setError] = useState('')
  const done = useRef(false)
  useEffect(() => {
    if (!ready || done.current) return
    if (!me) { setError('Log in first, then link Epic Games from Settings.'); return }
    done.current = true
    const code = sp.get('epic_code')
    const state = sp.get('state')
    let expected: string | null = null
    try { expected = sessionStorage.getItem(STATE_KEY); sessionStorage.removeItem(STATE_KEY) } catch { /* ignore */ }
    if (sp.get('error')) { setError(sp.get('error_description') || 'Epic login was cancelled.'); return }
    if (!code) { setError('Epic did not return a login code.'); return }
    if (!expected || state !== expected) { setError('Security check failed (state mismatch). Please try again.'); return }
    api.linkEpic(code)
      .then((name) => { refresh(); toast(`Epic Games linked: ${name}`); nav('/settings', { replace: true }) })
      .catch((e) => setError(errMsg(e)))
  }, [ready, me]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="auth-card">
      <h1><EpicLogo size={26} /> Epic Games</h1>
      {error ? (
        <>
          <p className="form-error" role="alert">{error}</p>
          <div className="row gap wrap-row"><EpicButton label="Try again" /><Link to="/settings" className="btn btn-ghost">Back to settings</Link></div>
        </>
      ) : <p className="muted">Linking your Epic Games account…</p>}
    </div>
  )
}

/** Once per session (and at most every 10 min) refresh the player's Epic name from Epic. */
export function useEpicAutoSync() {
  const { me } = useAuth()
  const toast = useToast()
  const did = useRef(false)
  useEffect(() => {
    if (DEMO_MODE || !me?.epic_account_id || did.current) return
    const age = me.epic_synced_at ? Date.now() - Date.parse(me.epic_synced_at) : Infinity
    if (age < 10 * 60 * 1000) return
    did.current = true
    api.syncEpic().then((r) => { if (r.relink) toast('Your Epic Games session expired — re-link it in Settings to keep your name synced.', 'err') }).catch(() => {})
  }, [me?.id, me?.epic_account_id]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Best-effort sync right before money-relevant actions (create / join). Never blocks the action. */
export async function syncEpicQuietly(userIds: string[] = []) {
  if (DEMO_MODE) return
  try { await api.syncEpic(userIds) } catch { /* ignore */ }
}
