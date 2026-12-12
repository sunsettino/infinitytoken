/**
 * Word filter for custom titles and match chat.
 * `npm run gen:shop` copies these lists into public.banned_words (supabase/shop_seed.sql), where the server
 * enforces them; this copy is used for instant feedback in the UI and by the local demo backend.
 * Matching ignores case, accents-free leetspeak (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s, !→i),
 * spaces/punctuation and repeated letters ("n1gggg3r", "f.a.g.g.o.t").
 *
 * CONTAINS: blocked anywhere inside a word. Only distinctive words that don't appear inside harmless ones.
 * EXACT: blocked only as a whole word (short words that are parts of normal words, e.g. "coon" in "raccoon").
 * Add words in lowercase, letters only.
 */
export const BANNED_CONTAINS = [
  // racial / ethnic slurs
  'nigger', 'nigga', 'niggah', 'negroes', 'wetback', 'beaner', 'chinky', 'raghead', 'towelhead', 'sandnigger', 'porchmonkey', 'junglebunny',
  // homophobic / transphobic slurs
  'faggot', 'fagot', 'tranny', 'shemale',
  // hate / extremism
  'hitler', 'heilhitler', 'siegheil', 'whitepower', 'whitepride', 'gaschamber', 'holocaustwasfake',
  // Italian slurs and blasphemy
  'frocio', 'froci', 'ricchione', 'culattone', 'negraccio', 'terrone', 'mongoloide', 'porcodio', 'porcoddio', 'diocane', 'diomerda', 'dioporco',
  'porcamadonna', 'madonnaputtana', 'diobestia', 'cristodio',
  // sexual insults
  'cunt', 'puttana', 'mignotta', 'whore', 'retarded',
]
export const BANNED_EXACT = [
  'nig', 'nigs', 'negro', 'negri', 'negra', 'negre', 'coon', 'coons', 'kike', 'kikes', 'spic', 'spics', 'chink', 'chinks', 'gook', 'gooks', 'jap', 'japs',
  'fag', 'fags', 'dyke', 'dykes', 'nazi', 'nazis', 'kkk', 'paki', 'pakis', 'retard', 'retards', 'zingaro', 'zingari', 'zingara', 'troia', 'troie', 'slut',
]
/** Titles can't impersonate staff or the site. */
export const RESERVED_TITLES = ['owner', 'admin', 'admins', 'mod', 'mods', 'moderator', 'staff', 'support', 'official', 'clutchvs', 'system']

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i', '|': 'i' }
/** Must match public._mod_norm() in supabase/shop.sql. */
export const normalize = (s: string) => [...s.toLowerCase()].map((c) => LEET[c] ?? c).join('').replace(/[^a-z]/g, '')
const collapse = (s: string) => s.replace(/(.)\1+/g, '$1')

function wordIsBanned(n: string) {
  if (!n) return false
  const c = collapse(n)
  return BANNED_CONTAINS.some((w) => n.includes(w) || c.includes(collapse(w))) || BANNED_EXACT.some((w) => n === w || (collapse(w).length >= 3 && c === collapse(w)))
}

/** true if the text has a banned word (whole text and each word are checked). */
export const hasBanned = (text: string) => wordIsBanned(normalize(text)) || text.split(/\s+/).some((t) => wordIsBanned(normalize(t)))

/** Replaces banned words with asterisks (used for chat), also when spelled across words ("porco dio").
 *  Must match public._mod_censor() in supabase/shop.sql. */
export function censor(text: string) {
  const toks = text.split(' ')
  const hit = toks.map(() => false)
  const bad = (i: number, j: number) => j >= i && wordIsBanned(normalize(toks.slice(i, j + 1).join('')))
  for (let i = 0; i < toks.length; i++) {
    for (let j = i; j < Math.min(i + 8, toks.length); j++) {
      // only the smallest run of words that spells it, so "you n1gg3r" hides one word, not two
      if (bad(i, j) && !bad(i + 1, j) && !bad(i, j - 1)) for (let k = i; k <= j; k++) hit[k] = true
    }
  }
  return toks.map((t, i) => (hit[i] ? '*'.repeat([...t].length) : t)).join(' ')
}

/** Why a custom title isn't valid, or null if it's fine. Must match public.buy_custom_title(). */
export function titleProblem(text: string): string | null {
  const t = text.trim()
  if (!t) return 'Write your title.'
  if (t.length > 9) return 'Max 9 characters.'
  if (!/^[A-Za-z0-9 #!?._-]+$/.test(t)) return 'Use letters, numbers, spaces and # ! ? . _ - only.'
  if (hasBanned(t)) return 'That word is not allowed.'
  if (RESERVED_TITLES.includes(normalize(t))) return 'That title is reserved.'
  return null
}
export const isHexColor = (c: string) => /^#[0-9a-fA-F]{6}$/.test(c)
