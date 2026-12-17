// Central place for brand + platform rules. Change the brand here.
export const BRAND = {
  name: 'ClutchVS',
  domain: 'clutchvs.com',
  tagline: 'Play. Wager. Win.',
  supportEmail: 'support@clutchvs.com',
}

/**
 * PayPal token purchases: the site's paypal.me name (the part after paypal.me/). Leave '' to hide PayPal.
 * The matching account email goes ONLY in the Supabase secret PAYPAL_EMAIL (Edge Function "paypal").
 */
export const PAYPAL_ME = 'ScarlettDma'
export const paypalMeUrl = (eur?: number) => `https://paypal.me/${PAYPAL_ME}${eur ? `/${eur}EUR` : ''}`

/** Social links shown in the top bar (leave empty to hide). */
export const SOCIALS: Record<'discord' | 'youtube' | 'x' | 'tiktok', string> = { discord: 'https://discord.gg/9A86PUyycM', youtube: '', x: '', tiktok: '' }

/** Epic Account Services (public client id; the secret lives only in the Supabase Edge Function). */
export const EPIC_CLIENT_ID = 'xyza7891YF8YrV0MMcQgjkvG8qrwlSu3'
/** Must match the Redirect URL saved on the Epic client. */
export const epicRedirectUri = () => new URL('epic-callback.html', window.location.origin + window.location.pathname).href

/**
 * Page banners. Leave '' to use the original ClutchVS artwork (public/banners/arena.svg).
 * To use your own picture put it in public/banners/ and write the file name here, e.g. 'matches.jpg'.
 * Only use images you own or have a licence for (official Fortnite art belongs to Epic Games).
 */
export const BANNERS = { matches: 'matches.jpg' }
declare const __BUILD_ID__: string
/** URL of a file in public/banners, versioned per build so a replaced image shows up immediately (no stale cache). */
export const bannerUrl = (file: string) => `${import.meta.env.BASE_URL}banners/${file}?v=${typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev'}`

/** Platform fee taken from every cash match pot (0.10 = 10%). Must match supabase/schema.sql */
export const PLATFORM_FEE = 0.1
/** fee on tips: the sender pays the amount, the receiver gets the rest. 10%, 5% with VIP, 1% with VIP+ (supabase/tips.sql) */
export const TIP_FEE = 0.1
export const tipFee = (tier?: 'vip' | 'vip_plus' | null) => (tier === 'vip_plus' ? 0.01 : tier === 'vip' ? 0.05 : TIP_FEE)
/** XP given per match played / won */
export const XP_PLAY = 10
export const XP_WIN = 25
/** Entry fee limits in cents */
export const MIN_ENTRY = 50 // 0.50 tokens – no free matches (1 token = €1, amounts in cents)
/** Minimum withdrawal in cents. Must match supabase/schema.sql */
export const MIN_WITHDRAW = 1500
/** cost (cents) to unlink your Epic Games account so you can link a different one — must match supabase/epic_unlink.sql */
export const EPIC_UNLINK_PRICE = 149
export const MAX_ENTRY = 50000

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ''
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? ''
/** When Supabase isn't configured the site runs in demo mode (data stored in the browser). */
export const DEMO_MODE = !SUPABASE_URL || !SUPABASE_ANON_KEY

export interface GameDef {
  id: string
  name: string
  short: string
  available: boolean
  modes: string[]
  teamSizes: number[]
  firstTo: number[]
  accent: string
}

export const GAMES: GameDef[] = [
  {
    id: 'fortnite',
    name: 'Fortnite',
    short: 'FN',
    available: true,
    modes: ['Box Fight', 'Build Fight', 'Zone Wars', 'Realistic', 'Zero Build Box Fight'],
    teamSizes: [1, 2, 3, 4],
    firstTo: [3, 5, 7],
    accent: '#7c5cff',
  },
  { id: 'rocketleague', name: 'Rocket League', short: 'RL', available: false, modes: ['Standard', 'Doubles', 'Duel'], teamSizes: [1, 2, 3], firstTo: [1, 3, 5], accent: '#1e90ff' },
  { id: 'cod', name: 'Call of Duty', short: 'COD', available: false, modes: ['Search & Destroy', 'Gunfight'], teamSizes: [1, 2, 3, 4], firstTo: [3, 6], accent: '#22c55e' },
  { id: 'valorant', name: 'Valorant', short: 'VAL', available: false, modes: ['Skirmish', '1v1 Aim'], teamSizes: [1, 2, 3], firstTo: [5, 10], accent: '#ff4655' },
]

export const REGIONS = ['EU', 'NA-East', 'NA-Central', 'NA-West', 'OCE', 'BR', 'ASIA', 'ME']
export const PLATFORMS = ['Any', 'PC', 'Console']

export const gameById = (id: string) => GAMES.find((g) => g.id === id) ?? GAMES[0]
export const sizeLabel = (n: number) => `${n}v${n}`

/**
 * Official map codes, chosen automatically from mode + team size.
 * A mode is only playable for the sizes listed here (e.g. Zero Build Box Fight has no 4v4).
 * Must match public._map_code() in supabase/schema.sql.
 */
export const MAP_CODES: Record<string, Record<number, string>> = {
  'Build Fight': { 1: '7835-3901-1999' }, // 1v1 only
  'Realistic': { 1: '9854-1829-8735', 2: '9854-1829-8735', 3: '9854-1829-8735', 4: '9854-1829-8735' },
  'Zone Wars': { 1: '3537-4087-0888', 2: '3537-4087-0888', 3: '3537-4087-0888', 4: '3537-4087-0888' },
  'Box Fight': { 1: '0153-8328-7526', 2: '6562-8953-6567', 3: '7686-1102-4551', 4: '0667-8789-2959' },
  'Zero Build Box Fight': { 1: '8298-6891-9930', 2: '0148-0322-5437', 3: '6366-6217-9042' },
}
export const mapCode = (mode: string, size: number) => MAP_CODES[mode]?.[size] ?? ''
export const modesForSize = (game: GameDef, size: number) => game.modes.filter((m) => !!mapCode(m, size))

/**
 * Site background. 'pattern' = CV line-art pattern drifting diagonally (top-left → bottom-right) with twinkling sparkles.
 * 'classic' = the previous background (soft purple/green glow only). Switch back by changing this one line.
 */
export const BACKGROUND: 'pattern' | 'classic' = 'pattern'
