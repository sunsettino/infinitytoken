import type {
  GiftTarget, LeaderBoard, LeaderPeriod, LeaderRow, PlayerStats, SpinResult, WheelsToday, CreateMatchInput, Match, MatchFilter, MatchMessage, Me, Notification, Profile,
  RegisterInput, Report, Team, TeamInvite, Transaction, CustomTitle, CryptoOrder, CryptoQuote, ReferralInfo, LiveStream, VipStatus, PlayerHit, HomeStats, RecentWin, VipTier, PaypalClaim, PaypalOrder, AdminPaypalOrder, Withdrawal, AdminOverview, AdminUserDetail, AdminCryptoOrder, AdminLogRow,
  Perks, SnipeResult, SupportStatus, SupportThreadRow, SupportThread, Announcement, MatchReport, ReportCategory,
} from '../types'
import type { PerkId, ResetKind } from '../shop/perks'

/**
 * Everything the UI needs from a server. Two implementations:
 *  - LocalBackend: demo mode, all data in localStorage (works on GitHub Pages with zero setup)
 *  - SupabaseBackend: real backend (Postgres + Auth + Realtime), see supabase/schema.sql
 * All money rules (escrow, payouts, refunds) live server-side in the Supabase version.
 */
export interface Backend {
  readonly isDemo: boolean

  // auth
  me(): Promise<Me | null>
  register(input: RegisterInput): Promise<void>
  login(email: string, password: string): Promise<void>
  logout(): Promise<void>
  loginWithDiscord(): Promise<void>
  /** login providers linked to the current account, e.g. ['email', 'discord'] */
  linkedProviders(): Promise<string[]>
  /** attach Discord to the current (e.g. email) account */
  linkDiscord(): Promise<void>
  /** log in with Discord again to give the bot the "join servers" permission (adds the player to the ClutchVS server) */
  joinDiscordServer(): Promise<void>
  /** the player on the ClutchVS Discord server: null = the bot never added them */
  discordStatus(): Promise<{ in_guild: boolean; joined_at: string } | null>
  /** Twitch (Supabase Auth identity): used for the LIVE tag */
  linkTwitch(): Promise<void>
  unlinkTwitch(): Promise<void>
  /** who is live on Twitch right now, by ClutchVS user id (refreshed every minute by the server) */
  liveStreamers(): Promise<Record<string, LiveStream>>
  /** Info → Announcements: newest first, 20 at a time (before = created_at of the last one shown; public) */
  announcements(before?: string | null): Promise<Announcement[]>
  /** top-bar search: players whose name contains the text (2+ letters, max 8; public) */
  searchPlayers(query: string): Promise<PlayerHit[]>
  /** home page: totals and the #1 player of each mode (public) */
  homeStats(): Promise<HomeStats>
  /** latest prizes paid, newest first (public; the scrolling winners bar) */
  recentWins(limit?: number): Promise<RecentWin[]>
  /** players with an active VIP / VIP+ plan (public, for the tags) */
  vipList(): Promise<Record<string, VipStatus>>
  /** buys 30 days of a plan (extends, or upgrades VIP -> VIP+) and adds that month's perks */
  buyVip(tier: VipTier): Promise<VipStatus>
  /** you pay, another player gets 30 days of the plan and its perks */
  giftVip(tier: VipTier, toUserId: string): Promise<void>
  /** demo only: pretend you are (not) live */
  demoSetLive?(on: boolean): Promise<void>
  /** finish the Epic OAuth flow: the server exchanges the code and stores the Epic id + name */
  linkEpic(code: string): Promise<string>
  /** refresh Epic display names (own + optional other players); relink=true if Epic access expired */
  syncEpic(userIds?: string[]): Promise<{ relink: boolean }>
  /** remove the linked Epic account (costs EPIC_UNLINK_PRICE from the wallet) so another one can be linked */
  unlinkEpic(): Promise<void>
  /** set a new login password (email + password sign-in) */
  changePassword(password: string): Promise<void>
  /** 6-digit code sent by email at signup */
  verifyEmailCode(email: string, code: string): Promise<void>
  resendEmailCode(email: string): Promise<void>
  /** first login (e.g. Discord): choose username once + Epic name */
  completeProfile(username: string, epic_name: string, region: string): Promise<void>
  updateProfile(patch: { epic_name: string; region: string }): Promise<void>

