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
  /** bought "Reset Stats": wins/losses and the match history count only matches finished after this */
  stats_reset_at?: string | null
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
  /** equipped title (tag under the name) */
  title?: string | null
  title_text?: string | null
  title_color?: string | null
  title_glow?: boolean | null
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
  /** when the match went into dispute (staff only) */
  disputed_at?: string | null
  completed_at: string | null
  /** false = open match you haven't joined: host and players are hidden by the server */
  revealed?: boolean
  /** the host used an Anti Snipe: nobody can snipe this match */
  anti_snipe?: boolean
  /** you used a Snipe on this open match (host revealed to you) */
  sniped?: boolean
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

export type TxType = 'deposit' | 'withdraw' | 'entry' | 'refund' | 'payout' | 'admin' | 'shop' | 'bonus' | 'tip'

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
export type CryptoOrderStatus = 'awaiting' | 'confirming' | 'underpaid' | 'paid' | 'review' | 'closed'
export interface CryptoPayment { txid_in: string; value_usdc: number; status: 'pending' | 'credited' | 'review'; /** paid: completed the order · part: counted, still short · extra: order already paid */ rule: 'paid' | 'part' | 'extra' | null; credited: number; created_at: string; credited_at: string | null }
export interface CryptoOrder {
  id: string; tokens: number; price_eur: number; address_in: string; qr: string | null
  quote_usdc: number; rate_eur: number; quoted_at: string; status: CryptoOrderStatus
  received_usdc: number; credited: number; created_at: string; paid_at: string | null; payments: CryptoPayment[]
}

/** withdrawal request: tokens paid out as USDC on Solana, processed by the owner */
export interface Withdrawal {
  id: string; user_id?: string; username?: string; amount: number; address: string
  status: 'pending' | 'paid' | 'rejected'; txid: string | null; note: string | null
  created_at: string; processed_at: string | null; processed_by_name?: string | null
}
/** admin panel. Money figures are null for admins (owner only). */
export interface AdminOverview {
  users: number; users_24h: number; open: number; live: number; disputed: number; matches_24h: number
  tokens: number | null; deposits_24h: number | null; deposits_7d: number | null
  withdrawals_pending: number | null; withdrawals_pending_amount: number | null; payments_review: number | null; payments_underpaid: number | null
}
export type PaypalOrderStatus = 'underpaid' | 'paid' | 'review' | 'closed'
export interface PaypalPayment { txn_id: string; amount: number; currency: string; ff: boolean | null; state: 'counted' | 'held' | 'unclaimed' | 'ignored' | 'reversal'; rule: 'paid' | 'part' | 'extra' | null; paid_at: string }
export interface PaypalOrder {
  id: string; tokens: number; price_eur: number; payer_email: string; status: PaypalOrderStatus
  received_eur: number; credited: number; missing: number; review_reason: string | null; created_at: string; paid_at: string | null; payments: PaypalPayment[]
}
/** waiting = no payment from that email has arrived yet (PayPal's notice may still be on its way) */
export type PaypalClaim = { status: 'waiting' } | PaypalOrder
export interface AdminPaypalOrder {
  id: string; user_id: string; username: string; tokens: number; price_eur: number; payer_email: string; received_eur: number; credited: number
  status: PaypalOrderStatus; review_reason: string | null; created_at: string; paid_at: string | null; payments: number
}
export interface AdminCryptoOrder {
  id: string; user_id: string; username: string; tokens: number; price_eur: number; address_in: string
  quote_usdc: number; received_usdc: number; credited: number; status: CryptoOrderStatus; created_at: string; paid_at: string | null; payments: number
}
export interface AdminUserDetail {
  transactions: Transaction[]; matches: number
  withdrawals: Withdrawal[] | null
  orders: { id: string; tokens: number; quote_usdc: number; received_usdc: number; credited: number; status: CryptoOrderStatus; created_at: string }[] | null
}
export interface AdminLogRow { id: number; actor: string | null; action: string; target: string | null; detail: string; created_at: string }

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
  /** use 1 Anti Snipe: nobody can snipe this match */
  anti_snipe?: boolean
}

