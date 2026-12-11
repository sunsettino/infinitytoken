// Central place for brand + platform rules. Change the brand here.
export const BRAND = {
  name: 'ClutchVS',
  domain: 'clutchvs.com',
  tagline: 'Play. Wager. Win.',
  supportEmail: 'support@clutchvs.com',
}

export const CURRENCY = '€'
/** Platform fee taken from every cash match pot (0.10 = 10%). Must match supabase/schema.sql */
export const PLATFORM_FEE = 0.1
/** XP given per match played / won */
export const XP_PLAY = 10
export const XP_WIN = 25
/** Entry fee limits in cents */
export const MIN_ENTRY = 0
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
    modes: ['Box Fight', 'Build Fight', 'Zone Wars', 'Realistic', 'Zero Build Box Fight', 'Kill Race'],
    teamSizes: [1, 2, 3, 4],
    firstTo: [3, 5, 7, 10],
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
