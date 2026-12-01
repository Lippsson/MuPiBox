// The weather, detail page of the display part (SMHI only): the forecast of the next days as a table and as charts of the temperature,
// the precipitation and the wind. It opens over the dials when you tap one of them (the temperature dial opens the temperature chart, the
// rain dial the precipitation chart, the wind dials the wind chart, the others the table). The data come from the API part
// (`/forecast`, see `smhiForecast` in api.js): one step per hour for the first days, later one per 3, 6 and 12 hours. A fifth tab, the
// radar, is the map (map.js).

import { mountMap } from './map.js'

const HOUR_MS = 3600 * 1000
const DAY_MS = 24 * HOUR_MS
/** How wide a day is in a chart: the charts are wider than the page and scroll sideways. */
export const PX_PER_DAY = 260
const AXIS_WIDTH = 54
const PAD = 14 // the room before the first and after the last step
const TOP = 36 // above the plot (the wind arrows)
const BOTTOM = 44 // under the plot (the hours and the days)

export const TABS = ['table', 'temp', 'rain', 'wind', 'radar']

/** The tab that a dial opens: the charts of the temperature, the rain and the wind; the table for the others. */
export function tabForDial(id) {
  return id === 'temp' ? 'temp' : id === 'rain' ? 'rain' : id === 'wind' || id === 'dir' ? 'wind' : 'table'
}

/** A number as text with the decimal sign of the language ("–" when it is missing). */
export function formatNumber(value, digits = 1, decimal = ',') {
  return Number.isFinite(value) ? value.toFixed(digits).replace('.', decimal) : '–'
}

/** A scale with round steps that holds `lo` and `hi`: `{ min, max, ticks }`. */
export function niceScale(lo, hi, count = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1, ticks: [0, 1] }
  if (hi - lo < 1e-9) hi = lo + 1
  const raw = (hi - lo) / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / magnitude
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * magnitude
  const min = Math.floor(lo / step + 1e-9) * step
  const max = Math.ceil(hi / step - 1e-9) * step
  const n = Math.round((max - min) / step)
  return { min: Number(min.toFixed(10)), max: Number(max.toFixed(10)), ticks: Array.from({ length: n + 1 }, (_, i) => Number((min + i * step).toFixed(10))) }
}

/** What a time zone says about a moment: the hour of the day, the day of the month and the month there (the box's own zone when unknown). */
export function localParts(ms, zone) {
  const options = { hour: 'numeric', day: 'numeric', month: 'numeric', hourCycle: 'h23' }
  let parts
  try {
    parts = new Intl.DateTimeFormat('en-GB', zone ? { ...options, timeZone: zone } : options).formatToParts(ms)
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(ms)
  }
  const get = (type) => Number(parts.find((p) => p.type === type)?.value)
  return { hour: get('hour') % 24, day: get('day'), month: get('month') }
}

/** The moments (ms) at which a day begins in the time zone, between `from` and `to`; the first is the one before or at `from`. */
export function dayStarts(from, to, zone) {
  const out = []
  let t = Math.floor(from / HOUR_MS) * HOUR_MS
  for (; t <= to; t += HOUR_MS) if (localParts(t, zone).hour === 0) out.push(t)
  // (the day `from` lies in began before it: the first start is then in front of the first one found)
  if (out.length === 0) out.push(from)
  else if (out[0] > from) out.unshift(out[0] - DAY_MS)
  return out
}

/** The steps of the forecast grouped by the day they fall in (in the time zone of the place): `[{ start, items }]`. */
export function groupByDay(hours, zone) {
  const days = []
  let key = ''
  for (const h of hours) {
    const p = localParts(h.t, zone)
    const k = `${p.month}-${p.day}`
    if (k !== key) {
      days.push({ start: h.t, items: [] })
      key = k
    }
    days.at(-1).items.push(h)
  }
  return days
}

/** The name of a day in the language: "Mi 2.12." (the short weekday, the day and the month). */
export function dayLabel(ms, zone, lang) {
  const options = { weekday: 'short', day: 'numeric', month: 'numeric' }
  try {
    return new Intl.DateTimeFormat(lang, zone ? { ...options, timeZone: zone } : options).format(ms)
  } catch {
    return new Intl.DateTimeFormat('en', options).format(ms)
  }
}

