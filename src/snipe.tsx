import { useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { api } from './api'
import { isMatchMember } from './components'
import { errMsg, useAuth, useToast } from './lib'
import { PlayerCard } from './PlayerCard'
import { isStaff, type Match } from './types'

/**
 * 🎯 on an open match you haven't joined: uses 1 Snipe (supabase/perks.sql → snipe_match) to reveal the host,
 * then opens their player card. Hidden on Anti Snipe matches. Looking again at a sniped match is free.
 */
export function SnipeButton({ m }: { m: Match }) {
  const { me } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [statsFor, setStatsFor] = useState<string | null>(null)
  if (!me || m.status !== 'open' || m.anti_snipe || isMatchMember(m, me.id) || isStaff(me.role)) return null
  const click = async (e: MouseEvent) => {
    e.preventDefault(); e.stopPropagation() // the card around it is a link
    if (busy) return
    setBusy(true)
    try {
      const r = await api.snipeMatch(m.id)
      if (r.charged) toast(`You can see the host now. ${r.snipes} snipe${r.snipes === 1 ? '' : 's'} left.`, 'ok', { title: 'Match sniped!', icon: <span className="toast-emoji">🎯</span> })
      if (r.creator_id) setStatsFor(r.creator_id)
    } catch (err) {
      const msg = errMsg(err)
      toast(msg, 'err', { title: 'Match not sniped!', link: /snipes/i.test(msg) && !/anti/i.test(msg) ? '/shop?tab=upgrades' : undefined })
    } finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" className={`snipe-btn ${m.sniped ? 'on' : ''} ${busy ? 'busy' : ''}`} onClick={click}
        title={m.sniped ? 'Sniped: see the host\'s stats' : 'Snipe: see who is hosting (uses 1 Snipe)'} aria-label={m.sniped ? 'See host stats' : 'Snipe this match'}>
        <span aria-hidden="true">🎯</span>
      </button>
      {/* events inside the popup must not reach the card link */}
      {statsFor && <span className="snipe-portal" onClick={(e) => e.stopPropagation()}>{createPortal(<PlayerCard userId={statsFor} onClose={() => setStatsFor(null)} />, document.body)}</span>}
    </>
  )
}
