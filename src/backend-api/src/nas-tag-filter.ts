/**
 * Filters of the NAS page: tracks whose tag has a value are left out of the playlist (and not played), in the folders the
 * filter is for. E.g. Language = swe in "Musik/Christlich", or Age = 14-18 in all shown folders.
 */
import { type AudioTags, tagKey } from './audio-tags'

export interface NasTagFilter {
  id: string
  // the tag, upper case (LANGUAGE, AGE, GENRE … or a field of its own)
  tag: string
  // the value that is left out (compared without regard to case)
  value: string
  // the folders the filter is for (it also holds for everything below them): shown NAS folders ("/music/Kids"), and folders
  // of the library on the box's own storage, marked with "sd:" ("sd:/audiobook/Bibi")
  folders: string[]
}

export const NAS_TAG_FILTER_MAX = 200

// The tags the page offers by name; the rest is a field of its own (any name)
export const NAS_TAG_CHOICES = ['LANGUAGE', 'AGE', 'GENRE', 'ARTIST', 'ALBUMARTIST', 'ALBUM', 'YEAR', 'COMPOSER', 'LABEL', 'TITLE', 'COMMENT'] as const

// other names a tag goes by (the keys the reader knows are the left ones)
const SAME_AS: Record<string, string[]> = {
  LANGUAGE: ['LANGUAGE', 'LANG', 'LANGUAGES'],
  AGE: ['AGE', 'ALTER'],
  YEAR: ['YEAR', 'DATE', 'ORIGINALDATE', 'ORIGINALYEAR'],
  ARTIST: ['ARTIST', 'PERFORMER'],
  LABEL: ['LABEL', 'ORGANIZATION', 'PUBLISHER'],
}

/** The marker of a folder of the library on the box ("sd:/audiobook/Bibi"), as against a folder of the NAS. */
export const LOCAL_FOLDER_PREFIX = 'sd:'

const cleanSegments = (p: string): string => `/${p.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/')}`

export const normalizeNasFolder = (p: string): string =>
  p.startsWith(LOCAL_FOLDER_PREFIX) ? `${LOCAL_FOLDER_PREFIX}${cleanSegments(p.slice(LOCAL_FOLDER_PREFIX.length))}` : cleanSegments(p)

/** The path of a file or folder of the library (relative to the media folder, e.g. "audiobook/Bibi/01.mp3") as filters know it. */
export const localFilterPath = (rel: string): string => normalizeNasFolder(`${LOCAL_FOLDER_PREFIX}${rel}`)

/** The filters as they are stored: what is not a well-formed filter is dropped, the fields cut to a sane length. */
export function cleanNasTagFilters(raw: unknown): NasTagFilter[] {
  if (!Array.isArray(raw)) return []
  const out: NasTagFilter[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const tag = typeof e.tag === 'string' ? tagKey(e.tag) : ''
    const value = typeof e.value === 'string' ? e.value.normalize('NFC').trim().slice(0, 100) : ''
    const folders = Array.isArray(e.folders) ? [...new Set(e.folders.filter((f): f is string => typeof f === 'string' && f.trim() !== '').map((f) => normalizeNasFolder(f.slice(0, 400))))] : []
    if (!/^[\p{L}\p{N} _.-]{1,40}$/u.test(tag) || !value || folders.length === 0) continue
    let id = typeof e.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(e.id) ? e.id : ''
    if (!id || seen.has(id)) id = `f${Date.now().toString(36)}${out.length}${Math.random().toString(36).slice(2, 6)}`
    seen.add(id)
    out.push({ id, tag, value, folders: folders.slice(0, 500) })
    if (out.length >= NAS_TAG_FILTER_MAX) break
  }
  return out
}

// whether `path` is the folder or below it ("/" is the whole NAS, "sd:/" the whole library of the box)
const within = (path: string, folder: string): boolean => {
  const local = path.startsWith(LOCAL_FOLDER_PREFIX)
  if (local !== folder.startsWith(LOCAL_FOLDER_PREFIX)) return false
  const root = local ? `${LOCAL_FOLDER_PREFIX}/` : '/'
  return folder === root || path === folder || path.startsWith(`${folder}/`)
}

/** Whether a filter is for this folder, for a folder above it or for one below it (then something in it may be left out). */
export function filtersTouch(filters: NasTagFilter[] | undefined, folderPath: string): boolean {
  if (!filters?.length) return false
  const p = normalizeNasFolder(folderPath)
  return filters.some((f) => f.folders.some((folder) => within(p, folder) || within(folder, p)))
}

/** The filters that hold for a file (or folder) at this path. */
export function filtersFor(filters: NasTagFilter[] | undefined, nasPath: string): NasTagFilter[] {
  if (!filters?.length) return []
  const p = normalizeNasFolder(nasPath)
  return filters.filter((f) => f.folders.some((folder) => within(p, folder)))
}

const fold = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('de')

/** Whether the tags have the value of the filter (a year: its first four digits). */
export function tagsMatchFilter(tags: AudioTags | undefined, filter: NasTagFilter): boolean {
  if (!tags) return false
  const names = SAME_AS[filter.tag] ?? [filter.tag]
  const wanted = fold(filter.value)
  for (const name of names) {
    for (const value of tags[name] ?? []) {
      const v = fold(value)
      if (v === wanted) return true
      if (filter.tag === 'YEAR' && /^\d{4}$/.test(wanted) && v.slice(0, 4) === wanted) return true
    }
  }
  return false
}

/**
 * The files of a folder that stay: a file is left out when one of the filters for its path matches its tags. A file whose tags
 * cannot be read (the NAS away, an unknown format) is kept - a filter hides what it knows, not what it cannot read.
 */
export async function applyNasTagFilters<T extends { path: string }>(
  filters: NasTagFilter[] | undefined,
  files: T[],
  tagsOf: (file: T) => Promise<AudioTags | undefined>,
  concurrency = 4,
): Promise<T[]> {
  const relevant = files.map((f) => filtersFor(filters, f.path))
  if (!relevant.some((r) => r.length > 0)) return files
  const keep = new Array<boolean>(files.length).fill(true)
  let next = 0
  const worker = async () => {
    for (;;) {
      const i = next++
      if (i >= files.length) return
      const list = relevant[i]
      if (list.length === 0) continue
      const tags = await tagsOf(files[i]).catch(() => undefined)
      if (tags && list.some((f) => tagsMatchFilter(tags, f))) keep[i] = false
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker))
  return files.filter((_, i) => keep[i])
}
