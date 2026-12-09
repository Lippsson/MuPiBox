// Phone stream: the parts without side effects - what `pactl`, `bluetoothctl` and `busctl` say, turned into plain values, and the
// text of the status block. api.js does the running of the commands.
'use strict'

const MAC = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i

/** How long the box is visible for new devices when the user asks for it (the choices of the setting "pairMinutes"). */
/** How many percent a press of the volume keys changes the box's volume (the player's own step of +5 / -5). */
const VOLUME_STEP = 5
const PAIR_MINUTES = [1, 2, 5]
const DEFAULT_PAIR_MINUTES = 2

/** The settings; whatever is missing or odd is the default. */
function readConfig(settings) {
  const minutes = Number(settings?.pairMinutes)
  return {
    pauseBox: settings?.pauseBox !== false,
    pausePhone: settings?.pausePhone !== false,
    coverLookup: settings?.coverLookup !== false,
    pairMinutes: PAIR_MINUTES.includes(minutes) ? minutes : DEFAULT_PAIR_MINUTES,
  }
}

/** "AA_BB_CC_DD_EE_FF" (the Pulse spelling) -> "AA:BB:CC:DD:EE:FF". */
function macFromPulse(text) {
  const found = /([0-9A-F]{2}(?:_[0-9A-F]{2}){5})/i.exec(String(text))
  return found ? found[1].replace(/_/g, ':').toUpperCase() : null
}

/** The BlueZ object path of a device ("/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF"), null for anything that is not a MAC. */
function devicePath(mac) {
  return MAC.test(String(mac)) ? `/org/bluez/hci0/dev_${String(mac).toUpperCase().replace(/:/g, '_')}` : null
}

/**
 * The Bluetooth sources of `pactl list sources` (LC_ALL=C): a phone (or a tablet, a laptop) that is connected as the sender of
 * A2DP audio shows up as `bluez_source.<MAC>.a2dp_source` (older PulseAudio: `bluez_input.<MAC>.0`). The monitors of sinks (a
 * Bluetooth headphone) end in ".monitor" and are not meant.
 */
