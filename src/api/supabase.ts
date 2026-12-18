import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config'
import type {
  GiftTarget, LeaderBoard, LeaderPeriod, LeaderRow, PlayerStats, SpinResult, WheelsToday, CreateMatchInput, Match, MatchFilter, MatchMessage, Me, Notification, Profile,
  RegisterInput, Report, Team, TeamInvite, Transaction, CustomTitle, CryptoOrder, CryptoQuote, ReferralInfo, LiveStream, VipStatus, PlayerHit, HomeStats, RecentWin, VipTier, PaypalClaim, PaypalOrder, AdminPaypalOrder, Withdrawal, AdminOverview, AdminUserDetail, AdminCryptoOrder, AdminLogRow,
  Perks, SnipeResult, SupportStatus, SupportThreadRow, SupportThread, Announcement, MatchReport, ReportCategory,
} from '../types'
import type { Backend } from './backend'
import { DISCORD_JOIN_EVENT, DISCORD_SCOPES, setDiscordJoinFlag, takeDiscordJoinFlag, type DiscordJoinResult } from './discordJoin'
import type { PerkId, ResetKind } from '../shop/perks'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

// Matches are read through the view public.match_feed (supabase/match_privacy.sql): while a match is open,
// people who haven't joined get the host blanked and players as { side } only.
const MATCH_FEED = 'match_feed'
// Fallback for a database where match_privacy.sql hasn't been run yet (the view doesn't exist): old direct reads.
const LEGACY_SELECT = '*, match_players(side, user_id, paid_by, take_win, profiles!match_players_user_id_fkey(username, epic_name, avatar, decoration))'
const missingView = (e: { code?: string; message?: string } | null) => !!e && (e.code === 'PGRST205' || e.code === '42P01' || /match_feed/.test(e.message ?? ''))
function legacyToRow(r: Row): Row {
  const { match_players, ...rest } = r
  // no revealed flag: the client falls back to its own rule (open matches of others stay hidden)
  return { ...rest, players: (match_players ?? []).map((p: Row) => ({ ...p, ...(p.profiles ?? {}) })) }
}
const TEAM_SELECT = '*, team_members(role, user_id, profiles(username, epic_name, avatar, decoration))'

function toMatch(r: Row): Match {
  const { players, player_ids: _ids, ...rest } = r
  void _ids
  return {
    ...(rest as Match),
    team1_name: rest.team1_name ?? '',
    revealed: rest.revealed == null ? undefined : rest.revealed !== false,
    players: ((players ?? []) as Row[]).map((p) => ({
      user_id: p.user_id ?? '', side: p.side, paid_by: p.paid_by ?? null, take_win: !!p.take_win,
      username: p.username ?? '', epic_name: p.epic_name ?? '',
      avatar: p.avatar ?? null, decoration: p.decoration ?? null,
      title: p.title ?? null, title_text: p.title_text ?? null, title_color: p.title_color ?? null, title_glow: p.title_glow ?? null,
    })),
  }
}
function toTeam(r: Row): Team {
  const { team_members, ...rest } = r
  return {
    ...(rest as Team),
    members: (team_members ?? []).map((m: Row) => ({
      user_id: m.user_id, role: m.role, username: m.profiles?.username ?? '?', epic_name: m.profiles?.epic_name ?? '',
      avatar: m.profiles?.avatar ?? null, decoration: m.profiles?.decoration ?? null,
    })),
  }
}

export class SupabaseBackend implements Backend {
  readonly isDemo = false
  private sb: SupabaseClient
  private listeners = new Set<() => void>()