export const hourLabel = (ms, zone) => String(localParts(ms, zone).hour).padStart(2, '0')

/**
 * The weather symbol of SMHI (1 - 27) as a small picture (SVG, in the colours of the sky, no font needed): the sun, clouds, fog, showers
 * (with the sun behind the cloud), rain, thunder, sleet and snow; one, two or three drops or flakes for light, moderate and heavy.
 */
export function symbolSvg(code, size = 30) {
  const sun = (cx, cy, rays) => {
    let out = `<circle cx="${cx}" cy="${cy}" r="${rays ? 6 : 5}" fill="#f5c431"/>`
    if (rays) for (let a = 0; a < 8; a++) {
      const r = (a * Math.PI) / 4
      out += `<line x1="${(cx + Math.cos(r) * 9).toFixed(1)}" y1="${(cy + Math.sin(r) * 9).toFixed(1)}" x2="${(cx + Math.cos(r) * 12).toFixed(1)}" y2="${(cy + Math.sin(r) * 12).toFixed(1)}" stroke="#f5c431" stroke-width="2" stroke-linecap="round"/>`
    }
    return out
  }
  const cloud = (dx = 0, dy = 0, fill = '#b8c4d2') => `<path transform="translate(${dx} ${dy})" d="M9 24a5 5 0 0 1 0-10 7 7 0 0 1 13.5-1.5A4.5 4.5 0 0 1 23 24z" fill="${fill}" stroke="#7d8da0" stroke-width="1"/>`
  const drops = (n, color = '#3b9cff') => [0, 1, 2].slice(0, n).map((i) => `<line x1="${11 + i * 5}" y1="25.5" x2="${9.5 + i * 5}" y2="30" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`).join('')
  const flakes = (n) => [0, 1, 2].slice(0, n).map((i) => `<circle cx="${11 + i * 5}" cy="28" r="1.8" fill="#fff" stroke="#8fb4d8" stroke-width=".8"/>`).join('')
  const sleet = (n) => drops(Math.ceil(n / 2), '#3b9cff') + [0, 1, 2].slice(0, Math.floor(n / 2)).map((i) => `<circle cx="${19 + i * 4}" cy="28" r="1.8" fill="#fff" stroke="#8fb4d8" stroke-width=".8"/>`).join('')
  const bolt = '<polygon points="15,22 21,22 18,27 22,27 14,33 16,28 12,28" fill="#ffd02e" stroke="#c99a00" stroke-width=".6"/>'
  const fog = [14, 19, 24].map((y, i) => `<line x1="${6 + i}" y1="${y}" x2="${26 - i}" y2="${y}" stroke="#9aa8b8" stroke-width="2" stroke-linecap="round"/>`).join('')
  const n = Number(code)
  let body = ''
  if (n === 1) body = sun(16, 16, true)
  else if (n === 2) body = sun(11, 11, false) + cloud(4, -2)
  else if (n === 3 || n === 4) body = sun(10, 10, false) + cloud(3, 0)
  else if (n === 5) body = cloud(1, 0, '#c9d3df') + cloud(3, 4)
  else if (n === 6) body = cloud(0, 0, '#98a5b4') + cloud(3, 3, '#aab6c4')
  else if (n === 7) body = fog
  else if (n >= 8 && n <= 10) body = sun(9, 9, false) + cloud(4, -2) + drops(n - 7)
  else if (n === 11 || n === 21) body = cloud(0, -3, '#98a5b4') + bolt
  else if (n >= 12 && n <= 14) body = sun(9, 9, false) + cloud(4, -2) + sleet(n - 11)
  else if (n >= 15 && n <= 17) body = sun(9, 9, false) + cloud(4, -2) + flakes(n - 14)
  else if (n >= 18 && n <= 20) body = cloud(0, -2, '#98a5b4') + drops(n - 17)
  else if (n >= 22 && n <= 24) body = cloud(0, -2, '#98a5b4') + sleet(n - 21)
  else if (n >= 25 && n <= 27) body = cloud(0, -2, '#98a5b4') + flakes(n - 24)
  else body = '' // (no symbol: an empty picture)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 34" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`
}

