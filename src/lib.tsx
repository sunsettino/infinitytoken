import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from './api'
import { CURRENCY } from './config'
import type { Me } from './types'

export const money = (cents: number) => `${cents < 0 ? '-' : ''}${CURRENCY}${(Math.abs(cents) / 100).toFixed(2)}`
export const prizeFor = (entry: number, size: number, fee: number) => Math.floor((entry * size * 2 - Math.round(entry * size * 2 * fee)) / size)
export const ago = (iso: string) => {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}
export const level = (xp: number) => Math.floor(Math.sqrt(xp / 50)) + 1
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Fetch data and refetch automatically whenever the backend reports a change. */
export function useLive<T>(fetcher: () => Promise<T>, deps: unknown[], initial: T) {
  const [data, setData] = useState<T>(initial)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef(fetcher)
  ref.current = fetcher
  const load = useCallback(() => {
    ref.current().then((d) => { setData(d); setError(null) }).catch((e) => setError(errMsg(e))).finally(() => setLoading(false))
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setLoading(true); load(); return api.subscribe(load) }, deps)
  return { data, loading, error, reload: load }
}

// ---------- auth ----------
interface AuthCtx { me: Me | null; ready: boolean; refresh: () => void }
const AuthContext = createContext<AuthCtx>({ me: null, ready: false, refresh: () => {} })
export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [ready, setReady] = useState(false)
  const refresh = useCallback(() => { api.me().then(setMe).catch(() => setMe(null)).finally(() => setReady(true)) }, [])
  useEffect(() => { refresh(); return api.subscribe(refresh) }, [refresh])
  return <AuthContext.Provider value={{ me, ready, refresh }}>{children}</AuthContext.Provider>
}
export const useAuth = () => useContext(AuthContext)

// ---------- toasts ----------
interface Toast { id: number; text: string; kind: 'ok' | 'err' }
const ToastContext = createContext<(text: string, kind?: 'ok' | 'err') => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3500)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>)}
      </div>
    </ToastContext.Provider>
  )
}
export const useToast = () => useContext(ToastContext)

/** Wrap an async action: shows error toast, optional success toast, tracks busy state. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    try { await fn(); if (ok) toast(ok); return true } catch (e) { toast(errMsg(e), 'err'); return false } finally { setBusy(false) }
  }, [toast])
  return { busy, run }
}
