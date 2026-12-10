// Who is this CD? The names of the tracks and the cover for an audio CD in the drive, from the internet.
//
// Order: CD-TEXT first (the names the disc carries itself: no internet, read by cd-drive.js), then Discogs, MusicBrainz and GnuDB
// (each can be switched off). A disc with CD-TEXT is done with that - the internet is asked only when the disc has none.
//  - Discogs cannot be asked by the disc's table of contents (its API searches by text and by barcode only, and only with
//    an access token of the user's own). So it is asked with the barcode the disc carries (the media catalog number,
//    when the disc has one) - and its answer is taken only when its track list fits the disc (same number of tracks,
//    about the same lengths). No token, no barcode, nothing found, or no fit: the next one.
//  - MusicBrainz knows the disc by its id (made from the table of contents: exact), or by a likeness of the table of
//    contents. The cover comes from the Cover Art Archive.
//  - GnuDB (the successor of FreeDB, the CDDB protocol over HTTP) knows the disc by its CDDB id, also made from the table of
//    contents. It has the names of the tracks and no cover; a hit counts when it has as many tracks as the disc.
// Pure logic over `fetch` (passed in), so it runs in a test without the internet.

const { createHash } = require('node:crypto')

const USER_AGENT = 'MuPiBox/5 ( https://github.com/splitti/MuPiBox )'
const TIMEOUT_MS = 10000

/**
 * MusicBrainz's disc id: SHA-1 over the first and last track and the 99 track offsets (frames, with the 2 seconds of lead-in
 * added; 0 for a track the disc does not have), the end of the disc at place 0 - in a base64 of its own.
 * `lbas`: the start of tracks first..last and then the end of the disc, as the drive tells them (without the lead-in).
 */
