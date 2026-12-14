import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './lib'

/**
 * Invite links: clutchvs.com/r/CODE → (public/404.html) → /#/r/CODE. The code is kept in this browser for 7 days;
 * after the friend signs up and logs in, it is sent once to the server (which only accepts brand-new accounts).
 */
const KEY = 'clutchvs_ref'
const MAX_AGE = 7 * 86400e3
export function rememberRef(code: string) {
  if (!/^[A-Za-z0-9]{4,20}$/.test(code)) return
  try { localStorage.setItem(KEY, JSON.stringify({ code: code.toUpperCase(), at: Date.now() })) } catch { /* ignore */ }
}
function storedRef(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { code: string; at: number } | null
    if (!v || Date.now() - v.at > MAX_AGE) { localStorage.removeItem(KEY); return null }
    return v.code
  } catch { return null }
}
const forgetRef = () => { try { localStorage.removeItem(KEY) } catch { /* ignore */ } }

/** /r/:code — remember the invite, then off to sign up (or home if already logged in). */
export function ReferralLanding() {
  const { code = '' } = useParams()
  const { me, ready } = useAuth()
  rememberRef(code)
  if (!ready) return null
  return <Navigate to={me ? '/' : '/register'} replace />
}

/** Sends a remembered invite code once the visitor is logged in. */
export function useReferralAttach() {
  const { me } = useAuth()
  useEffect(() => {
    if (!me) return
    const code = storedRef()
    if (!code) return
    api.referralAttach(code).then(forgetRef).catch(() => { /* not deployed yet / offline: try again next visit */ })
  }, [me?.id]) // eslint-disable-line react-hooks/exhaustive-deps
}
