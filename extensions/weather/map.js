// The weather, map of the detail page (SMHI only): the rain radar of SMHI over a map of OpenStreetMap, centred on the place, with the
// last three hours as a film and a slider over the map as on the page of SMHI. The box fetches the tiles and the radar pictures (api.js: /tile, /radar, /radarframes) and keeps them, so the
// display asks the box, not the internet; the map is drawn here on a canvas.
//
// The radar picture of SMHI is a PNG of 471 x 887 pixels, 2 km each, in SWEREF 99 TM (UTM zone 33 N, GRS 80: the GeoTIFF of the same
// picture says so); the pixels with an echo are turned into squares on the map (only they are drawn: a picture is mostly empty).

export const TILE = 256
/** The radar picture of Sweden: the corner of its first pixel (SWEREF 99 TM metres) and the size of a pixel. */
export const RADAR = { x0: 126648.404, y0: 7771252.876, size: 2014.958, width: 471, height: 887 }
export const ZOOMS = { min: 4, max: 9, start: 7 }
export const FRAMES = 36 // a picture every five minutes: the last three hours
export const FRAME_MS = 5 * 60 * 1000

// ---------- the maths ----------

// (SWEREF 99 TM: transverse Mercator, central meridian 15 degrees east, scale 0.9996, false easting 500 000 m; the Krüger series of the
// third flattening n, good to a millimetre in Sweden)
const F = 1 / 298.257222101
const N = F / (2 - F)
const K0 = 0.9996
const E0 = 500000
const LON0 = 15
const AA = (6378137 / (1 + N)) * (1 + (N * N) / 4 + N ** 4 / 64)
const ALPHA = [N / 2 - (2 * N * N) / 3 + (5 * N ** 3) / 16 + (41 * N ** 4) / 180, (13 * N * N) / 48 - (3 * N ** 3) / 5 + (557 * N ** 4) / 1440, (61 * N ** 3) / 240 - (103 * N ** 4) / 140, (49561 * N ** 4) / 161280]
const BETA = [N / 2 - (2 * N * N) / 3 + (37 * N ** 3) / 96 - N ** 4 / 360, N * N / 48 + N ** 3 / 15 - (437 * N ** 4) / 1440, (17 * N ** 3) / 480 - (37 * N ** 4) / 840, (4397 * N ** 4) / 161280]
const DELTA = [2 * N - (2 * N * N) / 3 - 2 * N ** 3 + (116 * N ** 4) / 45, (7 * N * N) / 3 - (8 * N ** 3) / 5 - (227 * N ** 4) / 45, (56 * N ** 3) / 15 - (136 * N ** 4) / 35, (4279 * N ** 4) / 630]
const RAD = Math.PI / 180

/** The place on the map of SMHI's radar: SWEREF 99 TM metres `{ e, n }` of a place in degrees. */
export function toSweref(lat, lon) {
  const phi = lat * RAD
  const dl = (lon - LON0) * RAD
  const c = (2 * Math.sqrt(N)) / (1 + N)
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - c * Math.atanh(c * Math.sin(phi)))
  const xi0 = Math.atan2(t, Math.cos(dl))
  const eta0 = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t))
  let xi = xi0
  let eta = eta0
  ALPHA.forEach((a, i) => {
    const j = 2 * (i + 1)
    xi += a * Math.sin(j * xi0) * Math.cosh(j * eta0)
    eta += a * Math.cos(j * xi0) * Math.sinh(j * eta0)
  })
  return { e: E0 + K0 * AA * eta, n: K0 * AA * xi }
}

/** And back: the degrees `{ lat, lon }` of SWEREF 99 TM metres. */
export function fromSweref(e, n) {
  const xi0 = n / (K0 * AA)
  const eta0 = (e - E0) / (K0 * AA)
  let xi = xi0
  let eta = eta0
  BETA.forEach((b, i) => {
    const j = 2 * (i + 1)
    xi -= b * Math.sin(j * xi0) * Math.cosh(j * eta0)
    eta -= b * Math.cos(j * xi0) * Math.sinh(j * eta0)
  })
  const chi = Math.asin(Math.sin(xi) / Math.cosh(eta))
  let phi = chi
  DELTA.forEach((d, i) => (phi += d * Math.sin(2 * (i + 1) * chi)))
  return { lat: phi / RAD, lon: LON0 + Math.atan2(Math.sinh(eta), Math.cos(xi)) / RAD }
}

/** A place on the world map of the tiles, as a fraction of its width and height (0 - 1; web Mercator). */
export function worldOf(lat, lon) {
  const s = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * RAD)
  return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
}

