'use strict'
// Where the box looks for the cover of what the phone plays. A phone sends no picture over Bluetooth, so the box asks the internet,
// once for each album (or title). Each source is a few lines of data in SOURCES below; this file reads them. How to change a source
// or add one (the path to the picture in the JSON answer, the allowed picture address): docs/handy-stream-cover.md.
//
// The two rules every source follows:
//   - the picture must come from the address the source allows (`allow`): whatever else an answer holds is never fetched or shown;
//   - a source that does not know the track answers nothing: the next one is asked.

const { plain } = require('./logic.js')

/**
 * The sources, in the order a box has them by default. A source is a list of steps; the first step with a picture wins.
 *
 *   id, label, setting   the name in `coverOrder`, the name in the webapp, the on/off setting of the manifest
 *   steps[]:
 *     url, method, headers, body   the question; `{artist}`, `{album}`, `{title}` are filled in (see fill() below)
 *     cacheHours                   a list that hardly changes (all programmes of a broadcaster) is asked again after this long
 *     items                        where the list of entries is in the JSON answer ('' : the answer itself is the list, or one entry)
 *     image                        where the picture is in one entry ("document.imageUrl", "results.0.artworkUrl100" style)
 *     allow                        the picture's address must match this; else the entry is skipped
 *     rewrite(url)                 optional: the address that is really used (a bigger size, another picture server)
 *     name, names, match           optional: the entry must be about this track: its `name` (path in the entry) is compared with
 *                                  the text of `names` (fields of the track) as `match` says: 'equal', 'either' or 'part'
 */
const SOURCES = [
  {
    id: 'itunes',
    label: 'Apple (iTunes)',
    setting: 'coverItunes',
    steps: [
      {
        url: 'https://itunes.apple.com/search?entity=album&limit=1&term={artist+album|title}',
        items: 'results',
        image: 'artworkUrl100',
        allow: /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//i,
        rewrite: (url) => url.replace(/\/\d+x\d+bb\./, '/600x600bb.'),
      },
    ],
  },
  {
    id: 'sr',
    label: 'Sveriges Radio',
    setting: 'coverSr',
    steps: [
      // the episode by its title (the Play app of SR sends the episode's title, and a date line for artist and album)
      {
        url: 'https://web-api.sr.se/v1/search/episode?query={title}',
        items: 'hits',
        name: 'document.title',
        names: ['title'],
        match: 'equal',
        image: 'document.imageUrl',
        allow: /^https:\/\/static-cdn\.sr\.se\/images\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$/i,
        rewrite: (url) => url.replace(/^https:\/\/static-cdn\.sr\.se\/images\/(\d+)\/(.+)$/i, 'https://image-api.sr.se/v1/static/AA/$1/$2?w=600&h=600&q=75'),
      },
      // the programme, then the channel, by name
      {
        url: 'https://api.sr.se/api/v2/programs/index?format=json&pagination=false',
        cacheHours: 24,
        items: 'programs',
        name: 'name',
        names: ['artist', 'album', 'title'],
        match: 'part',
        image: 'programimage',
        allow: /^https:\/\/static-cdn\.sr\.se\//i,
      },
      {
        url: 'https://api.sr.se/api/v2/channels?format=json&pagination=false',
        cacheHours: 24,
        items: 'channels',
        name: 'name',
        names: ['artist', 'album', 'title'],
        match: 'part',
        image: 'image',
        allow: /^https:\/\/static-cdn\.sr\.se\//i,
      },
    ],
  },
  {
    id: 'ard',
    label: 'ARD Audiothek',
    setting: 'coverArd',
    steps: [
      {
        url: 'https://api.ardaudiothek.de/graphql',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: {
          query: 'query($q: String, $limit: Int) { search(query: $q, limit: $limit) { programSets { nodes { title image { url } } } } }',
          variables: { q: '{artist|album|title}', limit: 5 },
        },
        items: 'data.search.programSets.nodes',
        name: 'title',
        names: ['artist', 'album', 'title'],
        match: 'either',
        image: 'image.url',
        allow: /^https:\/\/api\.ardmediathek\.de\//i,
        rewrite: (url) => url.replace('{width}', '600'),
      },
    ],
  },
]

const SOURCE_IDS = SOURCES.map((source) => source.id)
const DEFAULT_ORDER = SOURCE_IDS.join(',')
const MAX_TEXT = 120 // longest piece of the track that goes into a question

/**
 * The sources to ask, in order: what `coverOrder` names (a name that is not a source is ignored, a source that is not named comes last,
 * in the default order), without those the user switched off (`coverItunes: false`, ...).
 */
function sourceOrder(settings) {
  const named = String(settings?.coverOrder ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => SOURCE_IDS.includes(id))
  const all = [...new Set([...named, ...SOURCE_IDS])]
  return all.filter((id) => settings?.[SOURCES.find((source) => source.id === id).setting] !== false)
}

/** `a.b.0.c` -> the value in a JSON document (a number is a place in a list); undefined when the way ends. */
function getPath(value, path) {
  let here = value
  for (const part of String(path ?? '').split('.')) {
    if (part === '') continue
    if (here === null || typeof here !== 'object') return undefined
    here = here[part]
  }
  return here
}