  // profiles
  getProfile(username: string): Promise<Profile | null>
  searchUsers(q: string): Promise<Profile[]>
  leaderboard(sort: 'earnings' | 'wins' | 'xp'): Promise<Profile[]>
  /** top 50 for a board and period (teams board returns teams) */
  leaderboardV2(board: LeaderBoard, period: LeaderPeriod): Promise<LeaderRow[]>
  /** stats for the player popup (period-filtered, head-to-head from the viewer's side) */
  playerStats(userId: string, period: LeaderPeriod): Promise<PlayerStats>

  // matches
  listMatches(filter: MatchFilter): Promise<Match[]>
  getMatch(id: string): Promise<Match | null>
  createMatch(input: CreateMatchInput): Promise<string>
  joinMatch(id: string, teamId: string | null, roster: string[], covers?: string[], takeWin?: string[]): Promise<void>
  cancelMatch(id: string): Promise<void>
  requestCancel(id: string): Promise<void>
  reportResult(id: string, report: Report): Promise<void>
  listMessages(matchId: string): Promise<MatchMessage[]>
  sendMessage(matchId: string, body: string): Promise<void>
  /** send an owned sticker in the match chat */
  sendSticker(matchId: string, stickerId: string): Promise<void>

  // teams
  myTeams(): Promise<Team[]>
  getTeam(id: string): Promise<Team | null>
  createTeam(name: string, tag: string, maxSize: number): Promise<string>
  invite(teamId: string, username: string): Promise<void>
  myInvites(): Promise<TeamInvite[]>
  respondInvite(id: string, accept: boolean): Promise<void>
  leaveTeam(teamId: string): Promise<void>
  kickMember(teamId: string, userId: string): Promise<void>
  disbandTeam(teamId: string): Promise<void>

  // wallet
  transactions(): Promise<Transaction[]>
  demoDeposit(amount: number): Promise<void>
  /** tokens paid out as USDC to a Solana address (reviewed by the owner) */
  requestWithdraw(amount: number, address: string): Promise<void>
  myWithdrawals(): Promise<Withdrawal[]>

  // match / profile upgrades (supabase/perks.sql); prices are decided server-side
  myPerks(): Promise<Perks>
  buyPerk(perk: PerkId, qty: number): Promise<Perks>
  buyReset(kind: ResetKind): Promise<void>
  /** reveal the host of an open match: uses 1 Snipe (free if you already sniped it) */
  snipeMatch(matchId: string): Promise<SnipeResult>

  // shop (prices and wheel results are decided server-side)
  myItems(): Promise<string[]>
  buyItem(itemId: string): Promise<void>
  /** equip an owned item, or null to go back to the default */
  equipItem(kind: 'avatar' | 'decoration' | 'title', itemId: string | null): Promise<void>
  /** titles you designed yourself */
  myCustomTitles(): Promise<CustomTitle[]>
  /** pays CUSTOM_TITLE_PRICE; the server checks length, characters and banned words. Returns the new title id. */
  buyCustomTitle(text: string, color: string, glow: boolean): Promise<string>
  /** you design and pay, the other player gets the title (only they own it) */
  giftCustomTitle(text: string, color: string, glow: boolean, username: string): Promise<void>
  equipCustomTitle(id: string): Promise<void>
  /** today's wheel contents (they rotate at 00:00 UTC) */
  wheelsToday(): Promise<WheelsToday>
  /** spins a wheel; the server decides the item and whether it was new, owned (lost) or refunded */
  spinWheel(wheelId: string): Promise<SpinResult>
  /** players matching a search, with whether they already own the item */
  giftSearch(itemId: string, query: string): Promise<GiftTarget[]>
  /** you pay, the other player receives the item */
  giftItem(itemId: string, username: string): Promise<void>
  /** sends tokens from your balance to another player (0.10–500 per tip, optional short message) */
  sendTip(toUserId: string, amount: number, message?: string): Promise<void>

