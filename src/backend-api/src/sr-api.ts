/**
 * Sveriges Radio (SR): the public RSS feed of a programme (public-api.sr.se/rss/<name>) lists only part of the
 * episodes - e.g. 16 of 43 for the Julkalendern 2026 - while SR's open programme interface (api.sr.se/api/v2) has all
 * of them with plain MP3 files. The feed names its programme (<sr:programid>); the episode list is then taken from
 * the interface, in the shape of the parsed feed the feed cache keeps (server.ts, parseRssFeedFast).
 *
 * Only this one host is asked, with a time limit; the programme id is checked (digits) before it goes into the address.
 */

const ENDPOINT = 'https://api.sr.se/api/v2/episodes/index'

/** Marks a cached feed whose episodes came from the interface (it is refreshed without the feed's ETag then) */
export const SR_SOURCE = 'sr-api'

/** The programme id a feed of SR names (<sr:programid>), or null for any other feed */
export function srProgramId(xml: string): string | null {
  const m = /<sr:programid>\s*(\d{1,10})\s*<\/sr:programid>/.exec(xml)
  return m ? m[1] : null
}

interface RawPodFile {
  url?: string
  duration?: number
}

interface RawEpisode {
  id?: number | string
  title?: string
  imageurl?: string
  publishdateutc?: string
  downloadpodfile?: RawPodFile | null
  listenpodfile?: RawPodFile | null
}

export interface SrEpisode {
  id: string
  title: string
  date: Date | null
  duration: number
  url: string
  image: string
}

/** "/Date(1797912000000)/" -> Date, or null */
function srDate(value: unknown): Date | null {
  const ms = typeof value === 'string' ? /\/Date\((-?\d+)/.exec(value)?.[1] : undefined
  if (!ms) return null
  const date = new Date(Number(ms))
  return Number.isFinite(date.getTime()) ? date : null
}

/** The episodes of a programme taken from the interface's answer: newest first, published ones, each with an MP3 */
export function srEpisodesOf(body: { episodes?: RawEpisode[] } | null | undefined, now = new Date()): SrEpisode[] {
  const episodes: SrEpisode[] = []
  for (const raw of body?.episodes ?? []) {
    // (the file meant for download first: same file as for listening in nearly all cases)
    const file = [raw.downloadpodfile, raw.listenpodfile].find((f) => typeof f?.url === 'string' && /^https?:\/\//.test(f.url))
    const date = srDate(raw.publishdateutc)
    if (!file?.url || raw.id === undefined || (date && date.getTime() > now.getTime())) continue
    episodes.push({
      id: String(raw.id),
      title: (raw.title ?? '').trim() || 'Avsnitt',
      date,
      duration: Math.max(0, Math.round(file.duration ?? 0)),
      url: file.url,
      image: typeof raw.imageurl === 'string' ? raw.imageurl : '',
    })
  }
  return episodes.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
}

/** All episodes of a programme, newest first; throws when the interface does not answer */
export async function srEpisodes(programId: string): Promise<SrEpisode[]> {
  if (!/^\d{1,10}$/.test(programId)) throw new Error('invalid SR programme id')
  const r = await fetch(`${ENDPOINT}?programid=${programId}&format=json&pagination=false`, {
    headers: { 'user-agent': 'MuPiBox' },
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok) throw new Error(`SR answered ${r.status}`)
  return srEpisodesOf((await r.json()) as { episodes?: RawEpisode[] })
}

const hms = (seconds: number) => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`
}

/** The parsed feed with its episode list replaced by the interface's (title and cover of the feed stay) */
export function srFeedWith(feed: any, episodes: SrEpisode[]): any {
  return {
    ...feed,
    _source: SR_SOURCE,
    rss: {
      ...feed.rss,
      channel: {
        ...feed.rss.channel,
        item: episodes.map((e) => ({
          title: { _text: e.title },
          ...(e.date ? { pubDate: { _text: e.date.toUTCString() } } : {}),
          guid: { _text: `sr:${e.id}` },
          enclosure: { _attributes: { url: e.url } },
          ...(e.image ? { 'itunes:image': { _attributes: { href: e.image } } } : {}),
          ...(e.duration ? { 'itunes:duration': { _text: hms(e.duration) } } : {}),
        })),
      },
    },
  }
}
