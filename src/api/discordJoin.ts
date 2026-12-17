/* Discord bot: after a Discord login with the "join servers" permission the site asks the "discord" Edge Function
   to add the player to the ClutchVS server. A flag set just before the redirect marks the login that should do it
   (the saved session keeps the Discord token, so without the flag every page load would try again). */

/** extra Discord permission on top of Supabase's default identify + email */
export const DISCORD_SCOPES = 'guilds.join'
export const DISCORD_JOIN_EVENT = 'clutchvs:discord-join'
export type DiscordJoinResult = { ok: true; already: boolean } | { ok: false; error: string }

const KEY = 'clutchvs_discord_join'
const FRESH_MS = 15 * 60_000

export function setDiscordJoinFlag() {
  try { localStorage.setItem(KEY, String(Date.now())) } catch { /* private mode: no auto-join, the Dashboard button still works */ }
}
/** true once, for a login started in the last 15 minutes */
export function takeDiscordJoinFlag() {
  try {
    const t = Number(localStorage.getItem(KEY) ?? 0)
    localStorage.removeItem(KEY)
    return t > 0 && Date.now() - t < FRESH_MS
  } catch { return false }
}
