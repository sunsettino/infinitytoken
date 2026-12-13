/**
 * Shop catalog — single source of truth.
 * `npm run gen:shop` turns this file into supabase/migrations/007_shop_seed.sql (prices live server-side).
 * Prices are in cents. Keep ids stable: users own items by id.
 *
 * Avatar art: DiceBear styles with CC0 licence (lorelei, notionists, open-peeps, pixel-art, thumbs)
 * and bottts ("free for personal and commercial use", Pablo Stanley).
 * Decorations: animated GIFs supplied by the site owner (public/decorations/).
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'mythic' | 'legendary'
export type AvatarStyle = 'lorelei' | 'notionists' | 'openPeeps' | 'pixelArt' | 'thumbs' | 'bottts'

export interface AvatarItem { id: string; kind: 'avatar'; name: string; price: number; rarity: Rarity; style: AvatarStyle; seed: string; bg: string }
/** file = animated image in public/decorations, square, drawn at 120% of the avatar and centred on it */
export interface DecoItem { id: string; kind: 'decoration'; name: string; price: number; rarity: Rarity; file: string }
/** Profile title (tag) shown under the username. listPrice = original price when on sale. */
export interface TitleItem { id: string; kind: 'title'; name: string; price: number; rarity: Rarity; color: string; glow: boolean; listPrice?: number }
/**
 * Chat sticker: bought once, then sent in match chats as often as you like.
 * Static = original ClutchVS vector art (see shop/stickerArt.tsx).
 * Animated = Noto Animated Emoji by Google (CC BY 4.0, credited in the footer), code = emoji codepoint.
 */
export type StaticShape = 'burst' | 'pill' | 'shield' | 'bubble' | 'circle' | 'tag'
export type StickerIcon = 'crown' | 'skull' | 'bolt' | 'target' | 'flame' | 'wifi' | 'box' | 'drop' | 'star'
export interface StickerItem {
  id: string; kind: 'sticker'; name: string; price: number; rarity: Rarity; anim: boolean
  /** static art */ text?: string; shape?: StaticShape; c1?: string; c2?: string; icon?: StickerIcon
  /** animated emoji codepoint */ code?: string
}
export type ShopItem = AvatarItem | DecoItem | TitleItem | StickerItem
/** items you can wear (have a slot on the profile) */
export type WearableItem = AvatarItem | DecoItem | TitleItem
export interface WheelSlot { item: string; weight: number }
/**
 * A wheel's contents change every day at 00:00 UTC: the server draws `rules[rarity]` random paid avatars/decorations of each rarity (titles are never in wheels).
 * Landing on an item you already own: you get `ownedRefund` cents back (0 = you just lose the spin).
 */
export interface WheelDef { id: string; name: string; price: number; tagline: string; color: string; rules: Partial<Record<Rarity, number>>; ownedRefund: number }

export const RARITY_COLOR: Record<Rarity, string> = { common: '#8c93a8', rare: '#35a2ff', epic: '#b06bff', mythic: '#ff4d6a', legendary: '#ffb547' }
/** avatar prices */
const PRICE: Record<Rarity, number> = { common: 50, rare: 100, epic: 200, mythic: 275, legendary: 350 }
/** decoration prices: common 1.00 · rare 2.00 · epic 3.00 · mythic 4.00 · legendary 5.50 */
const DECO_PRICE: Record<Rarity, number> = { common: 100, rare: 200, epic: 300, mythic: 400, legendary: 550 }