// ---------- the charts ----------

const COLORS = { temp: '#ff8a3d', rain: '#3b9cff', wind: '#2ec4b6', gust: '#ff6b6b', zero: '#4aa3ff' }

/**
 * What a chart shows: the values of the steps in the chosen unit, `{ key, unit, decimals, values }` with a scale that holds them.
 * `conv` counts the answers of the box over: `{ temp(v), rain(v), wind(v), units: { temp, rain, wind, press }, decimals: { ... }, decimal }`.
 */
export function chartOf(kind, hours, conv) {
  const col = (key, f) => hours.map((h) => (Number.isFinite(h[key]) ? f(h[key]) : null))
  const bounds = (lists) => {
    const all = lists.flat().filter((v) => Number.isFinite(v))
    return all.length ? [Math.min(...all), Math.max(...all)] : [0, 1]
  }
  if (kind === 'temp') {
    const values = col('temp', conv.temp)
    const [lo, hi] = bounds([values])
    return { kind, unit: conv.units.temp, decimals: 0, series: { temp: values }, scale: niceScale(lo, hi, 5) }
  }
  if (kind === 'rain') {
    const values = col('rain', conv.rain)
    const [, hi] = bounds([values])
    // (a scale of at least 2 mm: a drizzle does not look like a storm)
    const scale = niceScale(0, Math.max(hi, conv.rain(2)), 4)
    return { kind, unit: conv.units.rain, decimals: conv.decimals.rain, series: { rain: values }, scale }
  }
  const wind = col('wind', conv.wind)
  const gust = col('gust', conv.wind)
  const [, hi] = bounds([wind, gust])
  return { kind: 'wind', unit: conv.units.wind, decimals: 0, series: { wind, gust }, scale: niceScale(0, Math.max(hi, conv.wind(10)), 4) }
}

const chartSize = (hours, height) => {
  const first = hours[0]
  const last = hours.at(-1)
  const t0 = Math.min(first.t, first.from ?? first.t)
  return { t0, width: Math.ceil(PAD * 2 + ((last.t - t0) / DAY_MS) * PX_PER_DAY), plotHeight: Math.max(60, height - TOP - BOTTOM) }
}

/**
 * Draws a chart into two canvases: a narrow one with the scale at the left (it stays where it is) and a wide one with the plot, which the
 * page scrolls sideways. `o`: `{ kind, hours, conv, zone, lang, tx, height, color, scale }`; returns `{ axis, plot }`.
 */