/**
 * Puts the track into a text: `{title}`, `{artist}`, `{album}`; `{artist|album|title}` is the first of them that is not empty;
 * `{artist+album|title}` joins what is there with a space. `encode`: for an address (the text is made safe for it).
 * Returns null when a `{...}` has nothing to put in (a question about nothing is not asked).
 */
function fill(text, track, encode) {
  let empty = false
  const filled = String(text).replace(/\{([a-z]+(?:[|+][a-z]+)*)\}/g, (_all, spec) => {
    const value = spec
      .split('+')
      .map((alternatives) => {
        for (const field of alternatives.split('|')) {
          const found = String(track?.[field] ?? '').trim()
          if (found) return found.slice(0, MAX_TEXT)
        }
        return ''
      })
      .filter(Boolean)
      .join(' ')
    if (!value) empty = true
    return encode ? encodeURIComponent(value) : value
  })
  return empty ? null : filled
}

/** `fill` for every text inside a JSON body (not for the keys). */
function fillBody(value, track) {
  if (typeof value === 'string') return fill(value, track, false)
  if (Array.isArray(value)) {
    const out = value.map((item) => fillBody(item, track))
    return out.includes(null) ? null : out
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      const filled = fillBody(item, track)
      if (filled === null) return null
      out[key] = filled
    }
    return out
  }
  return value
}

/**
 * The picture in the answer of one step: the first entry that is about the track (if the step says how to tell) and whose picture
 * address is allowed; '' when there is none. `names` and `name` decide what "about the track" is:
 *   equal   the entry's name is exactly what the phone names (artist, album or title - as `names` lists them)
 *   either  one contains the other
 *   part    equal, or the entry's name (six letters or more) is part of what the phone names; the longest name wins
 */
function pickCover(step, json, track) {
  // (no `items`: the answer is the list - or, when it is an object, one entry that `image` looks into)
  const entries = step.items ? getPath(json, step.items) : Array.isArray(json) ? json : json && typeof json === 'object' ? [json] : null
  if (!Array.isArray(entries)) return ''
  const wanted = (step.names ?? []).map((field) => plain(track?.[field])).filter(Boolean)
  const needsName = Boolean(step.name)
  let best = ''
  let bestLength = -1
  for (const entry of entries) {
    const raw = String(getPath(entry, step.image) ?? '')
    if (!step.allow.test(raw)) continue
    const picture = step.rewrite ? step.rewrite(raw) : raw
    if (!needsName) return picture
    const name = plain(getPath(entry, step.name))
    if (!name) continue
    const hit =
      step.match === 'either'
        ? wanted.some((w) => w.includes(name) || name.includes(w))
        : step.match === 'part'
          ? wanted.some((w) => w === name || (name.length >= 6 && w.includes(name)))
          : wanted.includes(name)
    if (!hit) continue
    if (step.match !== 'part') return picture
    if (name.length > bestLength) {
      best = picture
      bestLength = name.length
    }
  }
  return best
}

/**
 * Asks the sources for a cover. `request` is fetch; `trace(text)` (optional) gets a line for every step (the helper script of
 * docs/handy-stream-cover.md prints them). `find(track, order)` gives the picture's address, '' when no source has one, and null
 * when not one source could be reached at all (so that the caller asks again later instead of remembering "no cover").
 */
function createCoverFinder({ request, clock = Date.now, trace = () => {} }) {
  const lists = new Map() // address -> { at, json }

  const ask = async (step, track) => {
    const url = fill(step.url, track, true)
    if (!url) return { skipped: true }
    const body = step.body ? fillBody(step.body, track) : undefined
    if (step.body && !body) return { skipped: true }
    const key = `${url}${body ? JSON.stringify(body) : ''}`
    const kept = lists.get(key)
    if (step.cacheHours && kept && clock() - kept.at < step.cacheHours * 3600000) return { json: kept.json, cached: true, url }
    trace(`${step.method ?? 'GET'} ${url}${body ? ` ${JSON.stringify(body.variables ?? body)}` : ''}`)
    const response = await request(url, {
      method: step.method ?? 'GET',
      headers: { 'user-agent': 'MuPiBox', ...(step.headers ?? {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return { url, status: response.status }
    const json = await response.json()
    if (step.cacheHours) lists.set(key, { at: clock(), json })
    return { json, url }
  }

  return {
    async find(track, order) {
      let reached = 0
      let tried = 0
      for (const id of order) {
        const source = SOURCES.find((candidate) => candidate.id === id)
        if (!source) continue
        for (const step of source.steps) {
          let answer
          try {
            answer = await ask(step, track)
          } catch (err) {
            tried++
            trace(`${source.id}: ${String(err?.message ?? err)}`)
            continue
          }
          if (answer.skipped) {
            trace(`${source.id}: nothing to ask (a field the question needs is empty)`)
            continue
          }
          tried++
          if (!answer.json) {
            trace(`${source.id}: answer ${answer.status}`)
            continue
          }
          reached++
          const picture = pickCover(step, answer.json, track)
          trace(`${source.id}: ${picture ? `picture ${picture}` : 'no entry that fits'}${answer.cached ? ' (list from the day before)' : ''}`)
          if (picture) return picture
        }
      }
      return tried > 0 && reached === 0 ? null : ''
    },
  }
}

module.exports = { SOURCES, SOURCE_IDS, DEFAULT_ORDER, sourceOrder, getPath, fill, fillBody, pickCover, createCoverFinder }
