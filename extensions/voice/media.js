// Voice control: the media of the library - which of them can be started, and the address the player takes to start one (the same
// addresses the display builds when a tile is tapped). Plain functions.
'use strict'

const TYPES = ['library', 'nas', 'spotify', 'radio', 'rss', 'tidal', 'jellyfin', 'audible']
const enc = encodeURIComponent

/** The folder of a medium of the library as the player takes it: the path below the media folder, each part encoded, joined by ":". */
function folderParam(media) {
  if (media.libraryPath) return String(media.libraryPath).split('/').filter(Boolean).map(enc).join(':')
  return `${enc(media.category ?? '')}:${enc(media.artist ?? '')}:${enc(media.title ?? media.id ?? '')}`
}

/** The address (below /current/) that starts a medium, or null when it cannot be started. */
function playerPathOf(media) {
  const cover = String(media.cover || media.artistcover || '').replace(/^https?:\/\/[^/]+(?=\/api\/)/, '')
  const coverQuery = cover ? `?cover=${enc(cover)}` : ''
  switch (media.type) {
    case 'library':
      return `musicsearch/library/album/${folderParam(media)}`
    case 'nas':
      return media.nasPath ? `musicsearch/nas/${enc(media.nasPath)}` : null
    case 'tidal':
      return media.id ? `musicsearch/tidal/${media.tidalKind === 'playlist' ? 'playlist' : 'album'}:${enc(media.id)}${coverQuery}` : null
    case 'jellyfin':
      return media.id ? `musicsearch/jellyfin/${media.jellyfinKind === 'playlist' || media.jellyfinKind === 'book' ? media.jellyfinKind : 'album'}:${enc(media.id)}${coverQuery}` : null
    case 'audible':
      return media.id ? `musicsearch/audible/book:${enc(media.id)}${coverQuery}` : null
    case 'spotify':
      if (media.playlistid) return `spotify/now/spotify:playlist:${enc(media.playlistid)}:0:0`
      if (media.id) return `spotify/now/spotify:album:${enc(media.id)}:0:0`
      if (media.showid) return `spotify/now/spotify:episode:${enc(media.showid)}:0:0`
      if (media.audiobookid) return `spotify/now/spotify:show:${enc(media.audiobookid)}:0:0`
      return null
    case 'radio':
    case 'rss':
      return media.id ? `${media.type}/${enc(media.id)}/${enc(media.title ?? '')}:title:artist:${enc(media.artist ?? '')}${coverQuery}` : null
    default:
      return null
  }
}

/** The address that starts a medium of the library at a track (1, 2, ...), from its beginning; null for any other medium. */
function trackPathOf(media, number) {
  const nr = Math.round(Number(number))
  if (media?.type !== 'library' || !Number.isInteger(nr) || nr < 1) return null
  return `musicsearch/library/resume/${folderParam(media)}:${nr}:0`
}

/** Can an entry of the library list be started as it is? (A folder that only opens the next level, an artist and the like cannot.) */
function isStartable(entry) {
  if (!entry || typeof entry !== 'object' || !TYPES.includes(entry.type)) return false
  if (entry.libraryIsContainer || entry.nasIsContainer || entry.browse) return false
  if (entry.type === 'spotify' && entry.artistid && !entry.id && !entry.playlistid) return false
  if (entry.type === 'tidal' && entry.tidalKind === 'artist') return false
  return playerPathOf(entry) !== null
}

/** What is said about an entry: its title, and the artist when it is another name. */
function labelOf(entry) {
  const title = String(entry?.title ?? '').trim()
  const artist = String(entry?.artist ?? '').trim()
  return title || artist || 'Album'
}

module.exports = { TYPES, folderParam, playerPathOf, trackPathOf, isStartable, labelOf }
