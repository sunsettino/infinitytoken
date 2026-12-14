// Money values are always integer cents.

export type Role = 'user' | 'admin' | 'owner'
export const isStaff = (r?: Role | null) => r === 'admin' || r === 'owner'

export interface Profile {
  id: string
  username: string
  epic_name: string
  region: string
  xp: number
  wins: number
  losses: number
  earnings: number
  role: Role
  created_at: string
  /** Epic Games link (set by the server) */
  epic_account_id?: string | null
  epic_synced_at?: string | null
  /** equipped shop items (null = default) */
  avatar?: string | null
  decoration?: string | null
  /** equipped title: shop item id, or 'custom' with title_text/title_color */
  title?: string | null
  title_text?: string | null
  title_color?: string | null
  title_glow?: boolean | null
}

/** The logged-in user's own data (includes private fields). */
export interface Me extends Profile {
  email: string
  balance: number
}

export interface TeamMember {
  user_id: string
  username: string
  epic_name: string
  role: 'captain' | 'member'
  avatar?: string | null
  decoration?: string | null
}

export interface Team {
  id: string
  name: string
  tag: string
  game: string
  max_size: number
  captain_id: string
  created_at: string
  wins: number
  losses: number
  members: TeamMember[]
}

export interface TeamInvite {
  id: string
  team_id: string
  team_name: string
  from_username: string
  to_user: string
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
}

export type MatchStatus = 'open' | 'in_progress' | 'disputed' | 'completed' | 'cancelled'
export type Report = 'win' | 'loss'

export interface MatchPlayer {
  user_id: string
  username: string
  epic_name: string
  side: 1 | 2
  /** who paid this player's entry (a teammate when covered) */
  paid_by: string | null
  /** covered player: the payer also takes this player's winnings */
  take_win: boolean
  avatar?: string | null
  decoration?: string | null
}

export interface Match {
  id: string
  game: string
  mode: string
  team_size: number
  region: string
  platform: string
  first_to: number
  entry_fee: number
  map_code: string
  notes: string
  status: MatchStatus
  creator_id: string
  team1_id: string | null
  team2_id: string | null
  team1_name: string
  team2_name: string
  report1: Report | null
  report2: Report | null
  cancel1: boolean
  cancel2: boolean
  winner_side: 1 | 2 | null
  created_at: string
  accepted_at: string | null
  completed_at: string | null
  /** false = open match you haven't joined: host and players are hidden by the server */
  revealed?: boolean
  players: MatchPlayer[]
}

export interface MatchMessage {
  id: string
  match_id: string
  user_id: string | null
  username: string
  body: string
  created_at: string
  /** staff badge shown in chat */
  tag?: 'owner' | 'mod' | null
  /** sticker item id (shop kind 'sticker'); body is empty for sticker messages */
  sticker?: string | null
}

export type TxType = 'deposit' | 'withdraw' | 'entry' | 'refund' | 'payout' | 'admin' | 'shop'

export interface Transaction {
  id: string
  user_id: string
  amount: number
  type: TxType
  match_id: string | null
  note: string
  created_at: string
}

/** token purchase with USDC on Solana (CryptAPI) */
export interface CryptoQuote { rate_eur: number; updated: string; min_usdc: number; packs: { tokens: number; eur: number; usdc: number }[] }
export type CryptoOrderStatus = 'awaiting' | 'confirming' | 'underpaid' | 'paid' | 'review'
export interface CryptoPayment { txid_in: string; value_usdc: number; status: 'pending' | 'credited' | 'review'; /** paid: completed the order · part: counted, still short · extra: order already paid */ rule: 'paid' | 'part' | 'extra' | null; credited: number; created_at: string; credited_at: string | null }
export interface CryptoOrder {
  id: string; tokens: number; price_eur: number; address_in: string; qr: string | null
  quote_usdc: number; rate_eur: number; quoted_at: string; status: CryptoOrderStatus
  received_usdc: number; credited: number; created_at: string; paid_at: string | null; payments: CryptoPayment[]
}

export interface Notification {
  id: string
  user_id: string
  text: string
  link: string
  read: boolean
  created_at: string
}

export interface CreateMatchInput {
  game: string
  mode: string
  team_size: number
  region: string
  platform: string
  first_to: number
  entry_fee: number
  map_code: string
  notes: string
  team_id: string | null
  roster: string[]
  /** teammates whose entry you pay */
  covers: string[]
  /** covered teammates whose winnings you take */
  take_win: string[]
}

export interface MatchFilter {
  game?: string
  team_size?: number
  region?: string
  status?: MatchStatus | 'active'
  user_id?: string
}

export type LeaderBoard = 'earned' | 'profit' | 'wins' | 'teams'
export type LeaderPeriod = 'all' | 'week' | 'month'
export interface LeaderRow { rank: number; id: string; name: string; tag: string | null; avatar: string | null; decoration: string | null; value: number }

export interface PlayerStats {
  id: string; username: string; role: Role; avatar: string | null; decoration: string | null
  title: string | null; title_text: string | null; title_color: string | null; title_glow?: boolean | null
  epic_name: string | null; discord: boolean; discord_id: string | null; discord_name: string | null; discord_username: string | null
  xp: number; joined: string
  wins: number; losses: number; best_streak: number; current_streak: number
  earned: number; wagered: number; profit: number
  /** null = viewer logged out; {self:true} = viewing yourself */
  h2h: { wins: number; losses: number; profit: number } | { self: true } | null
}

export interface WheelSlotRow { item: string; weight: number }
export interface WheelsToday { day: string; slots: Record<string, WheelSlotRow[]> }
export interface SpinResult { item: string; result: 'won' | 'lost' | 'refund'; refund: number }

/** a title you designed yourself (only you own it) */
export interface CustomTitle { id: string; text: string; color: string; glow: boolean }

export interface GiftTarget { id: string; username: string; avatar: string | null; decoration: string | null; owned: boolean }

export interface RegisterInput {
  username: string
  email: string
  password: string
  epic_name: string
  region: string
}