const BGS = ['ff7a59', '5b7cfa', '9b5de5', 'f15bb5', '00bbf9', '00c49a', 'fee440', 'ef476f', '3a86ff', 'ff9f1c', '2ec4b6', 'e63946']
const NAMES = ['Blaze', 'Nova', 'Echo', 'Viper', 'Ghost', 'Rogue', 'Zen', 'Frost', 'Jinx', 'Onyx']
const STYLES: { style: AvatarStyle; label: string; rarities: Rarity[] }[] = [
  { style: 'thumbs', label: 'Thumb', rarities: ['common', 'common', 'common', 'common', 'common', 'common', 'rare', 'rare', 'rare', 'mythic'] },
  { style: 'pixelArt', label: 'Pixel', rarities: ['common', 'common', 'common', 'common', 'rare', 'rare', 'rare', 'epic', 'mythic', 'legendary'] },
  { style: 'bottts', label: 'Bot', rarities: ['common', 'common', 'common', 'rare', 'rare', 'rare', 'epic', 'mythic', 'legendary', 'legendary'] },
  { style: 'lorelei', label: 'Lorelei', rarities: ['common', 'common', 'common', 'rare', 'rare', 'rare', 'epic', 'epic', 'mythic', 'legendary'] },
  { style: 'notionists', label: 'Sketch', rarities: ['common', 'common', 'common', 'rare', 'rare', 'epic', 'epic', 'mythic', 'legendary', 'legendary'] },
  { style: 'openPeeps', label: 'Peep', rarities: ['common', 'common', 'rare', 'rare', 'rare', 'epic', 'epic', 'mythic', 'legendary', 'legendary'] },
]
/** First two of each style are free so every new player can personalise their profile. */
const FREE_PER_STYLE = 2

export const AVATARS: AvatarItem[] = STYLES.flatMap((s, si) =>
  NAMES.map((n, i) => {
    const rarity = s.rarities[i]
    return {
      id: `av_${s.style}_${i + 1}`,
      kind: 'avatar' as const,
      name: `${s.label} ${n}`,
      price: i < FREE_PER_STYLE ? 0 : PRICE[rarity],
      rarity: i < FREE_PER_STYLE ? 'common' : rarity,
      style: s.style,
      seed: `${n}-${s.style}`,
      bg: BGS[(i + si * 3) % BGS.length],
    }
  }),
)

const deco = (id: string, name: string, rarity: Rarity, file: string): DecoItem => ({ id, kind: 'decoration', name, rarity, price: DECO_PRICE[rarity], file })
export const DECORATIONS: DecoItem[] = [
  deco('dec_neon_arcs', 'Neon Arcs', 'common', 'neon-arcs.gif'),
  deco('dec_sticker_party', 'Sticker Party', 'common', 'sticker-party.gif'),
  deco('dec_golden_crown', 'Golden Crown', 'common', 'golden-crown.gif'),
  deco('dec_pastel_web', 'Pastel Web', 'rare', 'pastel-web.gif'),
  deco('dec_void_beast', 'Void Beast', 'rare', 'void-beast.gif'),
  deco('dec_heartbeat', 'Heartbeat', 'rare', 'heartbeat.gif'),
  deco('dec_kitsune', 'Kitsune', 'epic', 'kitsune.gif'),
  deco('dec_fairy_lights', 'Fairy Lights', 'epic', 'fairy-lights.gif'),
  deco('dec_black_widow', 'Black Widow', 'epic', 'black-widow.gif'),
  deco('dec_wildfire', 'Wildfire', 'mythic', 'wildfire.gif'),
  deco('dec_royal_throne', 'Royal Throne', 'mythic', 'royal-throne.gif'),
  deco('dec_frostbite', 'Frostbite', 'mythic', 'frostbite.gif'),
  deco('dec_ink_blossom', 'Ink Blossom', 'legendary', 'ink-blossom.gif'),
  deco('dec_sakura_tree', 'Sakura Tree', 'legendary', 'sakura-tree.gif'),
  deco('dec_clown_fiesta', 'Clown Fiesta', 'legendary', 'clown-fiesta.gif'),
]

