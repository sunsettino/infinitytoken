/**
 * Shop catalog — single source of truth.
 * `npm run gen:shop` turns this file into supabase/migrations/007_shop_seed.sql (prices live server-side).
 * Prices are in cents. Keep ids stable: users own items by id.
 *
 * Avatar art: DiceBear styles with CC0 licence (lorelei, notionists, open-peeps, pixel-art, thumbs)
 * and bottts ("free for personal and commercial use", Pablo Stanley).
 * Decorations: animated GIFs supplied by the site owner (public/decorations/).
 */
/** 'special' = hand-picked image avatars, 'fan' = avatars drawn by fans (both: fixed price, not in the rarity filter; only special has a 1% wheel slot) */
export type Rarity = 'common' | 'rare' | 'epic' | 'mythic' | 'legendary' | 'special' | 'fan'
export type AvatarStyle = 'lorelei' | 'thumbs' | 'special' | 'fan'

/** file = image in public/avatars (special avatars); otherwise the art is drawn from style + seed */
export interface AvatarItem { id: string; kind: 'avatar'; name: string; price: number; rarity: Rarity; style: AvatarStyle; seed: string; bg: string; file?: string }
/** file = animated image in public/decorations, square, drawn at 120% of the avatar and centred on it */
export interface DecoItem { id: string; kind: 'decoration'; name: string; price: number; rarity: Rarity; file: string }
/** Profile title (tag) shown under the username. listPrice = original price when on sale. */
export interface TitleItem { id: string; kind: 'title'; name: string; price: number; rarity: Rarity; color: string; glow: boolean; listPrice?: number }
/**
 * Chat sticker: bought once, then sent in match chats as often as you like.
 * Static = emoji pack supplied by the site owner, one transparent WebP each in public/stickers (e-*.webp).
 * Animated = meme GIFs supplied by the site owner, stored as small animated WebP in public/stickers.
 */