function parseSources(text) {
  const out = []
  for (const block of String(text ?? '').split(/^Source #\d+\s*$/m)) {
    const name = /^\s*Name:\s*(\S+)/m.exec(block)?.[1]
    if (!name || !/^bluez_(?:source|input)\./i.test(name) || name.endsWith('.monitor')) continue
    const mac = macFromPulse(name)
    if (!mac) continue
    const description = /^\s*Description:\s*(.+?)\s*$/m.exec(block)?.[1] ?? ''
    out.push({ name, mac, description, state: /^\s*State:\s*(\w+)/m.exec(block)?.[1]?.toUpperCase() ?? 'SUSPENDED' })
  }
  return out
}

/** `bluetoothctl info <MAC>`: the name the device calls itself, and whether it is connected / paired. */
function parseInfo(text) {
  const field = (key) => new RegExp(`^\\s*${key}:\\s*(.+?)\\s*$`, 'm').exec(String(text ?? ''))?.[1]
  return {
    name: field('Alias') ?? field('Name') ?? '',
    icon: field('Icon') ?? '',
    connected: field('Connected') === 'yes',
    paired: field('Paired') === 'yes',
  }
}

/** The name shown for a device: what it calls itself; the Pulse description is "<Name>" too, or the MAC spelt with dashes. */
function deviceName(info, source) {
  const fromPulse = source?.description && !/^[0-9A-F]{2}([-_:][0-9A-F]{2}){5}$/i.test(source.description) ? source.description : ''
  return info?.name || fromPulse || source?.mac || ''
}

/** `busctl get-property ... Status` -> 'playing' | 'paused' | 'stopped' | ... ('' when it is not a clear answer). */
function parseStatus(text) {
  return /^\s*s\s+"([a-z-]+)"/i.exec(String(text ?? ''))?.[1]?.toLowerCase() ?? ''
}

/**
 * busctl writes a string the way C does: a character outside ASCII as the octal bytes of its UTF-8 (`\303\274` for "ü"), a quote,
 * an apostrophe or a backslash with a backslash before it, `\n` and `\t`, `\xNN`. Back to the real text.
 */
function unescapeC(text) {
  const raw = Buffer.from(String(text ?? ''), 'utf8')
  const simple = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11 }
  const bytes = []
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== 92 || i + 1 >= raw.length) {
      bytes.push(raw[i])
      continue
    }
    const next = String.fromCharCode(raw[i + 1])
    if (/[0-7]/.test(next)) {
      let digits = ''
      while (digits.length < 3 && i + 1 < raw.length && /[0-7]/.test(String.fromCharCode(raw[i + 1]))) digits += String.fromCharCode(raw[++i])
      bytes.push(parseInt(digits, 8) & 255)
    } else if (next === 'x' && /^[0-9a-f]{2}$/i.test(raw.subarray(i + 2, i + 4).toString())) {
      bytes.push(parseInt(raw.subarray(i + 2, i + 4).toString(), 16))
      i += 3
    } else {
      bytes.push(simple[next] ?? raw[i + 1])
      i++
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

/** `busctl get-property ... Track` (a{sv} 3 "Title" s "..." "Artist" s "..."): title, artist, album. */
function parseTrack(text) {
  const raw = String(text ?? '')
  const pick = (key) => {
    const found = new RegExp(`"${key}"\\s+s\\s+"((?:[^"\\\\]|\\\\.)*)"`).exec(raw)?.[1]
    return found ? unescapeC(found) : ''
  }
  return { title: pick('Title'), artist: pick('Artist'), album: pick('Album') }
}

/**
 * `busctl get-property ... Shuffle Repeat` (two lines, `s "off"` each; only a phone that has the settings answers): shuffle is
 * 'off' | 'alltracks' | 'group', repeat 'off' | 'singletrack' | 'alltracks' | 'group'; '' for what is not there.
 */
function parseModes(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const word = (line) => /^\s*s\s+"([a-z]+)"/i.exec(line ?? '')?.[1]?.toLowerCase() ?? ''
  const shuffle = word(lines[0])
  const repeat = word(lines[1])
  return { shuffle: ['off', 'alltracks', 'group'].includes(shuffle) ? shuffle : '', repeat: ['off', 'singletrack', 'alltracks', 'group'].includes(repeat) ? repeat : '' }
}

/**
 * The two volumes together: what to do now. `synced` is what both had at the last look (-1: not together yet - the box leads),
 * `box` and `phone` what they are now (percent). { to: 'phone' | 'box', value } to set one of them, { to: '', value } when they agree.
 * The phone's slider has 127 steps: a difference below 1 % is the same value. When both moved, the phone wins (it is what is touched).
 */
function volumeSync(synced, box, phone) {
  if (synced < 0) return box === phone ? { to: '', value: box } : { to: 'phone', value: box }
  if (phone !== synced) return phone === box ? { to: '', value: phone } : { to: 'box', value: phone }
  if (box !== synced) return { to: 'phone', value: box }
  return { to: '', value: synced }
}

/** The mode the next press of the button chooses: shuffle on / off; repeat all, one, off (as the player's own button does). */
function nextShuffle(current) {
  return current === 'off' ? 'alltracks' : 'off'
}
function nextRepeat(current) {
  return current === 'off' ? 'alltracks' : current === 'alltracks' || current === 'group' ? 'singletrack' : 'off'
}

/** `busctl get-property ... Position` ("u 135870", milliseconds) -> the position in ms, -1 when it is not a clear answer. */
function parsePosition(text) {
  const found = /^\s*u\s+(\d+)/.exec(String(text ?? ''))
  return found ? Number(found[1]) : -1
}

/** The length of the track in ms from the Track property ("Duration" u 318000), 0 when it is not there. */
function parseDuration(text) {
  const found = /"Duration"\s+u\s+(\d+)/.exec(String(text ?? ''))
  return found ? Number(found[1]) : 0
}

/** The address that asks iTunes for the album art of a track (the search needs no key). */
function coverUrl(track) {
  const term = [track?.artist, track?.album || track?.title].filter(Boolean).join(' ').trim()
  return term ? `https://itunes.apple.com/search?entity=album&limit=1&term=${encodeURIComponent(term)}` : null
}

/** The picture from an iTunes answer (a bigger size than the 100 px it names); '' when there is none. Only Apple's picture server counts. */
function parseCover(json) {
  const url = String(json?.results?.[0]?.artworkUrl100 ?? '')
  return /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//i.test(url) ? url.replace(/\/\d+x\d+bb\./, '/600x600bb.') : ''
}

/** What the ARD Audiothek is asked for: the show (the artist, as a podcast app names it), else the album, else the title; null when there is nothing. */
function ardTerm(track) {
  return String(track?.artist || track?.album || track?.title || '').trim() || null
}

/** Lower case, only letters and digits: so that a show's title and what the phone calls it can be compared. */
function plain(text) {
  return String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/**
 * The picture of the show from an ARD Audiothek search answer: the first show whose title is what the phone names (or part of it, or
 * contains it); '' when none is. Only the ARD's picture server counts.
 */
function parseArdCover(json, track) {
  const wanted = [track?.artist, track?.album, track?.title].map(plain).filter(Boolean)
  for (const node of json?.data?.search?.programSets?.nodes ?? []) {
    const title = plain(node?.title)
    const url = String(node?.image?.url ?? '')
    if (!title || !wanted.some((w) => w.includes(title) || title.includes(w))) continue
    if (/^https:\/\/api\.ardmediathek\.de\//i.test(url)) return url.replace('{width}', '600')
  }
  return ''
}

/**
 * The picture of a Sveriges Radio programme or channel (the answer of api.sr.se `programs/index` or `channels`, with `name` and
 * `programimage` / `image`): the one whose name is what the phone names (or is in it, from six letters on, so that "P3" does not
 * match every title; the longest name wins); '' when none is. Only SR's picture server counts.
 */
function parseSrCover(json, track) {
  const wanted = [track?.artist, track?.album, track?.title].map(plain).filter(Boolean)
  let best = ''
  let bestLength = 0
  for (const entry of [...(json?.programs ?? []), ...(json?.channels ?? [])]) {
    const name = plain(entry?.name)
    const url = String(entry?.programimage ?? entry?.image ?? '')
    if (!name || name.length < bestLength || !/^https:\/\/static-cdn\.sr\.se\//i.test(url)) continue
    if (wanted.some((w) => w === name || (name.length >= 6 && w.includes(name)))) {
      best = url
      bestLength = name.length
    }
  }
  return best
}

/**
 * Sveriges Radio's own search for an episode by the title the phone shows (its Play app sends the episode's title, and a date line
 * for artist and album). The page of sverigesradio.se asks the same address; the open API's search has been switched off.
 */
function srEpisodeUrl(track) {
  const title = String(track?.title ?? '').trim().slice(0, 120)
  return title ? `https://web-api.sr.se/v1/search/episode?query=${encodeURIComponent(title)}` : null
}

/** The picture (600 x 600) of the episode in the answer of that search whose title is the phone's title; '' when there is none. */
function parseSrEpisodeCover(json, track) {
  const wanted = plain(track?.title)
  if (!wanted) return ''
  for (const hit of json?.hits ?? []) {
    const doc = hit?.document
    if (plain(doc?.title) !== wanted) continue
    const image = /^https:\/\/static-cdn\.sr\.se\/images\/(\d+)\/([\w-]+\.(?:jpe?g|png|webp))$/i.exec(String(doc?.imageUrl ?? ''))
    if (image) return `https://image-api.sr.se/v1/static/AA/${image[1]}/${image[2]}?w=600&h=600&q=75`
  }
  return ''
}

/**
 * The play queue of the phone from `busctl --json=short call ... MediaFolder1 ListItems`: the items of the "NowPlaying" folder in the
 * order of the queue (their track number, else the number of the item). Only a BlueZ that browses the phone has this (see docs).
 */
function parseQueue(text) {
  let doc
  try {
    doc = JSON.parse(String(text ?? ''))
  } catch {
    return []
  }
  const map = doc?.data?.[0]
  if (!map || typeof map !== 'object') return []
  const items = []
  for (const [path, props] of Object.entries(map)) {
    const index = /\/NowPlaying\/item(\d+)$/.exec(path)?.[1]
    if (index === undefined) continue
    const meta = props?.Metadata?.data ?? {}
    const title = String(meta.Title?.data ?? props?.Name?.data ?? '')
    if (!title) continue
    items.push({ path, index: Number(index), title, artist: String(meta.Artist?.data ?? ''), album: String(meta.Album?.data ?? ''), number: Number(meta.TrackNumber?.data ?? 0) })
  }
  return items.sort((x, y) => x.number - y.number || x.index - y.index).map(({ path, title, artist, album }) => ({ path, title, artist, album }))
}

/** Is `path` an item of the queue of this device's player? (only such a path is played) */
function isQueueItem(mac, path) {
  const base = devicePath(mac)
  return !!base && String(path).startsWith(`${base}/player0/NowPlaying/item`) && /^\d+$/.test(String(path).slice(`${base}/player0/NowPlaying/item`.length))
}

/** The index of the track that plays now in a queue (by its title; -1 when it is not in the list). */
function currentIndex(items, track) {
  if (!track?.title) return -1
  const same = (item) => item.title === track.title && (!track.artist || !item.artist || item.artist === track.artist)
  return items.findIndex(same)
}

/** The object path of the audio stream of a device (`busctl tree org.bluez --list`): ".../dev_<MAC>/fd0", null when there is none. */
function transportPath(treeText, mac) {
  const base = devicePath(mac)
  if (!base) return null
  return (
    String(treeText ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.startsWith(`${base}/fd`) && /^\d+$/.test(line.slice(`${base}/fd`.length))) ?? null
  )
}

/** `busctl get-property ... MediaTransport1 Volume` ("q 61", 0..127 as AVRCP has it) -> percent, -1 when it is not a clear answer. */
function parseTransportVolume(text) {
  const found = /^\s*q\s+(\d+)/.exec(String(text ?? ''))
  return found && Number(found[1]) <= 127 ? Math.round((Number(found[1]) * 100) / 127) : -1
}

/** Percent -> the value AVRCP wants (0..127). */
function transportValue(percent) {
  return Math.round((Math.min(100, Math.max(0, percent)) * 127) / 100)
}

/** The number of the loopback's sink input in `pactl list sink-inputs` ("Loopback from <device>"), null when there is none. */
function loopbackInput(text, deviceName) {
  for (const block of String(text ?? '').split('Sink Input #').slice(1)) {
    const named = /media\.name = "Loopback from ([^"]*)"/.exec(block)
    if (named && (!deviceName || named[1] === deviceName)) return Number(/^\d+/.exec(block)?.[0])
  }
  return null
}

/**
 * What the loopback's volume (percent) must be to cancel the phone's own attenuation: the phone turns the sound down by its slider
 * cubed (measured, Pixel 9 Pro: -3 dB at 87 %, -14 dB at 56 %, -39 dB at 24 %), PulseAudio's percent is cubed too, so 100 / slider
 * undoes it. Then only the box's volume decides how loud it is. Limited (the quiet end of the slider is mostly noise).
 */
function makeupPercent(phonePercent) {
  if (!(phonePercent > 0)) return 100
  return Math.min(300, Math.max(100, Math.round(10000 / phonePercent)))
}

/** Whether `pactl list short modules` already has a loopback that takes `sourceName` (PulseAudio's own policy module makes one). */
function hasLoopback(modulesText, sourceName) {
  return String(modulesText ?? '')
    .split('\n')
    .some((line) => /\bmodule-loopback\b/.test(line) && line.includes(`source=${sourceName}`))
}

/** The id `pactl load-module` prints (null when it printed anything else). */
function parseModuleId(text) {
  const id = /^\s*(\d+)\s*$/m.exec(String(text ?? ''))?.[1]
  return id ? Number(id) : null
}

/** Is a box player playing? (Spotify says "pause", the local player "playing" - the same test as the buttons' own.) */
function isPlaying(meta) {
  if (meta?.currentPlayer === 'spotify') return meta.pause === false
  if (meta?.currentPlayer === 'mplayer') return meta.playing === true
  return false
}

/**
 * What "the phone is playing" means: what the phone says over AVRCP; a phone without AVRCP is playing while Pulse has audio
 * flowing from its source (RUNNING).
 */
function isPhonePlaying(source, avrcpStatus) {
  if (!source) return false
  // (a phone that says over AVRCP what it does is believed: its source stays RUNNING for a moment after a pause)
  if (avrcpStatus) return avrcpStatus === 'playing'
  return source.state === 'RUNNING'
}

/** The name the box shows to a phone while it is visible: the name of the box from its config (letters, digits, space . _ -), else null. */
function visibleName(configured) {
  const name = String(configured ?? '').trim()
  return /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,29}$/.test(name) ? name : null
}

/** What the box says when a button of the box opened the pairing (there is no screen to look at); the language of the box's voice. */
function readyText(lang) {
  const code = String(lang ?? '').slice(0, 2).toLowerCase()
  const words = {
    en: 'Bluetooth is ready',
    sv: 'Bluetooth är redo',
    fr: 'Le Bluetooth est prêt',
    es: 'El Bluetooth está listo',
    it: 'Il Bluetooth è pronto',
    nl: 'Bluetooth is klaar',
    da: 'Bluetooth er klar',
    nb: 'Bluetooth er klar',
    fi: 'Bluetooth on valmis',
    pl: 'Bluetooth jest gotowy',
    pt: 'O Bluetooth está pronto',
    tr: 'Bluetooth hazır',
    uk: 'Bluetooth готовий',
    ru: 'Bluetooth готов',
    cs: 'Bluetooth je připraven',
    el: 'Το Bluetooth είναι έτοιμο',
  }
  return words[code] ?? 'Bluetooth ist bereit'
}

/** The lines of the status block (settings page) and the text the display shows. */
function statusRows(view) {
  const rows = []
  if (view.error) rows.push({ label: 'Bluetooth', value: view.error, tone: 'error' })
  if (view.pairing) {
    rows.push({ label: 'Koppeln', value: `Die Box ist sichtbar (noch ${Math.max(1, Math.ceil(view.pairingLeft / 60))} Min.): auf dem Handy in den Bluetooth-Einstellungen „${view.boxName || 'MuPiBox'}“ wählen`, tone: 'warn' })
  }
  if (view.connected) {
    rows.push({ label: 'Gerät', value: view.name || view.mac, tone: 'ok' })
    rows.push({ label: 'Zustand', value: view.playing ? 'Spielt' : 'Verbunden, spielt nichts', tone: view.playing ? 'ok' : 'warn' })
    if (view.title) rows.push({ label: 'Titel', value: view.artist ? `${view.artist} – ${view.title}` : view.title })
  } else if (!view.error) {
    rows.push({ label: 'Gerät', value: 'Kein Handy verbunden', tone: 'warn' })
  }
  return rows
}

module.exports = {
  MAC,
  VOLUME_STEP,
  PAIR_MINUTES,
  DEFAULT_PAIR_MINUTES,
  readConfig,
  macFromPulse,
  devicePath,
  parseSources,
  parseInfo,
  deviceName,
  parseStatus,
  parseTrack,
  unescapeC,
  parseQueue,
  transportPath,
  parseTransportVolume,
  transportValue,
  isQueueItem,
  currentIndex,
  parseModes,
  nextShuffle,
  volumeSync,
  loopbackInput,
  makeupPercent,
  nextRepeat,
  parsePosition,
  parseDuration,
  coverUrl,
  parseCover,
  ardTerm,
  parseArdCover,
  parseSrCover,
  srEpisodeUrl,
  parseSrEpisodeCover,
  hasLoopback,
  parseModuleId,
  isPlaying,
  isPhonePlaying,
  readyText,
  visibleName,
  statusRows,
}
