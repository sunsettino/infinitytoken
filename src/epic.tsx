import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from './api'
import { DEMO_MODE, EPIC_CLIENT_ID, epicRedirectUri } from './config'
import { errMsg, useAuth, useToast } from './lib'
import type { Me } from './types'
import { takeNext } from './loginModal'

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

/** Official Epic Games mark (path from Simple Icons, CC0) — used for 'Link Epic Games' buttons as Epic's brand guidelines allow. */
export const EpicLogo = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="Epic Games">
    <path d="M3.537 0C2.165 0 1.66.506 1.66 1.879V18.44a4.262 4.262 0 00.02.433c.031.3.037.59.316.92.027.033.311.245.311.245.153.075.258.13.43.2l8.335 3.491c.433.199.614.276.928.27h.002c.314.006.495-.071.928-.27l8.335-3.492c.172-.07.277-.124.43-.2 0 0 .284-.211.311-.243.28-.33.285-.621.316-.92a4.261 4.261 0 00.02-.434V1.879c0-1.373-.506-1.88-1.878-1.88zm13.366 3.11h.68c1.138 0 1.688.553 1.688 1.696v1.88h-1.374v-1.8c0-.369-.17-.54-.523-.54h-.235c-.367 0-.537.17-.537.539v5.81c0 .369.17.54.537.54h.262c.353 0 .523-.171.523-.54V8.619h1.373v2.143c0 1.144-.562 1.71-1.7 1.71h-.694c-1.138 0-1.7-.566-1.7-1.71V4.82c0-1.144.562-1.709 1.7-1.709zm-12.186.08h3.114v1.274H6.117v2.603h1.648v1.275H6.117v2.774h1.74v1.275h-3.14zm3.816 0h2.198c1.138 0 1.7.564 1.7 1.708v2.445c0 1.144-.562 1.71-1.7 1.71h-.799v3.338h-1.4zm4.53 0h1.4v9.201h-1.4zm-3.13 1.235v3.392h.575c.354 0 .523-.171.523-.54V4.965c0-.368-.17-.54-.523-.54zm-3.74 10.147a1.708 1.708 0 01.591.108 1.745 1.745 0 01.49.299l-.452.546a1.247 1.247 0 00-.308-.195.91.91 0 00-.363-.068.658.658 0 00-.28.06.703.703 0 00-.224.163.783.783 0 00-.151.243.799.799 0 00-.056.299v.008a.852.852 0 00.056.31.7.7 0 00.157.245.736.736 0 00.238.16.774.774 0 00.303.058.79.79 0 00.445-.116v-.339h-.548v-.565H7.37v1.255a2.019 2.019 0 01-.524.307 1.789 1.789 0 01-.683.123 1.642 1.642 0 01-.602-.107 1.46 1.46 0 01-.478-.3 1.371 1.371 0 01-.318-.455 1.438 1.438 0 01-.115-.58v-.008a1.426 1.426 0 01.113-.57 1.449 1.449 0 01.312-.46 1.418 1.418 0 01.474-.309 1.58 1.58 0 01.598-.111 1.708 1.708 0 01.045 0zm11.963.008a2.006 2.006 0 01.612.094 1.61 1.61 0 01.507.277l-.386.546a1.562 1.562 0 00-.39-.205 1.178 1.178 0 00-.388-.07.347.347 0 00-.208.052.154.154 0 00-.07.127v.008a.158.158 0 00.022.084.198.198 0 00.076.066.831.831 0 00.147.06c.062.02.14.04.236.061a3.389 3.389 0 01.43.122 1.292 1.292 0 01.328.17.678.678 0 01.207.24.739.739 0 01.071.337v.008a.865.865 0 01-.081.382.82.82 0 01-.229.285 1.032 1.032 0 01-.353.18 1.606 1.606 0 01-.46.061 2.16 2.16 0 01-.71-.116 1.718 1.718 0 01-.593-.346l.43-.514c.277.223.578.335.9.335a.457.457 0 00.236-.05.157.157 0 00.082-.142v-.008a.15.15 0 00-.02-.077.204.204 0 00-.073-.066.753.753 0 00-.143-.062 2.45 2.45 0 00-.233-.062 5.036 5.036 0 01-.413-.113 1.26 1.26 0 01-.331-.16.72.72 0 01-.222-.243.73.73 0 01-.082-.36v-.008a.863.863 0 01.074-.359.794.794 0 01.214-.283 1.007 1.007 0 01.34-.185 1.423 1.423 0 01.448-.066 2.006 2.006 0 01.025 0zm-9.358.025h.742l1.183 2.81h-.825l-.203-.499H8.623l-.198.498h-.81zm2.197.02h.814l.663 1.08.663-1.08h.814v2.79h-.766v-1.602l-.711 1.091h-.016l-.707-1.083v1.593h-.754zm3.469 0h2.235v.658h-1.473v.422h1.334v.61h-1.334v.442h1.493v.658h-2.255zm-5.3.897l-.315.793h.624zm-1.145 5.19h8.014l-4.09 1.348z" />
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
    if (!me) { setError('Log in first, then link Epic Games from your Dashboard.'); return }
    done.current = true
    const code = sp.get('epic_code')
    const state = sp.get('state')
    let expected: string | null = null
    try { expected = sessionStorage.getItem(STATE_KEY); sessionStorage.removeItem(STATE_KEY) } catch { /* ignore */ }
    if (sp.get('error')) { setError(sp.get('error_description') || 'Epic login was cancelled.'); return }
    if (!code) { setError('Epic did not return a login code.'); return }
    if (!expected || state !== expected) { setError('Security check failed (state mismatch). Please try again.'); return }
    api.linkEpic(code)
      .then((name) => { refresh(); toast(`Epic Games linked: ${name}`); nav(takeNext() || '/dashboard', { replace: true }) })
      .catch((e) => setError(errMsg(e)))
  }, [ready, me]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="auth-card">
      <h1><EpicLogo size={26} /> Epic Games</h1>
      {error ? (
        <>
          <p className="form-error" role="alert">{error}</p>
          <div className="row gap wrap-row"><EpicButton label="Try again" /><Link to="/dashboard" className="btn btn-ghost">Back to dashboard</Link></div>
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
    api.syncEpic().then((r) => { if (r.relink) toast('Your Epic Games session expired — re-link it in your Dashboard to keep your name synced.', 'err') }).catch(() => {})
  }, [me?.id, me?.epic_account_id]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Best-effort sync right before money-relevant actions (create / join). Never blocks the action. */
export async function syncEpicQuietly(userIds: string[] = []) {
  if (DEMO_MODE) return
  try { await api.syncEpic(userIds) } catch { /* ignore */ }
}
