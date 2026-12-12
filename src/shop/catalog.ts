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
export type ShopItem = AvatarItem | DecoItem | TitleItem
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

export const ITEMS: ShopItem[] = [...AVATARS, ...DECORATIONS, ...TITLES]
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
