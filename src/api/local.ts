/**
 * Demo backend: the whole "server" runs in the browser and persists to localStorage.
 * It mirrors the rules implemented in supabase/schema.sql so the UI behaves the same.
 * NOT secure — for trying the product only.
 */
import { EPIC_UNLINK_PRICE, MAX_ENTRY, MIN_ENTRY, MIN_WITHDRAW, PLATFORM_FEE, tipFee, XP_PLAY, XP_WIN, gameById, mapCode } from '../config'
import type {
  CreateMatchInput, Match, MatchFilter, MatchMessage, MatchPlayer, Me, Notification, Profile,
  RegisterInput, Report, Team, TeamInvite, Transaction, TxType, CustomTitle, CryptoOrder, CryptoPayment, CryptoQuote, ReferralInfo, LiveStream, VipStatus, VipTier, PlayerHit, HomeStats, RecentWin, TopPlayer, PaypalClaim, PaypalOrder, AdminPaypalOrder, Withdrawal, AdminOverview, AdminUserDetail, AdminCryptoOrder, AdminLogRow,
  Perks, SnipeResult, SupportStatus, SupportThreadRow, SupportThread, SupportMessage, Announcement, MatchReport, ReportCategory,
} from '../types'
import { PERKS, RESETS, type PerkId, type ResetKind } from '../shop/perks'
import type { Backend } from './backend'
import { isStaff, LOSS_REPORT_DELAY_MS, REPORT_CATEGORIES } from '../types'
import { customTitlePrice, ITEMS, WEIGHT, WHEELS, itemById, stickerById, wheelById } from '../shop/catalog'
import { censor, isHexColor, titleProblem } from '../moderation'

interface UserRow extends Me { pass_hash: string; bot?: boolean; /** bought resets (perks) */ stats_reset_at?: string | null; earnings_reset_at?: string | null }
interface TeamRow { id: string; name: string; tag: string; game: string; max_size: number; captain_id: string; created_at: string; wins: number; losses: number }
interface MemberRow { team_id: string; user_id: string; role: 'captain' | 'member' }
interface InviteRow { id: string; team_id: string; from_user: string; to_user: string; status: TeamInvite['status']; created_at: string }
type MatchRow = Omit<Match, 'players'>
interface MPRow { match_id: string; user_id: string; side: 1 | 2; paid_by?: string | null; take_win?: boolean; /** loss covered by a Streak Shield */ shielded?: boolean }

interface DB {
  version: number
  users: UserRow[]
  teams: TeamRow[]
  members: MemberRow[]
  invites: InviteRow[]
  matches: MatchRow[]
  match_players: MPRow[]
  messages: MatchMessage[]
  transactions: Transaction[]
  notifications: Notification[]
  user_items?: { user_id: string; item_id: string; source: 'shop' | 'wheel' }[]
  custom_titles?: (CustomTitle & { user_id: string })[]
  crypto_orders?: (CryptoOrder & { user_id: string })[]
  withdrawals?: (Withdrawal & { user_id: string })[]
  admin_log?: AdminLogRow[]
  user_perks?: Record<string, Perks>
  match_snipes?: { match_id: string; user_id: string }[]
  paypal_orders?: (Omit<PaypalOrder, 'missing'> & { user_id: string })[]
  paypal_payments?: PPRow[]
  paypal_emails?: Record<string, string>
  referral_codes?: Record<string, string> // user id -> code
  referrals?: { referrer_id: string; username: string; joined_at: string; qualified_at: string | null; epic: boolean; discord: boolean }[]
  referral_rewards?: Record<string, number[]>
  free_spins?: Record<string, Record<string, number>>
  twitch_live?: Record<string, LiveStream>
  vip_subs?: Record<string, VipStatus & { granted_tier?: VipTier }>
  support?: (Omit<SupportThread, 'user'> & { unread: boolean; last_at: string })[]
  match_reports?: (Omit<MatchReport, 'reporter'> & { reporter_id: string })[]
}
type PPRow = { txn_id: string; amount: number; currency: string; ff: boolean; memo: string | null; email: string; paid_at: string
  state: 'unclaimed' | 'counted' | 'held'; rule: 'paid' | 'part' | 'extra' | null; order_id: string | null }

const KEY = 'clutchvs_demo_db_v1'
const SESSION = 'clutchvs_demo_session'
const now = () => new Date().toISOString()
const uid = () => crypto.randomUUID()
const fail = (m: string): never => { throw new Error(m) }
const delay = () => new Promise((r) => setTimeout(r, 120))

