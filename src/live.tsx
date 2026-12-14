import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { api } from './api'
import { useLive } from './lib'
import type { LiveStream } from './types'

/* Who is streaming on Twitch right now: one small list for the whole site, refreshed every minute. */
const LiveCtx = createContext<Record<string, LiveStream>>({})

export function LiveProvider({ children }: { children: ReactNode }) {
  const { data, reload } = useLive(() => api.liveStreamers().catch(() => ({})), [], {} as Record<string, LiveStream>)
  useEffect(() => { const t = setInterval(reload, 60_000); return () => clearInterval(t) }, [reload])
  return <LiveCtx.Provider value={data}>{children}</LiveCtx.Provider>
}
export const useLiveStream = (userId?: string | null) => {
  const live = useContext(LiveCtx)
  return userId ? live[userId] : undefined
}

/** Red LIVE tag next to a name, only while that player is streaming. Opens their Twitch channel. */
export function LiveTag({ userId, size = 'md' }: { userId?: string | null; size?: 'sm' | 'md' }) {
  const s = useLiveStream(userId)
  if (!s) return null
  const tip = `Live on Twitch${s.title ? `: ${s.title}` : ''}${s.viewers != null ? ` · ${s.viewers} watching` : ''}`
  return (
    <a className={`live-tag ${size}`} href={`https://twitch.tv/${encodeURIComponent(s.login)}`} target="_blank" rel="noreferrer"
      title={tip} aria-label={`${tip}. Opens twitch.tv/${s.login}`} onClick={(e) => e.stopPropagation()}>
      <i aria-hidden="true" />LIVE
    </a>
  )
}
