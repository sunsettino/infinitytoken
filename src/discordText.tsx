import { Fragment, useState, type ReactNode } from 'react'
import type { DiscordMentions } from './types'

/* Discord message text → React (no raw HTML, so nothing from Discord can run on the site).
   Blocks: # ## ### headings, -# small text, > and >>> quotes, - * 1. lists, ``` code blocks.
   Inline: ***bold italic*** **bold** *italic* _italic_ __underline__ ~~strike~~ ||spoiler|| `code`, links (plain, <…>, [text](url)),
   <@user> <@&role> <#channel> @everyone, custom emoji <:name:id>, timestamps <t:unix:R>, \escapes. */

type Ctx = { m: DiscordMentions; key: { n: number } }
const k = (c: Ctx) => `d${c.key.n++}`
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : null)
const ExtLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" className="dc-link">{children}</a>
)

function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false)
  return (
    <span className={`dc-spoiler ${shown ? 'shown' : ''}`} role="button" tabIndex={0} aria-label={shown ? undefined : 'Spoiler, click to show'}
      onClick={() => setShown(true)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setShown(true) }}>
      {children}
    </span>
  )
}

/* ---------- timestamps <t:unix:style> ---------- */
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]]
function relative(sec: number) {
  const diff = sec - Date.now() / 1000
  const [unit, size] = UNITS.find(([, s]) => Math.abs(diff) >= s) ?? ['second', 1]
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(Math.round(diff / size), unit)
}
function stamp(sec: number, style = 'f') {
  const d = new Date(sec * 1000)
  const o: Record<string, Intl.DateTimeFormatOptions> = {
    t: { timeStyle: 'short' }, T: { timeStyle: 'medium' }, d: { dateStyle: 'short' }, D: { dateStyle: 'long' },
    f: { dateStyle: 'long', timeStyle: 'short' }, F: { dateStyle: 'full', timeStyle: 'short' },
  }
  return style === 'R' ? relative(sec) : d.toLocaleString(undefined, o[style] ?? o.f)
}