/** title prices: common 0.50 · rare 1.50 · legendary 2.50 */
const TITLE_PRICE: Partial<Record<Rarity, number>> = { common: 50, rare: 150, legendary: 250 }
const title = (id: string, name: string, rarity: Rarity, color: string, glow = false, salePrice?: number): TitleItem => {
  const list = TITLE_PRICE[rarity]!
  return { id, kind: 'title', name, rarity, color, glow, price: salePrice ?? list, ...(salePrice ? { listPrice: list } : {}) }
}
export const TITLES: TitleItem[] = [
  title('title_apple_pie', 'Apple Pie', 'common', '#4ade80'),
  title('title_clutch', 'Clutch', 'common', '#f4f6fb'),
  title('title_wager', 'Wager', 'common', '#ffd23f'),
  title('title_easy', 'Easy', 'rare', '#ffd23f'),
  title('title_esp', 'ESP', 'rare', '#b06bff'),
  title('title_clown', 'Clown', 'rare', '#ff8a1f'),
  title('title_ez', 'EZ', 'legendary', '#ffd23f', true, 175),
  title('title_dma', 'DMA', 'legendary', '#ff3b3b', true),
  title('title_aimbot', 'Aimbot', 'legendary', '#ffffff', true),
]
/** Custom title: you choose the text (max 9 characters) and the colour. Only you own it. Must match public.buy_custom_title(). */
export const CUSTOM_TITLE_PRICE = 500
/** extra for a glowing custom title. Must match public._custom_title_price(). */
export const CUSTOM_TITLE_GLOW_PRICE = 100
export const customTitlePrice = (glow: boolean) => CUSTOM_TITLE_PRICE + (glow ? CUSTOM_TITLE_GLOW_PRICE : 0)
export const CUSTOM_TITLE_MAX = 9

/** Shown under "All" before "Show all": every legendary, a couple of epics and two free ones. */
export const FEATURED_AVATARS: AvatarItem[] = [
  ...AVATARS.filter((a) => a.rarity === 'legendary'),
  ...AVATARS.filter((a) => a.rarity === 'epic').slice(0, 2),
  ...AVATARS.filter((a) => a.price === 0).filter((_, i) => i % 6 === 0),
]

/** Shown before "Show all": the legendaries, the newest mythics and one epic. */
export const FEATURED_DECORATIONS: DecoItem[] = ['dec_sakura_tree', 'dec_clown_fiesta', 'dec_ink_blossom', 'dec_royal_throne', 'dec_frostbite', 'dec_kitsune']
  .map((id) => DECORATIONS.find((d) => d.id === id)!)

/* ---------- stickers ---------- */
export const STICKER_STATIC_PRICE = 20 // 0.20 tokens
export const STICKER_ANIM_PRICE = 40 // 0.40 tokens
const st = (id: string, text: string, shape: StaticShape, c1: string, c2: string, icon?: StickerIcon, name?: string): StickerItem =>
  ({ id: `stk_${id}`, kind: 'sticker', name: name ?? text, price: STICKER_STATIC_PRICE, rarity: 'common', anim: false, text, shape, c1, c2, ...(icon ? { icon } : {}) })