/** The degrees of a place of the world map. */
export function lonLatOf(x, y) {
  return { lon: x * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD) }
}

/**
 * The squares of a radar picture: from its pixels (RGBA, `width` x `height`) those that show an echo, with their place on the world map
 * and their size (as fractions of the map's width), in groups of one colour: `[{ color, squares: Float32Array [x, y, size, ...] }]`.
 * Transparent pixels, the faint shading of the area the radars reach and the black of the SMHI logo are not echoes.
 */
export function radarEchoes(rgba, width = RADAR.width, height = RADAR.height) {
  const groups = new Map()
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const at = (j * width + i) * 4
      const a = rgba[at + 3]
      const r = rgba[at]
      const g = rgba[at + 1]
      const b = rgba[at + 2]
      if (a < 100 || (r === 0 && g === 0 && b === 0)) continue
      const { lat, lon } = fromSweref(RADAR.x0 + (i + 0.5) * RADAR.size, RADAR.y0 - (j + 0.5) * RADAR.size)
      const w = worldOf(lat, lon)
      const size = RADAR.size / (40075016.686 * Math.cos(lat * RAD))
      const key = (r << 16) | (g << 8) | b
      let list = groups.get(key)
      if (!list) groups.set(key, (list = []))
      list.push(w.x, w.y, size)
    }
  }
  return [...groups.entries()].map(([key, list]) => ({ color: `rgb(${key >> 16},${(key >> 8) & 255},${key & 255})`, squares: Float32Array.from(list) }))
}

/** The tiles a view needs: `{ z, x, y, left, top }` with the place of each on the canvas, for a view whose top left is at (`left`, `top`) world pixels. */
export function tilesFor(z, left, top, width, height) {
  const count = 2 ** z
  const out = []
  for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height - 1) / TILE); ty++) {
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width - 1) / TILE); tx++) {
      if (ty < 0 || ty >= count) continue
      out.push({ z, x: ((tx % count) + count) % count, y: ty, left: Math.round(tx * TILE - left), top: Math.round(ty * TILE - top) })
    }
  }
  return out
}

// ---------- the time line ----------

const partsOf = (ms, zone) => {
  const options = { hour: 'numeric', minute: 'numeric', day: 'numeric', month: 'numeric', hourCycle: 'h23' }
  let parts
  try {
    parts = new Intl.DateTimeFormat('en-GB', zone ? { ...options, timeZone: zone } : options).formatToParts(ms)
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(ms)
  }
  const get = (type) => Number(parts.find((p) => p.type === type)?.value)
  return { hour: get('hour') % 24, minute: get('minute'), day: get('day'), month: get('month') }
}

const capital = (text) => (text ? text[0].toLocaleUpperCase() + text.slice(1) : text)