  // token purchases (USDC on Solana)
  cryptoQuote(): Promise<CryptoQuote>
  cryptoCreate(tokens: number): Promise<CryptoOrder>
  /** re-quotes while waiting and checks for payments (credits verified ones) */
  cryptoStatus(orderId: string): Promise<CryptoOrder>
  /** your recent orders (newest first) */
  cryptoOrders(): Promise<CryptoOrder[]>
  /** demo only: pretend a payment of `usdc` arrived */
  cryptoSimulate?(orderId: string, usdc: number): Promise<void>

  // token purchases (PayPal Friends & Family, matched by the payer's email)
  /** counts the unclaimed PayPal payments from that email towards the pack (waiting = none arrived yet) */
  paypalClaim(tokens: number, email: string): Promise<PaypalClaim>
  /** your recent PayPal orders (newest first) */
  paypalOrders(): Promise<PaypalOrder[]>
  /** demo only: pretend PayPal notified a payment */
  paypalSimulate?(email: string, eur: number, opts?: { gs?: boolean; note?: string }): Promise<void>

  // referrals
  /** your permanent invite code (created on first call) */
  referralGenerate(): Promise<string>
  /** a new account opened from an invite link: links it to the inviter (false = doesn't apply) */
  referralAttach(code: string): Promise<boolean>
  myReferrals(): Promise<ReferralInfo>
  /** free wheel spins you own, by wheel id */
  myFreeSpins(): Promise<Record<string, number>>
  /** demo only: a friend joins with your link (and qualifies if `qualified`) */
  referralSimulate?(qualified: boolean): Promise<void>

  // notifications
  notifications(): Promise<Notification[]>
  markNotificationsRead(): Promise<void>

  // admin
  adminDisputes(): Promise<Match[]>
  /** staff: player reports of these matches (empty for matches the staff member plays in) */
  adminMatchReports(matchIds: string[]): Promise<MatchReport[]>
  /** a player reports the match they play in: a live match goes to dispute */
  reportMatch(matchId: string, category: ReportCategory, details: string): Promise<void>
  adminResolve(matchId: string, winner: 1 | 2 | 'refund'): Promise<void>
  adminUsers(q: string): Promise<(Profile & { balance: number })[]>
  adminAdjustBalance(userId: string, amount: number, note: string): Promise<void>
  /** owner only */
  adminSetRole(userId: string, role: 'user' | 'admin'): Promise<void>
  adminOverview(): Promise<AdminOverview>
  adminUserDetail(userId: string): Promise<AdminUserDetail>
  /** owner only */
  adminWithdrawals(status: '' | Withdrawal['status']): Promise<Withdrawal[]>
  adminWithdrawalPaid(id: string, txid: string): Promise<void>
  adminWithdrawalReject(id: string, reason: string): Promise<void>
  adminCryptoOrders(status: string): Promise<AdminCryptoOrder[]>
  adminCryptoReview(orderId: string, action: 'credit' | 'close'): Promise<void>
  adminPaypalOrders(status: string): Promise<AdminPaypalOrder[]>
  adminPaypalReview(orderId: string, action: 'credit' | 'close'): Promise<void>
  adminLog(): Promise<AdminLogRow[]>
  /** support mailbox (owner only): conversations, newest first, 25 per page */
  supportThreads(status: SupportStatus | 'all', search: string, page: number): Promise<{ total: number; rows: SupportThreadRow[] }>
  /** one conversation (marks it read) */
  supportThread(id: string): Promise<SupportThread>
  supportReply(threadId: string, text: string): Promise<void>
  /** a new email; returns the new conversation id */
  supportCompose(to: string, subject: string, text: string): Promise<string>
  supportSetThread(id: string, patch: { status?: SupportStatus; unread?: boolean }): Promise<void>
  supportDeleteThread(id: string): Promise<void>
  /** open conversations with unread emails (0 for non-owners) */
  supportUnread(): Promise<number>
  /** a short-lived download link for an attachment of a received email */
  supportAttachmentUrl(messageId: string, attachmentId: string): Promise<string>

  // demo-only helpers
  demoMakeOwner?(): Promise<void>
  demoSimulateJoin?(matchId: string): Promise<void>
  demoSimulateReport?(matchId: string, report: Report): Promise<void>
  demoReset?(): Promise<void>

  /** Called whenever data may have changed (realtime / local writes). Returns unsubscribe. */
  subscribe(cb: () => void): () => void
}
