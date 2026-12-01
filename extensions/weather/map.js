// The weather, map of the detail page (SMHI only): the rain radar of SMHI over a map of OpenStreetMap, centred on the place, with the
// last hour as a short film. The box fetches the tiles and the radar pictures (api.js: /tile, /radar, /radarframes) and keeps them, so the
// display asks the box, not the internet; the map is drawn here on a canvas.
//
// The radar picture of SMHI is a PNG of 471 x 887 pixels, 2 km each, in SWEREF 99 TM (UTM zone 33 N, GRS 80: the GeoTIFF of the same
// picture says so); the pixels with an echo are turned into squares on the map (only they are drawn: a picture is mostly empty).

export const TILE = 256
/** The radar picture of Sweden: the corner of its first pixel (SWEREF 99 TM metres) and the size of a pixel. */
export const RADAR = { x0: 126648.404, y0: 7771252.876, size: 2014.958, width: 471, height: 887 }
export const ZOOMS = { min: 4, max: 9, start: 7 }
export const FRAMES = 12 // a picture every five minutes: the last hour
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

// ---------- the page ----------

const clockOf = (ms, zone) => {
  const options = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  try {
    return new Intl.DateTimeFormat('en-GB', zone ? { ...options, timeZone: zone } : options).format(ms)
  } catch {
    return new Intl.DateTimeFormat('en-GB', options).format(ms)
  }
}

/**
 * The map in `container`: `o` is `{ lat, lon, zone, tx, apiUrl, fetchApi }`. It shows the place with the radar of the last hour as a film
 * (a button stops it), zoom buttons and a drag with the finger; returns `{ destroy }`.
 */
export function mountMap(container, o) {
  const { lat, lon, zone, tx, apiUrl, fetchApi } = o
  const place = worldOf(lat, lon)
  const base = `${apiUrl}/ext/weather`
  let z = ZOOMS.start
  let center = { ...place }
  let frames = [] // [{ t, groups }] oldest first
  let shown = 0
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
  note.style.cssText = 'position:absolute;left:12px;bottom:10px;padding:4px 10px;border-radius:14px;background:rgba(0,0,0,.62);color:#fff;font:600 15px/1.2 var(--ion-font-family,sans-serif);pointer-events:none'
  const credit = document.createElement('div')
  credit.textContent = '© OpenStreetMap · SMHI'
  credit.style.cssText = 'position:absolute;right:6px;bottom:4px;padding:1px 6px;border-radius:8px;background:rgba(255,255,255,.75);color:#333;font:11px/1.3 sans-serif;pointer-events:none'
  const controls = document.createElement('div')
  controls.style.cssText = 'position:absolute;right:10px;top:10px;display:flex;flex-direction:column;gap:8px'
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
  root.append(controls, note, credit)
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

  let pending = false
  const schedule = () => {
    if (pending || destroyed) return
    pending = true
    requestAnimationFrame(() => {
      pending = false
      if (!destroyed) draw()
    })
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
    const frame = frames[shown]
    if (frame) {
      c.globalAlpha = 0.82
      for (const g of frame.groups) {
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
    note.textContent = failed && frames.length === 0 ? tx.noRadar : frame ? `${tx.radar} ${clockOf(frame.t, zone)}` : tx.loading
  }

  // the film: the pictures one after the other, the newest a little longer
  const tick = () => {
    clearTimeout(timer)
    if (destroyed || !playing || frames.length < 2) return
    shown = (shown + 1) % frames.length
    schedule()
    timer = setTimeout(tick, shown === frames.length - 1 ? 1800 : 600)
  }
  const play = button('❚❚', 'pause', () => {
    playing = !playing
    play.textContent = playing ? '❚❚' : '▶'
    if (playing) tick()
    else clearTimeout(timer)
  })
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

  // the radar pictures: the list from the box, then each picture (one that is missing is left out), the film starts with the first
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
      return { t, groups: radarEchoes(p.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height) }
    } catch {
      return null
    }
  }
  void (async () => {
    const list = await fetchApi('/radarframes')
    const times = Array.isArray(list?.frames) ? list.frames : []
    // (the newest first, so that something is there at once; the film is in the order of time)
    for (const t of [...times].reverse()) {
      const frame = await loadFrame(t)
      if (destroyed) return
      if (!frame) continue
      frames = [...frames, frame].sort((a, b) => a.t - b.t)
      shown = frames.length - 1
      schedule()
    }
    failed = frames.length === 0
    if (failed) schedule()
    else {
      shown = frames.length - 1
      clearTimeout(timer)
      timer = setTimeout(tick, 1800)
    }
  })()

  return {
    destroy() {
      destroyed = true
      clearTimeout(timer)
      observer?.disconnect()
      root.remove()
    },
  }
}