export function renderChart(o) {
  const { hours, conv, zone, lang, height, color } = o
  const chart = chartOf(o.kind, hours, conv)
  const { t0, width, plotHeight } = chartSize(hours, height)
  const x = (t) => PAD + ((t - t0) / DAY_MS) * PX_PER_DAY
  const { min, max, ticks } = chart.scale
  const y = (v) => TOP + plotHeight - ((v - min) / (max - min)) * plotHeight
  const dpr = Math.max(1, Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1))
  const make = (w) => {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.cssText = `width:${w}px;height:${height}px;display:block`
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr, dpr)
    return { canvas, ctx }
  }
  const { canvas: axis, ctx: a } = make(AXIS_WIDTH)
  const { canvas: plot, ctx: c } = make(width)
  const font = (size, weight = 500) => `${weight} ${size}px sans-serif`
  const line = 'rgba(128,128,128,0.28)'

  // the scale: lines through the plot, the numbers in the narrow canvas
  a.fillStyle = color
  a.font = font(13)
  a.textAlign = 'right'
  a.textBaseline = 'middle'
  c.lineWidth = 1
  for (const tick of ticks) {
    c.strokeStyle = line
    c.beginPath()
    c.moveTo(0, Math.round(y(tick)) + 0.5)
    c.lineTo(width, Math.round(y(tick)) + 0.5)
    c.stroke()
    a.fillText(formatNumber(tick, Math.abs(tick % 1) > 1e-9 ? 1 : 0, conv.decimal), AXIS_WIDTH - 6, y(tick))
  }
  a.textAlign = 'right'
  a.textBaseline = 'alphabetic'
  a.font = font(12, 700)
  a.fillText(chart.unit, AXIS_WIDTH - 6, 16)

  // the days: a line where each begins, its name in the middle of it; the hours 6, 12 and 18 small under the plot
  const t1 = hours.at(-1).t
  const starts = dayStarts(t0, t1, zone)
  c.textAlign = 'center'
  c.textBaseline = 'alphabetic'
  starts.forEach((start, i) => {
    const next = starts[i + 1] ?? start + DAY_MS
    if (start > t0) {
      c.strokeStyle = 'rgba(128,128,128,0.5)'
      c.beginPath()
      c.moveTo(Math.round(x(start)) + 0.5, TOP)
      c.lineTo(Math.round(x(start)) + 0.5, height - 8)
      c.stroke()
    }
    const left = Math.max(x(start), 0)
    const right = Math.min(x(next), width)
    c.fillStyle = color
    c.font = font(14, 700)
    if (right - left > 50) c.fillText(dayLabel(start + 12 * HOUR_MS, zone, lang), (left + right) / 2, height - 8)
    c.font = font(12)
    c.globalAlpha = 0.7
    for (const h of [6, 12, 18]) {
      const at = start + h * HOUR_MS
      if (at > t0 && at <= t1 && x(at) < right) c.fillText(String(h), x(at), height - 26)
    }
    c.globalAlpha = 1
  })

  const path = (values) => {
    c.beginPath()
    let pen = false
    hours.forEach((h, i) => {
      const v = values[i]
      if (!Number.isFinite(v)) {
        pen = false
        return
      }
      if (pen) c.lineTo(x(h.t), y(v))
      else c.moveTo(x(h.t), y(v))
      pen = true
    })
  }

  if (chart.kind === 'temp') {
    const values = chart.series.temp
    if (min < 0 && max > 0) {
      c.strokeStyle = COLORS.zero
      c.setLineDash([6, 5])
      c.beginPath()
      c.moveTo(0, y(0))
      c.lineTo(width, y(0))
      c.stroke()
      c.setLineDash([])
    }
    // (a soft area under the line)
    const base = y(Math.max(min, Math.min(0, max)))
    const gradient = c.createLinearGradient(0, TOP, 0, TOP + plotHeight)
    gradient.addColorStop(0, 'rgba(255,138,61,0.30)')
    gradient.addColorStop(1, 'rgba(255,138,61,0.02)')
    path(values)
    const lastIndex = values.map((v, i) => (Number.isFinite(v) ? i : -1)).filter((i) => i >= 0).at(-1)
    const firstIndex = values.findIndex((v) => Number.isFinite(v))
    if (firstIndex >= 0) {
      c.lineTo(x(hours[lastIndex].t), base)
      c.lineTo(x(hours[firstIndex].t), base)
      c.closePath()
      c.fillStyle = gradient
      c.fill()
    }
    c.strokeStyle = COLORS.temp
    c.lineWidth = 2.5
    c.lineJoin = 'round'
    path(values)
    c.stroke()
    // (the highest and the lowest value of each day)
    c.font = font(13, 700)
    c.fillStyle = color
    c.textAlign = 'center'
    starts.forEach((start, i) => {
      const end = starts[i + 1] ?? start + DAY_MS
      const idx = hours.map((h, k) => k).filter((k) => hours[k].t >= start && hours[k].t < end && Number.isFinite(values[k]))
      if (idx.length < 2) return
      const hi = idx.reduce((m, k) => (values[k] > values[m] ? k : m), idx[0])
      const lo = idx.reduce((m, k) => (values[k] < values[m] ? k : m), idx[0])
      c.textBaseline = 'bottom'
      c.fillText(formatNumber(values[hi], 0, conv.decimal), x(hours[hi].t), y(values[hi]) - 6)
      if (lo !== hi) {
        c.textBaseline = 'top'
        c.fillText(formatNumber(values[lo], 0, conv.decimal), x(hours[lo].t), y(values[lo]) + 6)
      }
    })
  } else if (chart.kind === 'rain') {
    const values = chart.series.rain
    c.fillStyle = COLORS.rain
    hours.forEach((h, i) => {
      const v = values[i]
      if (!Number.isFinite(v) || v <= 0) return
      const left = x(h.from ?? h.t - HOUR_MS)
      const right = x(h.t)
      const top = y(v)
      c.fillRect(left + 0.5, top, Math.max(1.5, right - left - 1), y(0) - top)
    })
    // (the value over a bar that is wide enough for it)
    c.font = font(12, 700)
    c.fillStyle = color
    c.textAlign = 'center'
    c.textBaseline = 'bottom'
    hours.forEach((h, i) => {
      const v = values[i]
      if (!Number.isFinite(v) || v <= 0) return
      const left = x(h.from ?? h.t - HOUR_MS)
      const right = x(h.t)
      if (right - left >= 24) c.fillText(formatNumber(v, conv.decimals.rain, conv.decimal), (left + right) / 2, y(v) - 3)
    })
  } else {
    const { wind, gust } = chart.series
    c.lineJoin = 'round'
    c.strokeStyle = COLORS.gust
    c.lineWidth = 1.8
    c.setLineDash([5, 4])
    path(gust)
    c.stroke()
    c.setLineDash([])
    c.strokeStyle = COLORS.wind
    c.lineWidth = 2.5
    path(wind)
    c.stroke()
    // (arrows along the top: where the wind blows to - at least 46 px apart)
    c.strokeStyle = color
    c.fillStyle = color
    c.lineWidth = 1.6
    let lastX = -999
    hours.forEach((h) => {
      const px = x(h.t)
      if (!Number.isFinite(h.dir) || px - lastX < 46) return
      lastX = px
      c.save()
      c.translate(px, 16)
      c.rotate(((h.dir + 180) * Math.PI) / 180)
      c.beginPath()
      c.moveTo(0, 9)
      c.lineTo(0, -9)
      c.stroke()
      c.beginPath()
      c.moveTo(0, -11)
      c.lineTo(-4.5, -3)
      c.lineTo(4.5, -3)
      c.closePath()
      c.fill()
      c.restore()
    })
  }
  // (the legend of the wind chart is a line of the page above it; the unit stands over the scale)
  return { axis, plot }
}

