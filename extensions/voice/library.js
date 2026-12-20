// Voice control: the albums of the library and the titles in them, to find what was asked for. The list of the albums is the box's own
// (GET /api/data); the titles of an album of the SD card come from the player (GET /local/tracklist/...), the same list the display shows.
'use strict'

const { isStartable, folderParam, labelOf } = require('./media.js')

const LIST_TTL = 60 * 1000
const MAX_ALBUMS = 2000
const PARALLEL = 4

function createLibrary({ apiUrl, playerUrl, log = console, fetchFn = fetch, now = Date.now }) {
  let list = { at: 0, albums: [], key: '' }
  const tracks = new Map() // folder -> [{ position, name }]
  let index = null // { key, entries: [{ album, position, name }] }
  let building = null

  const getJson = async (url) => {
    try {
      const response = await fetchFn(url, { signal: AbortSignal.timeout(8000) })
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }

  /** The albums that can be started: [{ title, artist, label, media }] (`media`: the entry of the library list). */
  const albums = async () => {
    if (now() - list.at < LIST_TTL && list.albums.length > 0) return list.albums
    const data = await getJson(`${apiUrl}/api/data`)
    if (!Array.isArray(data)) return list.albums
    const found = data
      .filter(isStartable)
      .slice(0, MAX_ALBUMS)
      .map((media) => ({ title: String(media.title ?? ''), artist: String(media.artist ?? ''), label: labelOf(media), media }))
    // (the same list again: what was built from it stays)
    const key = found.map((a) => `${a.media.type}:${a.media.libraryPath ?? a.media.id ?? a.media.nasPath ?? ''}:${a.title}`).join('|')
    list = { at: now(), albums: found, key }
    return found
  }

  /** The texts of an album that its name is compared with: "artist title" and the title alone. */
  const namesOf = (album) => [`${album.artist} ${album.title}`.trim(), album.title].filter(Boolean)

  /** The titles of an album of the library (the SD card): [{ position, name }]; [] for any other medium or when they cannot be had. */
  const tracksOf = async (album) => {
    if (album.media.type !== 'library') return []
    const folder = folderParam(album.media)
    if (tracks.has(folder)) return tracks.get(folder)
    const data = await getJson(`${playerUrl}/local/tracklist/${folder}`)
    const found = Array.isArray(data) ? data.filter((t) => t && typeof t.name === 'string').map((t) => ({ position: Number(t.position), name: t.name })) : []
    tracks.set(folder, found)
    if (tracks.size > MAX_ALBUMS) tracks.delete(tracks.keys().next().value)
    return found
  }

  /** Every title of the albums of the SD card: [{ album, position, name }]. Built once for a list of albums (a few seconds for a big library). */
  const trackIndex = async () => {
    const all = await albums()
    if (index && index.key === list.key) return index.entries
    if (building) return building
    building = (async () => {
      const entries = []
      const local = all.filter((a) => a.media.type === 'library')
      let next = 0
      const worker = async () => {
        while (next < local.length) {
          const album = local[next++]
          for (const t of await tracksOf(album)) entries.push({ album, position: t.position, name: t.name })
        }
      }
      await Promise.all(Array.from({ length: PARALLEL }, worker))
      index = { key: list.key, entries }
      log.info?.(`[voice] ${entries.length} titles of ${local.length} albums known`)
      return entries
    })().finally(() => {
      building = null
    })
    return building
  }

  return { albums, namesOf, tracksOf, trackIndex, forget: () => { list = { at: 0, albums: [], key: '' }; index = null; tracks.clear() } }
}

module.exports = { createLibrary }