/** The time of day of a moment in the time zone ("23:35"). */
export const clockOf = (ms, zone) => {
  const p = partsOf(ms, zone)
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

/** The name of the day of a moment in the language of the box, as on the page of SMHI: "Today", "Yesterday", else the short weekday. */
export function dayName(ms, now, zone, lang) {
  const a = partsOf(ms, zone)
  const b = partsOf(now, zone)
  const dayDiff = a.month === b.month && a.day === b.day ? 0 : partsOf(ms + 24 * 3600 * 1000, zone).day === b.day && partsOf(ms + 24 * 3600 * 1000, zone).month === b.month ? -1 : null
  try {
    if (dayDiff !== null) return capital(new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(dayDiff, 'day'))
    return capital(new Intl.DateTimeFormat(lang, zone ? { weekday: 'short', timeZone: zone } : { weekday: 'short' }).format(ms))
  } catch {
    return ''
  }
}

/** The line under the slider: a tick for every picture, the hours a little longer and named (at midnight with the day). */
export function ticksOf(times, zone, lang) {
  return times.map((t) => {
    const p = partsOf(t, zone)
    const full = p.minute === 0
    return { t, major: full, label: full ? (p.hour === 0 ? new Intl.DateTimeFormat(lang, zone ? { weekday: 'short', timeZone: zone } : { weekday: 'short' }).format(t) : String(p.hour).padStart(2, '0')) : '' }
  })
}

/** Where on the slider (0 - 1) a moment lies, and the picture a place on it (0 - 1) is nearest to. */
export const fractionOf = (t, first, last) => (last > first ? Math.max(0, Math.min(1, (t - first) / (last - first))) : 1)
export function nearestTime(fraction, times, first = times[0], last = times.at(-1)) {
  if (times.length === 0) return null
  const goal = first + Math.max(0, Math.min(1, fraction)) * (last - first)
  return times.reduce((best, t) => (Math.abs(t - goal) < Math.abs(best - goal) ? t : best), times[0])
}

// ---------- the page ----------

const BLUE = '#0b6fcf'
const PLAY = `<svg viewBox="0 0 24 24" width="26" height="26"><path d="M6 4.5v15l13-7.5z" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/></svg>`
const PAUSE = `<svg viewBox="0 0 24 24" width="26" height="26"><path d="M7 5v14M17 5v14" fill="none" stroke="${BLUE}" stroke-width="3.5" stroke-linecap="round"/></svg>`

/**
 * The map in `container`: `o` is `{ lat, lon, zone, lang, tx, apiUrl, fetchApi }`. It shows the place with the radar of the last hours as a
 * film, with a slider over the map as on the page of SMHI (the picture in the thumb's place; a drag shows the others, the button plays
 * and stops the film), zoom buttons and a drag with the finger; returns `{ destroy }`.
 */
export function mountMap(container, o) {
  const { lat, lon, zone, lang, tx, apiUrl, fetchApi } = o
  const place = worldOf(lat, lon)
  const base = `${apiUrl}/ext/weather`
  let z = ZOOMS.start
  let center = { ...place }
  let slots = [] // the moments of the pictures the box offers, oldest first
  const loaded = new Map() // moment -> groups of echoes
  let shownAt = null // the moment on show
  let playing = true
  let destroyed = false
  let timer = null
  let failed = false

  const root = document.createElement('div')
  root.style.cssText = 'position:relative;flex:1;min-width:0;overflow:hidden;touch-action:none;background:#aad3df;cursor:grab'
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
  root.append(canvas)
  const note = document.createElement('div')
  note.style.cssText = 'position:absolute;left:50%;top:70px;transform:translateX(-50%);padding:4px 12px;border-radius:14px;background:rgba(0,0,0,.62);color:#fff;font:600 15px/1.2 var(--ion-font-family,sans-serif);pointer-events:none'
  const credit = document.createElement('div')
  credit.textContent = '© OpenStreetMap · SMHI'
  credit.style.cssText = 'position:absolute;right:6px;bottom:3px;padding:1px 6px;border-radius:8px;background:rgba(255,255,255,.75);color:#333;font:11px/1.3 sans-serif;pointer-events:none'
  const controls = document.createElement('div')
  controls.style.cssText = 'position:absolute;right:10px;top:70px;display:flex;flex-direction:column;gap:8px'
  const button = (text, label, onClick) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = text
    b.setAttribute('aria-label', label)
    b.style.cssText = 'width:46px;height:46px;border:0;border-radius:23px;background:rgba(0,0,0,.62);color:#fff;font:700 24px/1 sans-serif;-webkit-tap-highlight-color:transparent'
    b.addEventListener('click', onClick)
    b.addEventListener('pointerdown', (e) => e.stopPropagation())
    controls.append(b)
    return b
  }

  // the slider over the map: the day and time of the picture, the track with a tick for each picture, the button
  const panel = document.createElement('div')
  panel.style.cssText = 'position:absolute;left:10px;right:10px;bottom:20px;display:flex;align-items:stretch;gap:10px;padding:4px 6px 2px 12px;border:1px solid rgba(160,168,178,.55);border-radius:6px;background:rgba(255,255,255,.25);color:#10202e;font-family:var(--ion-font-family,sans-serif)'
  panel.addEventListener('pointerdown', (e) => e.stopPropagation())
  const middle = document.createElement('div')
  middle.style.cssText = 'flex:1;min-width:0;display:flex;align-items:center;gap:12px'
  const title = document.createElement('div')
  title.style.cssText = 'flex:none;width:122px;font:700 16px/1.1 var(--ion-font-family,sans-serif);white-space:nowrap;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 5px #fff'
  const line = document.createElement('div')
  // (the track is a little shorter than the line, so that the thumb at its ends stays inside)
  line.style.cssText = 'position:relative;flex:1;height:40px;margin:0 10px;touch-action:none;cursor:pointer'
  const track = document.createElement('div')
  track.style.cssText = 'position:absolute;left:-10px;right:-10px;top:9px;height:5px;border-radius:3px;background:rgba(120,128,138,.65)'
  const ticks = document.createElement('div')
  ticks.style.cssText = 'position:absolute;inset:0;pointer-events:none'
  const thumb = document.createElement('div')
  thumb.style.cssText = `position:absolute;top:2px;width:20px;height:20px;margin-left:-10px;border-radius:50%;background:${BLUE};box-shadow:0 0 0 1px #fff;pointer-events:none`
  const dot = document.createElement('div')
  dot.style.cssText = 'position:absolute;left:7px;top:7px;width:6px;height:6px;border-radius:50%;background:#fff'
  thumb.append(dot)
  line.append(track, ticks, thumb)
  middle.append(title, line)
  const play = document.createElement('button')
  play.type = 'button'
  play.setAttribute('aria-label', 'play')
  play.style.cssText = 'flex:none;width:44px;border:1px solid rgba(160,168,178,.55);border-radius:4px;background:rgba(255,255,255,.25);display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent'
  panel.append(middle, play)
  root.append(controls, panel, note, credit)
  container.append(root)

  // tiles: pictures the box serves (kept as they come, a few hundred at most)
  const tiles = new Map()
  const tileImage = (t) => {
    const key = `${t.z}/${t.x}/${t.y}`
    let entry = tiles.get(key)
    if (!entry) {
      if (tiles.size > 300) tiles.delete(tiles.keys().next().value)
      const image = new Image()
      entry = { image, ready: false }
      image.onload = () => {
        entry.ready = true
        schedule()
      }
      image.src = `${base}/tile?z=${t.z}&x=${t.x}&y=${t.y}`
      tiles.set(key, entry)
    }
    return entry.ready ? entry.image : null
  }

  const have = () => slots.filter((t) => loaded.has(t))

  let pending = false
  const schedule = () => {
    if (pending || destroyed) return
    pending = true
    requestAnimationFrame(() => {
      pending = false
      if (!destroyed) draw()
    })
  }

  const showTime = () => {
    if (shownAt === null) {
      title.textContent = ''
      thumb.style.left = '0%'
      return
    }
    title.textContent = `${dayName(shownAt, Date.now(), zone, lang)} ${clockOf(shownAt, zone)}`.trim()
    thumb.style.left = `${fractionOf(shownAt, slots[0], slots.at(-1)) * 100}%`
  }

  const draw = () => {
    const w = root.clientWidth
    const h = root.clientHeight
    if (w === 0 || h === 0) return
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1))
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    const c = canvas.getContext('2d')
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    const S = TILE * 2 ** z
    const left = center.x * S - w / 2
    const top = center.y * S - h / 2
    c.fillStyle = '#aad3df'
    c.fillRect(0, 0, w, h)
    // (the map a little paler, so that the echoes stand out)
    c.save()
    c.filter = 'saturate(0.7)'
    for (const t of tilesFor(z, left, top, w, h)) {
      const image = tileImage(t)
      if (image) c.drawImage(image, t.left, t.top, TILE, TILE)
    }
    c.restore()
    const groups = shownAt === null ? null : loaded.get(shownAt)
    if (groups) {
      c.globalAlpha = 0.82
      for (const g of groups) {
        c.fillStyle = g.color
        const s = g.squares
        for (let k = 0; k < s.length; k += 3) {
          const px = s[k] * S - left
          const py = s[k + 1] * S - top
          const side = s[k + 2] * S + 0.7
          if (px < -side || py < -side || px > w + side || py > h + side) continue
          c.fillRect(px - side / 2, py - side / 2, side, side)
        }
      }
      c.globalAlpha = 1
    }
    // the place
    const mx = place.x * S - left
    const my = place.y * S - top
    c.beginPath()
    c.arc(mx, my, 7, 0, 2 * Math.PI)
    c.fillStyle = '#e53935'
    c.fill()
    c.lineWidth = 3
    c.strokeStyle = '#fff'
    c.stroke()
    showTime()
    note.textContent = failed && !groups ? tx.noRadar : slots.length === 0 && !failed ? tx.loading : ''
    note.style.display = note.textContent ? '' : 'none'
    panel.style.display = slots.length > 1 ? 'flex' : 'none'
  }

  // the film: the pictures one after the other, the newest a little longer
  const tick = () => {
    clearTimeout(timer)
    const times = have()
    if (destroyed || !playing || times.length < 2) return
    const next = times[(times.indexOf(shownAt) + 1) % times.length]
    shownAt = next
    schedule()
    timer = setTimeout(tick, next === times.at(-1) ? 1800 : 600)
  }
  const setPlaying = (on) => {
    playing = on
    play.innerHTML = playing ? PAUSE : PLAY
    play.setAttribute('aria-label', playing ? 'pause' : 'play')
    clearTimeout(timer)
    if (playing) timer = setTimeout(tick, 600)
  }
  play.addEventListener('click', () => setPlaying(!playing))
  play.innerHTML = PAUSE

  // the slider: a touch or a drag shows the picture nearest to that place (and stops the film)
  const scrub = (e) => {
    const rect = line.getBoundingClientRect()
    const t = nearestTime((e.clientX - rect.left) / rect.width, have(), slots[0], slots.at(-1))
    if (t === null) return
    shownAt = t
    schedule()
  }
  let scrubbing = false
  line.addEventListener('pointerdown', (e) => {
    scrubbing = true
    line.setPointerCapture(e.pointerId)
    setPlaying(false)
    scrub(e)
  })
  line.addEventListener('pointermove', (e) => {
    if (scrubbing) scrub(e)
  })
  const endScrub = () => {
    scrubbing = false
  }
  line.addEventListener('pointerup', endScrub)
  line.addEventListener('pointercancel', endScrub)

  const zoom = (d) => {
    z = Math.max(ZOOMS.min, Math.min(ZOOMS.max, z + d))
    schedule()
  }
  button('+', 'zoom in', () => zoom(1))
  button('−', 'zoom out', () => zoom(-1))
  button('◎', 'centre', () => {
    center = { ...place }
    schedule()
  })

  // a drag moves the map
  let drag = null
  root.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, cx: center.x, cy: center.y }
    root.setPointerCapture(e.pointerId)
    root.style.cursor = 'grabbing'
  })
  root.addEventListener('pointermove', (e) => {
    if (!drag) return
    const S = TILE * 2 ** z
    center = { x: drag.cx - (e.clientX - drag.x) / S, y: Math.max(0, Math.min(1, drag.cy - (e.clientY - drag.y) / S)) }
    schedule()
  })
  const letGo = () => {
    drag = null
    root.style.cursor = 'grab'
  }
  root.addEventListener('pointerup', letGo)
  root.addEventListener('pointercancel', letGo)

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule())
  observer?.observe(root)
  schedule()

  // the radar pictures: the list from the box, then the pictures three at a time, the newest first so that something is there at once
  // (one that is missing is left out); the film starts when they are all there
  const loadFrame = async (t) => {
    try {
      const response = await fetch(`${base}/radar?t=${t}`)
      if (!response.ok) return null
      const bitmap = await createImageBitmap(await response.blob())
      const pixels = document.createElement('canvas')
      pixels.width = bitmap.width
      pixels.height = bitmap.height
      const p = pixels.getContext('2d', { willReadFrequently: true })
      p.drawImage(bitmap, 0, 0)
      return radarEchoes(p.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height)
    } catch {
      return null
    }
  }
  void (async () => {
    const list = await fetchApi('/radarframes')
    const times = Array.isArray(list?.frames) ? list.frames.filter((t) => Number.isFinite(t)).sort((a, b) => a - b) : []
    if (destroyed) return
    slots = times
    for (let i = 0; i < times.length && !destroyed; i += 3) {
      const batch = times.slice(Math.max(0, times.length - i - 3), times.length - i).reverse()
      await Promise.all(
        batch.map(async (t) => {
          const groups = await loadFrame(t)
          if (destroyed || !groups) return
          loaded.set(t, groups)
          if (shownAt === null || t > shownAt) shownAt = t
          schedule()
        }),
      )
    }
    if (destroyed) return
    // (the moments that are missing are no slots: the slider spans the pictures there are)
    slots = slots.filter((t) => loaded.has(t))
    failed = slots.length === 0
    schedule()
    if (!failed) {
      shownAt = slots.at(-1)
      renderTicks()
      setPlaying(true)
      timer = setTimeout(tick, 1800)
    }
  })()

  // the ticks under the slider (when the pictures are there)
  function renderTicks() {
    ticks.textContent = ''
    for (const t of ticksOf(slots, zone, lang)) {
      const x = fractionOf(t.t, slots[0], slots.at(-1)) * 100
      const tick = document.createElement('div')
      tick.style.cssText = `position:absolute;left:${x}%;top:${t.major ? 15 : 17}px;width:1px;height:${t.major ? 8 : 5}px;background:#46505b`
      ticks.append(tick)
      if (t.label) {
        const text = document.createElement('div')
        text.textContent = t.label
        text.style.cssText = `position:absolute;left:${x}%;top:24px;transform:translateX(-50%);font:700 13px/1 var(--ion-font-family,sans-serif);color:#10202e;white-space:nowrap;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 5px #fff`
        ticks.append(text)
      }
    }
  }

  return {
    destroy() {
      destroyed = true
      clearTimeout(timer)
      observer?.disconnect()
      root.remove()
    },
  }
}