// ---------- the table ----------

/** The table of the forecast: a head with the quantities and their units, a line for each step, a line for each new day. */
export function renderTable(o) {
  const { hours, conv, zone, lang, tx } = o
  const table = document.createElement('table')
  table.style.cssText = 'border-collapse:collapse;width:100%;font:500 16px/1.15 var(--ion-font-family,inherit);font-variant-numeric:tabular-nums'
  const head = document.createElement('thead')
  const cells = [
    ['', ''],
    ['', ''],
    [tx.temp, conv.units.temp],
    [tx.precip, conv.units.rain],
    [tx.windChart, conv.units.wind],
    [tx.hum, '%'],
    [tx.baro, conv.units.press],
  ]
  head.innerHTML = `<tr>${cells.map(([name, unit]) => `<th style="position:sticky;top:0;background:var(--detail-bg,#111);padding:6px 6px;text-align:center;font-weight:700;font-size:14px;line-height:1.15;white-space:nowrap">${name}${unit ? `<br><span style="font-weight:500;opacity:.7;font-size:12px">${unit}</span>` : ''}</th>`).join('')}</tr>`
  table.append(head)
  const body = document.createElement('tbody')
  const td = (html, extra = '') => `<td style="padding:4px 6px;text-align:center;border-bottom:1px solid rgba(128,128,128,.22);white-space:nowrap;${extra}">${html}</td>`
  for (const day of groupByDay(hours, zone)) {
    const sep = document.createElement('tr')
    sep.innerHTML = `<td colspan="${cells.length}" style="padding:10px 6px 4px;font-weight:700;font-size:15px;background:rgba(128,128,128,.16)">${dayLabel(day.start, zone, lang)}</td>`
    body.append(sep)
    for (const h of day.items) {
      const row = document.createElement('tr')
      const arrow = Number.isFinite(h.dir) ? `<span style="display:inline-block;transform:rotate(${Math.round(h.dir + 180)}deg);margin-left:6px">↑</span>` : ''
      const gust = Number.isFinite(h.gust) ? ` <span style="opacity:.65">(${formatNumber(conv.wind(h.gust), 0, conv.decimal)})</span>` : ''
      const rain = Number.isFinite(h.rain) ? formatNumber(conv.rain(h.rain), conv.decimals.rain, conv.decimal) : '–'
      const pop = Number.isFinite(h.pop) ? ` <span style="opacity:.65">${Math.round(h.pop)} %</span>` : ''
      row.innerHTML =
        td(`${hourLabel(h.t, zone)}`, 'font-weight:700') +
        td(Number.isFinite(h.symbol) ? symbolSvg(h.symbol, 28) : '', 'padding:2px 6px;line-height:0') +
        td(formatNumber(Number.isFinite(h.temp) ? conv.temp(h.temp) : NaN, conv.decimals.temp, conv.decimal), 'font-weight:700') +
        td(`${rain}${pop}`) +
        td(`${formatNumber(Number.isFinite(h.wind) ? conv.wind(h.wind) : NaN, 0, conv.decimal)}${gust}${arrow}`) +
        td(Number.isFinite(h.hum) ? `${Math.round(h.hum)}` : '–') +
        td(Number.isFinite(h.press) ? formatNumber(conv.press(h.press), conv.decimals.press, conv.decimal) : '–')
      body.append(row)
    }
  }
  table.append(body)
  return table
}

