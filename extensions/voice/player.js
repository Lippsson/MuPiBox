// Voice control: what the player is asked, as the display, the buttons and the remote ask it (its commands on localhost).
'use strict'

const { playerPathOf, trackPathOf } = require('./media.js')

/** Is something playing? The same test as the player's own: Spotify says "pause", the local player "playing". */
function isPlaying(meta) {
  if (meta?.currentPlayer === 'spotify') return meta.pause === false
  if (meta?.currentPlayer === 'mplayer') return meta.playing === true
  return false
}

function createPlayer({ playerUrl, log = console, fetchFn = fetch }) {
  const call = async (path) => {
    const separator = path.includes('?') ? '&' : '?'
    try {
      const response = await fetchFn(`${playerUrl}/${path}${separator}src=voice`, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) log.warn(`[voice] the player did not take "${path.split('?')[0]}": HTTP ${response.status}`)
      return response.ok
    } catch (error) {
      log.warn(`[voice] the player did not answer: ${error?.message ?? error}`)
      return false
    }
  }
  return {
    pause: () => call('pause'),
    play: () => call('play'),
    next: () => call('next'),
    previous: () => call('previous'),
    stop: () => call('stop'),
    /** Starts a medium of the library list; false when it cannot be started. */
    start: async (media) => {
      const path = playerPathOf(media)
      return path ? call(`current/${path}`) : false
    },
    /** Starts an album of the library at a track. */
    startTrack: async (media, number) => {
      const path = trackPathOf(media, number)
      return path ? call(`current/${path}`) : false
    },
    meta: async () => {
      try {
        const response = await fetchFn(`${playerUrl}/local`, { signal: AbortSignal.timeout(4000) })
        return response.ok ? await response.json() : null
      } catch {
        return null
      }
    },
  }
}

module.exports = { createPlayer, isPlaying }
