import { useEffect } from 'react'
import { DISCORD_JOIN_EVENT, type DiscordJoinResult } from './api/discordJoin'
import { useToast } from './lib'

/** shows how the "add me to the ClutchVS Discord" step went, right after a Discord login */
export function DiscordJoinToasts() {
  const toast = useToast()
  useEffect(() => {
    const on = (e: Event) => {
      const r = (e as CustomEvent<DiscordJoinResult>).detail
      if (r.ok) toast(r.already ? 'Discord: your roles on the ClutchVS server are up to date' : 'Welcome! You joined the ClutchVS Discord server')
      else toast(r.error, 'err')
    }
    window.addEventListener(DISCORD_JOIN_EVENT, on)
    return () => window.removeEventListener(DISCORD_JOIN_EVENT, on)
  }, [toast])
  return null
}