async function hash(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('clutchvs:' + s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const BOT_NAMES = ['NovaBuilds', 'ZoneKing', 'Edits4Days', 'BoxGod', 'PeakPiece', 'CrankMaster', 'TilledTony', 'ClixFan99', 'RetakeRiley', 'SnipeSZN', 'MongralEdits', 'PiecePro', 'HighGroundHan', 'TripleEdit', 'ZeroPingZed', 'StormSurfer']

function seed(): DB {
  const db: DB = { version: 1, users: [], teams: [], members: [], invites: [], matches: [], match_players: [], messages: [], transactions: [], notifications: [], user_items: [] }
  const regions = ['EU', 'EU', 'EU', 'NA-East', 'NA-West']
  BOT_NAMES.forEach((name, i) => {
    const wins = 5 + ((i * 7) % 40)
    const losses = 3 + ((i * 5) % 25)
    db.users.push({
      id: uid(), username: name, email: `${name.toLowerCase()}@bots.local`, pass_hash: '!', bot: true,
      epic_name: name, region: regions[i % regions.length], xp: wins * (XP_WIN + XP_PLAY) + losses * XP_PLAY,
      wins, losses, earnings: wins * 350 - losses * 120 + i * 90, role: 'user', created_at: now(), balance: 1_000_000,
    })
  })
  const b = db.users
  const mkTeam = (name: string, tag: string, size: number, ids: string[]) => {
    const t: TeamRow = { id: uid(), name, tag, game: 'fortnite', max_size: size, captain_id: ids[0], created_at: now(), wins: 4, losses: 2 }
    db.teams.push(t)
    ids.forEach((u, i) => db.members.push({ team_id: t.id, user_id: u, role: i === 0 ? 'captain' : 'member' }))
    return t
  }
  const duo = mkTeam('Night Owls', 'OWL', 2, [b[4].id, b[5].id])
  const trio = mkTeam('Storm Chasers', 'STRM', 3, [b[6].id, b[7].id, b[8].id])
  const squad = mkTeam('Edit Lords', 'EDIT', 4, [b[9].id, b[10].id, b[11].id, b[12].id])

  const open = (creator: UserRow[], team: TeamRow | null, mode: string, size: number, fee: number, region: string, ft: number) => {
    const id = uid()
    db.matches.push({
      id, game: 'fortnite', mode, team_size: size, region, platform: 'Any', first_to: ft, entry_fee: fee, map_code: mapCode(mode, size), notes: '',
      status: 'open', creator_id: creator[0].id, team1_id: team?.id ?? null, team2_id: null,
      team1_name: team?.name ?? creator[0].username, team2_name: '', report1: null, report2: null, cancel1: false, cancel2: false,
      winner_side: null, created_at: new Date(Date.now() - Math.random() * 3_600_000).toISOString(), accepted_at: null, completed_at: null,
    })
    creator.forEach((u) => db.match_players.push({ match_id: id, user_id: u.id, side: 1 }))
  }
  open([b[0]], null, 'Box Fight', 1, 500, 'EU', 5)
  open([b[1]], null, 'Zone Wars', 1, 200, 'EU', 3)
  open([b[2]], null, 'Realistic', 1, 1000, 'NA-East', 7)
  open([b[3]], null, 'Build Fight', 1, 100, 'EU', 5)
  open([b[4], b[5]], duo, 'Box Fight', 2, 500, 'EU', 5)
  open([b[6], b[7], b[8]], trio, 'Zone Wars', 3, 300, 'EU', 3)
  open([b[9], b[10], b[11], b[12]], squad, 'Realistic', 4, 200, 'EU', 5)
  return db
}

export class LocalBackend implements Backend {
  readonly isDemo = true
  private listeners = new Set<() => void>()
  private db: DB

  constructor() {
    this.db = this.load()
    // Make every method atomic: if it throws, drop in-memory changes by reloading the saved state.
    const self = this as unknown as Record<string, unknown>
    for (const name of Object.getOwnPropertyNames(LocalBackend.prototype)) {
      const fn = self[name]
      if (name === 'constructor' || name === 'load' || typeof fn !== 'function') continue
      self[name] = (...args: unknown[]) => {
        try {
          const r = (fn as (...a: unknown[]) => unknown).apply(this, args)
          return r instanceof Promise ? r.catch((e) => { this.db = this.load(); throw e }) : r
        } catch (e) { this.db = this.load(); throw e }
      }
    }
    window.addEventListener('storage', (e) => {
      if (e.key === KEY || e.key === SESSION) { this.db = this.load(); this.emit() }
    })
  }

  private load(): DB {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) { const db = JSON.parse(raw) as DB; db.user_items ??= []; return db }
    } catch { /* ignore */ }
    const db = seed()
    try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* ignore */ }
    return db
  }
  private save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.db)) } catch { /* ignore */ }
    this.emit()
  }
  private emit() { this.listeners.forEach((l) => l()) }
  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb) } }

  private sessionId(): string | null { try { return localStorage.getItem(SESSION) } catch { return null } }
  private requireUser(): UserRow {
    const id = this.sessionId()
    const u = id ? this.db.users.find((x) => x.id === id) : undefined
    return u ?? fail('You must be logged in.')
  }
  private user(id: string) { return this.db.users.find((u) => u.id === id) ?? fail('User not found') }
  private publicProfile(u: UserRow): Profile {
    const { id, username, epic_name, region, xp, wins, losses, earnings, role, created_at, avatar, decoration, title, title_text, title_color, title_glow } = u
    return { id, username, epic_name, region, xp, wins, losses, earnings, role, created_at, avatar: avatar ?? null, decoration: decoration ?? null,
      title: title ?? null, title_text: title_text ?? null, title_color: title_color ?? null, title_glow: title_glow ?? null, stats_reset_at: u.stats_reset_at ?? null }
  }
  private tx(userId: string, amount: number, type: TxType, matchId: string | null, note: string) {
    const u = this.user(userId)
    if (u.balance + amount < 0) fail(`${u.username} has insufficient balance.`)
    u.balance += amount
    this.db.transactions.push({ id: uid(), user_id: userId, amount, type, match_id: matchId, note, created_at: now() })
  }
  private notify(userId: string, text: string, link: string) {
    this.db.notifications.push({ id: uid(), user_id: userId, text, link, read: false, created_at: now() })
  }
  private sysMsg(matchId: string, body: string) {
    this.db.messages.push({ id: uid(), match_id: matchId, user_id: null, username: 'SYSTEM', body, created_at: now() })
  }
  /** money of a match counts in stats only once the match is completed */
  private finished(matchId: string | null | undefined) { return !!matchId && this.db.matches.some((m) => m.id === matchId && m.status === 'completed') }
  private hydrate(m: MatchRow): Match {
    const players: MatchPlayer[] = this.db.match_players.filter((p) => p.match_id === m.id).map((p) => {
      const u = this.user(p.user_id)
      return { user_id: u.id, username: u.username, epic_name: u.epic_name, avatar: u.avatar ?? null, decoration: u.decoration ?? null, title: u.title ?? null, title_text: u.title_text ?? null, title_color: u.title_color ?? null, title_glow: u.title_glow ?? null, side: p.side, paid_by: p.paid_by ?? null, take_win: !!p.take_win }
    })
    // mirrors public.match_feed: an open match shows its host only to its players, staff and who sniped it
    const viewerId = this.sessionId()
    const viewer = viewerId ? this.db.users.find((u) => u.id === viewerId) : undefined
    const sniped = !!viewerId && (this.db.match_snipes ?? []).some((s) => s.match_id === m.id && s.user_id === viewerId)
    const revealed = m.status !== 'open' || players.some((p) => p.user_id === viewerId) || isStaff(viewer?.role) || sniped
    return { ...m, anti_snipe: !!m.anti_snipe, sniped, revealed, players }
  }
  private matchRow(id: string) { return this.db.matches.find((m) => m.id === id) ?? fail('Match not found') }
  private busy(userId: string) {
    if (this.db.users.find((u) => u.id === userId)?.bot) return false // demo bots can play many matches at once
    return this.db.match_players.some((p) => {
      if (p.user_id !== userId) return false
      const m = this.db.matches.find((x) => x.id === p.match_id)
      return !!m && (m.status === 'open' || m.status === 'in_progress')
    })
  }
  private teamOf(teamId: string) { return this.db.teams.find((t) => t.id === teamId) ?? fail('Team not found') }
  private hydrateTeam(t: TeamRow): Team {
    const members = this.db.members.filter((m) => m.team_id === t.id).map((m) => {
      const u = this.user(m.user_id)
      return { user_id: u.id, username: u.username, epic_name: u.epic_name, role: m.role, avatar: u.avatar ?? null, decoration: u.decoration ?? null }
    })
    return { ...t, members }
  }

  /** Validates roster for creating/joining and returns the display name for that side. */
  private checkRoster(me: UserRow, size: number, teamId: string | null, roster: string[], fee: number, covers: string[] = []): string {
    let name = me.username
    let ids = [me.id]
    if (size > 1) {
      if (!teamId) fail(`A ${size}v${size} match needs a team.`)
      const team = this.teamOf(teamId!)
      const memberIds = this.db.members.filter((m) => m.team_id === team.id).map((m) => m.user_id)
      if (!memberIds.includes(me.id)) fail('You are not in this team.')
      ids = [...new Set(roster)]
      if (!ids.includes(me.id)) fail('You must be part of the roster.')
      if (ids.length !== size) fail(`Select exactly ${size} players.`)
      if (ids.some((i) => !memberIds.includes(i))) fail('Roster players must be members of the team.')
      name = team.name
    } else if (covers.length) fail('Cover is only for team matches.')
    const cov = [...new Set(covers)]
    if (cov.includes(me.id)) fail("You can't cover yourself.")
    if (cov.some((c) => !ids.includes(c))) fail('You can only cover players in your roster.')
    for (const id of ids) {
      const u = this.user(id)
      if (this.busy(id)) fail(`${u.username} is already in an active match.`)
      const need = id === me.id ? fee * (1 + cov.length) : cov.includes(id) ? 0 : fee
      if (u.balance < need) fail(`${u.username} doesn't have enough balance (${(need / 100).toFixed(2)} needed).`)
      if (!u.epic_name) fail(`${u.username} must set an Epic username first.`)
    }
    return name
  }

  // ---------- auth ----------
  async me(): Promise<Me | null> {
    const id = this.sessionId()
    const u = id ? this.db.users.find((x) => x.id === id) : undefined
    if (!u) return null
    const { pass_hash: _p, bot: _b, ...rest } = u
    return rest
  }
  async register(i: RegisterInput) {
    await delay()
    const username = i.username.trim()
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) fail('Username: 3-16 letters, numbers or _.')
    if (!/^\S+@\S+\.\S+$/.test(i.email)) fail('Invalid email.')
    if (i.password.length < 8) fail('Password must be at least 8 characters.')
    if (this.db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) fail('Username already taken.')
    if (this.db.users.some((u) => u.email.toLowerCase() === i.email.toLowerCase())) fail('Email already registered.')
    const u: UserRow = {
      id: uid(), username, email: i.email.trim(), pass_hash: await hash(i.password), epic_name: i.epic_name.trim(), region: i.region,
      xp: 0, wins: 0, losses: 0, earnings: 0, role: 'user', created_at: now(), balance: 0,
    }
    this.db.users.push(u)
    this.tx(u.id, 2500, 'deposit', null, 'Demo welcome bonus')
    this.notify(u.id, `Welcome to the arena, ${username}! You got demo credits to try matches.`, '/dashboard?tab=wallet')
    localStorage.setItem(SESSION, u.id)
    this.save()
  }
  async login(email: string, password: string) {
    await delay()
    const u = this.db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase() && !x.bot)
    if (!u || u.pass_hash !== (await hash(password))) fail('Wrong email or password.')
    localStorage.setItem(SESSION, u!.id)
    this.emit()
  }
  async logout() { localStorage.removeItem(SESSION); this.emit() }
  async loginWithDiscord() { fail('Discord login works only on the live site (not in demo mode).') }
  async verifyEmailCode() { /* demo: accounts are confirmed instantly */ }
  async linkedProviders() { return ['email'] }
  async linkDiscord() { fail('Discord linking works only on the live site (not in demo mode).') }
  async joinDiscordServer() { fail('The Discord bot works only on the live site (not in demo mode).') }
  async discordStatus() { return null }
  async linkTwitch() { fail('Twitch linking works only on the live site (not in demo mode). Use Demo tools → Go live to try the LIVE tag.') }
  async unlinkTwitch() { }
  async liveStreamers() { return structuredClone(this.db.twitch_live ?? {}) }
  async demoSetLive(on: boolean) {
    const me = this.requireUser()
    const live = (this.db.twitch_live ??= {})
    if (on) live[me.id] = { login: me.username.toLowerCase(), title: 'Demo stream: ClutchVS wagers', viewers: 42, started_at: now() }
    else delete live[me.id]
    this.save()
  }
  // ---------- VIP (mirrors supabase/vip.sql) ----------
  private vipTier(userId: string): VipTier | null {
    const s = this.db.vip_subs?.[userId]
    return s && Date.parse(s.expires_at) > Date.now() ? s.tier : null
  }
  /** adds days of a plan and that month's perks */
  private vipAdd(userId: string, tier: VipTier, days: number) {
    const subs = (this.db.vip_subs ??= {}), cur = subs[userId], day = 86400_000, nowMs = Date.now()
    const left = cur && Date.parse(cur.expires_at) > nowMs ? Date.parse(cur.expires_at) - nowMs : 0
    const p = this.perks(userId)
    if (!left) { // a plan that starts now gives its first month of perks; then every 30 days (vipMonthly)
      subs[userId] = { tier, expires_at: new Date(nowMs + days * day).toISOString(), next_grant_at: new Date(nowMs + 30 * day).toISOString(), granted_tier: tier }
      p.snipes += tier === 'vip_plus' ? 10 : 5
      if (tier === 'vip_plus') p.shields += 5
    } else if (cur!.tier === tier) cur!.expires_at = new Date(Date.parse(cur!.expires_at) + days * day).toISOString()
    else if (tier === 'vip_plus') { // upgrade keeps the value of the VIP days left and tops up this month to VIP+ perks
      if ((cur!.granted_tier ?? 'vip') === 'vip') { p.snipes += 5; p.shields += 5 }
      Object.assign(cur!, { tier: 'vip_plus', granted_tier: 'vip_plus', expires_at: new Date(nowMs + days * day + left * (3 / 8)).toISOString() })
    } else cur!.expires_at = new Date(Date.parse(cur!.expires_at) + days * day * (3 / 8)).toISOString() // VIP given during VIP+
    return subs[userId]
  }
  /** mirrors vip_monthly(): perks every 30 days while the plan is active */
  private vipMonthly(): boolean {
    const nowMs = Date.now()
    let changed = false
    for (const [userId, s] of Object.entries(this.db.vip_subs ?? {})) {
      while (Date.parse(s.expires_at) > nowMs && s.next_grant_at && Date.parse(s.next_grant_at) <= nowMs) {
        const p = this.perks(userId)
        p.snipes += s.tier === 'vip_plus' ? 10 : 5
        if (s.tier === 'vip_plus') p.shields += 5
        s.next_grant_at = new Date(Date.parse(s.next_grant_at) + 30 * 86400_000).toISOString(); s.granted_tier = s.tier
        this.notify(userId, s.tier === 'vip_plus' ? '👑 Your monthly VIP+ perks: +10 Snipes, +5 Streak Shields.' : '👑 Your monthly VIP perks: +5 Snipes.', '/shop?tab=upgrades')
        changed = true
      }
    }
    return changed
  }
  async announcements(before?: string | null): Promise<Announcement[]> {
    // demo: sample posts (the live site mirrors the Discord announcements channel)
    const h = (n: number) => new Date(Date.now() - n * 3600_000).toISOString()
    const unix = Math.floor(Date.now() / 1000) + 15 * 86400
    const base = `${location.origin}${location.pathname}`.replace(/index\.html$/, '')
    const owner = { author_name: 'ClutchVS', author_avatar: `${base}logo-128.png` }
    const all: Announcement[] = [
      { id: 'a3', ...owner, created_at: h(3), edited_at: null, attachments: [], mentions: { roles: { '1300000000000000001': { name: 'Verified', color: '#57f287' } } },
        content: '', embeds: [{ type: 'rich', title: '🛡️ Fair play check', description: 'Last week\'s **win traders** were caught and banned.\n💸 **Their prizes moved up to the next players!**\nPlay every match for real.',
          url: null, color: 0x7c5cff, timestamp: null, author: null, footer: { text: 'clutchvs.com', icon_url: null }, provider: null, fields: [] }] },
      { id: 'a2', author_name: 'sunset', author_avatar: null, created_at: h(20), edited_at: h(19), mentions: { roles: { '1300000000000000001': { name: 'Verified', color: '#57f287' } } },
        content: `# 🎄 Winter cup\nTop 10 on the **Box Fight** leaderboard win tokens · #1 takes **50 tokens** · ends <t:${unix}:R>\nhttps://clutchvs.com/#/leaderboard\n\nOpen to every <@&1300000000000000001> player. Read the rules first: __no teaming__, ~~no excuses~~.\n-# Prizes are paid within 24 hours`,
        attachments: [{ id: 'img1', url: `${base}banners/matches.jpg`, filename: 'cup.jpg', content_type: 'image/jpeg', width: 1600, height: 900, size: null }], embeds: [] },
      { id: 'a1', ...owner, created_at: h(60), edited_at: null, mentions: {}, attachments: [], embeds: [],
        content: '**Welcome to ClutchVS!** 👋\nLink your Epic account, create a match and play for real tokens.\n> Tip: link Discord to join our server automatically.\n- Box Fights\n- Zone Wars\n- Realistics' },
    ]
    return all.filter((a) => !before || a.created_at < before)
  }
  async searchPlayers(query: string): Promise<PlayerHit[]> {
    const q = query.trim().toLowerCase()
    if (q.length < 2) return []
    const rank = (n: string) => (n === q ? 0 : n.startsWith(q) ? 1 : 2)
    return this.db.users.filter((u) => u.username.toLowerCase().includes(q))
      .sort((a, b) => rank(a.username.toLowerCase()) - rank(b.username.toLowerCase()) || a.username.length - b.username.length || a.username.localeCompare(b.username))
      .slice(0, 8).map((u) => ({ id: u.id, username: u.username, avatar: u.avatar ?? null, decoration: u.decoration ?? null, xp: u.xp, role: u.role }))
  }
  // ---------- home page (mirrors supabase/home.sql) ----------
  async homeStats(): Promise<HomeStats> {
    const done = this.db.matches.filter((m) => m.status === 'completed')
    const wins = new Map<string, Map<string, number>>() // mode -> user -> wins
    for (const m of done) for (const p of this.db.match_players.filter((x) => x.match_id === m.id && x.side === m.winner_side)) {
      const byUser = wins.get(m.mode) ?? new Map(); byUser.set(p.user_id, (byUser.get(p.user_id) ?? 0) + 1); wins.set(m.mode, byUser)
    }
    const top: Record<string, TopPlayer> = {}
    for (const [mode, byUser] of wins) {
      const [uid, n] = [...byUser].sort((a, b) => b[1] - a[1])[0]
      const u = this.user(uid)
      top[mode] = { user_id: u.id, username: u.username, avatar: u.avatar ?? null, decoration: u.decoration ?? null, wins: n }
    }
    if (!Object.keys(top).length) { // demo with no finished matches yet: show the bots' records instead
      const modes = gameById('fortnite').modes
      ;[...this.db.users].sort((a, b) => b.wins - a.wins).slice(0, modes.length).forEach((u, i) => { top[modes[i]] = { user_id: u.id, username: u.username, avatar: u.avatar ?? null, decoration: u.decoration ?? null, wins: u.wins } })
    }
    const real = this.db.transactions.filter((t) => t.type === 'payout').reduce((a, t) => a + t.amount, 0)
    return {
      paid_out: real || 1_284_350, players: this.db.users.length, matches: done.length || this.db.users.reduce((a, u) => a + u.wins, 0),
      live: this.db.matches.filter((m) => m.status === 'in_progress' || m.status === 'disputed').length, open: this.db.matches.filter((m) => m.status === 'open').length, top_by_mode: top,
    }
  }
  async recentWins(limit = 20): Promise<RecentWin[]> {
    const real = this.db.transactions.filter((t) => t.type === 'payout' && this.finished(t.match_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map((t) => {
      const m = this.db.matches.find((x) => x.id === t.match_id)!, u = this.user(t.user_id)
      return { user_id: u.id, username: u.username, avatar: u.avatar ?? null, decoration: u.decoration ?? null, amount: t.amount, mode: m.mode, team_size: m.team_size, created_at: t.created_at }
    })
    if (real.length) return real
    // demo with no finished matches yet: sample wins from the bots so the bar isn't empty
    const modes = gameById('fortnite').modes, bots = this.db.users.slice(0, 12)
    return bots.map((u, i) => {
      const size = [1, 1, 2, 1, 3, 1, 2, 4][i % 8], fee = [100, 200, 500, 100, 300, 1000, 200, 500][i % 8]
      return { user_id: u.id, username: u.username, avatar: u.avatar ?? null, decoration: u.decoration ?? null, amount: Math.round(fee * 2 * (1 - PLATFORM_FEE)), mode: modes[i % modes.length], team_size: size,
        created_at: new Date(Date.now() - (i * 7 + 1) * 60_000).toISOString() }
    })
  }
  async vipList() {
    if (this.vipMonthly()) this.save() // save only when perks were given: saving reloads every live list
    return structuredClone(Object.fromEntries(Object.entries(this.db.vip_subs ?? {}).filter(([, s]) => Date.parse(s.expires_at) > Date.now())))
  }
  async buyVip(tier: VipTier) {
    const me = this.requireUser()
    const price = tier === 'vip' ? 300 : tier === 'vip_plus' ? 800 : fail('Unknown VIP plan.')
    const cur = this.vipTier(me.id)
    if (cur === 'vip_plus' && tier === 'vip') fail('You already have VIP+, which includes everything in VIP.')
    const s = this.db.vip_subs?.[me.id]
    if (s && Date.parse(s.expires_at) > Date.now() + 150 * 86400_000) fail('You can buy at most 180 days ahead.')
    if (me.balance < price) fail("You don't have enough tokens for this plan.")
    const name = tier === 'vip_plus' ? 'VIP+' : 'VIP'
    this.tx(me.id, -price, 'shop', null, `VIP: ${name}${cur === 'vip' && tier === 'vip_plus' ? ' upgrade' : cur === tier ? ' extended' : ''} (30 days)`)
    const out = this.vipAdd(me.id, tier, 30)
    this.notify(me.id, `👑 ${name} is active until ${new Date(out.expires_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}.${cur ? '' : ' Your first monthly perks were added.'}`, '/shop?vip=1')
    this.save()
    return structuredClone(out)
  }
  async giftVip(tier: VipTier, toUserId: string) {
    const me = this.requireUser()
    const price = tier === 'vip' ? 300 : tier === 'vip_plus' ? 800 : fail('Unknown VIP plan.')
    if (toUserId === me.id) fail('To get VIP for yourself, use the buy button.')
    const to = this.db.users.find((u) => u.id === toUserId) ?? fail('Player not found.')
    const s = this.db.vip_subs?.[to.id]
    if (s && Date.parse(s.expires_at) > Date.now() + 150 * 86400_000) fail(`${to.username} already has VIP for months ahead.`)
    if (me.balance < price) fail("You don't have enough tokens for this plan.")
    const name = tier === 'vip_plus' ? 'VIP+' : 'VIP'
    this.tx(me.id, -price, 'shop', null, `VIP: Gift ${name} to ${to.username} (30 days)`)
    const out = this.vipAdd(to.id, tier, 30)
    this.notify(to.id, `👑 ${me.username} gifted you ${name}! Active until ${new Date(out.expires_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}.`, '/shop?vip=1')
    this.save()
  }
  async linkEpic(): Promise<string> { return fail('Epic Games linking works only on the live site (not in demo mode).') }
  async syncEpic() { return { relink: false } }
  async changePassword(password: string) {
    const u = this.requireUser()
    if (password.length < 8) fail('Password must be at least 8 characters.')
    u.pass_hash = await hash(password)
    this.save()
  }
  async unlinkEpic() {
    const u = this.requireUser()
    if (!u.epic_name && !u.epic_account_id) fail('No Epic Games account is linked.')
    if (this.busy(u.id)) fail('Finish or cancel your active match before unlinking Epic Games.')
    this.tx(u.id, -EPIC_UNLINK_PRICE, 'shop', null, `Unlink Epic Games (${u.epic_name || 'account'})`)
    u.epic_name = ''; u.epic_account_id = null; u.epic_synced_at = null
    this.save()
  }
  async resendEmailCode() { /* demo */ }
  async completeProfile(username: string, epic_name: string, region: string) {
    const u = this.requireUser()
    if (!epic_name.trim()) fail('Epic username is required.')
    if (username && username !== u.username) {
      if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) fail('Username: 3-16 letters, numbers or _.')
      if (this.db.users.some((x) => x.id !== u.id && x.username.toLowerCase() === username.toLowerCase())) fail('Username already taken.')
      u.username = username
    }
    u.epic_name = epic_name.trim(); u.region = region
    this.save()
  }
  async updateProfile(p: { epic_name: string; region: string }) {
    const u = this.requireUser()
    if (!p.epic_name.trim()) fail('Epic username is required.')
    u.epic_name = p.epic_name.trim(); u.region = p.region
    this.save()
  }

  // ---------- profiles ----------
  async getProfile(username: string) {
    const u = this.db.users.find((x) => x.username.toLowerCase() === username.toLowerCase())
    return u ? this.publicProfile(u) : null
  }
  async searchUsers(q: string) {
    const s = q.trim().toLowerCase()
    if (!s) return []
    return this.db.users.filter((u) => u.username.toLowerCase().includes(s)).slice(0, 8).map((u) => this.publicProfile(u))
  }
  /** mirrors public.player_stats (supabase/leaderboard.sql) */
  async playerStats(userId: string, period: 'all' | 'week' | 'month') {
    const u = this.user(userId)
    const now = new Date()
    const since = period === 'all' ? 0 : period === 'month' ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
      : Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7))
    const inP = (iso: string | null) => !!iso && new Date(iso).getTime() >= since
    // bought resets: stats / earnings count from the reset on
    const inS = (iso: string | null) => inP(iso) && (!u.stats_reset_at || iso! >= u.stats_reset_at)
    const inM = (iso: string | null) => inP(iso) && (!u.earnings_reset_at || iso! >= u.earnings_reset_at)
    const done = this.db.matches.filter((m) => m.status === 'completed' && inP(m.completed_at)).sort((a, b) => (a.completed_at ?? '').localeCompare(b.completed_at ?? ''))
    let wins = 0, losses = 0, run = 0, best = 0
    for (const m of done) {
      const p = this.db.match_players.find((x) => x.match_id === m.id && x.user_id === userId)
      if (!p || !inS(m.completed_at)) continue
      if (p.side === m.winner_side) { wins++; run++; best = Math.max(best, run) } else { losses++; if (!p.shielded) run = 0 }
    }
    const tx = this.db.transactions.filter((t) => t.user_id === userId && inM(t.created_at))
    // finished matches only: an open / live match is a "ghost" until it ends, a cancelled one doesn't count
    const fin = tx.filter((t) => this.finished(t.match_id))
    const earned = fin.filter((t) => t.type === 'payout').reduce((a, t) => a + t.amount, 0)
    const wagered = -fin.filter((t) => t.type === 'entry').reduce((a, t) => a + t.amount, 0)
    const profit = fin.filter((t) => t.type === 'entry' || t.type === 'payout' || (t.type === 'refund' && t.match_id)).reduce((a, t) => a + t.amount, 0)
    const meId = this.sessionId()
    let h2h: { wins: number; losses: number; profit: number } | { self: true } | null = null
    if (meId === userId) h2h = { self: true }
    else if (meId) {
      let w = 0, l = 0; const ms = new Set<string>()
      for (const m of done) {
        const a = this.db.match_players.find((x) => x.match_id === m.id && x.user_id === meId)
        const b = this.db.match_players.find((x) => x.match_id === m.id && x.user_id === userId)
        if (a && b && a.side !== b.side) { ms.add(m.id); if (a.side === m.winner_side) w++; else l++ }
      }
      const hp = this.db.transactions.filter((t) => t.user_id === meId && t.match_id && ms.has(t.match_id) && ['entry', 'payout', 'refund'].includes(t.type)).reduce((a, t) => a + t.amount, 0)
      h2h = { wins: w, losses: l, profit: hp }
    }
    return { id: u.id, username: u.username, role: u.role, avatar: u.avatar ?? null, decoration: u.decoration ?? null, epic_name: u.epic_name || null,
      title: u.title ?? null, title_text: u.title_text ?? null, title_color: u.title_color ?? null, title_glow: u.title_glow ?? null,
      // demo: bots pretend to have Discord so the player card can be previewed
      discord: !!u.bot, discord_id: null, discord_name: u.bot ? u.username : null, discord_username: u.bot ? u.username.toLowerCase() : null, xp: u.xp, joined: u.created_at, wins, losses, best_streak: best, current_streak: run, earned, wagered, profit, h2h }
  }
  /** mirrors public.leaderboard_v2 (supabase/leaderboard.sql) */
  async leaderboardV2(board: 'earned' | 'profit' | 'wins' | 'teams', period: 'all' | 'week' | 'month') {
    const now = new Date()
    const since = period === 'all' ? 0 : period === 'month'
      ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
      : Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7))
    const inP = (iso: string | null) => !!iso && new Date(iso).getTime() >= since
    const sums = new Map<string, number>()
    const add = (k: string, v: number) => sums.set(k, (sums.get(k) ?? 0) + v)
    if (board === 'earned' || board === 'profit') {
      for (const t of this.db.transactions) {
        const r = this.db.users.find((x) => x.id === t.user_id)?.earnings_reset_at
        if (!inP(t.created_at) || !this.finished(t.match_id) || (r && t.created_at < r)) continue
        if (board === 'earned' ? t.type === 'payout' : t.type === 'entry' || t.type === 'payout' || (t.type === 'refund' && t.match_id)) add(t.user_id, t.amount)
      }
    } else if (board === 'wins') {
      for (const m of this.db.matches) if (m.status === 'completed' && inP(m.completed_at))
        for (const p of this.db.match_players) {
          const r = this.db.users.find((x) => x.id === p.user_id)?.stats_reset_at
          if (p.match_id === m.id && p.side === m.winner_side && !(r && (m.completed_at ?? '') < r)) add(p.user_id, 1)
        }
    } else {
      for (const m of this.db.matches) {
        const tid = m.winner_side === 1 ? m.team1_id : m.team2_id
        if (m.status === 'completed' && m.team_size > 1 && tid && inP(m.completed_at)) add(tid, m.entry_fee * m.team_size * 2 - Math.round(m.entry_fee * m.team_size * 2 * PLATFORM_FEE))
      }
    }
    const rows = [...sums.entries()].filter(([, v]) => (board === 'profit' ? true : v > 0)).map(([id, value]) => {
      if (board === 'teams') { const t = this.db.teams.find((x) => x.id === id); return t ? { id, name: t.name, tag: t.tag, avatar: null, decoration: null, value } : null }
      const u = this.db.users.find((x) => x.id === id); return u ? { id, name: u.username, tag: null, avatar: u.avatar ?? null, decoration: u.decoration ?? null, value } : null
    }).filter((r): r is NonNullable<typeof r> => !!r)
    rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    return rows.slice(0, 50).map((r, i) => ({ rank: i + 1, ...r }))
  }
  async leaderboard(sort: 'earnings' | 'wins' | 'xp') {
    return [...this.db.users].sort((a, b) => b[sort] - a[sort]).slice(0, 50).map((u) => this.publicProfile(u))
  }

  // ---------- matches ----------
  async listMatches(f: MatchFilter) {
    let rows = this.db.matches
    if (f.game) rows = rows.filter((m) => m.game === f.game)
    if (f.team_size) rows = rows.filter((m) => m.team_size === f.team_size)
    if (f.region) rows = rows.filter((m) => m.region === f.region)
    if (f.status === 'active') rows = rows.filter((m) => m.status === 'open' || m.status === 'in_progress' || m.status === 'disputed')
    else if (f.status) rows = rows.filter((m) => m.status === f.status)
    if (f.user_id) {
      const ids = new Set(this.db.match_players.filter((p) => p.user_id === f.user_id).map((p) => p.match_id))
      rows = rows.filter((m) => ids.has(m.id))
    }
    return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100).map((m) => this.hydrate(m))
  }
  async getMatch(id: string) {
    const m = this.db.matches.find((x) => x.id === id)
    return m ? this.hydrate(m) : null
  }
  /** Adds one side's players; the payer pays for covered teammates (mirrors public._add_players). */
  private addPlayers(m: MatchRow, ids: string[], side: 1 | 2, me: UserRow, covers: string[] = [], takeWin: string[] = []) {
    for (const pid of ids) {
      const cov = covers.includes(pid)
      const take = cov && takeWin.includes(pid)
      const payer = cov ? me.id : pid
      this.db.match_players.push({ match_id: m.id, user_id: pid, side, paid_by: payer, take_win: take })
      const name = this.user(pid).username
      this.tx(payer, -m.entry_fee, 'entry', m.id, `Entry ${m.team_size}v${m.team_size} ${m.mode}${cov ? ` (covering ${name})` : ''}`)
      if (cov) this.notify(pid, `${me.username} covered your entry${take ? ' and takes your share of the win.' : '. If you win you keep your profit.'}`, `/match/${m.id}`)
      else if (pid !== me.id && side === 1) this.notify(pid, `${me.username} entered you in a ${m.team_size}v${m.team_size} ${m.mode} match.`, `/match/${m.id}`)
    }
  }
  async createMatch(i: CreateMatchInput) {
    await delay()
    const me = this.requireUser()
    const game = gameById(i.game)
    if (!game.available) fail('This game is not available yet.')
    if (!game.modes.includes(i.mode) || !mapCode(i.mode, i.team_size)) fail('This mode is not available for this team size.')
    if (!game.teamSizes.includes(i.team_size)) fail('Invalid team size.')
    if (!game.firstTo.includes(i.first_to)) fail('First to must be ' + game.firstTo.join(', ') + '.')
    if (!Number.isInteger(i.entry_fee) || i.entry_fee < MIN_ENTRY || i.entry_fee > MAX_ENTRY) fail('Entry fee must be between 0.50 and 500.00.')
    const name = this.checkRoster(me, i.team_size, i.team_id, i.roster, i.entry_fee, i.covers ?? [])
    if (i.anti_snipe) {
      const pk = this.perks(me.id)
      if (pk.antisnipes < 1) fail("You don't have any Anti Snipes. Get them in the Shop → Upgrades.")
      pk.antisnipes -= 1
    }
    const ids = i.team_size > 1 ? [...new Set(i.roster)] : [me.id]
    const id = uid()
    this.db.matches.push({
      id, game: i.game, mode: i.mode, team_size: i.team_size, region: i.region, platform: i.platform, first_to: i.first_to,
      entry_fee: i.entry_fee, map_code: mapCode(i.mode, i.team_size), notes: i.notes.trim().slice(0, 300), status: 'open',
      creator_id: me.id, team1_id: i.team_size > 1 ? i.team_id : null, team2_id: null, team1_name: name, team2_name: '',
      report1: null, report2: null, cancel1: false, cancel2: false, winner_side: null, created_at: now(), accepted_at: null, completed_at: null,
      anti_snipe: !!i.anti_snipe,
    })
    this.addPlayers(this.matchRow(id), ids, 1, me, i.covers ?? [], i.take_win ?? [])
    this.sysMsg(id, `Match created by ${name}. Waiting for an opponent…${i.anti_snipe ? ' (Anti Snipe on)' : ''}`)
    this.save()
    return id
  }
  async joinMatch(id: string, teamId: string | null, roster: string[], covers: string[] = [], takeWin: string[] = []) {
    await delay()
    const me = this.requireUser()
    const m = this.matchRow(id)
    if (m.status !== 'open') fail('This match is no longer open.')
    if (this.db.match_players.some((p) => p.match_id === id && p.user_id === me.id)) fail('You are already in this match.')
    this.joinAs(m, me, teamId, roster, covers, takeWin)
    this.save()
  }
  private joinAs(m: MatchRow, me: UserRow, teamId: string | null, roster: string[], covers: string[] = [], takeWin: string[] = []) {
    const name = this.checkRoster(me, m.team_size, teamId, roster, m.entry_fee, covers)
    const ids = m.team_size > 1 ? [...new Set(roster)] : [me.id]
    if (m.team_size > 1 && teamId === m.team1_id) fail("You can't play against your own team.")
    const side1 = new Set(this.db.match_players.filter((p) => p.match_id === m.id).map((p) => p.user_id))
    if (ids.some((x) => side1.has(x))) fail('A player is already on the other side.')
    this.addPlayers(m, ids, 2, me, covers, takeWin)
    m.status = 'in_progress'; m.team2_id = m.team_size > 1 ? teamId : null; m.team2_name = name; m.accepted_at = now()
    this.sysMsg(m.id, `${name} accepted the match. ${m.team1_name} hosts the lobby: open map ${m.map_code} and share the private match here. First to ${m.first_to} (+2: win by 2). Good luck!`)
    for (const p of this.db.match_players.filter((x) => x.match_id === m.id)) {
      this.notify(p.user_id, `Match found: ${m.team1_name} vs ${name} (${m.mode}). Go to the match room.`, `/match/${m.id}`)
    }
  }
  async cancelMatch(id: string) {
    const me = this.requireUser()
    const m = this.matchRow(id)
    if (m.creator_id !== me.id && !isStaff(me.role)) fail('Only the creator can cancel.')
    if (m.status !== 'open') fail('Only open matches can be cancelled. Use "Request cancel" instead.')
    this.refundAll(m, 'Match cancelled by creator.')
    this.save()
  }
  private refundAll(m: MatchRow, reason: string) {
    for (const p of this.db.match_players.filter((x) => x.match_id === m.id)) {
      if (m.entry_fee > 0) this.tx(p.paid_by ?? p.user_id, m.entry_fee, 'refund', m.id, 'Refund: ' + reason)
      this.notify(p.user_id, `Match ${m.team1_name}${m.team2_name ? ' vs ' + m.team2_name : ''} cancelled. Entry refunded.`, `/match/${m.id}`)
    }
    m.status = 'cancelled'; m.completed_at = now()
    this.sysMsg(m.id, reason + ' All entries refunded.')
  }
  private sideOf(m: MatchRow, userId: string): 1 | 2 {
    const p = this.db.match_players.find((x) => x.match_id === m.id && x.user_id === userId)
    return p ? p.side : fail('You are not in this match.')
  }
  async requestCancel(id: string) {
    const me = this.requireUser()
    const m = this.matchRow(id)
    if (m.status !== 'in_progress') fail('Match is not in progress.')
    const side = this.sideOf(m, me.id)
    this.applyCancel(m, side, me.username)
    this.save()
  }
  private applyCancel(m: MatchRow, side: 1 | 2, who: string) {
    if (side === 1) m.cancel1 = true; else m.cancel2 = true
    this.sysMsg(m.id, `${who} requested to cancel the match.`)
    if (m.cancel1 && m.cancel2) this.refundAll(m, 'Both teams agreed to cancel.')
  }
  async reportResult(id: string, report: Report) {
    const me = this.requireUser()
    const m = this.matchRow(id)
    if (m.status !== 'in_progress') fail('Match is not in progress.')
    // anti win trading: no loss in the first 3 minutes
    const wait = Math.ceil((Date.parse(m.accepted_at ?? m.created_at) + LOSS_REPORT_DELAY_MS - Date.now()) / 1000)
    if (report === 'loss' && wait > 0) fail(`You can report a loss 3 minutes after the match starts (in ${wait} s).`)
    this.applyReport(m, this.sideOf(m, me.id), report, me.username)
    this.save()
  }
  private applyReport(m: MatchRow, side: 1 | 2, report: Report, who: string) {
    if ((side === 1 ? m.report1 : m.report2) !== null) fail('Your team already reported.')
    if (side === 1) m.report1 = report; else m.report2 = report
    const name = side === 1 ? m.team1_name : m.team2_name
    this.sysMsg(m.id, `${who} reported: ${name} ${report === 'win' ? 'WON' : 'LOST'}.`)
    const other = side === 1 ? m.report2 : m.report1
    if (report === 'loss') return this.settle(m, side === 1 ? 2 : 1)
    if (other === 'loss') return this.settle(m, side)
    if (other === 'win') {
      m.status = 'disputed'; m.disputed_at = now()
      this.sysMsg(m.id, 'Both teams claimed the win. Match is now DISPUTED: upload proof (clips/screenshots) and wait for staff.')
      for (const p of this.db.match_players.filter((x) => x.match_id === m.id)) this.notify(p.user_id, 'Your match is disputed. Staff will review it.', `/match/${m.id}`)
    }
  }
  private settle(m: MatchRow, winner: 1 | 2) {
    const players = this.db.match_players.filter((x) => x.match_id === m.id)
    const pot = m.entry_fee * m.team_size * 2
    const fee = Math.round(pot * PLATFORM_FEE)
    const prize = Math.floor((pot - fee) / m.team_size)
    const label = `Won ${m.team_size}v${m.team_size} ${m.mode}`
    for (const p of players) {
      const u = this.user(p.user_id)
      const payer = this.user(p.paid_by ?? p.user_id)
      if (p.side === winner) {
        u.wins += 1; u.xp += XP_WIN + XP_PLAY
        if (payer.id === u.id) {
          this.tx(u.id, prize, 'payout', m.id, label); u.earnings += prize - m.entry_fee
          this.notify(u.id, `Victory! +${(prize / 100).toFixed(2)} credited.`, `/match/${m.id}`)
        } else if (p.take_win) {
          this.tx(payer.id, prize, 'payout', m.id, `${label} (covered ${u.username}, took win)`); payer.earnings += prize - m.entry_fee
          this.notify(u.id, 'Victory! Your teammate covered you and took the winnings.', `/match/${m.id}`)
        } else {
          this.tx(payer.id, m.entry_fee, 'refund', m.id, `Cover returned for ${u.username}`)
          this.tx(u.id, prize - m.entry_fee, 'payout', m.id, `${label} (entry was covered)`); u.earnings += prize - m.entry_fee
          this.notify(u.id, `Victory! +${((prize - m.entry_fee) / 100).toFixed(2)} credited (your entry was covered).`, `/match/${m.id}`)
        }
      } else {
        u.losses += 1; u.xp += XP_PLAY; payer.earnings -= m.entry_fee
        // Streak Shield: a loss on a win streak keeps the streak (this match isn't completed yet)
        const streak = this.winStreak(u.id)
        const pk = this.db.user_perks?.[u.id]
        if (streak > 0 && pk && pk.shields > 0) {
          pk.shields -= 1; p.shielded = true
          this.notify(u.id, `Match lost, but your Streak Shield saved your ${streak}-win streak (${pk.shields} shield${pk.shields === 1 ? '' : 's'} left).`, `/match/${m.id}`)
        } else this.notify(u.id, 'Match lost. Shake it off and queue again.', `/match/${m.id}`)
      }
    }
    for (const [tid, side] of [[m.team1_id, 1], [m.team2_id, 2]] as const) {
      const t = tid ? this.db.teams.find((x) => x.id === tid) : undefined
      if (t) { if (side === winner) t.wins += 1; else t.losses += 1 }
    }
    m.status = 'completed'; m.winner_side = winner; m.completed_at = now()
    this.sysMsg(m.id, `Match completed. Winner: ${winner === 1 ? m.team1_name : m.team2_name}. Each winner share: ${(prize / 100).toFixed(2)}.`)
  }
  async listMessages(matchId: string) {
    return this.db.messages.filter((x) => x.match_id === matchId).slice(-200)
  }
  async sendSticker(matchId: string, stickerId: string) {
    const me = this.requireUser()
    if (!stickerById(stickerId)) fail('Sticker not found.')
    if (!this.owned(me.id).includes(stickerId)) fail("You don't own this sticker. Get it in the Shop → Stickers.")
    const m = this.matchRow(matchId)
    const player = this.db.match_players.some((p) => p.match_id === m.id && p.user_id === me.id)
    if (!player && !isStaff(me.role)) fail('You are not in this match.')
    const recent = this.db.messages.some((x) => x.match_id === matchId && x.user_id === me.id && x.sticker && Date.now() - Date.parse(x.created_at) < 2000)
    if (recent) fail('Slow down: one sticker every 2 seconds.')
    const tag = me.role === 'owner' ? 'owner' : me.role === 'admin' && !player ? 'mod' : null
    this.db.messages.push({ id: uid(), match_id: matchId, user_id: me.id, username: me.username, body: '', created_at: now(), tag, sticker: stickerId })
    this.save()
  }
  async sendMessage(matchId: string, body: string) {
    const me = this.requireUser()
    const m = this.matchRow(matchId)
    const player = this.db.match_players.some((p) => p.match_id === m.id && p.user_id === me.id)
    if (!player && !isStaff(me.role)) fail('You are not in this match.')
    const text = body.trim().slice(0, 500)
    if (!text) return
    // OWNER tag always for owners; MOD tag for admins writing in a match they don't play in
    const tag = me.role === 'owner' ? 'owner' : me.role === 'admin' && !player ? 'mod' : null
    this.db.messages.push({ id: uid(), match_id: matchId, user_id: me.id, username: me.username, body: censor(text), created_at: now(), tag })
    this.save()
  }

  // ---------- teams ----------
  async myTeams() {
    const me = this.requireUser()
    const ids = new Set(this.db.members.filter((x) => x.user_id === me.id).map((x) => x.team_id))
    return this.db.teams.filter((t) => ids.has(t.id)).map((t) => this.hydrateTeam(t))
  }
  async getTeam(id: string) {
    const t = this.db.teams.find((x) => x.id === id)
    return t ? this.hydrateTeam(t) : null
  }
  async createTeam(name: string, tag: string, maxSize: number) {
    const me = this.requireUser()
    const n = name.trim(); const tg = tag.trim().toUpperCase()
    if (n.length < 3 || n.length > 24) fail('Team name: 3-24 characters.')
    if (!/^[A-Z0-9]{2,5}$/.test(tg)) fail('Tag: 2-5 letters/numbers.')
    if (![2, 3, 4].includes(maxSize)) fail('Team size must be 2, 3 or 4.')
    if (this.db.teams.some((t) => t.name.toLowerCase() === n.toLowerCase())) fail('Team name taken.')
    if (this.db.members.filter((x) => x.user_id === me.id).length >= 10) fail('You can be in max 10 teams.')
    const t: TeamRow = { id: uid(), name: n, tag: tg, game: 'fortnite', max_size: maxSize, captain_id: me.id, created_at: now(), wins: 0, losses: 0 }
    this.db.teams.push(t)
    this.db.members.push({ team_id: t.id, user_id: me.id, role: 'captain' })
    this.save()
    return t.id
  }
  async invite(teamId: string, username: string) {
    const me = this.requireUser()
    const t = this.teamOf(teamId)
    if (t.captain_id !== me.id) fail('Only the captain can invite.')
    const target = this.db.users.find((u) => u.username.toLowerCase() === username.trim().toLowerCase()) ?? fail('User not found.')
    const members = this.db.members.filter((x) => x.team_id === t.id)
    if (members.some((x) => x.user_id === target.id)) fail('Already in the team.')
    if (members.length >= t.max_size) fail('Team is full.')
    if (this.db.invites.some((x) => x.team_id === t.id && x.to_user === target.id && x.status === 'pending')) fail('Invite already sent.')
    const inv: InviteRow = { id: uid(), team_id: t.id, from_user: me.id, to_user: target.id, status: 'pending', created_at: now() }
    this.db.invites.push(inv)
    this.notify(target.id, `${me.username} invited you to join ${t.name}.`, '/dashboard?tab=teams')
    if (target.bot) {
      // demo: bots accept instantly
      inv.status = 'accepted'
      this.db.members.push({ team_id: t.id, user_id: target.id, role: 'member' })
      this.notify(me.id, `${target.username} (demo bot) joined ${t.name}.`, `/team/${t.id}`)
    }
    this.save()
  }
  async myInvites(): Promise<TeamInvite[]> {
    const me = this.requireUser()
    return this.db.invites.filter((x) => x.to_user === me.id && x.status === 'pending').map((x) => ({
      id: x.id, team_id: x.team_id, team_name: this.teamOf(x.team_id).name, from_username: this.user(x.from_user).username,
      to_user: x.to_user, status: x.status, created_at: x.created_at,
    }))
  }
  async respondInvite(id: string, accept: boolean) {
    const me = this.requireUser()
    const inv = this.db.invites.find((x) => x.id === id && x.to_user === me.id) ?? fail('Invite not found.')
    if (inv.status !== 'pending') fail('Invite already answered.')
    const t = this.teamOf(inv.team_id)
    if (accept) {
      if (this.db.members.filter((x) => x.team_id === t.id).length >= t.max_size) fail('Team is full.')
      this.db.members.push({ team_id: t.id, user_id: me.id, role: 'member' })
      this.notify(t.captain_id, `${me.username} joined ${t.name}.`, `/team/${t.id}`)
    }
    inv.status = accept ? 'accepted' : 'declined'
    this.save()
  }
  private teamBusy(teamId: string) {
    return this.db.matches.some((m) => (m.team1_id === teamId || m.team2_id === teamId) && (m.status === 'open' || m.status === 'in_progress'))
  }
  async leaveTeam(teamId: string) {
    const me = this.requireUser()
    const t = this.teamOf(teamId)
    if (t.captain_id === me.id) fail('Captains must disband the team (or transfer captain).')
    if (this.teamBusy(teamId)) fail('Team has an active match.')
    this.db.members = this.db.members.filter((x) => !(x.team_id === teamId && x.user_id === me.id))
    this.save()
  }
  async kickMember(teamId: string, userId: string) {
    const me = this.requireUser()
    const t = this.teamOf(teamId)
    if (t.captain_id !== me.id) fail('Only the captain can kick.')
    if (userId === me.id) fail("You can't kick yourself.")
    if (this.teamBusy(teamId)) fail('Team has an active match.')
    this.db.members = this.db.members.filter((x) => !(x.team_id === teamId && x.user_id === userId))
    this.notify(userId, `You were removed from ${t.name}.`, '/dashboard?tab=teams')
    this.save()
  }
  async disbandTeam(teamId: string) {
    const me = this.requireUser()
    const t = this.teamOf(teamId)
    if (t.captain_id !== me.id) fail('Only the captain can disband.')
    if (this.teamBusy(teamId)) fail('Team has an active match.')
    this.db.members = this.db.members.filter((x) => x.team_id !== teamId)
    this.db.invites = this.db.invites.filter((x) => x.team_id !== teamId)
    this.db.teams = this.db.teams.filter((x) => x.id !== teamId)
    this.save()
  }

  // ---------- wallet ----------
  async transactions() {
    const me = this.requireUser()
    return this.db.transactions.filter((x) => x.user_id === me.id).sort((a, b) => b.created_at.localeCompare(a.created_at))
  }
  // ---------- token purchases (demo: same rules as the server, the payment is simulated) ----------
  private static DEMO_RATE = 0.93 // EUR per USDC
  async cryptoQuote(): Promise<CryptoQuote> {
    const r = LocalBackend.DEMO_RATE
    return { rate_eur: r, updated: now(), min_usdc: 1, packs: [5, 10, 20, 50, 100].map((t) => ({ tokens: t, eur: t, usdc: Math.ceil((t / r) * 100 - 1e-9) / 100 })) }
  }
  async cryptoCreate(tokens: number) {
    const me = this.requireUser()
    if (![5, 10, 20, 50, 100].includes(tokens)) fail('Choose a token pack.')
    const list = (this.db.crypto_orders ??= [])
    const open = list.find((o) => o.user_id === me.id && o.tokens === tokens && ['awaiting', 'confirming', 'underpaid'].includes(o.status))
    if (open) return structuredClone(open)
    const q = await this.cryptoQuote()
    const b58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
    const o = {
      id: uid(), user_id: me.id, tokens, price_eur: tokens, address_in: 'Demo' + Array.from({ length: 40 }, () => b58[Math.floor(Math.random() * 58)]).join(''), qr: null,
      quote_usdc: q.packs.find((p) => p.tokens === tokens)!.usdc, rate_eur: q.rate_eur, quoted_at: now(), status: 'awaiting' as const,
      received_usdc: 0, credited: 0, created_at: now(), paid_at: null, payments: [] as CryptoPayment[],
    }
    list.unshift(o)
    this.save()
    return structuredClone(o)
  }
  async cryptoStatus(orderId: string) {
    const me = this.requireUser()
    const o = (this.db.crypto_orders ?? []).find((x) => x.id === orderId && x.user_id === me.id) ?? fail('Payment not found.')
    if (o.status === 'awaiting') o.quoted_at = now()
    return structuredClone(o)
  }
  async cryptoOrders() {
    const id = this.sessionId()
    return structuredClone((this.db.crypto_orders ?? []).filter((o) => o.user_id === id).slice(0, 20))
  }
  async cryptoSimulate(orderId: string, usdc: number) {
    const me = this.requireUser()
    const o = (this.db.crypto_orders ?? []).find((x) => x.id === orderId && x.user_id === me.id) ?? fail('Payment not found.')
    if (!(usdc >= 1)) fail('Payments under 1 USDC are ignored by the network provider.')
    // same rules as crypto_credit(): payments add up, the pack is credited once when the total reaches the amount
    const total = Math.round((o.received_usdc + usdc) * 1e6) / 1e6
    const need = o.quote_usdc - Math.max(o.quote_usdc * 0.01, 0.02)
    const rule = o.status === 'paid' || o.credited > 0 ? 'extra' : total >= need ? 'paid' : 'part'
    const cents = rule === 'paid' ? o.tokens * 100 : 0
    o.payments.push({ txid_in: uid(), value_usdc: usdc, status: 'credited', rule, credited: cents, created_at: now(), credited_at: now() })
    o.received_usdc = total; o.credited += cents
    if (rule === 'paid') { o.status = 'paid'; o.paid_at = now() } else if (rule === 'part') o.status = 'underpaid'
    if (rule === 'paid') {
      this.tx(me.id, cents, 'deposit', null, `USDC payment: ${total} USDC (${o.tokens} token pack)`)
      this.notify(me.id, `Payment received: +${o.tokens} tokens credited.`, '/dashboard?tab=wallet')
    } else if (rule === 'part') {
      this.notify(me.id, `Payment incomplete: ${(Math.ceil((o.quote_usdc - total) * 100) / 100).toFixed(2)} USDC missing. We received ${total} of ${o.quote_usdc} USDC: send the rest to the same address to get your ${o.tokens} tokens.`, `/shop?tab=tokens&pay=${o.tokens}`)
    } else {
      this.notify(me.id, `Extra payment of ${usdc} USDC received for an order that was already paid: nothing more is credited.`, '/shop?tab=tokens')
    }
    this.save()
  }

  // ---------- PayPal (demo: same rules as paypal.sql, the PayPal notice is simulated) ----------
  private ppOrder(o: Omit<PaypalOrder, 'missing'>): PaypalOrder {
    const payments = (this.db.paypal_payments ?? []).filter((p) => p.order_id === o.id)
      .map((p) => ({ txn_id: p.txn_id, amount: p.amount, currency: p.currency, ff: p.ff, state: p.state, rule: p.rule, paid_at: p.paid_at }))
    return structuredClone({ ...o, missing: Math.max(0, o.price_eur - o.received_eur), payments })
  }
  private ppApply(o: Omit<PaypalOrder, 'missing'> & { user_id: string }, p: PPRow): string {
    const eur = (v: number) => `€${v.toFixed(2)}`
    const reason = p.currency !== 'EUR' ? `Paid in ${p.currency}, not EUR` : !p.ff ? 'Sent as Goods & Services, not Friends & Family' : null
    p.order_id = o.id
    if (reason) {
      p.state = 'held'
      if (o.status !== 'paid') { o.status = 'review'; o.review_reason = reason; this.notify(o.user_id, `PayPal payment on hold: ${reason}. Staff will check it.`, '/shop?tab=tokens') }
      return 'held'
    }
    const total = Math.round((o.received_eur + p.amount) * 100) / 100
    const rule = o.status === 'paid' || o.credited > 0 ? 'extra' : total >= o.price_eur ? 'paid' : 'part'
    p.state = 'counted'; p.rule = rule
    o.received_eur = total
    if (rule === 'paid') {
      o.credited += o.tokens * 100; o.status = 'paid'; o.paid_at = now()
      this.tx(o.user_id, o.tokens * 100, 'deposit', null, `PayPal payment: ${eur(total)} (${o.tokens} token pack)`)
      this.notify(o.user_id, `PayPal payment received: +${o.tokens} tokens credited.`, '/dashboard?tab=wallet')
    } else if (rule === 'part') {
      this.notify(o.user_id, `PayPal payment incomplete: ${eur(o.price_eur - total)} missing. We received ${eur(total)} of ${eur(o.price_eur)}: send the rest from the same PayPal to get your ${o.tokens} tokens.`, `/shop?tab=tokens&paypal=${o.tokens}`)
    } else {
      this.notify(o.user_id, `Extra PayPal payment of ${eur(p.amount)} received for an order that was already paid: nothing more is credited.`, '/shop?tab=tokens')
    }
    return rule
  }
  async paypalClaim(tokens: number, email: string): Promise<PaypalClaim> {
    const me = this.requireUser()
    const mail = email.trim().toLowerCase()
    if (![5, 10, 20, 50, 100].includes(tokens)) fail('Choose a token pack.')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) fail('Enter the email of your PayPal account.')
    const emails = (this.db.paypal_emails ??= {})
    if (emails[mail] && emails[mail] !== me.id) fail('This PayPal email is linked to another ClutchVS account. If it is yours, contact support.')
    const orders = (this.db.paypal_orders ??= [])
    let o = orders.find((x) => x.user_id === me.id && ['underpaid', 'review'].includes(x.status))
    if (o && (o.tokens !== tokens || o.payer_email !== mail)) {
      if (o.status === 'review') fail('Your previous PayPal payment is being checked by staff. Wait for it before starting a new one.')
      fail(`You have an incomplete PayPal payment for the ${o.tokens} token pack (€${(o.price_eur - o.received_eur).toFixed(2)} missing, from ${o.payer_email}). Send the rest first.`)
    }
    const since = Date.now() - 72 * 3600e3
    const open = (this.db.paypal_payments ?? []).filter((p) => p.email === mail && p.state === 'unclaimed' && Date.parse(p.paid_at) > since)
      .sort((a, b) => a.paid_at.localeCompare(b.paid_at))
    if (!open.length && !o) return { status: 'waiting' }
    if (!o) {
      o = { id: uid(), user_id: me.id, tokens, price_eur: tokens, payer_email: mail, status: 'underpaid', received_eur: 0, credited: 0, review_reason: null, created_at: now(), paid_at: null, payments: [] }
      orders.unshift(o)
    }
    emails[mail] = me.id
    for (const p of open) { const r = this.ppApply(o, p); if (r === 'paid' || r === 'held') break }
    this.save()
    return this.ppOrder(o)
  }
  async paypalOrders() {
    const id = this.sessionId()
    return (this.db.paypal_orders ?? []).filter((o) => o.user_id === id).slice(0, 20).map((o) => this.ppOrder(o))
  }
  async paypalSimulate(email: string, eur: number, opts: { gs?: boolean; note?: string } = {}) {
    this.requireUser()
    const mail = email.trim().toLowerCase()
    if (!(eur > 0)) fail('Enter an amount.')
    const p: PPRow = { txn_id: 'DEMO' + uid().slice(0, 13).toUpperCase().replace(/-/g, ''), amount: Math.round(eur * 100) / 100, currency: 'EUR', ff: !opts.gs,
      memo: opts.note ?? null, email: mail, paid_at: now(), state: 'unclaimed', rule: null, order_id: null }
    ;(this.db.paypal_payments ??= []).push(p)
    // like paypal_record(): an email linked to an account with an incomplete order is counted right away
    const owner = this.db.paypal_emails?.[mail]
    const o = owner ? (this.db.paypal_orders ?? []).find((x) => x.user_id === owner && x.payer_email === mail && x.status === 'underpaid') : undefined
    if (o) this.ppApply(o, p)
    this.save()
  }

  async demoDeposit(amount: number) {
    const me = this.requireUser()
    if (!Number.isInteger(amount) || amount <= 0 || amount > 100000) fail('Invalid amount.')
    this.tx(me.id, amount, 'deposit', null, 'Demo deposit (fake money)')
    this.save()
  }
  async requestWithdraw(amount: number, address: string) {
    const me = this.requireUser()
    const addr = address.trim()
    if (!Number.isInteger(amount) || amount < MIN_WITHDRAW) fail('Minimum withdrawal is 15.00.')
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) fail('Enter a valid Solana address (USDC on Solana).')
    const list = (this.db.withdrawals ??= [])
    if (list.filter((w) => w.user_id === me.id && w.status === 'pending').length >= 3) fail('You already have 3 withdrawals waiting. Wait for them to be processed.')
    this.tx(me.id, -amount, 'withdraw', null, `Withdrawal request: ${(amount / 100).toFixed(2)} USDC to ${addr.slice(0, 4)}…${addr.slice(-4)} (demo)`)
    list.unshift({ id: uid(), user_id: me.id, amount, address: addr, status: 'pending', txid: null, note: null, created_at: now(), processed_at: null })
    this.db.users.filter((u) => u.role === 'owner').forEach((o) => this.notify(o.id, `New withdrawal request: ${me.username} · ${(amount / 100).toFixed(2)} USDC.`, '/admin?tab=withdrawals'))
    this.save()
  }
  async myWithdrawals() {
    const id = this.sessionId()
    return structuredClone((this.db.withdrawals ?? []).filter((w) => w.user_id === id).slice(0, 20))
  }

  // ---------- shop (mirrors supabase/shop.sql) ----------
  // ---------- match / profile upgrades (mirrors supabase/perks.sql) ----------
  private perks(userId: string): Perks { return ((this.db.user_perks ??= {})[userId] ??= { snipes: 0, antisnipes: 0, shields: 0 }) }
  /** current win streak since the last stats reset; shielded losses don't break it */
  private winStreak(userId: string) {
    const r = this.user(userId).stats_reset_at
    let run = 0
    for (const m of this.db.matches.filter((x) => x.status === 'completed' && !(r && (x.completed_at ?? '') < r)).sort((a, b) => (a.completed_at ?? '').localeCompare(b.completed_at ?? ''))) {
      const p = this.db.match_players.find((x) => x.match_id === m.id && x.user_id === userId)
      if (!p) continue
      if (p.side === m.winner_side) run++; else if (!p.shielded) run = 0
    }
    return run
  }
  async myPerks(): Promise<Perks> { const id = this.sessionId(); return id ? { ...this.perks(id) } : { snipes: 0, antisnipes: 0, shields: 0 } }
  async buyPerk(perk: PerkId, qty: number) {
    const me = this.requireUser()
    const def = PERKS.find((p) => p.id === perk)
    const pack = def?.packs.find((p) => p.qty === qty) ?? fail('This pack is not available.')
    this.tx(me.id, -pack.price, 'shop', null, `Upgrade: ${qty} ${qty === 1 ? def!.one : def!.many}`)
    this.perks(me.id)[perk] += qty
    this.save()
    return { ...this.perks(me.id) }
  }
  async buyReset(kind: ResetKind) {
    const me = this.requireUser()
    const r = RESETS.find((x) => x.id === kind) ?? fail('Unknown reset.')
    this.tx(me.id, -r.price, 'shop', null, `Upgrade: ${r.name}`)
    const at = now()
    if (kind !== 'earnings') { me.stats_reset_at = at; me.wins = 0; me.losses = 0 }
    if (kind !== 'stats') { me.earnings_reset_at = at; me.earnings = 0 }
    this.save()
  }
  async snipeMatch(matchId: string): Promise<SnipeResult> {
    const me = this.requireUser()
    const m = this.matchRow(matchId)
    const pk = this.perks(me.id)
    const snipes = (this.db.match_snipes ??= [])
    const member = this.db.match_players.some((p) => p.match_id === m.id && p.user_id === me.id)
    if (m.status !== 'open' || member || isStaff(me.role) || snipes.some((s) => s.match_id === m.id && s.user_id === me.id)) return { creator_id: m.creator_id, charged: false, ...pk }
    if (m.anti_snipe) fail('This match is protected by Anti Snipe.')
    if (pk.snipes < 1) fail("You don't have any snipes. Get them in the Shop → Upgrades.")
    pk.snipes -= 1
    snipes.push({ match_id: m.id, user_id: me.id })
    this.save()
    return { creator_id: m.creator_id, charged: true, ...pk }
  }
  private owned(userId: string) { return (this.db.user_items ??= []).filter((x) => x.user_id === userId).map((x) => x.item_id) }
  async myItems() { const id = this.sessionId(); return id ? this.owned(id) : [] }
  async buyItem(itemId: string) {
    const me = this.requireUser()
    const it = itemById(itemId) ?? fail('Item not available.')
    if (this.owned(me.id).includes(itemId)) fail('You already own this item.')
    if (it.price > 0) this.tx(me.id, -it.price, 'shop', null, 'Shop: ' + it.name)
    this.db.user_items!.push({ user_id: me.id, item_id: itemId, source: 'shop' })
    this.save()
  }
  async equipItem(kind: 'avatar' | 'decoration' | 'title', itemId: string | null) {
    const me = this.requireUser()
    if (itemId && (!this.owned(me.id).includes(itemId) || itemById(itemId)?.kind !== kind)) fail("You don't own this item.")
    if (kind === 'avatar') me.avatar = itemId
    else if (kind === 'title') { me.title = itemId; me.title_text = null; me.title_color = null; me.title_glow = null }
    else me.decoration = itemId
    this.save()
  }
  async myCustomTitles() {
    const id = this.sessionId()
    return id ? (this.db.custom_titles ??= []).filter((t) => t.user_id === id).map(({ id, text, color, glow }) => ({ id, text, color, glow: !!glow })) : []
  }
  async buyCustomTitle(text: string, color: string, glow: boolean) {
    const me = this.requireUser()
    const problem = titleProblem(text)
    if (problem) fail(problem)
    if (!isHexColor(color)) fail('Pick a colour like #FF3B3B.')
    this.tx(me.id, -customTitlePrice(glow), 'shop', null, `Shop: custom title "${text.trim()}"${glow ? ' (glow)' : ''}`)
    const row = { id: uid(), user_id: me.id, text: text.trim(), color: color.toUpperCase(), glow }
    ;(this.db.custom_titles ??= []).push(row)
    this.save()
    return row.id
  }
  async giftCustomTitle(text: string, color: string, glow: boolean, username: string) {
    const me = this.requireUser()
    const problem = titleProblem(text)
    if (problem) fail(problem)
    if (!isHexColor(color)) fail('Pick a colour like #FF3B3B.')
    const to = this.db.users.find((u) => u.username.toLowerCase() === username.trim().toLowerCase()) ?? fail('Player not found.')
    if (to.id === me.id) fail('You can\'t gift yourself — use "For me".')
    if ((this.db.custom_titles ??= []).filter((t) => t.user_id === to.id).length >= 20) fail(`${to.username} already has 20 custom titles.`)
    this.tx(me.id, -customTitlePrice(glow), 'shop', null, `Gift: custom title "${text.trim()}" to ${to.username}`)
    this.db.custom_titles.push({ id: uid(), user_id: to.id, text: text.trim(), color: color.toUpperCase(), glow })
    this.notify(to.id, `🎁 ${me.username} gifted you the custom title "${text.trim()}"!`, '/dashboard?tab=locker')
    this.save()
  }
  async equipCustomTitle(id: string) {
    const me = this.requireUser()
    const t = (this.db.custom_titles ??= []).find((x) => x.id === id && x.user_id === me.id) ?? fail("You don't own this title.")
    me.title = 'custom'; me.title_text = t.text; me.title_color = t.color; me.title_glow = !!t.glow
    this.save()
  }
  /** Demo: same daily recipe as the server, drawn with a seeded RNG so it is stable for the whole UTC day. */
  async wheelsToday() {
    const day = new Date().toISOString().slice(0, 10)
    const rank: Record<string, number> = { common: 1, rare: 2, epic: 3, mythic: 4, legendary: 5, special: 6, fan: 7 }
    const slots: Record<string, { item: string; weight: number }[]> = {}
    for (const w of WHEELS) {
      let seed = [...(day + w.id)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)
      const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
      slots[w.id] = Object.entries(w.rules).flatMap(([r, n]) => ITEMS.filter((i) => i.kind !== 'title' && i.kind !== 'sticker' && i.price > 0 && i.rarity === r)
        .map((i) => ({ i, k: rnd() })).sort((a, b) => a.k - b.k).slice(0, n).map(({ i }) => ({ item: i.id, weight: WEIGHT[i.rarity] })))
        .sort((a, b) => rank[itemById(a.item)!.rarity] - rank[itemById(b.item)!.rarity] || a.item.localeCompare(b.item))
    }
    return { day, slots }
  }
  async spinWheel(wheelId: string) {
    const me = this.requireUser()
    const w = wheelById(wheelId) ?? fail('Wheel not available.')
    const slots = (await this.wheelsToday()).slots[w.id] ?? []
    const total = slots.reduce((a, s) => a + s.weight, 0)
    let roll = Math.random() * total
    const hit = slots.find((s) => (roll -= s.weight) < 0) ?? slots[slots.length - 1]
    const free = ((this.db.free_spins ??= {})[me.id] ??= {})
    const usedFree = (free[w.id] ?? 0) > 0
    if (usedFree) free[w.id] -= 1
    else this.tx(me.id, -w.price, 'shop', null, 'Spin: ' + w.name)
    const name = itemById(hit.item)!.name
    let result: 'won' | 'lost' | 'refund' = 'won'
    if (this.owned(me.id).includes(hit.item)) {
      if (w.ownedRefund > 0) { this.tx(me.id, w.ownedRefund, 'refund', null, `${w.name}: already owned ${name} (refund)`); result = 'refund' } else result = 'lost'
    } else {
      this.db.user_items!.push({ user_id: me.id, item_id: hit.item, source: 'wheel' })
      this.notify(me.id, `You won ${name} from the ${w.name}!`, '/dashboard?tab=locker')
    }
    this.save()
    return { item: hit.item, result, refund: result === 'refund' ? w.ownedRefund : 0, free: usedFree }
  }

  // ---------- referrals (demo: friends are simulated) ----------
  async referralGenerate() {
    const me = this.requireUser()
    const codes = (this.db.referral_codes ??= {})
    codes[me.id] ??= uid().replace(/-/g, '').slice(0, 10).toUpperCase()
    this.save()
    return codes[me.id]
  }
  async referralAttach() { return false }
  private referralGrant(userId: string) {
    const n = (this.db.referrals ?? []).filter((r) => r.referrer_id === userId && r.qualified_at).length
    const got = ((this.db.referral_rewards ??= {})[userId] ??= [])
    if (n >= 1 && !got.includes(1)) {
      got.push(1); const p = ((this.db.user_perks ??= {})[userId] ??= { snipes: 0, antisnipes: 0, shields: 0 }); p.snipes += 5
      this.notify(userId, 'Referral reward: 1 friend qualified, +5 Snipes!', '/referrals')
    }
    if (n >= 3 && !got.includes(3)) {
      got.push(3); this.tx(userId, 50, 'bonus', null, 'Referral reward: 3 friends')
      this.notify(userId, 'Referral reward: 3 friends qualified, +0.50 tokens!', '/referrals')
    }
    if (n >= 5 && !got.includes(5)) {
      got.push(5); const f = ((this.db.free_spins ??= {})[userId] ??= {}); f.wheel_legend = (f.wheel_legend ?? 0) + 1
      this.notify(userId, 'Referral reward: 5 friends qualified, 1 free Legend Wheel spin!', '/shop')
    }
    if (n >= 10 && !got.includes(10)) {
      got.push(10); this.vipAdd(userId, 'vip', 30)
      this.notify(userId, 'Referral reward: 10 friends qualified, 30 days of VIP!', '/shop?vip=1')
    }
  }
  async myReferrals(): Promise<ReferralInfo> {
    const me = this.requireUser()
    const list = (this.db.referrals ?? []).filter((r) => r.referrer_id === me.id)
    return structuredClone({
      code: this.db.referral_codes?.[me.id] ?? null,
      waiting: list.filter((r) => !r.qualified_at).length, qualified: list.filter((r) => r.qualified_at).length,
      rewards: [...(this.db.referral_rewards?.[me.id] ?? [])].sort((a, b) => a - b),
      friends: list.map((r) => ({ username: r.username, avatar: null, joined_at: r.joined_at, qualified_at: r.qualified_at, epic: r.epic, discord: r.discord })).reverse(),
    })
  }
  async myFreeSpins() {
    const id = this.sessionId()
    return id ? Object.fromEntries(Object.entries(this.db.free_spins?.[id] ?? {}).filter(([, n]) => n > 0)) : {}
  }
  async referralSimulate(qualified: boolean) {
    const me = this.requireUser()
    if (!this.db.referral_codes?.[me.id]) fail('Generate your referral link first.')
    const list = (this.db.referrals ??= [])
    const pending = list.find((r) => r.referrer_id === me.id && !r.qualified_at)
    if (qualified && pending) {
      Object.assign(pending, { qualified_at: now(), epic: true, discord: true })
      this.notify(me.id, `${pending.username} joined with your link and linked Discord and Epic Games: qualified friend!`, '/referrals')
    } else {
      const r = { referrer_id: me.id, username: `Friend${list.length + 1}`, joined_at: now(), qualified_at: qualified ? now() : null, epic: qualified, discord: qualified }
      list.push(r)
      if (qualified) this.notify(me.id, `${r.username} joined with your link and linked Discord and Epic Games: qualified friend!`, '/referrals')
    }
    this.referralGrant(me.id)
    this.save()
  }

  async giftSearch(itemId: string, query: string) {
    const me = this.requireUser()
    const q = query.trim().toLowerCase()
    if (q.length < 2) return []
    return this.db.users.filter((u) => u.id !== me.id && u.username.toLowerCase().includes(q)).slice(0, 10).map((u) => ({
      id: u.id, username: u.username, avatar: u.avatar ?? null, decoration: u.decoration ?? null, owned: this.owned(u.id).includes(itemId),
    }))
  }
  async giftItem(itemId: string, username: string) {
    const me = this.requireUser()
    const it = itemById(itemId) ?? fail('Item not available.')
    if (it.price === 0) fail("Free items can't be gifted — your friend can claim it.")
    const to = this.db.users.find((u) => u.username.toLowerCase() === username.trim().toLowerCase()) ?? fail('Player not found.')
    if (to.id === me.id) fail("You can't gift yourself.")
    if (this.owned(to.id).includes(itemId)) fail(`${to.username} already owns ${it.name}.`)
    this.tx(me.id, -it.price, 'shop', null, `Gift: ${it.name} to ${to.username}`)
    this.db.user_items!.push({ user_id: to.id, item_id: itemId, source: 'shop' })
    this.notify(to.id, `🎁 ${me.username} gifted you ${it.name}!`, '/dashboard?tab=locker')
    this.save()
  }

  /** mirrors supabase/tips.sql */
  async sendTip(toUserId: string, amount: number, message?: string) {
    const me = this.requireUser()
    if (!Number.isInteger(amount) || amount < 10) fail('The smallest tip is 0.10 tokens.')
    if (amount > 50000) fail('The biggest tip is 500 tokens.')
    if (toUserId === me.id) fail("You can't tip yourself.")
    const to = this.db.users.find((u) => u.id === toUserId) ?? fail('Player not found.')
    const hourAgo = Date.now() - 3600_000
    if (this.db.transactions.filter((t) => t.user_id === me.id && t.type === 'tip' && t.amount < 0 && Date.parse(t.created_at) > hourAgo).length >= 20) fail('You sent 20 tips in the last hour. Try again later.')
    if (me.balance < amount) fail("You don't have enough tokens for this tip.")
    const msg = (message ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
    const rate = tipFee(this.vipTier(me.id)), fee = Math.round(amount * rate), net = amount - fee
    this.tx(me.id, -amount, 'tip', null, `Tip to ${to.username} (${Math.round(rate * 100)}% fee ${(fee / 100).toFixed(2)})${msg ? `: ${msg}` : ''}`)
    this.tx(to.id, net, 'tip', null, `Tip from ${me.username}${msg ? `: ${msg}` : ''}`)
    this.notify(to.id, `💸 ${me.username} tipped you ${(net / 100).toFixed(2)} tokens${msg ? `: "${msg}"` : '!'}`, '/dashboard?tab=wallet')
    this.save()
  }

  // ---------- notifications ----------
  async notifications() {
    const id = this.sessionId()
    if (!id) return []
    return this.db.notifications.filter((x) => x.user_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30)
  }
  async markNotificationsRead() {
    const me = this.requireUser()
    let changed = false
    this.db.notifications.forEach((n) => { if (n.user_id === me.id && !n.read) { n.read = true; changed = true } })
    if (changed) this.save()
  }

  // ---------- admin ----------
  private requireAdmin() { const u = this.requireUser(); if (!isStaff(u.role)) fail('Admins only.'); return u }
  async adminDisputes() {
    this.requireAdmin()
    return this.db.matches.filter((m) => m.status === 'disputed' || m.status === 'in_progress').map((m) => this.hydrate(m))
  }
  async adminResolve(matchId: string, winner: 1 | 2 | 'refund') {
    const admin = this.requireAdmin()
    const m = this.matchRow(matchId)
    if (admin.role !== 'owner' && this.db.match_players.some((p) => p.match_id === m.id && p.user_id === admin.id)) {
      fail("You can't resolve a match you play in. Ask another staff member.")
    }
    if (m.status !== 'disputed') fail('Only disputed matches can be resolved by staff.')
    for (const r of this.db.match_reports ?? []) if (r.match_id === m.id) r.handled = true
    if (winner === 'refund') this.refundAll(m, `Resolved by staff (${admin.username}).`)
    else { this.sysMsg(m.id, `Staff (${admin.username}) resolved the match.`); this.settle(m, winner) }
    this.log('match_resolved', null, `${m.team1_name} vs ${m.team2_name} · ${winner === 'refund' ? 'refund' : `${winner === 1 ? m.team1_name : m.team2_name} wins`}`)
    this.save()
  }
  async adminMatchReports(matchIds: string[]): Promise<MatchReport[]> {
    const admin = this.requireAdmin()
    return (this.db.match_reports ?? [])
      .filter((r) => matchIds.includes(r.match_id) && (admin.role === 'owner' || !this.db.match_players.some((p) => p.match_id === r.match_id && p.user_id === admin.id)))
      .map(({ reporter_id, ...r }) => ({ ...r, reporter: this.user(reporter_id).username }))
  }
  async reportMatch(matchId: string, category: ReportCategory, details: string) {
    const me = this.requireUser()
    const m = this.matchRow(matchId)
    const text = details.trim().slice(0, 500)
    if (!REPORT_CATEGORIES.some((c) => c.id === category)) fail('Pick a reason.')
    if (category === 'other' && text.length < 10) fail('Tell us what happened (at least 10 characters).')
    const mine = this.db.match_players.find((p) => p.match_id === m.id && p.user_id === me.id)
    if (!mine) fail('Only the players of this match can report it.')
    if (m.status !== 'in_progress' && m.status !== 'disputed') fail('You can report a match only while it is being played or reviewed.')
    const list = (this.db.match_reports ??= [])
    if (list.some((r) => r.match_id === m.id && r.reporter_id === me.id)) fail('You already reported this match.')
    list.push({ id: uid(), match_id: m.id, reporter_id: me.id, side: mine!.side, category, details: text, created_at: now(), handled: false })
    const label = REPORT_CATEGORIES.find((c) => c.id === category)!.label
    if (m.status === 'in_progress') {
      m.status = 'disputed'; m.disputed_at = now()
      this.sysMsg(m.id, `${me.username} reported the match (${label}). Match is now DISPUTED: post your proof (clips/screenshots) and wait for staff.`)
      for (const p of this.db.match_players) if (p.match_id === m.id && p.user_id !== me.id) this.notify(p.user_id, 'Your match was reported and is now under review.', `/match/${m.id}`)
    } else this.sysMsg(m.id, `${me.username} added a report (${label}) for the staff.`)
    this.save()
  }
  async adminUsers(q: string) {
    this.requireAdmin()
    const s = q.trim().toLowerCase()
    return this.db.users.filter((u) => !s || u.username.toLowerCase().includes(s)).slice(0, 50).map((u) => ({ ...this.publicProfile(u), balance: u.balance }))
  }
  async adminAdjustBalance(userId: string, amount: number, note: string) {
    const admin = this.requireUser()
    if (admin.role !== 'owner') fail('Only the owner can adjust balances.')
    if (!Number.isInteger(amount) || amount === 0) fail('Invalid amount.')
    if (note.trim().length < 3) fail("Write a reason (it is shown in the player's history).")
    this.tx(userId, amount, 'admin', null, `${note.trim()} (by ${admin.username})`)
    this.log('balance_adjusted', this.user(userId).username, `${amount > 0 ? '+' : ''}${(amount / 100).toFixed(2)} · ${note.trim()}`)
    this.save()
  }

  // ---------- admin panel (mirrors supabase/admin.sql) ----------
  private requireOwner() { const u = this.requireUser(); if (u.role !== 'owner') fail('Owner only.'); return u }
  private log(action: string, target: string | null, detail: string) {
    const me = this.requireUser()
    ;(this.db.admin_log ??= []).unshift({ id: Date.now() + Math.random(), actor: me.username, action, target, detail, created_at: now() })
  }
  async adminOverview(): Promise<AdminOverview> {
    const me = this.requireAdmin()
    const owner = me.role === 'owner'
    const day = Date.now() - 86400e3, week = Date.now() - 7 * 86400e3
    const orders = this.db.crypto_orders ?? [], wd = this.db.withdrawals ?? []
    const paidSince = (t: number) => orders.filter((o) => o.paid_at && Date.parse(o.paid_at) > t).reduce((a, o) => a + o.credited, 0)
    return {
      users: this.db.users.length, users_24h: this.db.users.filter((u) => Date.parse(u.created_at) > day).length,
      open: this.db.matches.filter((m) => m.status === 'open').length, live: this.db.matches.filter((m) => m.status === 'in_progress').length,
      disputed: this.db.matches.filter((m) => m.status === 'disputed').length, matches_24h: this.db.matches.filter((m) => Date.parse(m.created_at) > day).length,
      tokens: owner ? this.db.users.reduce((a, u) => a + u.balance, 0) : null,
      deposits_24h: owner ? paidSince(day) : null, deposits_7d: owner ? paidSince(week) : null,
      withdrawals_pending: owner ? wd.filter((w) => w.status === 'pending').length : null,
      withdrawals_pending_amount: owner ? wd.filter((w) => w.status === 'pending').reduce((a, w) => a + w.amount, 0) : null,
      payments_review: owner ? orders.filter((o) => o.status === 'review').length : null,
      payments_underpaid: owner ? orders.filter((o) => o.status === 'underpaid').length : null,
    }
  }
  async adminUserDetail(userId: string): Promise<AdminUserDetail> {
    const me = this.requireAdmin()
    const owner = me.role === 'owner'
    return structuredClone({
      transactions: this.db.transactions.filter((t) => t.user_id === userId).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 25),
      matches: this.db.match_players.filter((p) => p.user_id === userId).length,
      withdrawals: owner ? (this.db.withdrawals ?? []).filter((w) => w.user_id === userId).slice(0, 10) : null,
      orders: owner ? (this.db.crypto_orders ?? []).filter((o) => o.user_id === userId).slice(0, 10)
        .map(({ id, tokens, quote_usdc, received_usdc, credited, status, created_at }) => ({ id, tokens, quote_usdc, received_usdc, credited, status, created_at })) : null,
    })
  }
  async adminWithdrawals(status: string) {
    this.requireOwner()
    const name = (id: string) => this.db.users.find((u) => u.id === id)?.username ?? '?'
    return structuredClone((this.db.withdrawals ?? []).filter((w) => !status || w.status === status)
      .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.created_at.localeCompare(a.created_at))
      .map((w) => ({ ...w, username: name(w.user_id) })))
  }
  async adminWithdrawalPaid(id: string, txid: string) {
    const me = this.requireOwner()
    const w = (this.db.withdrawals ?? []).find((x) => x.id === id) ?? fail('Withdrawal not found.')
    if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(txid.trim())) fail('Paste the Solana transaction signature of the payout.')
    if (w.status !== 'pending') fail('This withdrawal was already processed.')
    Object.assign(w, { status: 'paid', txid: txid.trim(), processed_at: now(), processed_by_name: me.username })
    this.notify(w.user_id, `Withdrawal sent: ${(w.amount / 100).toFixed(2)} USDC to your Solana address.`, '/dashboard?tab=wallet')
    this.log('withdrawal_paid', this.user(w.user_id).username, `${(w.amount / 100).toFixed(2)} USDC · tx ${txid.trim().slice(0, 10)}…`)
    this.save()
  }
  async adminWithdrawalReject(id: string, reason: string) {
    const me = this.requireOwner()
    const w = (this.db.withdrawals ?? []).find((x) => x.id === id) ?? fail('Withdrawal not found.')
    if (reason.trim().length < 3) fail('Write a reason for the player.')
    if (w.status !== 'pending') fail('This withdrawal was already processed.')
    Object.assign(w, { status: 'rejected', note: reason.trim(), processed_at: now(), processed_by_name: me.username })
    this.tx(w.user_id, w.amount, 'refund', null, `Withdrawal rejected, tokens returned: ${reason.trim()}`)
    this.notify(w.user_id, `Withdrawal rejected, the tokens are back on your balance: ${reason.trim()}`, '/dashboard?tab=wallet')
    this.log('withdrawal_rejected', this.user(w.user_id).username, `${(w.amount / 100).toFixed(2)} tokens refunded · ${reason.trim()}`)
    this.save()
  }
  async adminCryptoOrders(status: string): Promise<AdminCryptoOrder[]> {
    this.requireOwner()
    return structuredClone((this.db.crypto_orders ?? []).filter((o) => !status || o.status === status).map((o) => ({
      id: o.id, user_id: o.user_id, username: this.db.users.find((u) => u.id === o.user_id)?.username ?? '?', tokens: o.tokens, price_eur: o.price_eur,
      address_in: o.address_in, quote_usdc: o.quote_usdc, received_usdc: o.received_usdc, credited: o.credited, status: o.status,
      created_at: o.created_at, paid_at: o.paid_at, payments: o.payments.length,
    })))
  }
  async adminPaypalOrders(status: string): Promise<AdminPaypalOrder[]> {
    this.requireOwner()
    return structuredClone((this.db.paypal_orders ?? []).filter((o) => !status || o.status === status).map((o) => ({
      id: o.id, user_id: o.user_id, username: this.db.users.find((u) => u.id === o.user_id)?.username ?? '?', tokens: o.tokens, price_eur: o.price_eur,
      payer_email: o.payer_email, received_eur: o.received_eur, credited: o.credited, status: o.status, review_reason: o.review_reason,
      created_at: o.created_at, paid_at: o.paid_at, payments: (this.db.paypal_payments ?? []).filter((p) => p.order_id === o.id).length,
    })))
  }
  async adminPaypalReview(orderId: string, action: 'credit' | 'close') {
    this.requireOwner()
    const o = (this.db.paypal_orders ?? []).find((x) => x.id === orderId) ?? fail('Order not found.')
    if (!['review', 'underpaid'].includes(o.status)) fail('This order is already closed or paid.')
    const who = this.user(o.user_id).username
    if (action === 'credit') {
      if (o.credited > 0) fail('This order was already credited.')
      this.tx(o.user_id, o.tokens * 100, 'deposit', null, `PayPal payment approved by staff (${o.tokens} token pack)`)
      Object.assign(o, { status: 'paid', credited: o.tokens * 100, paid_at: now() })
      for (const p of this.db.paypal_payments ?? []) if (p.order_id === o.id && p.state === 'held') p.state = 'counted'
      this.notify(o.user_id, `PayPal payment approved: +${o.tokens} tokens credited.`, '/dashboard?tab=wallet')
      this.log('payment_credited', who, `PayPal · ${o.tokens} tokens · received €${o.received_eur.toFixed(2)} of €${o.price_eur.toFixed(2)}`)
    } else {
      o.status = 'closed'
      this.log('payment_closed', who, `PayPal · ${o.tokens} token order closed · received €${o.received_eur.toFixed(2)}`)
    }
    this.save()
  }
  async adminCryptoReview(orderId: string, action: 'credit' | 'close') {
    this.requireOwner()
    const o = (this.db.crypto_orders ?? []).find((x) => x.id === orderId) ?? fail('Order not found.')
    if (!['review', 'underpaid', 'awaiting', 'confirming'].includes(o.status)) fail('This order is already closed or paid.')
    const who = this.user(o.user_id).username
    if (action === 'credit') {
      if (o.credited > 0) fail('This order was already credited.')
      this.tx(o.user_id, o.tokens * 100, 'deposit', null, `USDC payment approved by staff (${o.tokens} token pack)`)
      Object.assign(o, { status: 'paid', credited: o.tokens * 100, paid_at: now() })
      this.notify(o.user_id, `Payment approved: +${o.tokens} tokens credited.`, '/dashboard?tab=wallet')
      this.log('payment_credited', who, `${o.tokens} tokens · received ${o.received_usdc} of ${o.quote_usdc} USDC`)
    } else {
      o.status = 'closed'
      this.log('payment_closed', who, `${o.tokens} token order closed · received ${o.received_usdc} USDC`)
    }
    this.save()
  }
  async adminLog() { this.requireOwner(); return structuredClone((this.db.admin_log ?? []).slice(0, 200)) }

  // ---------- support mailbox (demo: two sample emails, replies are not really sent) ----------
  private supportBox() {
    if (!this.db.support) {
      const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
      const msg = (m: Partial<SupportMessage>): SupportMessage => ({ id: uid(), direction: 'in', from_email: '', from_name: '', to: ['support@clutchvs.com'], cc: [], subject: '',
        text: '', html: null, attachments: [], auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' }, created_at: now(), sent_by: null, ...m })
      this.db.support = [
        { id: uid(), subject: 'Match not paid out', contact_email: 'player.one@example.com', contact_name: 'Player One', status: 'open', unread: true, created_at: ago(2), last_at: ago(2),
          messages: [msg({ from_email: 'player.one@example.com', from_name: 'Player One', subject: 'Match not paid out', created_at: ago(2),
            text: 'Hi, I won my 1v1 Box Fight an hour ago but the prize is not in my wallet yet.\nMatch id is in the screenshot.\n\nThanks!',
            attachments: [{ id: 'demo-att', filename: 'screenshot.png', content_type: 'image/png', size: 182044 }] })] },
        { id: uid(), subject: 'Partnership', contact_email: 'team@example.org', contact_name: 'Example Esports', status: 'open', unread: false, created_at: ago(30), last_at: ago(26),
          messages: [
            msg({ from_email: 'team@example.org', from_name: 'Example Esports', subject: 'Partnership', created_at: ago(30), text: 'Hello ClutchVS team, we would like to host a weekly cup on your site. Are you open to it?',
              html: '<p>Hello <b>ClutchVS</b> team,</p><p>we would like to host a weekly cup on your site. Are you open to it?</p>' }),
            msg({ direction: 'out', from_email: 'support@clutchvs.com', from_name: 'ClutchVS Support', to: ['team@example.org'], subject: 'Re: Partnership', created_at: ago(26),
              text: 'Hi! Sure, tell us more: which modes and how many teams?', auth: null, sent_by: 'owner' }),
          ] },
      ]
      this.save()
    }
    return this.db.support!
  }
  async supportThreads(status: SupportStatus | 'all', search: string, page: number) {
    this.requireOwner()
    const q = search.trim().toLowerCase()
    const all = this.supportBox().filter((t) => (status === 'all' || t.status === status)
      && (!q || [t.subject, t.contact_email, t.contact_name].some((x) => x.toLowerCase().includes(q))))
      .sort((a, b) => b.last_at.localeCompare(a.last_at))
    const rows: SupportThreadRow[] = all.slice(page * 25, page * 25 + 25).map((t) => {
      const last = t.messages[t.messages.length - 1]
      return { id: t.id, subject: t.subject, contact_email: t.contact_email, contact_name: t.contact_name, status: t.status, unread: t.unread,
        message_count: t.messages.length, last_at: t.last_at, preview: last ? last.text.replace(/\s+/g, ' ').slice(0, 140) : null, last_dir: last?.direction ?? null }
    })
    return { total: all.length, rows }
  }
  async supportThread(id: string): Promise<SupportThread> {
    this.requireOwner()
    const t = this.supportBox().find((x) => x.id === id) ?? fail('Conversation not found.')
    if (t.unread) { t.unread = false; localStorage.setItem(KEY, JSON.stringify(this.db)) } // no change event: the open thread would reload in a loop
    const { unread: _u, last_at: _l, ...rest } = structuredClone(t)
    return { ...rest, user: null }
  }
  async supportReply(threadId: string, text: string) {
    const me = this.requireOwner()
    const t = this.supportBox().find((x) => x.id === threadId) ?? fail('Conversation not found.')
    if (!text.trim()) fail('Write a message first.')
    t.messages.push({ id: uid(), direction: 'out', from_email: 'support@clutchvs.com', from_name: 'ClutchVS Support', to: [t.contact_email], cc: [],
      subject: /^re\s*:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`, text: text.trim(), html: null, attachments: [], auth: null, created_at: now(), sent_by: me.username })
    t.last_at = now(); t.unread = false
    this.save()
  }
  async supportCompose(to: string, subject: string, text: string) {
    const me = this.requireOwner()
    const email = to.trim().toLowerCase()
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) fail('Enter a valid email address.')
    if (!subject.trim()) fail('Add a subject.')
    if (!text.trim()) fail('Write a message first.')
    const id = uid()
    this.supportBox().push({ id, subject: subject.trim(), contact_email: email, contact_name: '', status: 'open', unread: false, created_at: now(), last_at: now(),
      messages: [{ id: uid(), direction: 'out', from_email: 'support@clutchvs.com', from_name: 'ClutchVS Support', to: [email], cc: [], subject: subject.trim(),
        text: text.trim(), html: null, attachments: [], auth: null, created_at: now(), sent_by: me.username }] })
    this.save()
    return id
  }
  async supportSetThread(id: string, patch: { status?: SupportStatus; unread?: boolean }) {
    this.requireOwner()
    const t = this.supportBox().find((x) => x.id === id) ?? fail('Conversation not found.')
    if (patch.status) t.status = patch.status
    if (patch.unread !== undefined) t.unread = patch.unread
    this.save()
  }
  async supportDeleteThread(id: string) {
    this.requireOwner()
    this.db.support = this.supportBox().filter((x) => x.id !== id)
    this.save()
  }
  async supportUnread() {
    const u = this.db.users.find((x) => x.id === localStorage.getItem(SESSION))
    if (u?.role !== 'owner') return 0
    return this.supportBox().filter((t) => t.unread && t.status === 'open').length
  }
  async supportAttachmentUrl(): Promise<string> { return fail('Attachments open only on the live site (demo).') }

  // ---------- demo helpers ----------
  async demoMakeOwner() { const u = this.requireUser(); u.role = 'owner'; this.save() }
  async adminSetRole(userId: string, role: 'user' | 'admin') {
    const me = this.requireUser()
    if (me.role !== 'owner') fail('Only the owner can change roles.')
    if (role !== 'user' && role !== 'admin') fail('Invalid role.')
    const u = this.user(userId)
    if (u.id === me.id || u.role === 'owner') fail("You can't change an owner's role.")
    const was = u.role
    u.role = role
    this.notify(u.id, role === 'admin' ? 'You are now a staff member (admin).' : 'Your staff role was removed.', '/')
    this.log('role_changed', u.username, `${was} → ${role}`)
    this.save()
  }
  async demoReset() { localStorage.removeItem(KEY); localStorage.removeItem(SESSION); this.db = this.load(); this.emit() }
  private freeBot(exclude: Set<string>): UserRow {
    const bot = this.db.users.find((u) => u.bot && !exclude.has(u.id) && !this.busy(u.id))
    if (bot) return bot
    const n = this.db.users.filter((u) => u.bot).length
    const u: UserRow = { id: uid(), username: `DemoBot${n}`, email: `demobot${n}@bots.local`, pass_hash: '!', bot: true, epic_name: `DemoBot${n}`, region: 'EU', xp: 0, wins: 0, losses: 0, earnings: 0, role: 'user', created_at: now(), balance: 1_000_000 }
    this.db.users.push(u)
    return u
  }
  async demoSimulateJoin(matchId: string) {
    const m = this.matchRow(matchId)
    if (m.status !== 'open') fail('Match is not open.')
    const exclude = new Set(this.db.match_players.filter((p) => p.match_id === m.id).map((p) => p.user_id))
    const bots: UserRow[] = []
    for (let i = 0; i < m.team_size; i++) { const b = this.freeBot(exclude); bots.push(b); exclude.add(b.id) }
    let teamId: string | null = null
    if (m.team_size > 1) {
      const t: TeamRow = { id: uid(), name: `${bots[0].username}'s Squad`, tag: 'BOT', game: m.game, max_size: m.team_size, captain_id: bots[0].id, created_at: now(), wins: 0, losses: 0 }
      this.db.teams.push(t)
      bots.forEach((b, i) => this.db.members.push({ team_id: t.id, user_id: b.id, role: i === 0 ? 'captain' : 'member' }))
      teamId = t.id
    }
    this.joinAs(m, bots[0], teamId, bots.map((b) => b.id))
    this.save()
  }
  async demoSimulateReport(matchId: string, report: Report) {
    const me = this.requireUser()
    const m = this.matchRow(matchId)
    if (m.status !== 'in_progress') fail('Match is not in progress.')
    const mySide = this.sideOf(m, me.id)
    const otherSide: 1 | 2 = mySide === 1 ? 2 : 1
    const opp = this.db.match_players.find((p) => p.match_id === m.id && p.side === otherSide)!
    const u = this.user(opp.user_id)
    if (!u.bot) fail('Opponent is a real user, they must report themselves.')
    this.applyReport(m, otherSide, report, u.username)
    this.save()
  }
}