  constructor() {
    // PKCE: email links come back as ?code=… (not #access_token) so they don't clash with the HashRouter
    this.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } })
    this.sb.auth.onAuthStateChange((_event, session) => {
      this.emit()
      // back from a Discord login that asked for "join servers": add the player to the ClutchVS server
      const token = session?.provider_token
      if (token && takeDiscordJoinFlag()) setTimeout(() => void this.joinDiscordNow(token), 0) // never await Supabase calls inside this callback
    })
    this.sb
      .channel('db-changes')
      .on('postgres_changes', { event: '*', schema: 'public' }, () => this.emitSoon())
      .subscribe()
  }

  private timer: number | undefined
  private emitSoon() { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.emit(), 150) }
  private emit() { this.listeners.forEach((l) => l()) }
  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb) } }

  private async rpc<T = unknown>(fn: string, args: Row = {}): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args)
    if (error) throw new Error(error.message)
    this.emitSoon()
    return data as T
  }
  /** read-only RPC: no change event (an event would make every page reload, and reload again, in a loop) */
  private async rpcRead<T = unknown>(fn: string, args: Row = {}): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args)
    if (error) throw new Error(error.message)
    return data as T
  }
  private check<T>(res: { data: T | null; error: { message: string } | null }): T {
    if (res.error) throw new Error(res.error.message)
    return res.data as T
  }
  private async uid() {
    const { data } = await this.sb.auth.getSession()
    return data.session?.user.id ?? null
  }

  // auth
  async me(): Promise<Me | null> {
    const { data } = await this.sb.auth.getSession()
    const user = data.session?.user
    if (!user) return null
    const [p, w] = await Promise.all([
      this.sb.from('profiles').select('*').eq('id', user.id).maybeSingle(),
      this.sb.from('wallets').select('balance').eq('user_id', user.id).maybeSingle(),
    ])
    if (!p.data) return null
    return { ...(p.data as Profile), email: user.email ?? '', balance: Number(w.data?.balance ?? 0) }
  }
  async register(i: RegisterInput) {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(i.username)) throw new Error('Username: 3-16 letters, numbers or _.')
    const free = await this.rpc<boolean>('username_available', { p_username: i.username })
    if (!free) throw new Error('Username already taken.')
    const { data, error } = await this.sb.auth.signUp({
      email: i.email, password: i.password,
      options: {
        data: { username: i.username, epic_name: i.epic_name, region: i.region },
        emailRedirectTo: this.redirectUrl(),
      },
    })
    if (error) throw new Error(error.message)
    if (!data.session) throw new Error('CHECK_EMAIL')
  }
  async login(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password })
    if (error) throw new Error(error.code === 'email_not_confirmed' || /not confirmed/i.test(error.message) ? 'CHECK_EMAIL' : error.message)
  }
  private redirectUrl() { return window.location.origin + window.location.pathname }
  async loginWithDiscord(back = '') {
    setDiscordJoinFlag()
    const { error } = await this.sb.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: this.redirectUrl() + back, scopes: DISCORD_SCOPES } })
    if (error) { takeDiscordJoinFlag(); throw new Error(/not enabled|unsupported provider/i.test(error.message) ? 'Discord login is not enabled yet.' : error.message) }
  }
  /** players who logged in before the bot existed: log in with Discord again to give the "join servers" permission */
  async joinDiscordServer() { await this.loginWithDiscord('#/dashboard') }
  async discordStatus() {
    const r = await this.rpcRead<{ in_guild: boolean; joined_at: string } | null>('discord_status').catch(() => null)
    return r ? { in_guild: !!r.in_guild, joined_at: String(r.joined_at) } : null
  }
  private async joinDiscordNow(accessToken: string) {
    let detail: DiscordJoinResult
    try {
      const { data, error } = await this.sb.functions.invoke('discord', { body: { action: 'join', access_token: accessToken } })
      if (error) {
        let msg = error.message
        try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error } catch { /* ignore */ }
        if (/Failed to send a request|not found|404/i.test(msg)) return // bot not deployed yet: stay quiet
        detail = { ok: false, error: msg }
      } else detail = { ok: true, already: !!(data as Row)?.already }
    } catch (e) { detail = { ok: false, error: (e as Error).message } }
    window.dispatchEvent(new CustomEvent<DiscordJoinResult>(DISCORD_JOIN_EVENT, { detail }))
    this.emitSoon()
  }
  async linkedProviders() {
    const { data, error } = await this.sb.auth.getUserIdentities()
    if (error) return []
    return (data?.identities ?? []).map((i) => i.provider)
  }
  async linkDiscord() {
    setDiscordJoinFlag()
    const { error } = await this.sb.auth.linkIdentity({ provider: 'discord', options: { redirectTo: this.redirectUrl() + '#/dashboard', scopes: DISCORD_SCOPES } })
    if (error) takeDiscordJoinFlag()
    if (error) throw new Error(/manual linking/i.test(error.message) ? 'Account linking is disabled in Supabase (enable "Manual linking").' : error.message)
  }
  async linkTwitch() {
    const { error } = await this.sb.auth.linkIdentity({ provider: 'twitch', options: { redirectTo: this.redirectUrl() + '#/dashboard' } })
    if (error) throw new Error(/manual linking/i.test(error.message) ? 'Account linking is disabled in Supabase (enable "Manual linking").'
      : /not enabled|unsupported provider/i.test(error.message) ? 'Twitch linking is not enabled yet.' : error.message)
  }
  async unlinkTwitch() {
    const { data, error } = await this.sb.auth.getUserIdentities()
    if (error) throw new Error(error.message)
    const tw = data?.identities.find((i) => i.provider === 'twitch')
    if (!tw) return
    const { error: e2 } = await this.sb.auth.unlinkIdentity(tw)
    if (e2) throw new Error(/at least 2|single identity|last identity/i.test(e2.message) ? "You can't unlink your only login method." : e2.message)
    await this.sb.rpc('twitch_unlinked').then(() => this.emitSoon(), () => {})
  }
  async liveStreamers() {
    const { data, error } = await this.sb.from('twitch_live').select('user_id, login, title, viewers, started_at')
    if (error || !data) return {}
    return Object.fromEntries((data as Row[]).map((r) => [String(r.user_id), { login: String(r.login), title: (r.title as string) ?? null, viewers: r.viewers == null ? null : Number(r.viewers), started_at: (r.started_at as string) ?? null }])) as Record<string, LiveStream>
  }
  async announcements(before?: string | null) {
    let q = this.sb.from('announcements').select('id, author_name, author_avatar, content, attachments, embeds, mentions, created_at, edited_at')
      .order('created_at', { ascending: false }).limit(20)
    if (before) q = q.lt('created_at', before)
    const { data, error } = await q
    if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? 'Announcements are not set up yet.' : error.message)
    return (data ?? []) as Announcement[]
  }
  async searchPlayers(query: string) {
    const q = query.trim()
    if (q.length < 2) return []
    const map = (r: Row): PlayerHit => ({ id: String(r.id), username: String(r.username), avatar: (r.avatar as string) ?? null, decoration: (r.decoration as string) ?? null, xp: Number(r.xp ?? 0), role: String(r.role ?? 'user') })
    try {
      return ((await this.rpcRead<Row[]>('search_players', { p_query: q })) ?? []).map(map)
    } catch (e) {
      // search_players not installed yet (migration 052): logged-in users can still use the gift search
      if (!(await this.sb.auth.getSession()).data.session) throw e
      return ((await this.rpcRead<Row[]>('gift_search', { p_item: '', p_query: q })) ?? []).map(map)
    }
  }
  async homeStats() {
    const s = await this.rpcRead<Row>('home_stats')
    const top = (s.top_by_mode ?? {}) as Record<string, Row>
    return {
      paid_out: Number(s.paid_out ?? 0), players: Number(s.players ?? 0), matches: Number(s.matches ?? 0), live: Number(s.live ?? 0), open: Number(s.open ?? 0),
      top_by_mode: Object.fromEntries(Object.entries(top).map(([k, v]) => [k, { user_id: String(v.user_id), username: String(v.username), avatar: (v.avatar as string) ?? null, decoration: (v.decoration as string) ?? null, wins: Number(v.wins) }])),
    } as HomeStats
  }
  async recentWins(limit = 20) {
    const rows = await this.rpcRead<Row[]>('recent_wins', { p_limit: limit })
    return (rows ?? []).map((r) => ({ user_id: String(r.user_id), username: String(r.username), avatar: (r.avatar as string) ?? null, decoration: (r.decoration as string) ?? null,
      amount: Number(r.amount), mode: String(r.mode), team_size: Number(r.team_size), created_at: String(r.created_at) })) as RecentWin[]
  }
  async vipList() {
    const { data, error } = await this.sb.from('vip_subs').select('user_id, tier, expires_at, next_grant_at').gt('expires_at', new Date().toISOString())
    if (error || !data) return {}
    return Object.fromEntries((data as Row[]).map((r) => [String(r.user_id), { tier: r.tier as VipTier, expires_at: String(r.expires_at), next_grant_at: (r.next_grant_at as string) ?? null }])) as Record<string, VipStatus>
  }
  async buyVip(tier: VipTier) { return (await this.rpc<VipStatus>('buy_vip', { p_tier: tier })) }
  async giftVip(tier: VipTier, toUserId: string) { await this.rpc('gift_vip', { p_tier: tier, p_to: toUserId }) }
  private async epicFn(body: Row): Promise<Row> {
    const { data, error } = await this.sb.functions.invoke('epic', { body })
    if (error) {
      let msg = error.message
      try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error } catch { /* ignore */ }
      if (/Failed to send a request|not found|404/i.test(msg)) msg = 'Epic service is not deployed yet (Supabase Edge Function "epic").'
      throw new Error(msg)
    }
    return (data ?? {}) as Row
  }
  async linkEpic(code: string) {
    const r = await this.epicFn({ action: 'link', code })
    this.emitSoon()
    return String(r.epic_name ?? '')
  }
  async syncEpic(userIds: string[] = []) {
    const r = await this.epicFn({ action: 'sync', userIds })
    if (r.updated) this.emitSoon()
    return { relink: !!r.relink }
  }
  async verifyEmailCode(email: string, code: string) {
    const token = code.replace(/\s/g, '')
    let { error } = await this.sb.auth.verifyOtp({ email, token, type: 'email' })
    if (error) ({ error } = await this.sb.auth.verifyOtp({ email, token, type: 'signup' }))
    if (error) throw new Error(/expired|invalid/i.test(error.message) ? 'Code wrong or expired. Request a new one.' : error.message)
  }
  async resendEmailCode(email: string) {
    const { error } = await this.sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: this.redirectUrl() } })
    if (error) throw new Error(/rate limit|security purposes/i.test(error.message) ? 'Too many emails. Wait a minute and try again.' : error.message)
  }
  async completeProfile(username: string, epic_name: string, region: string) {
    await this.rpc('complete_profile', { p_username: username, p_epic: epic_name, p_region: region })
  }
  async logout() { await this.sb.auth.signOut() }
  async changePassword(password: string) {
    if (password.length < 8) throw new Error('Password must be at least 8 characters.')
    const { error } = await this.sb.auth.updateUser({ password })
    if (error) throw new Error(error.message)
  }
  async unlinkEpic() { await this.rpc('unlink_epic') }
  async updateProfile(p: { epic_name: string; region: string }) { await this.rpc('update_profile', { p_epic: p.epic_name, p_region: p.region }) }

  // profiles
  async getProfile(username: string) {
    return this.check(await this.sb.from('profiles').select('*').ilike('username', username).maybeSingle()) as Profile | null
  }
  async searchUsers(q: string) {
    if (!q.trim()) return []
    return this.check(await this.sb.from('profiles').select('*').ilike('username', `%${q.trim()}%`).limit(8)) as Profile[]
  }
  async playerStats(userId: string, period: LeaderPeriod) {
    const { data, error } = await this.sb.rpc('player_stats', { p_user: userId, p_period: period })
    if (error) throw new Error(error.message)
    const d = data as Row
    for (const k of ['earned', 'wagered', 'profit']) d[k] = Number(d[k])
    if (d.h2h && 'profit' in d.h2h) d.h2h.profit = Number(d.h2h.profit)
    return d as PlayerStats
  }
  async leaderboardV2(board: LeaderBoard, period: LeaderPeriod) {
    const { data, error } = await this.sb.rpc('leaderboard_v2', { p_board: board, p_period: period })
    if (error) throw new Error(error.message)
    return ((data ?? []) as Row[]).map((r) => ({ ...r, value: Number(r.value) })) as LeaderRow[]
  }
  async leaderboard(sort: 'earnings' | 'wins' | 'xp') {
    return this.check(await this.sb.from('profiles').select('*').order(sort, { ascending: false }).limit(50)) as Profile[]
  }

  // matches
  async listMatches(f: MatchFilter, legacy = false): Promise<Match[]> {
    let q = this.sb.from(legacy ? 'matches' : MATCH_FEED).select(legacy ? LEGACY_SELECT : '*').order('created_at', { ascending: false }).limit(100)
    if (f.game) q = q.eq('game', f.game)
    if (f.team_size) q = q.eq('team_size', f.team_size)
    if (f.region) q = q.eq('region', f.region)
    if (f.status === 'active') q = q.in('status', ['open', 'in_progress', 'disputed'])
    else if (f.status) q = q.eq('status', f.status)
    if (f.user_id && !legacy) q = q.contains('player_ids', [f.user_id]) // masked (empty) for open matches you can't see
    if (f.user_id && legacy) {
      const ids = this.check(await this.sb.from('match_players').select('match_id').eq('user_id', f.user_id)) as Row[]
      q = q.in('id', ids.map((x) => x.match_id).slice(0, 300))
    }
    const res = await q
    if (!legacy && missingView(res.error)) return this.listMatches(f, true)
    return (this.check(res) as Row[]).map((r) => toMatch(legacy ? legacyToRow(r) : r))
  }
  async getMatch(id: string) {
    const res = await this.sb.from(MATCH_FEED).select('*').eq('id', id).maybeSingle()
    if (missingView(res.error)) {
      const r = this.check(await this.sb.from('matches').select(LEGACY_SELECT).eq('id', id).maybeSingle()) as Row | null
      return r ? toMatch(legacyToRow(r)) : null
    }
    const r = this.check(res) as Row | null
    return r ? toMatch(r) : null
  }
  async createMatch(i: CreateMatchInput) {
    return this.rpc<string>('create_match', {
      p_game: i.game, p_mode: i.mode, p_team_size: i.team_size, p_region: i.region, p_platform: i.platform,
      p_first_to: i.first_to, p_entry_fee: i.entry_fee, p_map_code: i.map_code, p_notes: i.notes,
      p_team: i.team_id, p_roster: i.roster, p_covers: i.covers, p_take_win: i.take_win,
      // only sent when used, so creating a match keeps working on a database without perks.sql
      ...(i.anti_snipe ? { p_anti_snipe: true } : {}),
    })
  }
  async joinMatch(id: string, teamId: string | null, roster: string[], covers: string[] = [], takeWin: string[] = []) {
    await this.rpc('join_match', { p_match: id, p_team: teamId, p_roster: roster, p_covers: covers, p_take_win: takeWin })
  }
  async cancelMatch(id: string) { await this.rpc('cancel_match', { p_match: id }) }
  async requestCancel(id: string) { await this.rpc('request_cancel', { p_match: id }) }
  async reportResult(id: string, report: Report) { await this.rpc('report_result', { p_match: id, p_report: report }) }
  async listMessages(matchId: string) {
    return this.check(await this.sb.from('match_messages').select('*').eq('match_id', matchId).order('created_at').limit(200)) as MatchMessage[]
  }
  async sendSticker(matchId: string, stickerId: string) { await this.rpc('send_sticker', { p_match: matchId, p_item: stickerId }) }
  async sendMessage(matchId: string, body: string) { await this.rpc('send_message', { p_match: matchId, p_body: body }) }

  // teams
  async myTeams() {
    const me = await this.uid()
    if (!me) return []
    const ids = (this.check(await this.sb.from('team_members').select('team_id').eq('user_id', me)) as Row[]).map((x) => x.team_id)
    if (!ids.length) return []
    return (this.check(await this.sb.from('teams').select(TEAM_SELECT).in('id', ids)) as Row[]).map(toTeam)
  }
  async getTeam(id: string) {
    const r = this.check(await this.sb.from('teams').select(TEAM_SELECT).eq('id', id).maybeSingle()) as Row | null
    return r ? toTeam(r) : null
  }
  async createTeam(name: string, tag: string, maxSize: number) { return this.rpc<string>('create_team', { p_name: name, p_tag: tag, p_max_size: maxSize }) }
  async invite(teamId: string, username: string) { await this.rpc('invite_to_team', { p_team: teamId, p_username: username }) }
  async myInvites(): Promise<TeamInvite[]> {
    const me = await this.uid()
    if (!me) return []
    const rows = this.check(await this.sb.from('team_invites')
      .select('*, teams(name), from:profiles!team_invites_from_user_fkey(username)')
      .eq('to_user', me).eq('status', 'pending')) as Row[]
    return rows.map((r) => ({ id: r.id, team_id: r.team_id, team_name: r.teams?.name ?? '', from_username: r.from?.username ?? '', to_user: r.to_user, status: r.status, created_at: r.created_at }))
  }
  async respondInvite(id: string, accept: boolean) { await this.rpc('respond_invite', { p_invite: id, p_accept: accept }) }
  async leaveTeam(teamId: string) { await this.rpc('leave_team', { p_team: teamId }) }
  async kickMember(teamId: string, userId: string) { await this.rpc('kick_member', { p_team: teamId, p_user: userId }) }
  async disbandTeam(teamId: string) { await this.rpc('disband_team', { p_team: teamId }) }

  // wallet
  async transactions() {
    const me = await this.uid()
    if (!me) return []
    return (this.check(await this.sb.from('transactions').select('*').eq('user_id', me).order('created_at', { ascending: false }).limit(1000)) as Row[])
      .map((t) => ({ ...t, amount: Number(t.amount) })) as Transaction[]
  }
  async demoDeposit(amount: number) { await this.rpc('demo_deposit', { p_amount: amount }) }
  async requestWithdraw(amount: number, address: string) { await this.rpc('request_withdraw', { p_amount: amount, p_address: address }) }
  async myWithdrawals() {
    const me = await this.uid()
    if (!me) return []
    const rows = this.check(await this.sb.from('withdrawals').select('*').eq('user_id', me).order('created_at', { ascending: false }).limit(20)) as Row[]
    return rows.map((r) => ({ ...r, amount: Number(r.amount) })) as unknown as Withdrawal[]
  }

  // shop
  async myItems() {
    const me = await this.uid()
    if (!me) return []
    return (this.check(await this.sb.from('user_items').select('item_id').eq('user_id', me)) as Row[]).map((r) => r.item_id as string)
  }
  async buyItem(itemId: string) { await this.rpc('buy_item', { p_item: itemId }) }
  // ---------- match / profile upgrades (supabase/perks.sql) ----------
  async myPerks(): Promise<Perks> {
    if (!(await this.sb.auth.getSession()).data.session) return { snipes: 0, antisnipes: 0, shields: 0 }
    try { return await this.rpcRead<Perks>('my_perks') } catch { return { snipes: 0, antisnipes: 0, shields: 0 } }
  }
  async buyPerk(perk: PerkId, qty: number) { return this.rpc<Perks>('buy_perk', { p_perk: perk, p_qty: qty }) }
  async buyReset(kind: ResetKind) { await this.rpc('buy_reset', { p_kind: kind }) }
  async snipeMatch(matchId: string) { return this.rpc<SnipeResult>('snipe_match', { p_match: matchId }) }
  async equipItem(kind: 'avatar' | 'decoration' | 'title', itemId: string | null) { await this.rpc('equip_item', { p_kind: kind, p_item: itemId }) }
  async myCustomTitles() {
    const me = await this.uid()
    if (!me) return []
    return this.check(await this.sb.from('custom_titles').select('id, text, color, glow').eq('user_id', me).order('created_at')) as CustomTitle[]
  }
  async buyCustomTitle(text: string, color: string, glow: boolean) { return this.rpc<string>('buy_custom_title', { p_text: text, p_color: color, p_glow: glow }) }
  async giftCustomTitle(text: string, color: string, glow: boolean, username: string) {
    await this.rpc('gift_custom_title', { p_text: text, p_color: color, p_glow: glow, p_username: username })
  }
  async equipCustomTitle(id: string) { await this.rpc('equip_custom_title', { p_id: id }) }
  async wheelsToday() {
    const { data, error } = await this.sb.rpc('wheels_today')
    if (error) throw new Error(error.message)
    return data as WheelsToday
  }
  async spinWheel(wheelId: string) { return this.rpc<SpinResult>('spin_wheel', { p_wheel: wheelId }) }
  async giftSearch(itemId: string, query: string) {
    if (query.trim().length < 2) return []
    return (await this.rpcRead<Row[]>('gift_search', { p_item: itemId, p_query: query })) as GiftTarget[]
  }
  async giftItem(itemId: string, username: string) { await this.rpc('gift_item', { p_item: itemId, p_username: username }) }
  async sendTip(toUserId: string, amount: number, message?: string) { await this.rpc('send_tip', { p_to: toUserId, p_amount: amount, p_message: message?.trim() || null }) }

  // token purchases: Edge Function "crypto" (USDC on Solana via CryptAPI)
  private async cryptoFn<T>(body: Row): Promise<T> {
    const { data, error } = await this.sb.functions.invoke('crypto', { body })
    if (error) {
      let msg = error.message
      try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error } catch { /* ignore */ }
      if (/Failed to send a request|not found|404/i.test(msg)) msg = 'Payments are not set up yet (Supabase Edge Function "crypto").'
      throw new Error(msg)
    }
    return data as T
  }
  private cryptoNum(o: Row): CryptoOrder {
    const n = (v: unknown) => Number(v ?? 0)
    const payments = ((o.payments as Row[]) ?? []).map((p) => ({ ...p, value_usdc: n(p.value_usdc), credited: n(p.credited) })) as unknown as CryptoOrder['payments']
    return { ...(o as unknown as CryptoOrder), price_eur: n(o.price_eur), quote_usdc: n(o.quote_usdc), rate_eur: n(o.rate_eur), received_usdc: n(o.received_usdc), credited: n(o.credited), payments }
  }
  async cryptoQuote() { return this.cryptoFn<CryptoQuote>({ action: 'quote' }) }
  async cryptoCreate(tokens: number) { return this.cryptoNum(await this.cryptoFn<Row>({ action: 'create', tokens })) }
  async cryptoStatus(orderId: string) {
    const o = this.cryptoNum(await this.cryptoFn<Row>({ action: 'status', order: orderId }))
    if (o.status === 'paid' || o.status === 'underpaid') this.emitSoon() // balance + notifications
    return o
  }
  async cryptoOrders() {
    const me = await this.uid()
    if (!me) return []
    const rows = this.check(await this.sb.from('crypto_orders')
      .select('id, tokens, price_eur, address_in, qr, quote_usdc, rate_eur, quoted_at, status, received_usdc, credited, created_at, paid_at, payments:crypto_payments(txid_in, value_usdc, status, rule, credited, created_at, credited_at)')
      .eq('user_id', me).order('created_at', { ascending: false }).limit(20)) as Row[]
    return rows.map((r) => this.cryptoNum(r))
  }

  // referrals
  async referralGenerate() { return this.rpc<string>('referral_generate') }
  async referralAttach(code: string) { return this.rpc<boolean>('referral_attach', { p_code: code }) }
  async myReferrals() {
    const r = await this.rpc<Row>('my_referrals')
    return { ...(r as unknown as ReferralInfo), waiting: Number(r.waiting ?? 0), qualified: Number(r.qualified ?? 0), rewards: ((r.rewards as number[]) ?? []).map(Number) }
  }
  async myFreeSpins() {
    if (!(await this.uid())) return {}
    try { return (await this.rpcRead<Record<string, number>>('my_free_spins')) ?? {} } catch { return {} }
  }

  // token purchases: Edge Function "paypal" (claims) + own orders read directly
  private paypalNum(o: Row): PaypalOrder {
    const n = (v: unknown) => Number(v ?? 0)
    const payments = ((o.payments as Row[]) ?? []).map((p) => ({ ...p, amount: n(p.amount) })) as unknown as PaypalOrder['payments']
    return { ...(o as unknown as PaypalOrder), price_eur: n(o.price_eur), received_eur: n(o.received_eur), credited: n(o.credited), missing: Math.max(0, n(o.price_eur) - n(o.received_eur)), payments }
  }
  async paypalClaim(tokens: number, email: string): Promise<PaypalClaim> {
    const { data, error } = await this.sb.functions.invoke('paypal', { body: { action: 'claim', tokens, email } })
    if (error) {
      let msg = error.message
      try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error } catch { /* ignore */ }
      if (/Failed to send a request|not found|404/i.test(msg)) msg = 'PayPal payments are not set up yet (Supabase Edge Function "paypal").'
      throw new Error(msg)
    }
    const r = data as Row
    if (r.status === 'waiting') return { status: 'waiting' }
    this.emitSoon() // balance + notifications
    return this.paypalNum(r)
  }
  async paypalOrders() {
    const me = await this.uid()
    if (!me) return []
    const rows = this.check(await this.sb.from('paypal_orders')
      .select('id, tokens, price_eur, payer_email, status, received_eur, credited, review_reason, created_at, paid_at, payments:paypal_payments(txn_id, amount, currency, ff, state, rule, paid_at)')
      .eq('user_id', me).order('created_at', { ascending: false }).limit(20)) as Row[]
    return rows.map((r) => this.paypalNum(r))
  }

  // notifications
  async notifications() {
    const me = await this.uid()
    if (!me) return []
    return this.check(await this.sb.from('notifications').select('*').eq('user_id', me).order('created_at', { ascending: false }).limit(30)) as Notification[]
  }
  async markNotificationsRead() { await this.rpc('mark_notifications_read') }

  // admin
  async adminDisputes() {
    const rows = this.check(await this.sb.from(MATCH_FEED).select('*').in('status', ['disputed', 'in_progress']).order('created_at', { ascending: false })) as Row[]
    const list = rows.map(toMatch)
    const ids = list.filter((m) => m.status === 'disputed').map((m) => m.id)
    if (ids.length) {
      // when each one went into dispute (migration 058; without it the list falls back to the start time)
      const times = await this.rpcRead<Record<string, string>>('admin_dispute_times', { p_ids: ids }).catch(() => ({} as Record<string, string>))
      for (const m of list) if (times?.[m.id]) m.disputed_at = times[m.id]
    }
    return list
  }
  async adminMatchReports(matchIds: string[]) {
    if (!matchIds.length) return []
    return ((await this.rpcRead<MatchReport[]>('admin_match_reports', { p_matches: matchIds })) ?? []) as MatchReport[]
  }
  async reportMatch(matchId: string, category: ReportCategory, details: string) {
    await this.rpc('report_match', { p_match: matchId, p_category: category, p_details: details })
  }
  async adminResolve(matchId: string, winner: 1 | 2 | 'refund') { await this.rpc('admin_resolve', { p_match: matchId, p_winner: winner === 'refund' ? 0 : winner }) }
  async adminUsers(q: string) {
    const rows = await this.rpcRead<Row[]>('admin_users', { p_q: q })
    return rows.map((r) => ({ ...(r as Profile), balance: Number(r.balance) }))
  }
  async adminAdjustBalance(userId: string, amount: number, note: string) { await this.rpc('admin_adjust_balance', { p_user: userId, p_amount: amount, p_note: note }) }
  async adminSetRole(userId: string, role: 'user' | 'admin') { await this.rpc('admin_set_role', { p_user: userId, p_role: role }) }
  async adminOverview() {
    const r = await this.rpcRead<Row>('admin_overview')
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, n(v)])) as unknown as AdminOverview
  }
  async adminUserDetail(userId: string) {
    const r = await this.rpcRead<Row>('admin_user_detail', { p_user: userId })
    const num = (list: unknown, keys: string[]) => (list === null ? null : ((list as Row[]) ?? []).map((x) => ({ ...x, ...Object.fromEntries(keys.map((k) => [k, Number(x[k])])) })))
    return {
      transactions: num(r.transactions, ['amount']), matches: Number(r.matches ?? 0),
      withdrawals: num(r.withdrawals, ['amount']), orders: num(r.orders, ['tokens', 'quote_usdc', 'received_usdc', 'credited']),
    } as unknown as AdminUserDetail
  }
  async adminWithdrawals(status: string) {
    const rows = await this.rpcRead<Row[]>('admin_withdrawals', { p_status: status })
    return rows.map((r) => ({ ...r, amount: Number(r.amount) })) as unknown as Withdrawal[]
  }
  async adminWithdrawalPaid(id: string, txid: string) { await this.rpc('admin_withdrawal_paid', { p_id: id, p_txid: txid }) }
  async adminWithdrawalReject(id: string, reason: string) { await this.rpc('admin_withdrawal_reject', { p_id: id, p_reason: reason }) }
  async adminCryptoOrders(status: string) {
    const rows = await this.rpcRead<Row[]>('admin_crypto_orders', { p_status: status })
    return rows.map((r) => ({ ...r, price_eur: Number(r.price_eur), quote_usdc: Number(r.quote_usdc), received_usdc: Number(r.received_usdc), credited: Number(r.credited) })) as unknown as AdminCryptoOrder[]
  }
  async adminCryptoReview(orderId: string, action: 'credit' | 'close') { await this.rpc('admin_crypto_review', { p_order: orderId, p_action: action }) }
  async adminPaypalOrders(status: string) {
    const rows = await this.rpcRead<Row[]>('admin_paypal_orders', { p_status: status })
    return rows.map((r) => ({ ...r, price_eur: Number(r.price_eur), received_eur: Number(r.received_eur), credited: Number(r.credited) })) as unknown as AdminPaypalOrder[]
  }
  async adminPaypalReview(orderId: string, action: 'credit' | 'close') { await this.rpc('admin_paypal_review', { p_order: orderId, p_action: action }) }
  async adminLog() { return (await this.rpcRead<Row[]>('admin_log_list')) as unknown as AdminLogRow[] }
  private async supportFn(body: Row): Promise<Row> {
    const { data, error } = await this.sb.functions.invoke('support-mail', { body })
    if (error) {
      let msg = error.message
      try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error } catch { /* ignore */ }
      if (/Failed to send a request|not found|404/i.test(msg)) msg = 'The support mailbox is not deployed yet (Supabase Edge Function "support-mail").'
      throw new Error(msg)
    }
    return (data ?? {}) as Row
  }
  async supportThreads(status: SupportStatus | 'all', search: string, page: number) {
    const r = await this.rpcRead<{ total: number; rows: SupportThreadRow[] }>('support_threads_list', { p_status: status, p_search: search, p_page: page })
    return { total: Number(r?.total ?? 0), rows: r?.rows ?? [] }
  }
  // read-only on purpose: opening a conversation marks it read, and a change event would reopen it in a loop
  async supportThread(id: string) { return await this.rpcRead<SupportThread>('support_thread_get', { p_thread: id }) }
  async supportReply(threadId: string, text: string) { await this.supportFn({ action: 'reply', thread_id: threadId, text }); this.emitSoon() }
  async supportCompose(to: string, subject: string, text: string) {
    const r = await this.supportFn({ action: 'compose', to, subject, text }); this.emitSoon(); return String(r.thread)
  }
  async supportSetThread(id: string, patch: { status?: SupportStatus; unread?: boolean }) {
    await this.rpc('support_thread_set', { p_thread: id, p_status: patch.status ?? null, p_unread: patch.unread ?? null })
  }
  async supportDeleteThread(id: string) { await this.rpc('support_thread_delete', { p_thread: id }) }
  async supportUnread() { return Number(await this.rpcRead<number>('support_unread').catch(() => 0)) || 0 }
  async supportAttachmentUrl(messageId: string, attachmentId: string) {
    return String((await this.supportFn({ action: 'attachment', message_id: messageId, attachment_id: attachmentId })).url)
  }
}