/* ---------- inline ---------- */
type Rule = { re: RegExp; render: (m: RegExpExecArray, c: Ctx) => ReactNode }
const RULES: Rule[] = [
  { re: /\\([^A-Za-z0-9\s])/, render: (m) => m[1] },
  { re: /``([^`\n]+?)``|`([^`\n]+)`/, render: (m, c) => <code key={k(c)} className="dc-code">{m[1] ?? m[2]}</code> },
  { re: /<(a?):(\w{2,32}):(\d{5,25})>/, render: (m, c) => (
    <img key={k(c)} className="dc-emoji" alt={`:${m[2]}:`} title={`:${m[2]}:`} loading="lazy"
      src={`https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'webp'}?size=48`} />) },
  { re: /<t:(-?\d{1,13})(?::([tTdDfFR]))?>/, render: (m, c) => (
    <time key={k(c)} className="dc-time" dateTime={new Date(Number(m[1]) * 1000).toISOString()} title={stamp(Number(m[1]), 'F')}>{stamp(Number(m[1]), m[2])}</time>) },
  { re: /<@!?(\d{5,25})>/, render: (m, c) => <span key={k(c)} className="dc-mention">@{c.m.users?.[m[1]] ?? 'user'}</span> },
  { re: /<@&(\d{1,25})>/, render: (m, c) => {
    const r = c.m.roles?.[m[1]]
    return <span key={k(c)} className="dc-mention" style={r?.color ? { color: r.color, background: `${r.color}26` } : undefined}>@{r?.name ?? 'role'}</span>
  } },
  { re: /<#(\d{5,25})>/, render: (m, c) => <span key={k(c)} className="dc-mention">#{c.m.channels?.[m[1]] ?? 'channel'}</span> },
  { re: /@(everyone|here)\b/, render: (m, c) => <span key={k(c)} className="dc-mention">@{m[1]}</span> },
  { re: /\[([^[\]\n]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/, render: (m, c) => <ExtLink key={k(c)} href={m[2]}>{inline(m[1], c)}</ExtLink> },
  { re: /<(https?:\/\/[^\s>]+)>/, render: (m, c) => <ExtLink key={k(c)} href={m[1]}>{m[1]}</ExtLink> },
  { re: /https?:\/\/[^\s<]+[^\s<.,:;"')\]!?*_~|]/, render: (m, c) => <ExtLink key={k(c)} href={m[0]}>{m[0]}</ExtLink> },
  { re: /\*\*\*(?=\S)([\s\S]+?)\*\*\*/, render: (m, c) => <strong key={k(c)}><em>{inline(m[1], c)}</em></strong> },
  { re: /\*\*(?=\S)([\s\S]+?)\*\*/, render: (m, c) => <strong key={k(c)}>{inline(m[1], c)}</strong> },
  { re: /__(?=\S)([\s\S]+?)__/, render: (m, c) => <u key={k(c)}>{inline(m[1], c)}</u> },
  { re: /~~(?=\S)([\s\S]+?)~~/, render: (m, c) => <s key={k(c)}>{inline(m[1], c)}</s> },
  { re: /\|\|([\s\S]+?)\|\|/, render: (m, c) => <Spoiler key={k(c)}>{inline(m[1], c)}</Spoiler> },
  { re: /\*(?![\s*])([^*\n]+?)\*/, render: (m, c) => <em key={k(c)}>{inline(m[1], c)}</em> },
  { re: /(?<![A-Za-z0-9])_(?!_)([^_\n]+?)_(?![A-Za-z0-9])/, render: (m, c) => <em key={k(c)}>{inline(m[1], c)}</em> },
]

function inline(text: string, c: Ctx): ReactNode[] {
  const out: ReactNode[] = []
  let rest = text
  while (rest) {
    let best: { m: RegExpExecArray; rule: Rule } | null = null
    for (const rule of RULES) {
      const m = rule.re.exec(rest)
      if (m && (!best || m.index < best.m.index)) best = { m, rule }
      if (best?.m.index === 0) break
    }
    if (!best) { out.push(rest); break }
    if (best.m.index > 0) out.push(rest.slice(0, best.m.index))
    out.push(best.rule.render(best.m, c))
    rest = rest.slice(best.m.index + best.m[0].length)
  }
  return out
}

/* ---------- blocks ---------- */
function lines(text: string, c: Ctx): ReactNode[] {
  const out: ReactNode[] = []
  const ls = text.split('\n')
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]
    let m: RegExpExecArray | null
    if (l.startsWith('>>> ')) {
      out.push(<blockquote key={k(c)} className="dc-quote">{lines([l.slice(4), ...ls.slice(i + 1)].join('\n'), c)}</blockquote>)
      break
    }
    if (/^> ?/.test(l) && (l.startsWith('> ') || l === '>')) {
      const q: string[] = []
      while (i < ls.length && (ls[i].startsWith('> ') || ls[i] === '>')) q.push(ls[i++].replace(/^> ?/, ''))
      i--
      out.push(<blockquote key={k(c)} className="dc-quote">{lines(q.join('\n'), c)}</blockquote>)
    } else if ((m = /^(#{1,3}) (.+)$/.exec(l))) {
      const H = (`h${m[1].length + 2}`) as 'h3' | 'h4' | 'h5'
      out.push(<H key={k(c)} className={`dc-h dc-h${m[1].length}`}>{inline(m[2], c)}</H>)
    } else if ((m = /^-# (.+)$/.exec(l))) {
      out.push(<small key={k(c)} className="dc-sub">{inline(m[1], c)}</small>)
    } else if (/^\s*[-*] \S/.test(l) || /^\s*\d{1,3}\. \S/.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items: string[] = []
      const re = ordered ? /^\s*\d{1,3}\. (.*)$/ : /^\s*[-*] (.*)$/
      while (i < ls.length && re.test(ls[i])) items.push(re.exec(ls[i++])![1])
      i--
      const L = ordered ? 'ol' : 'ul'
      out.push(<L key={k(c)} className="dc-list">{items.map((it) => <li key={k(c)}>{inline(it, c)}</li>)}</L>)
    } else if (l.trim() === '') {
      out.push(<div key={k(c)} className="dc-gap" aria-hidden="true" />)
    } else {
      out.push(<div key={k(c)} className="dc-line">{inline(l, c)}</div>)
    }
  }
  return out
}

/** Discord-formatted text (message content, embed descriptions and fields) */
export function DiscordText({ text, mentions = {}, className = '' }: { text: string; mentions?: DiscordMentions; className?: string }) {
  const c: Ctx = { m: mentions, key: { n: 0 } }
  const parts: ReactNode[] = []
  const re = /```(?:([\w+#-]{1,20})\n)?([\s\S]*?)```/g
  let last = 0, m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(<Fragment key={k(c)}>{lines(text.slice(last, m.index).replace(/\n$/, ''), c)}</Fragment>)
    parts.push(<pre key={k(c)} className="dc-pre"><code>{m[2].replace(/\n$/, '')}</code></pre>)
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(<Fragment key={k(c)}>{lines(text.slice(last).replace(/^\n/, ''), c)}</Fragment>)
  return <div className={`dc-text ${className}`}>{parts}</div>
}

export { safeUrl }