/** match / profile upgrades you own (Shop → Upgrades) */
export interface Perks { snipes: number; antisnipes: number; shields: number }
export interface SnipeResult extends Perks { creator_id: string | null; charged: boolean }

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
export interface SpinResult { item: string; result: 'won' | 'lost' | 'refund'; refund: number; /** a free spin was used */ free?: boolean }
/** someone streaming on Twitch right now (shown as a red LIVE tag) */
export interface RecentWin { user_id: string; username: string; avatar: string | null; decoration: string | null; amount: number; mode: string; team_size: number; created_at: string }
export interface TopPlayer { user_id: string; username: string; avatar: string | null; decoration: string | null; wins: number }
export interface HomeStats { paid_out: number; players: number; matches: number; live: number; open: number; top_by_mode: Record<string, TopPlayer> }
export interface PlayerHit { id: string; username: string; avatar: string | null; decoration: string | null; xp: number; role: string }
export type VipTier = 'vip' | 'vip_plus'
export interface VipStatus { tier: VipTier; expires_at: string; /** when the next monthly perks arrive */ next_grant_at?: string | null }
export interface LiveStream { login: string; title: string | null; viewers: number | null; started_at: string | null }
export interface ReferralFriend { username: string; avatar: string | null; joined_at: string; qualified_at: string | null; epic: boolean; discord: boolean }
export interface ReferralInfo { code: string | null; waiting: number; qualified: number; rewards: number[]; friends: ReferralFriend[] }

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

/* ---------- support mailbox (Admin → Support mail, owner only) ---------- */
export type SupportStatus = 'open' | 'archived'
export interface SupportThreadRow {
  id: string; subject: string; contact_email: string; contact_name: string; status: SupportStatus; unread: boolean
  message_count: number; last_at: string; preview: string | null; last_dir: 'in' | 'out' | null
}
export interface SupportAttachment { id: string; filename: string; content_type: string; size: number | null }
export interface SupportMessage {
  id: string; direction: 'in' | 'out'; from_email: string; from_name: string; to: string[]; cc: string[]; subject: string
  text: string; html: string | null; attachments: SupportAttachment[]
  /** Resend's check of the sender: 'pass' | 'fail' | … */
  auth: { spf?: string; dkim?: string; dmarc?: string } | null
  created_at: string; sent_by: string | null
}
export interface SupportThread {
  id: string; subject: string; contact_email: string; contact_name: string; status: SupportStatus; created_at: string
  /** the ClutchVS account using this email, if any */
  user: { id: string; username: string } | null
  messages: SupportMessage[]
}

/* ---------- Info → Announcements (mirror of the Discord announcements channel) ---------- */
export interface AnnouncementAttachment {
  id: string; url: string | null; filename: string; content_type: string | null
  width: number | null; height: number | null; size: number | null; spoiler?: boolean
}
export interface AnnouncementImage { url: string; width: number | null; height: number | null }
export interface AnnouncementEmbed {
  type: string; title: string | null; description: string | null; url: string | null; color: number | null; timestamp: string | null
  author: { name: string; url: string | null; icon_url: string | null } | null
  footer: { text: string; icon_url: string | null } | null
  provider: { name: string; url: string | null } | null
  fields: { name: string; value: string; inline: boolean }[]
  image?: AnnouncementImage | null; thumbnail?: AnnouncementImage | null; video?: AnnouncementImage | null
}
/** names for <@user>, <@&role> and <#channel> in the text */
export interface DiscordMentions { users?: Record<string, string>; roles?: Record<string, { name: string; color: string | null }>; channels?: Record<string, string> }
export interface Announcement {
  id: string; author_name: string; author_avatar: string | null
  /** Discord markdown */
  content: string
  attachments: AnnouncementAttachment[]; embeds: AnnouncementEmbed[]; mentions: DiscordMentions
  created_at: string; edited_at: string | null
}

/* ---------- match reports (Report flag in the match room) ---------- */
export type ReportCategory = 'cheating' | 'toxic' | 'match_fixing' | 'other'
export const REPORT_CATEGORIES: { id: ReportCategory; label: string }[] = [
  { id: 'cheating', label: 'Cheat / hack' },
  { id: 'toxic', label: 'Toxic behaviour' },
  { id: 'match_fixing', label: 'Match fixing / collusion' },
  { id: 'other', label: 'Other' },
]
export interface MatchReport {
  id: string; match_id: string; side: 1 | 2; category: ReportCategory; details: string; created_at: string
  /** username of the player who reported */
  reporter: string; handled: boolean
}
/** a loss can be reported only this long after the match starts (anti win trading) */
export const LOSS_REPORT_DELAY_MS = 3 * 60_000
