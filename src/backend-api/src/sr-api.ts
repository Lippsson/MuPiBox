/**
 * Sveriges Radio (SR): the public RSS feed of a programme (public-api.sr.se/rss/<name>) lists only part of the
 * episodes - e.g. 16 of 43 for the Julkalendern 2026 - while SR's open programme interface (api.sr.se/api/v2) has all
 * of them with plain MP3 files. The feed names its programme (<sr:programid>); the episode list is then taken from
 * the interface, in the shape of the parsed feed the feed cache keeps (server.ts, parseRssFeedFast).
 *
 * Only this one host is asked, with a time limit; the programme id is checked (digits) before it goes into the address.
 */

const ENDPOINT = 'https://api.sr.se/api/v2/episodes/index'
const PROGRAMS = 'https://api.sr.se/api/v2/programs/index?format=json&pagination=false&isarchived=false'
// The newest ones are enough for the list on the box (some programmes have thousands)
export const SR_MAX_EPISODES = 300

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
  const r = await fetch(`${ENDPOINT}?programid=${programId}&format=json&pagination=true&page=1&size=${SR_MAX_EPISODES}`, {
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

// ---- search: the programmes of SR that have a podcast ----

export interface SrProgram {
  id: number
  name: string
  description: string
  slug: string
  image: string
  category: string
  kids: boolean
}

interface RawProgram {
  id?: number
  name?: string
  description?: string
  programslug?: string
  programimage?: string
  haspod?: boolean
  programcategory?: { name?: string } | null
}

/** The feed address of a programme (SR's own, public) */
export const srFeedUrl = (slug: string) => `https://public-api.sr.se/rss/${slug}`

/** Lower case without accents, so "pa" finds "på" and "barnradion" finds "Barnradion" */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function srProgramsOf(body: { programs?: RawProgram[] } | null | undefined): SrProgram[] {
  const out: SrProgram[] = []
  for (const p of body?.programs ?? []) {
    if (!p.haspod || typeof p.id !== 'number' || !p.name || !p.programslug || !/^[a-z0-9-]+$/i.test(p.programslug)) continue
    const category = p.programcategory?.name ?? ''
    out.push({
      id: p.id,
      name: p.name.trim(),
      description: (p.description ?? '').trim(),
      slug: p.programslug,
      image: typeof p.programimage === 'string' && /^https:\/\//.test(p.programimage) ? p.programimage : '',
      category,
      // (SR's categories for children: "Barn upp till 9 år", "Barn 9–13 år")
      kids: /^barn/i.test(category),
    })
  }
  return out
}

const PROGRAMS_TTL_MS = 6 * 60 * 60 * 1000
let programsCache: { at: number; list: SrProgram[] } | null = null

async function programs(): Promise<SrProgram[]> {
  if (programsCache && Date.now() - programsCache.at < PROGRAMS_TTL_MS) return programsCache.list
  const r = await fetch(PROGRAMS, { headers: { 'user-agent': 'MuPiBox' }, signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`SR answered ${r.status}`)
  programsCache = { at: Date.now(), list: srProgramsOf((await r.json()) as { programs?: RawProgram[] }) }
  return programsCache.list
}

/** The programmes whose name has all the words of the search (the start of a word counts), then the ones whose text has them */
export function srMatch(list: SrProgram[], term: string, kidsOnly: boolean, limit = 25): SrProgram[] {
  const words = plain(term).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const rank = (p: SrProgram): number => {
    const name = plain(p.name)
    if (words.every((w) => name.split(/[^a-z0-9]+/).some((n) => n.startsWith(w)))) return name.startsWith(words[0]) ? 0 : 1
    if (words.every((w) => name.includes(w))) return 2
    return words.every((w) => plain(p.description).includes(w)) ? 3 : 9
  }
  return list
    .filter((p) => !kidsOnly || p.kids)
    .map((p) => ({ p, r: rank(p) }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.p.name.localeCompare(b.p.name, 'sv'))
    .slice(0, limit)
    .map((x) => x.p)
}

/** Programmes of SR with a podcast for a search term (for children only: SR's categories for children) */
export async function srSearch(term: string, kidsOnly: boolean): Promise<SrProgram[]> {
  return srMatch(await programs(), term, kidsOnly)
}

/** The podcasts of SR for children, the newest programmes (the highest numbers) first */
export async function srKids(limit = 40): Promise<SrProgram[]> {
  return (await programs())
    .filter((p) => p.kids)
    .sort((a, b) => b.id - a.id)
    .slice(0, limit)
}