// ---------- the page ----------

/** The colour a page shows behind its content: the first one that is not transparent on the way up (so that the detail page covers the dials). */
function backdropOf(el) {
  for (let node = el; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor
    if (color && color !== 'transparent' && !/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(color)) return color
  }
  return '#111'
}

/**
 * The detail page over `parent` (the content of the weather page). `o`: `{ conv, tx, lang, initial (the tab to open), onClose, apiUrl, fetchApi }` (the last two for the radar map).
 * `setForecast(answer)` gives it the answer of the box (`null` when there is none); until then it says that it loads.
 */
export function mountDetail(parent, o) {
  const { conv, tx, lang, onClose } = o
  let mapView = null // the map of the radar tab, while it is shown
  let tab = TABS.includes(o.initial) ? o.initial : 'table'
  let answer // undefined: loading; null or without hours: no forecast
  const layer = document.createElement('div')
  const bg = backdropOf(parent)
  layer.style.cssText = `position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;background:${bg};color:inherit`
  layer.style.setProperty('--detail-bg', bg)
  const bar = document.createElement('div')
  // (room at the left for the back arrow of the page, which floats there)
  const BAR_CSS = 'flex:none;display:flex;align-items:center;gap:6px;padding:8px 12px 6px 72px;overflow-x:auto;scrollbar-width:none'
  const BODY_CSS = 'flex:1;min-height:0;position:relative;display:flex'
  bar.style.cssText = BAR_CSS
  const buttons = new Map()
  const tabLabel = { table: tx.table, temp: tx.temp, rain: tx.precip, wind: tx.windChart, radar: tx.radar }
  for (const name of TABS) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = tabLabel[name]
    b.style.cssText = 'min-height:44px;padding:0 16px;border:0;border-radius:22px;font:700 17px/1 var(--ion-font-family,inherit);color:inherit;-webkit-tap-highlight-color:transparent;white-space:nowrap'
    b.addEventListener('click', () => select(name))
    buttons.set(name, b)
    bar.append(b)
  }
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '✕'
  close.setAttribute('aria-label', 'close')
  close.style.cssText = 'margin-left:auto;min-width:44px;min-height:44px;border:0;border-radius:22px;background:rgba(128,128,128,.25);color:inherit;font:700 20px/1 sans-serif'
  close.addEventListener('click', () => onClose?.())
  bar.append(close)
  const legend = document.createElement('div')
  legend.style.cssText = 'flex:none;min-height:0;display:flex;gap:18px;padding:0 16px 0 72px;font:500 14px/1 var(--ion-font-family,inherit);opacity:.85'
  const body = document.createElement('div')
  body.style.cssText = BODY_CSS
  layer.append(bar, legend, body)
  parent.append(layer)

  const message = (text) => {
    mapView?.destroy()
    mapView = null
    body.textContent = ''
    const d = document.createElement('div')
    d.style.cssText = 'margin:auto;font:500 18px/1.3 var(--ion-font-family,inherit);opacity:.8;text-align:center;padding:0 24px'
    d.textContent = text
    body.append(d)
  }

  const swatch = (css, text) => {
    const item = document.createElement('span')
    item.style.cssText = 'display:inline-flex;align-items:center;gap:6px'
    const s = document.createElement('span')
    s.style.cssText = `display:inline-block;width:26px;height:0;border-top:${css}`
    item.append(s, text)
    return item
  }

  let drawn = ''
  const render = () => {
    // (the map runs up to the top edge of the page, the tabs float over it)
    const full = tab === 'radar'
    bar.style.cssText = full ? `${BAR_CSS};position:absolute;top:0;left:0;right:0;z-index:3;pointer-events:none` : BAR_CSS
    body.style.cssText = full ? 'position:absolute;inset:0;display:flex' : BODY_CSS
    const idle = full ? 'rgba(0,0,0,.62)' : 'rgba(128,128,128,.25)'
    for (const [name, b] of buttons) {
      b.style.background = name === tab ? '#2f80ed' : idle
      b.style.color = name === tab || full ? '#fff' : 'inherit'
      b.style.pointerEvents = 'auto'
      b.setAttribute('aria-pressed', String(name === tab))
    }
    close.style.background = idle
    close.style.color = full ? '#fff' : 'inherit'
    close.style.pointerEvents = 'auto'
    legend.textContent = ''
    if (answer === undefined) return message(tx.loading)
    const hours = Array.isArray(answer?.hours) ? answer.hours.filter((h) => Number.isFinite(h?.t)) : []
    // (the radar needs the place, not the steps)
    if (tab === 'radar' ? !(Number.isFinite(answer?.lat) && Number.isFinite(answer?.lon)) : hours.length === 0) return message(tx.noForecast)
    const zone = answer.zone
    const color = getComputedStyle(layer).color
    // (the legend first: it takes room from the chart)
    if (tab === 'wind') legend.append(swatch(`3px solid ${COLORS.wind}`, tx.wind), swatch(`3px dashed ${COLORS.gust}`, tx.gusts))
    // (a little room under the chart for the scroll bar, which would cut the names of the days)
    const height = Math.max(120, (body.clientHeight || 300) - (tab === 'table' ? 0 : 12))
    // (the map follows the size of the page by itself, and keeps where it was dragged to)
    const key = tab === 'radar' ? 'radar' : `${tab}|${body.clientWidth}x${height}`
    if (key === drawn) return
    drawn = key
    mapView?.destroy()
    mapView = null
    body.textContent = ''
    if (tab === 'radar') {
      mapView = mountMap(body, { lat: answer.lat, lon: answer.lon, zone, lang, tx, apiUrl: o.apiUrl, fetchApi: o.fetchApi })
      return
    }
    if (tab === 'table') {
      const scroll = document.createElement('div')
      scroll.style.cssText = 'flex:1;min-width:0;overflow-y:auto;overflow-x:hidden;touch-action:pan-y;padding:0 12px 8px;scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.5) transparent'
      scroll.append(renderTable({ hours, conv, zone, lang, tx }))
      body.append(scroll)
      return
    }
    const { axis, plot } = renderChart({ kind: tab, hours, conv, zone, lang, height, color })
    const scroller = document.createElement('div')
    scroller.style.cssText = 'flex:1;min-width:0;overflow-x:auto;overflow-y:hidden;touch-action:pan-x;scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.5) transparent'
    scroller.append(plot)
    body.append(axis, scroller)
  }

  function select(name) {
    tab = name
    drawn = ''
    render()
  }

  // (the page can change its size while it is open: the charts are as high as the page)
  let timer = null
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          clearTimeout(timer)
          timer = setTimeout(() => {
            if (answer !== undefined) render()
          }, 150)
        })
  observer?.observe(body)
  render()

  return {
    setForecast(next) {
      answer = next
      drawn = ''
      render()
    },
    destroy() {
      mapView?.destroy()
      clearTimeout(timer)
      observer?.disconnect()
      layer.remove()
    },
  }
}
