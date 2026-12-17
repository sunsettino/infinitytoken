import { useEffect, useState } from 'react'
import { api } from '../api'
import { SOCIALS } from '../config'
import { DiscordText, safeUrl } from '../discordText'
import { ago, errMsg, useLive } from '../lib'
import type { Announcement, AnnouncementAttachment, AnnouncementEmbed } from '../types'

/* Info → Announcements: the Discord announcements channel, as posts (updated every minute by the server). */

const DiscordLogo = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 2.8l-.7 1.3a18.3 18.3 0 0 0-5.4 0l-.7-1.3a19.7 19.7 0 0 0-4.9 1.6C.5 9-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-1.9-.9l.4-.3c3.9 1.8 8.2 1.8 12.1 0l.4.3c-.6.4-1.2.7-1.9.9l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z" /></svg>
)
const fullDate = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })
const sizeOf = (n: number | null) => (n == null ? '' : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`)
const hex = (n: number | null) => (n == null ? null : `#${n.toString(16).padStart(6, '0')}`)

export default function Announcements() {
  const first = useLive(() => api.announcements(), [], [] as Announcement[])
  const [older, setOlder] = useState<Announcement[]>([])
  const [more, setMore] = useState<'idle' | 'busy' | 'end'>('idle')
  const [moreErr, setMoreErr] = useState('')
  const posts = [...first.data, ...older.filter((o) => !first.data.some((f) => f.id === o.id))]
  useEffect(() => { if (first.data.length < 20) setMore('end') }, [first.data.length])
  const loadMore = async () => {
    const last = posts[posts.length - 1]
    if (!last) return
    setMore('busy'); setMoreErr('')
    try {
      const page = await api.announcements(last.created_at)
      setOlder((o) => [...o, ...page])
      setMore(page.length < 20 ? 'end' : 'idle')
    } catch (e) { setMoreErr(errMsg(e)); setMore('idle') }
  }
  return (
    <div className="ann">
      <header className="ann-head">
        <h1>Announcements <span aria-hidden="true">📣</span></h1>
        {SOCIALS.discord && <a className="btn btn-outline ann-discord" href={SOCIALS.discord} target="_blank" rel="noopener noreferrer"><DiscordLogo /> Join the Discord</a>}
      </header>
      {first.loading && !posts.length ? (
        <div className="ann-list">{[0, 1].map((i) => <div key={i} className="ann-post ann-skel" aria-hidden="true"><span /><div><i /><i /><i /></div></div>)}</div>
      ) : first.error && !posts.length ? (
        <div className="card ann-empty"><b>Couldn't load the announcements</b><span className="muted small">{first.error}</span></div>
      ) : !posts.length ? (
        <div className="card ann-empty"><span className="ann-empty-ico" aria-hidden="true">📣</span><b>No announcements yet</b><span className="muted small">News, cups and updates from our Discord show up here.</span></div>
      ) : (
        <ol className="ann-list">
          {posts.map((p) => <li key={p.id}><Post p={p} /></li>)}
        </ol>
      )}
      {posts.length > 0 && more !== 'end' && (
        <div className="ann-more">
          {moreErr && <p className="form-error">{moreErr}</p>}
          <button className="btn btn-ghost" disabled={more === 'busy'} onClick={loadMore}>{more === 'busy' ? 'Loading…' : 'Show older posts'}</button>
        </div>
      )}
    </div>
  )
}

function Post({ p }: { p: Announcement }) {
  const [avatarOk, setAvatarOk] = useState(true)
  const media = p.attachments.filter((a) => a.url && /^(image|video)\//.test(a.content_type ?? ''))
  const files = p.attachments.filter((a) => !media.includes(a))
  return (
    <article className="ann-post">
      {p.author_avatar && avatarOk
        ? <img className="ann-av" src={p.author_avatar} alt="" width={44} height={44} loading="lazy" onError={() => setAvatarOk(false)} />
        : <span className="ann-av ann-av-fallback" aria-hidden="true">{p.author_name.slice(0, 1).toUpperCase()}</span>}
      <div className="ann-body">
        <header className="ann-meta">
          <b className="ann-name">{p.author_name}</b>
          <time className="ann-when" dateTime={p.created_at} title={fullDate(p.created_at)}>{ago(p.created_at)}</time>
          {p.edited_at && <small className="ann-edited" title={`Edited ${fullDate(p.edited_at)}`}>(edited)</small>}
        </header>
        {p.content && <DiscordText text={p.content} mentions={p.mentions} />}
        {media.length > 0 && <Media items={media} />}
        {files.length > 0 && (
          <div className="ann-files">
            {files.map((f) => f.url
              ? <a key={f.id} className="ann-file" href={f.url} target="_blank" rel="noopener noreferrer">📎 <span>{f.filename}</span><small className="muted">{sizeOf(f.size)}</small></a>
              : <span key={f.id} className="ann-file off" title="Too big to show here: open it on Discord">📎 <span>{f.filename}</span><small className="muted">on Discord</small></span>)}
          </div>
        )}
        {p.embeds.map((e, i) => <Embed key={i} e={e} mentions={p.mentions} />)}
      </div>
    </article>
  )
}

function Media({ items }: { items: AnnouncementAttachment[] }) {
  return (
    <div className={`ann-media n${Math.min(items.length, 4)}`}>
      {items.slice(0, 4).map((a, i) => <MediaItem key={a.id} a={a} more={i === 3 && items.length > 4 ? items.length - 4 : 0} />)}
    </div>
  )
}
function MediaItem({ a, more }: { a: AnnouncementAttachment; more: number }) {
  const [hidden, setHidden] = useState(!!a.spoiler)
  const ratio = a.width && a.height ? `${a.width} / ${a.height}` : undefined
  const isVideo = (a.content_type ?? '').startsWith('video/')
  return (
    <div className={`ann-m ${hidden ? 'spoiler' : ''}`} style={{ aspectRatio: ratio }}>
      {isVideo
        ? <video src={a.url!} controls preload="metadata" playsInline />
        : <a href={a.url!} target="_blank" rel="noopener noreferrer" tabIndex={hidden ? -1 : 0}><img src={a.url!} alt={a.filename} loading="lazy" width={a.width ?? undefined} height={a.height ?? undefined} /></a>}
      {more > 0 && <span className="ann-m-more">+{more}</span>}
      {hidden && <button className="ann-m-spoiler" onClick={() => setHidden(false)}>Spoiler · show</button>}
    </div>
  )
}

function Embed({ e, mentions }: { e: AnnouncementEmbed; mentions: Announcement['mentions'] }) {
  const color = hex(e.color)
  // link previews of a single picture or gif: show just the picture
  if ((e.type === 'image' || e.type === 'gifv') && (e.video?.url || e.thumbnail?.url)) {
    const src = e.video?.url ?? e.thumbnail!.url
    return (
      <div className="ann-media n1">
        <div className="ann-m" style={{ aspectRatio: e.thumbnail?.width && e.thumbnail.height ? `${e.thumbnail.width} / ${e.thumbnail.height}` : undefined }}>
          {e.type === 'gifv' && e.video?.url ? <video src={src} autoPlay loop muted playsInline /> : <img src={src} alt="" loading="lazy" />}
        </div>
      </div>
    )
  }
  const titleUrl = e.url ? safeUrl(e.url) : null
  return (
    <div className="ann-embed" style={color ? { borderLeftColor: color } : undefined}>
      <div className="ann-embed-main">
        {e.provider?.name && <small className="ann-embed-provider">{e.provider.name}</small>}
        {e.author?.name && (
          <div className="ann-embed-author">
            {e.author.icon_url && safeUrl(e.author.icon_url) && <img src={e.author.icon_url} alt="" width={22} height={22} loading="lazy" />}
            {e.author.url && safeUrl(e.author.url) ? <a href={e.author.url} target="_blank" rel="noopener noreferrer nofollow">{e.author.name}</a> : <b>{e.author.name}</b>}
          </div>
        )}
        {e.title && <div className="ann-embed-title">{titleUrl ? <a href={titleUrl} target="_blank" rel="noopener noreferrer nofollow"><DiscordText text={e.title} mentions={mentions} /></a> : <DiscordText text={e.title} mentions={mentions} />}</div>}
        {e.description && <DiscordText className="ann-embed-desc" text={e.description} mentions={mentions} />}
        {e.fields.length > 0 && (
          <div className="ann-embed-fields">
            {e.fields.map((f, i) => (
              <div key={i} className={`ann-embed-field ${f.inline ? 'inline' : ''}`}>
                <DiscordText className="ann-embed-fname" text={f.name} mentions={mentions} />
                <DiscordText text={f.value} mentions={mentions} />
              </div>
            ))}
          </div>
        )}
        {e.image?.url && (
          <a className="ann-embed-img" href={e.image.url} target="_blank" rel="noopener noreferrer">
            <img src={e.image.url} alt="" loading="lazy" width={e.image.width ?? undefined} height={e.image.height ?? undefined} />
          </a>
        )}
        {e.video?.url && !e.image?.url && e.type === 'video' && e.thumbnail?.url && titleUrl && (
          <a className="ann-embed-img" href={titleUrl} target="_blank" rel="noopener noreferrer"><img src={e.thumbnail.url} alt="" loading="lazy" /></a>
        )}
        {(e.footer?.text || e.timestamp) && (
          <small className="ann-embed-foot">
            {e.footer?.icon_url && safeUrl(e.footer.icon_url) && <img src={e.footer.icon_url} alt="" width={18} height={18} loading="lazy" />}
            {e.footer?.text}{e.footer?.text && e.timestamp ? ' • ' : ''}{e.timestamp ? new Date(e.timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''}
          </small>
        )}
      </div>
      {e.thumbnail?.url && e.type !== 'video' && (
        <img className="ann-embed-thumb" src={e.thumbnail.url} alt="" loading="lazy" width={80} height={80} />
      )}
    </div>
  )
}