export type StaticShape = 'burst' | 'pill' | 'shield' | 'bubble' | 'circle' | 'tag'
export type StickerIcon = 'crown' | 'skull' | 'bolt' | 'target' | 'flame' | 'wifi' | 'box' | 'drop' | 'star'
export interface StickerItem {
  id: string; kind: 'sticker'; name: string; price: number; rarity: Rarity; anim: boolean
  /** static art */ text?: string; shape?: StaticShape; c1?: string; c2?: string; icon?: StickerIcon
  /** image: file name in public/stickers */ file?: string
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

export const RARITY_COLOR: Record<Rarity, string> = { common: '#8c93a8', rare: '#35a2ff', epic: '#b06bff', mythic: '#ff4d6a', legendary: '#ffb547', special: '#4ade80', fan: '#f472b6' }
/** avatar prices */
const PRICE: Record<Rarity, number> = { common: 50, rare: 100, epic: 200, mythic: 275, legendary: 350, special: 500, fan: 250 }
/** decoration prices: common 1.00 · rare 2.00 · epic 3.00 · mythic 4.00 · legendary 5.50 */
const DECO_PRICE: Record<Rarity, number> = { common: 100, rare: 200, epic: 300, mythic: 400, legendary: 550, special: 550, fan: 550 }

const BGS = ['ff7a59', '5b7cfa', '9b5de5', 'f15bb5', '00bbf9', '00c49a', 'fee440', 'ef476f', '3a86ff', 'ff9f1c', '2ec4b6', 'e63946']
const NAMES = ['Blaze', 'Nova', 'Echo', 'Viper', 'Ghost', 'Rogue', 'Zen', 'Frost', 'Jinx', 'Onyx']
const STYLES: { style: AvatarStyle; label: string; rarities: Rarity[] }[] = [
  { style: 'thumbs', label: 'Thumb', rarities: ['common', 'common', 'common', 'common', 'common', 'common', 'rare', 'rare', 'rare', 'mythic'] },
  { style: 'lorelei', label: 'Lorelei', rarities: ['common', 'common', 'common', 'rare', 'rare', 'rare', 'epic', 'epic', 'mythic', 'legendary'] },
]
/** First two of each style are free so every new player can personalise their profile. */
const FREE_PER_STYLE = 2

const GENERATED_AVATARS: AvatarItem[] = STYLES.flatMap((s, si) =>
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

/** Special avatars: images in public/avatars, all 5 tokens. Name = file name. */
export const SPECIAL_PRICE = 500
/** file = public/avatars/<file>.webp; name = display name (capitalised, first name + surname where there is one) */
const special = (file: string, bg: string, name: string): AvatarItem =>
  ({ id: `av_special_${file.replace(/-/g, '_')}`, kind: 'avatar', name, price: SPECIAL_PRICE, rarity: 'special', style: 'special', seed: file, bg, file: `${file}.webp` })
/** order = order added (the last 6 are the "newest" shown in the featured view) */
export const SPECIAL_AVATARS: AvatarItem[] = [
  special('jackson', '1f6feb', 'Michael Jackson'), special('lamine', 'b91c1c', 'Lamine Yamal'), special('neymar', '0f9f5a', 'Neymar Jr'),
  special('billie-eilish', '9b5de5', 'Billie Eilish'), special('khabib', '00bbf9', 'Khabib'), special('kobe', '7c3aed', 'Kobe Bryant'),
  special('mcgregor', 'ff7a1a', 'Conor McGregor'), special('kai', '0ea5e9', 'Kai'), special('messi', 'e11d48', 'Lionel Messi'),
  special('chicken', '14b8a6', 'Chicken'), special('drake', '6d28d9', 'Drake'), special('flopper', '0284c7', 'Flopper'),
  special('spider-man', '2563eb', 'Spider-Man'), special('witch', 'a21caf', 'Witch'),
  special('it', '160000', 'IT'), special('peter-parker', '72614c', 'Peter Parker'), special('kaka', '1d0308', 'Kaká'),
  special('ellie', 'a27927', 'Ellie Williams'), special('mclovin', '5d95d0', 'McLovin'), special('minion', '0d9e97', 'Minion'),
  special('travis-scott', '4a0476', 'Travis Scott'), special('deer', 'ade4f2', 'Deer'), special('grinch', '83c241', 'The Grinch'),
  special('ghostface', '1c2011', 'Ghostface'), special('gengar', '8c02c1', 'Gengar'), special('white-bear', '95cbf9', 'White Bear'),
  special('pikachu', '004cab', 'Pikachu'), special('kowalski', '5aeefe', 'Kowalski'), special('spongebob', '0152ad', 'SpongeBob'),
  special('kung-fu-panda', 'ce2f23', 'Kung Fu Panda'), special('puss-in-boots', '005c68', 'Puss in Boots'), special('curious-george', 'afe23a', 'Curious George'),
  special('twilight-sparkle', '4b207a', 'Twilight Sparkle'), special('jake', '2c358f', 'Jake the Dog'), special('perry', '0d6e73', 'Perry the Platypus'),
  special('rick', '4f257a', 'Rick Sanchez'), special('charlie', '263583', 'Charlie'), special('stewie', '00338d', 'Stewie Griffin'),
  special('kaneki', '7e9ab3', 'Ken Kaneki'), special('rabbid', '481a92', 'Rabbid'),
  special('venom', '340412', 'Venom'), special('goblin', '471275', 'Goblin'), special('silver-surfer', '1a1a1a', 'Silver Surfer'),
  special('baldwin-iv', '262b31', 'Baldwin IV'), special('achilles', '582816', 'Icarus'),
  special('robin', '3d034c', 'Robin'), special('red', '0052b0', 'Red'), special('joker', '3b1b52', 'Joker'),
  special('shadow', '5c89a2', 'Shadow'), special('sukuna', '01526c', 'Ryomen Sukuna'),
]

/** Fan avatars: drawn by the community, images in public/avatars (fan-<name>.webp), 2.50 tokens each. Never in wheels. */
export const FAN_PRICE = 250
const fan = (file: string, bg: string, name: string): AvatarItem =>
  ({ id: `av_fan_${file.replace(/-/g, '_')}`, kind: 'avatar', name, price: FAN_PRICE, rarity: 'fan', style: 'fan', seed: file, bg, file: `fan-${file}.webp` })
export const FAN_AVATARS: AvatarItem[] = [
  fan('edward', '0585b5', 'Edward'), fan('scarlett', 'a811bb', 'Scarlett'),
]

export const AVATARS: AvatarItem[] = [...GENERATED_AVATARS, ...SPECIAL_AVATARS, ...FAN_AVATARS]

const deco = (id: string, name: string, rarity: Rarity, file: string): DecoItem => ({ id, kind: 'decoration', name, rarity, price: DECO_PRICE[rarity], file })
export const DECORATIONS: DecoItem[] = [
  deco('dec_neon_arcs', 'Neon Arcs', 'common', 'neon-arcs.gif'),
  deco('dec_sticker_party', 'Sticker Party', 'common', 'sticker-party.gif'),
  deco('dec_golden_crown', 'Golden Crown', 'common', 'golden-crown.gif'),
  deco('dec_flower_doodles', 'Flower Doodles', 'common', 'flower-doodles.gif'),
  deco('dec_heads_up', 'Heads Up', 'common', 'heads-up.gif'),
  deco('dec_shadow_burst', 'Shadow Burst', 'common', 'shadow-burst.gif'),
  deco('dec_pastel_web', 'Pastel Web', 'rare', 'pastel-web.gif'),
  deco('dec_void_beast', 'Void Beast', 'rare', 'void-beast.gif'),
  deco('dec_heartbeat', 'Heartbeat', 'rare', 'heartbeat.gif'),
  deco('dec_ggez', 'GGEZ', 'rare', 'ggez.gif'),
  deco('dec_lilac_flow', 'Lilac Flow', 'rare', 'lilac-flow.gif'),
  deco('dec_aqua_flow', 'Aqua Flow', 'rare', 'aqua-flow.gif'),
  deco('dec_big_question', 'Big Question', 'rare', 'big-question.gif'),
  deco('dec_sparkle_burst', 'Sparkle Burst', 'rare', 'sparkle-burst.gif'),
  deco('dec_autumn_branch', 'Autumn Branch', 'rare', 'autumn-branch.gif'),
  deco('dec_kitsune', 'Kitsune', 'epic', 'kitsune.gif'),
  deco('dec_fairy_lights', 'Fairy Lights', 'epic', 'fairy-lights.gif'),
  deco('dec_black_widow', 'Black Widow', 'epic', 'black-widow.gif'),
  deco('dec_lovestruck', 'Lovestruck', 'epic', 'lovestruck.gif'),
  deco('dec_golden_hex', 'Golden Hex', 'epic', 'golden-hex.gif'),
  deco('dec_oni_mask', 'Oni Mask', 'epic', 'oni-mask.gif'),
  deco('dec_cat_ears', 'Cat Ears', 'epic', 'cat-ears.gif'),
  deco('dec_crimson_web', 'Crimson Web', 'epic', 'crimson-web.gif'),
  deco('dec_wildfire', 'Wildfire', 'mythic', 'wildfire.gif'),
  deco('dec_royal_throne', 'Royal Throne', 'mythic', 'royal-throne.gif'),
  deco('dec_frostbite', 'Frostbite', 'mythic', 'frostbite.gif'),
  deco('dec_angel_and_devil', 'Angel & Devil', 'mythic', 'angel-and-devil.gif'),
  deco('dec_fangs', 'Fangs', 'mythic', 'fangs.gif'),
  deco('dec_rage_mode', 'Rage Mode', 'mythic', 'rage-mode.gif'),
  deco('dec_reaper_scythe', 'Reaper Scythe', 'mythic', 'reaper-scythe.gif'),
  deco('dec_moonlit_crows', 'Moonlit Crows', 'mythic', 'moonlit-crows.gif'),
  deco('dec_blood_moon', 'Blood Moon', 'mythic', 'blood-moon.gif'),
  deco('dec_ink_blossom', 'Ink Blossom', 'legendary', 'ink-blossom.gif'),
  deco('dec_sakura_tree', 'Sakura Tree', 'legendary', 'sakura-tree.gif'),
  deco('dec_clown_fiesta', 'Clown Fiesta', 'legendary', 'clown-fiesta.gif'),
  deco('dec_angel_wings', 'Angel Wings', 'legendary', 'angel-wings.gif'),
  deco('dec_twin_katanas', 'Twin Katanas', 'legendary', 'twin-katanas.gif'),
  deco('dec_sakura_blade', 'Sakura Blade', 'legendary', 'sakura-blade.gif'),
  deco('dec_shattered_butterfly', 'Shattered Butterfly', 'legendary', 'shattered-butterfly.gif'),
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

/** Rarest first: special, legendary, mythic, epic, rare, common. */
export const RARITY_RANK: Record<Rarity, number> = { special: 0, fan: 1, legendary: 2, mythic: 3, epic: 4, rare: 5, common: 6 }
/** Sorts by rarity (rarest first); within a rarity, paid before free, otherwise catalog order. */
export const byRarity = <T extends { rarity: Rarity; price: number }>(items: T[]): T[] =>
  items.map((it, i) => ({ it, i }))
    .sort((a, b) => RARITY_RANK[a.it.rarity] - RARITY_RANK[b.it.rarity] || Number(a.it.price === 0) - Number(b.it.price === 0) || a.i - b.i)
    .map((x) => x.it)

/** Shown under "All" before "Show all": 12 avatars, the 7 newest specials plus a few of each top rarity and a free one (fan avatars only under "Show all"). */
export const FEATURED_AVATARS: AvatarItem[] = byRarity([
  ...SPECIAL_AVATARS.slice(-7).reverse(),
  ...AVATARS.filter((a) => a.rarity === 'legendary').slice(0, 1),
  ...AVATARS.filter((a) => a.rarity === 'mythic').slice(0, 2),
  ...AVATARS.filter((a) => a.rarity === 'epic').slice(0, 1),
  ...AVATARS.filter((a) => a.price === 0).slice(0, 1),
]).slice(0, 12)

/** Shown before "Show all": 12 decorations, the newest ones from legendary down. */
export const FEATURED_DECORATIONS: DecoItem[] = ['dec_angel_wings', 'dec_twin_katanas', 'dec_sakura_blade', 'dec_shattered_butterfly', 'dec_reaper_scythe', 'dec_blood_moon', 'dec_fangs',
  'dec_oni_mask', 'dec_cat_ears', 'dec_crimson_web', 'dec_ggez', 'dec_sparkle_burst']
  .map((id) => DECORATIONS.find((d) => d.id === id)!)

/* ---------- stickers ---------- */
export const STICKER_STATIC_PRICE = 20 // 0.20 tokens
export const STICKER_ANIM_PRICE = 40 // 0.40 tokens
/** static stickers: the owner's emoji pack, cut into one transparent WebP each (public/stickers/e-*.webp) */
const em = (slug: string, name: string): StickerItem =>
  ({ id: `stk_e_${slug.replace(/-/g, '_')}`, kind: 'sticker', name, price: STICKER_STATIC_PRICE, rarity: 'common', anim: false, file: `e-${slug}.webp` })
export const STATIC_STICKERS: StickerItem[] = [
  em('shut-the-duck-up', 'Shut The Duck Up'), em('bruh', 'Bruh'), em('banana-style', 'Banana Style'), em('deal-with-it', 'Deal With It'), em('im-busy', "I'm Busy"), em('boba-duck', 'Boba Duck'),
  em('good-vibes', 'Good Vibes'), em('lol', 'LOL'), em('nope', 'Nope'), em('king-duck', 'King Duck'), em('boo', 'Boo!'), em('boom', 'Boom!'),
  em('chill', 'Chill'), em('pizza-time', 'Pizza Time!'), em('what', 'What?!'), em('zzz', 'Zzz'), em('rage-mode', 'Rage Mode'), em('thug-life', 'Thug Life'),
  em('duck-life', 'Duck Life'), em('peace', 'Peace'), em('huh', 'Huh?'), em('just-roll-with-it', 'Just Roll With It'), em('good-trip', 'Good Trip'), em('sus', 'Sus'),
  em('hype', 'Hype'), em('i-see-you', 'I See You'), em('love-cat', 'Love Cat'), em('pixel-heart', 'Pixel Heart'), em('game-on', 'Game On'), em('cool-duck', 'Cool Duck'),
  em('heart-cat', 'Heart Cat'), em('oops', 'Oops!'), em('vortex', 'Vortex'), em('wtf', 'WTF?!'), em('crying-cat', 'Crying Cat'), em('meh', 'Meh...'),
  em('spicy', 'Spicy'), em('magic', 'Magic'), em('skull', 'Skull'), em('pixel-shades', 'Pixel Shades'), em('loading', 'Loading...'), em('censored', 'Censored'),
  em('skip', 'Skip'), em('poop', 'Poop'), em('hang-loose', 'Hang Loose'), em('pixel-question', 'Question'), em('heartbroken', 'Heartbroken'), em('neon-crown', 'Neon Crown'),
]
const an = (slug: string, name: string): StickerItem =>
  ({ id: `stk_m_${slug.replace(/-/g, '_')}`, kind: 'sticker', name, price: STICKER_ANIM_PRICE, rarity: 'rare', anim: true, file: `${slug}.webp` })
/** files in public/stickers (animated WebP, max 200px, made from the owner's GIFs) */
export const ANIMATED_STICKERS: StickerItem[] = [
  an('heh', 'Heh'), an('smug', 'Smug'), an('cliantinoo', 'Shocked'), an('cringe', 'Cringe'), an('giggity', 'Giggity'), an('suspect', 'Not Sure'),
  an('hmm-cat', 'Hmm Cat'), an('hmm-dog', 'Hmm Dog'), an('dance', 'Dance'), an('walk-away', 'Walk Away'), an('omegle-kid', 'Confused'), an('dramatic', 'Dramatic'),
  an('peeking', 'Peeking'), an('power-up', 'Power Up'), an('sigh', 'Sigh'), an('you-like-krabby', 'You Like?'), an('creepy-smile', 'Creepy Smile'),
]
export const STICKERS: StickerItem[] = [...STATIC_STICKERS, ...ANIMATED_STICKERS]
export const stickerById = (id: string | null | undefined) => (id ? STICKERS.find((x) => x.id === id) : undefined)

export const ITEMS: ShopItem[] = [...AVATARS, ...DECORATIONS, ...TITLES, ...STICKERS]
export const itemById = (id: string | null | undefined): ShopItem | undefined => (id ? ITEMS.find((i) => i.id === id) : undefined)

/**
 * Chance weight of a wheel slot by rarity. Must match public._rarity_weight() in supabase/shop.sql.
 * Scaled by 33 so the Legend Wheel's special slot is exactly 1%: (3×330 + 198 + 3×132) = 1584, + 16 = 1600 → 16/1600.
 */
export const WEIGHT: Record<Rarity, number> = { common: 1320, rare: 792, epic: 330, mythic: 198, legendary: 132, special: 16, fan: 0 } // fan: never in wheels

/** Cosmetics only. Contents rotate daily at 00:00 UTC (see WheelDef). */
export const WHEELS: WheelDef[] = [
  { id: 'wheel_starter', name: 'Starter Wheel', price: 100, tagline: 'Common & rare', color: '#35a2ff', rules: { common: 5, rare: 3 }, ownedRefund: 0 },
  { id: 'wheel_elite', name: 'Elite Wheel', price: 250, tagline: 'Rare, epic & a mythic', color: '#b06bff', rules: { rare: 4, epic: 3, mythic: 1 }, ownedRefund: 0 },
  { id: 'wheel_legend', name: 'Legend Wheel', price: 500, tagline: 'Epic, mythic, legendary & a 1% special', color: '#ffb547', rules: { epic: 3, mythic: 1, legendary: 3, special: 1 }, ownedRefund: 100 },
]
export const wheelById = (id: string) => WHEELS.find((w) => w.id === id)