export const STATIC_STICKERS: StickerItem[] = [
  st('gg', 'GG', 'burst', '#c6ff3d', '#5fd400', 'star'),
  st('ez', 'EZ', 'pill', '#ffe14d', '#ff9f1c', 'crown'),
  st('w', 'W', 'circle', '#4ade80', '#0f9f5a'),
  st('l', 'L', 'circle', '#ff6b7d', '#c81e3a'),
  st('clutch', 'CLUTCH', 'shield', '#b394ff', '#6a3dff', 'bolt'),
  st('1v1', '1V1 ME', 'bubble', '#ffb24d', '#ff6a1f', undefined, '1v1 Me'),
  st('nt', 'NT', 'pill', '#6cc4ff', '#2563eb'),
  st('ggwp', 'GG WP', 'tag', '#5ff2d6', '#0ea5a0'),
  st('boxed', 'BOXED', 'tag', '#ffd166', '#f08c00', 'box', 'Boxed'),
  st('cracked', 'CRACKED', 'burst', '#ff7a7a', '#e11d48', 'bolt', 'Cracked'),
  st('sweaty', 'SWEATY', 'bubble', '#7de3ff', '#0891b2', 'drop', 'Sweaty'),
  st('cope', 'COPE', 'pill', '#ff9ad5', '#db2777', undefined, 'Cope'),
  st('lag', 'LAG!', 'tag', '#cbd5e1', '#64748b', 'wifi', 'Lag'),
  st('runit', 'RUN IT', 'bubble', '#d9ff6b', '#65a30d', undefined, 'Run It'),
  st('noshot', 'NO SHOT', 'burst', '#ffc061', '#ea580c', 'target', 'No Shot'),
  st('cooked', 'COOKED', 'circle', '#ffad5c', '#dc2626', 'flame', 'Cooked'),
  st('goat', 'GOAT', 'shield', '#ffe27a', '#d4a106', 'crown', 'GOAT'),
  st('rip', 'RIP', 'shield', '#d4d4d8', '#52525b', 'skull'),
]
const an = (code: string, name: string): StickerItem => ({ id: `stk_a_${code}`, kind: 'sticker', name, price: STICKER_ANIM_PRICE, rarity: 'rare', anim: true, code })
export const ANIMATED_STICKERS: StickerItem[] = [
  an('1f602', 'LOL'), an('1f923', 'ROFL'), an('1f62d', 'Crying'), an('1f480', 'Dead'), an('1f921', 'Clown'), an('1f60e', 'Too Cool'),
  an('1f644', 'Eye Roll'), an('1f92f', 'Mind Blown'), an('1f973', 'Party'), an('1f631', 'Scream'), an('1f62e', 'Shook'), an('1f92e', 'Sick'),
  an('1f4a9', 'Poop'), an('1f914', 'Thinking'), an('1f634', 'Sleepy'), an('1f97a', 'Please'), an('1f621', 'Rage'), an('1f608', 'Devil'),
  an('1f47b', 'Ghost'), an('1f4af', '100'), an('1f525', 'Fire'), an('1f44f', 'Clap'), an('1f440', 'Eyes'), an('1f4b8', 'Money Gone'),
  an('1fae1', 'Salute'), an('1f3c6', 'Trophy'), an('1f911', 'Rich'), an('1f62c', 'Awkward'), an('1f913', 'Nerd'), an('1fae0', 'Melting'),
]
export const STICKERS: StickerItem[] = [...STATIC_STICKERS, ...ANIMATED_STICKERS]
export const stickerById = (id: string | null | undefined) => (id ? STICKERS.find((x) => x.id === id) : undefined)

export const ITEMS: ShopItem[] = [...AVATARS, ...DECORATIONS, ...TITLES, ...STICKERS]
export const itemById = (id: string | null | undefined): ShopItem | undefined => (id ? ITEMS.find((i) => i.id === id) : undefined)

/** Chance weight of a wheel slot by rarity. Must match public._rarity_weight() in supabase/shop.sql. */
export const WEIGHT: Record<Rarity, number> = { common: 40, rare: 24, epic: 10, mythic: 6, legendary: 4 }

/** Cosmetics only. Contents rotate daily at 00:00 UTC (see WheelDef). */
export const WHEELS: WheelDef[] = [
  { id: 'wheel_starter', name: 'Starter Wheel', price: 100, tagline: 'Common & rare', color: '#35a2ff', rules: { common: 5, rare: 3 }, ownedRefund: 0 },
  { id: 'wheel_elite', name: 'Elite Wheel', price: 250, tagline: 'Rare, epic & a mythic', color: '#b06bff', rules: { rare: 4, epic: 3, mythic: 1 }, ownedRefund: 0 },
  { id: 'wheel_legend', name: 'Legend Wheel', price: 500, tagline: 'Epic, mythic & legendary', color: '#ffb547', rules: { epic: 3, mythic: 1, legendary: 4 }, ownedRefund: 100 },
]
export const wheelById = (id: string) => WHEELS.find((w) => w.id === id)