function musicBrainzDiscId(first, last, lbas) {
  const offsets = new Array(100).fill(0)
  offsets[0] = lbas[lbas.length - 1] + 150
  for (let i = 0; i <= last - first; i++) offsets[first + i] = lbas[i] + 150
  const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0')
  const hex8 = (n) => n.toString(16).toUpperCase().padStart(8, '0')
  const text = hex2(first) + hex2(last) + offsets.map(hex8).join('')
  return createHash('sha1').update(text).digest('base64').replace(/\+/g, '.').replace(/\//g, '_').replace(/=/g, '-')
}

/** The table of contents as MusicBrainz's `toc` parameter: first track, last track, end of the disc, the track starts. */
function musicBrainzToc(first, last, lbas) {
  return [first, last, lbas[lbas.length - 1] + 150, ...lbas.slice(0, -1).map((l) => l + 150)].join('+')
}

/** The track lengths of the disc in seconds, from where the tracks start (75 frames a second). */
function trackSeconds(lbas) {
  return lbas.slice(0, -1).map((start, i) => (lbas[i + 1] - start) / 75)
}

/**
 * The CDDB disc id of FreeDB and GnuDB: 8 hex digits - a checksum of the track starts in whole seconds (the digits added up, with the
 * 2 seconds of lead-in), the playing time and the number of tracks. `lbas` as above (the end of the disc last).
 */
function cddbDiscId(first, last, lbas) {
  const count = last - first + 1
  const seconds = (lba) => Math.floor((lba + 150) / 75)
  const digits = (n) => String(n).split('').reduce((sum, d) => sum + Number(d), 0)
  const checksum = lbas.slice(0, count).reduce((sum, lba) => sum + digits(seconds(lba)), 0)
  const total = seconds(lbas[count]) - seconds(lbas[0])
  return ((checksum % 255) * 16777216 + total * 256 + count).toString(16).padStart(8, '0')
}

/** What the disc's own CD-TEXT says ({ album, artist, titles, artists } as cd-drive.js reads it): the info, or null when there is nothing. */
function fromCdText(cdtext, count) {
  const text = (value) => String(value ?? '').trim()
  const titles = Array.isArray(cdtext?.titles) ? cdtext.titles.map(text) : []
  const album = text(cdtext?.album)
  if (!album && !titles.some(Boolean)) return null
  const artist = text(cdtext?.artist)
  return {
    source: 'cdtext',
    artist,
    album,
    year: '',
    genre: '',
    tracks: Array.from({ length: count }, (_, i) => {
      const own = text(cdtext?.artists?.[i])
      return { position: i + 1, title: titles[i] ?? '', ...(own && own !== artist ? { artist: own } : {}) }
    }),
    coverUrl: null,
    coverHeaders: {},
  }
}

// ---------- covers from the book catalogues (for a disc whose names came without a picture: CD-TEXT, GnuDB) ----------

/** The name of the album as a book title: "Den hemliga koden CD 1" -> "Den hemliga koden" (a disc number is no part of the title). */
function bookTitle(album) {
  return String(album ?? '')
    .replace(/[\[(]?\b(?:cd|disc|disk|skiva|cd-skiva)\s*\d+\b[\])]?/gi, ' ')
    .replace(/\s+[-–:]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A text for comparing: lower case, no accents, letters and digits only, one space between the words. */
const plain = (text) => String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Is a hit of a catalogue this book? The title has to match (one holds the other), and when both sides know an author, one of them too. */
function sameBook(hit, title, artist) {
  const a = plain(hit.title)
  const b = plain(title)
  if (a.length < 3 || b.length < 3 || !(a === b || a.includes(b) || b.includes(a))) return false
  const wanted = plain(artist)
  const authors = (hit.authors ?? []).map(plain).filter(Boolean)
  if (!wanted || authors.length === 0 || a === b) return true
  return authors.some((name) => name.includes(wanted) || wanted.includes(name))
}

/** Open Library: the cover of the first book that is this one. */
async function coverOpenLibrary({ title, artist }, fetchImpl) {
  const query = `title=${encodeURIComponent(title)}${artist ? `&author=${encodeURIComponent(artist)}` : ''}&limit=8&fields=title,author_name,cover_i`
  const found = await getJson(fetchImpl, `https://openlibrary.org/search.json?${query}`)
  const hit = (found?.docs ?? []).find((d) => Number.isInteger(d.cover_i) && sameBook({ title: d.title, authors: d.author_name }, title, artist))
  return hit ? `https://covers.openlibrary.org/b/id/${hit.cover_i}-L.jpg?default=false` : null
}

/** Google Books: the cover of the first book that is this one. */
async function coverGoogleBooks({ title, artist, key }, fetchImpl) {
  const q = `intitle:"${title}"${artist ? ` inauthor:"${artist}"` : ''}`
  // (without a key of one's own Google answers 429 "Quota exceeded ... limit 0": lookupCover asks only with a key)
  const found = await getJson(fetchImpl, `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=8&printType=books&fields=items(volumeInfo(title,authors,imageLinks))${key ? `&key=${encodeURIComponent(key)}` : ''}`)
  for (const item of found?.items ?? []) {
    const info = item.volumeInfo ?? {}
    const links = info.imageLinks ?? {}
    const url = links.extraLarge ?? links.large ?? links.medium ?? links.thumbnail
    if (url && sameBook({ title: info.title, authors: info.authors }, title, artist)) return String(url).replace(/^http:/, 'https:').replace(/&edge=curl/, '')
  }
  return null
}

/** The address of a cover for the album from Open Library, then Google Books; null when neither has one that fits. Never rejects. */
async function lookupCover({ album, artist }, { sources = {}, googleKey = '', fetchImpl = fetch, log = () => {} } = {}) {
  const title = bookTitle(album)
  if (title.length < 3) return null
  for (const [name, off, ask] of [
    ['Open Library', sources.openlibrary === false, () => coverOpenLibrary({ title, artist }, fetchImpl)],
    ['Google Books', sources.googlebooks === false || !googleKey, () => coverGoogleBooks({ title, artist, key: googleKey }, fetchImpl)],
  ]) {
    if (off) continue
    try {
      const url = await ask()
      if (url) {
        log(`${name}: cover for "${title}"`)
        return url
      }
      log(`${name}: no cover for "${title}"`)
    } catch (err) {
      log(`${name}: ${err.message}`)
    }
  }
  return null
}

// A request that gives up after `ms` (the timer does not keep the process alive, and is gone when the answer is in)
async function request(fetchImpl, url, options, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  timer.unref?.()
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function getJson(fetchImpl, url, headers = {}) {
  const res = await request(fetchImpl, url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers } }, TIMEOUT_MS)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

const creditOf = (credit) =>
  Array.isArray(credit) ? credit.map((c) => `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`).join('').trim() : ''

/** The year of "1991-09-24", 1991 or "1991": a text of four digits, or '' */
const yearOf = (value) => (/^(\d{4})/.exec(String(value ?? ''))?.[1] ?? '')
const capitalized = (text) => (typeof text === 'string' && text ? text.charAt(0).toUpperCase() + text.slice(1) : '')

/** Do the lengths of a list of tracks fit the disc's? (same count; most of them within 4 seconds - a pressing may differ) */
function fitsDisc(seconds, disc) {
  if (!disc || seconds.length !== disc.length) return false
  const known = seconds.map((s, i) => [s, disc[i]]).filter(([s]) => Number.isFinite(s) && s > 0)
  if (known.length === 0) return true // (no lengths given: the count has to do)
  const near = known.filter(([s, d]) => Math.abs(s - d) <= 4).length
  return near / known.length >= 0.8
}

/** "3:45" or "1:02:03" -> seconds; NaN when empty */
function discogsSeconds(text) {
  if (String(text ?? '').trim() === '') return Number.NaN
  const parts = String(text ?? '').split(':').map(Number)
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return Number.NaN
  return parts.reduce((total, n) => total * 60 + n, 0)
}

/** Discogs by the disc's barcode; null when there is no token, no barcode, no release or none that fits. */
async function lookupDiscogs({ barcode, token, lbas }, fetchImpl) {
  if (!token || !barcode) return null
  const auth = { Authorization: `Discogs token=${token}` }
  const found = await getJson(fetchImpl, `https://api.discogs.com/database/search?type=release&barcode=${encodeURIComponent(barcode)}&per_page=5`, auth)
  const disc = trackSeconds(lbas)
  for (const hit of (found?.results ?? []).slice(0, 5)) {
    const release = await getJson(fetchImpl, `https://api.discogs.com/releases/${hit.id}`, auth)
    const tracks = (release?.tracklist ?? []).filter((t) => (t.type_ ?? 'track') === 'track')
    if (!fitsDisc(tracks.map((t) => discogsSeconds(t.duration)), disc)) continue
    const image = (release.images ?? []).find((i) => i.type === 'primary') ?? release.images?.[0]
    return {
      source: 'discogs',
      artist: (release.artists ?? []).map((a) => `${a.name.replace(/\s\(\d+\)$/, '')}${a.join && a.join !== ',' ? ` ${a.join} ` : ', '}`).join('').replace(/[,\s]+$/, ''),
      album: release.title,
      year: yearOf(release.year),
      genre: release.genres?.[0] ?? '',
      tracks: tracks.map((t, i) => ({ position: i + 1, title: t.title, ...(Array.isArray(t.artists) && t.artists.length ? { artist: t.artists.map((a) => String(a.name ?? '').replace(/\s\(\d+\)$/, '')).filter(Boolean).join(', ') } : {}) })),
      coverUrl: image?.uri ?? hit.cover_image ?? null,
      coverHeaders: auth,
    }
  }
  return null
}

/** MusicBrainz by the disc's id, else by the likeness of its table of contents. null when it does not know the disc. */
async function lookupMusicBrainz({ first, last, lbas }, fetchImpl) {
  const id = musicBrainzDiscId(first, last, lbas)
  const toc = musicBrainzToc(first, last, lbas)
  const url = `https://musicbrainz.org/ws/2/discid/${id}?toc=${toc}&inc=recordings+artist-credits+genres&fmt=json`
  const found = await getJson(fetchImpl, url)
  const count = last - first + 1
  for (const release of found?.releases ?? []) {
    // the medium of the release that is this disc (by id), else one with as many tracks
    const media = release.media ?? []
    const medium = media.find((m) => (m.discs ?? []).some((d) => d.id === id)) ?? media.find((m) => (m.tracks ?? []).length === count)
    if (!medium || (medium.tracks ?? []).length !== count) continue
    return {
      source: 'musicbrainz',
      artist: creditOf(release['artist-credit']),
      album: release.title,
      year: yearOf(release.date),
      genre: capitalized(release.genres?.[0]?.name),
      tracks: medium.tracks.map((t, i) => ({ position: i + 1, title: t.title, ...(creditOf(t['artist-credit']) ? { artist: creditOf(t['artist-credit']) } : {}) })),
      coverUrl: release['cover-art-archive']?.front ? `https://coverartarchive.org/release/${release.id}/front-500` : null,
      coverHeaders: {},
    }
  }
  return null
}

// The address of GnuDB's CDDB server (the protocol is plain text over HTTP, the answers come as lines). It answers slowly (about
// ten seconds) and only to a client that says who it is: "hello=user+host+client+version". It refuses a program that is not
// registered with it ("500 Unknown application / developer email for MuPiBox 1" - tried with the owner's own address in the hello:
// the address alone does not do it, the program has to be registered at gnudb.org). So the hello carries the e-mail address entered
// for it (user@host -> user+host), without one GnuDB is not asked, and a refusal is remembered: it is not asked again until the
// server restarts (each question would cost ten seconds for nothing).
const GNUDB_URL = 'http://gnudb.gnudb.org/~cddb/cddb.cgi'
const GNUDB_TIMEOUT_MS = 40000
let gnudbRefused = false
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,100}\.[A-Za-z]{2,}$/

/** The hello of GnuDB for an e-mail address ("user+host+MuPiBox+1"); null for an address that is none. */
function gnudbHello(email) {
  const address = String(email ?? '').trim()
  if (!EMAIL.test(address)) return null
  const [user, host] = address.split('@')
  return `${encodeURIComponent(user)}+${encodeURIComponent(host)}+MuPiBox+1`
}

async function getText(fetchImpl, url) {
  const res = await request(fetchImpl, url, { headers: { 'User-Agent': USER_AGENT } }, GNUDB_TIMEOUT_MS)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.text()
}

/** The lines of a CDDB answer: `code` of the first line and the lines after it up to the final ".". */
function cddbAnswer(text) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n')
  const code = Number(/^(\d{3})/.exec(lines[0] ?? '')?.[1])
  const body = []
  for (const line of lines.slice(1)) {
    if (line === '.') break
    body.push(line)
  }
  return { code, head: lines[0] ?? '', body }
}

/** The entry of a CDDB "read" (xmcd): the lines KEY=value, a long value split over several lines with the same key. */
function parseXmcd(lines, count) {
  const values = new Map()
  for (const line of lines) {
    const m = /^(DTITLE|DYEAR|DGENRE|TTITLE\d+)=(.*)$/.exec(line)
    if (m) values.set(m[1], (values.get(m[1]) ?? '') + m[2])
  }
  const heading = (values.get('DTITLE') ?? '').trim()
  const cut = heading.indexOf(' / ')
  const artist = cut >= 0 ? heading.slice(0, cut).trim() : ''
  const album = (cut >= 0 ? heading.slice(cut + 3) : heading).trim()
  // (a disc of several artists names them in the titles: "Artist / Title")
  const several = /^(various|verschiedene|v\.?\s?a\.?)/i.test(artist)
  const tracks = []
  for (let i = 0; i < count; i++) {
    const title = (values.get(`TTITLE${i}`) ?? '').trim()
    const at = several ? title.indexOf(' / ') : -1
    tracks.push(at > 0 ? { position: i + 1, title: title.slice(at + 3).trim(), artist: title.slice(0, at).trim() } : { position: i + 1, title })
  }
  return { artist, album, year: yearOf(values.get('DYEAR')), genre: capitalized((values.get('DGENRE') ?? '').trim()), tracks, hasTitles: tracks.every((t, i) => values.has(`TTITLE${i}`)) && tracks.some((t) => t.title) }
}

/** GnuDB by the CDDB id; null when it does not know the disc or has no entry with the names of as many tracks as the disc has. */
async function lookupGnudb({ first, last, lbas }, fetchImpl, email = '') {
  const hello = gnudbHello(email)
  if (!hello || gnudbRefused) return null
  const count = last - first + 1
  const id = cddbDiscId(first, last, lbas)
  const frames = lbas.slice(0, count).map((l) => l + 150)
  const seconds = Math.floor((lbas[count] + 150) / 75)
  const ask = (command) => `${GNUDB_URL}?cmd=${command.replace(/ /g, '+')}&hello=${hello}&proto=6`
  const found = cddbAnswer(await getText(fetchImpl, ask(`cddb query ${id} ${count} ${frames.join(' ')} ${seconds}`)))
  // 200: one match in the first line; 210 / 211: a list of exact / near matches (category, id, "Artist / Title"); 202: none
  let hits = []
  if (found.code === 200) hits = [found.head.replace(/^200\s+/, '')]
  else if (found.code === 210 || found.code === 211) hits = found.body.filter(Boolean)
  else if (found.code >= 400) throw new Error(found.head.slice(0, 160))
  // (a 210 whose only line is an error, as for a client it does not know: not a hit)
  hits = hits.filter((hit) => /^[a-z]+ [0-9a-f]{8}( |$)/.test(hit))
  for (const hit of hits.slice(0, 3)) {
    const [category, discId, ...title] = hit.split(/\s+/)
    // (GnuDB turns away a client it does not know with a "hit" whose title is the error: "500 Unknown application ...")
    if (/^[45]\d\d$/.test(title[0] ?? '')) {
      gnudbRefused = /unknown application/i.test(title.join(' '))
      throw new Error(title.join(' ').slice(0, 160))
    }
    if (!/^[a-z]+$/.test(category ?? '') || !/^[0-9a-f]{8}$/.test(discId ?? '')) continue
    const entry = cddbAnswer(await getText(fetchImpl, ask(`cddb read ${category} ${discId}`)))
    if (entry.code !== 210) continue
    const disc = parseXmcd(entry.body, count)
    if (!disc.hasTitles || !disc.album) continue
    return { source: 'gnudb', artist: disc.artist, album: disc.album, year: disc.year, genre: disc.genre, tracks: disc.tracks, coverUrl: null, coverHeaders: {} }
  }
  return null
}

/**
 * Discogs first, then MusicBrainz, then GnuDB. A failure of one (no internet, a refused token) is no reason to skip the other.
 * `disc`: { first, last, lbas, barcode?, cdtext? }; `token`: the Discogs token or ''; `sources`: { cdtext, discogs, musicbrainz, gnudb } - false
 * switches one off;
 * `email`: the address GnuDB is told (see above); `googleKey`: the key for Google Books (optional). `sources` also has { openlibrary, googlebooks }
 * for the covers.
 * Resolves to the info or null; never rejects.
 */
async function lookupDisc(disc, { token = '', sources = {}, email = '', googleKey = '', fetchImpl = fetch, log = () => {} } = {}) {
  if (!Array.isArray(disc?.lbas) || disc.lbas.length < 2) return null
  for (const [name, ask] of [
    ...(sources.cdtext === false ? [] : [['CD-Text', async () => fromCdText(disc.cdtext, disc.last - disc.first + 1)]]),
    ...(sources.discogs === false ? [] : [['Discogs', () => lookupDiscogs({ barcode: disc.barcode, token, lbas: disc.lbas }, fetchImpl)]]),
    ...(sources.musicbrainz === false ? [] : [['MusicBrainz', () => lookupMusicBrainz(disc, fetchImpl)]]),
    ...(sources.gnudb === false ? [] : [['GnuDB', () => lookupGnudb(disc, fetchImpl, email)]]),
  ]) {
    try {
      const info = await ask()
      if (info) {
        log(`${name}: ${info.artist} - ${info.album}`)
        // names without a picture (CD-TEXT, GnuDB, a MusicBrainz release without one): the book catalogues may have it
        if (!info.coverUrl && info.album) {
          const coverUrl = await lookupCover(info, { sources, googleKey, fetchImpl, log })
          if (coverUrl) return { ...info, coverUrl, coverHeaders: {} }
        }
        return info
      }
      log(`${name}: nothing found`)
    } catch (err) {
      log(`${name}: ${err.message}`)
    }
  }
  return null
}

/** The picture of the info as a JPEG/PNG in `bytes`, or null (a cover is nice to have, never a reason to lose the names). */
async function downloadCover(info, fetchImpl = fetch) {
  if (!info?.coverUrl) return null
  try {
    const res = await request(fetchImpl, info.coverUrl, { headers: { 'User-Agent': USER_AGENT, ...(info.coverHeaders ?? {}) }, redirect: 'follow' }, TIMEOUT_MS * 2)
    if (!res.ok) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    const isImage = (bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x89 && bytes[1] === 0x50)
    return isImage && bytes.length < 8 * 1024 * 1024 ? bytes : null
  } catch {
    return null
  }
}

module.exports = { bookTitle, lookupCover, _forgetRefusal: () => (gnudbRefused = false), fromCdText, gnudbHello, cddbDiscId, parseXmcd, lookupGnudb, musicBrainzDiscId, musicBrainzToc, trackSeconds, fitsDisc, discogsSeconds, lookupDiscogs, lookupMusicBrainz, lookupDisc, downloadCover }
