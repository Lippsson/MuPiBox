// node --test extensions/weather/test/detail.test.js
const test = require('node:test')
const assert = require('node:assert/strict')

const load = () => import('../detail.js')
const HOUR = 3600 * 1000

test('a scale with round steps holds the values', async () => {
  const { niceScale } = await load()
  assert.deepEqual(niceScale(-3.2, 7.9, 5), { min: -4, max: 8, ticks: [-4, -2, 0, 2, 4, 6, 8] })
  assert.deepEqual(niceScale(0, 2, 4), { min: 0, max: 2, ticks: [0, 0.5, 1, 1.5, 2] })
  assert.equal(niceScale(5, 5, 5).min, 5, 'a flat line still gets a range')
  assert.ok(niceScale(5, 5, 5).max > 5)
  assert.deepEqual(niceScale(NaN, 1), { min: 0, max: 1, ticks: [0, 1] })
  const s = niceScale(0.04, 37, 4)
  assert.ok(s.min <= 0.04 && s.max >= 37)
})

test('the dial a tap lands on decides the tab: temperature, rain and wind have a chart, the others the table', async () => {
  const { tabForDial, TABS } = await load()
  assert.equal(tabForDial('temp'), 'temp')
  assert.equal(tabForDial('rain'), 'rain')
  assert.equal(tabForDial('wind'), 'wind')
  assert.equal(tabForDial('dir'), 'wind')
  assert.equal(tabForDial('hum'), 'table')
  assert.equal(tabForDial('baro'), 'table')
  assert.deepEqual(TABS, ['table', 'temp', 'rain', 'wind', 'radar'])
})

test('the days of a place: where they begin and which steps fall in them, in the time zone of the place', async () => {
  const { dayStarts, groupByDay, localParts } = await load()
  // 2026-12-02 22:00 UTC is 23:00 in Stockholm (UTC+1), the next hour is already the 3rd
  const t = Date.parse('2026-12-02T22:00:00Z')
  assert.deepEqual(localParts(t, 'Europe/Stockholm'), { hour: 23, day: 2, month: 12 })
  assert.deepEqual(localParts(t + HOUR, 'Europe/Stockholm'), { hour: 0, day: 3, month: 12 })
  const hours = [0, 1, 2, 25].map((h) => ({ t: t + h * HOUR }))
  const days = groupByDay(hours, 'Europe/Stockholm')
  assert.deepEqual(days.map((d) => d.items.length), [1, 2, 1])
  const starts = dayStarts(t, t + 30 * HOUR, 'Europe/Stockholm')
  assert.equal(starts[0], t + HOUR - 24 * HOUR, 'the day the first step lies in began before it')
  assert.equal(starts[1], t + HOUR)
  assert.equal(starts[2], t + 25 * HOUR)
  // (an unknown zone is the zone of the box, not an error)
  assert.doesNotThrow(() => localParts(t, 'Nowhere/Land'))
})

test('the weather symbols: one picture for each code of SMHI, none for an unknown one', async () => {
  const { symbolSvg } = await load()
  for (let code = 1; code <= 27; code++) {
    const svg = symbolSvg(code)
    assert.match(svg, /^<svg /, String(code))
    assert.ok(svg.length > 140, `symbol ${code} is drawn`)
  }
  assert.ok(symbolSvg(1).includes('#f5c431'), 'sun')
  assert.ok(symbolSvg(11).includes('polygon'), 'thunder')
  assert.ok(symbolSvg(7).includes('<line'), 'fog')
  assert.equal(symbolSvg(20).split('stroke="#3b9cff"').length - 1, 3, 'heavy rain: three drops')
  assert.equal(symbolSvg(18).split('stroke="#3b9cff"').length - 1, 1, 'light rain: one')
  assert.equal(symbolSvg(27).split('<circle').length - 1, 3, 'heavy snow: three flakes')
  assert.ok(!symbolSvg(99).includes('<path') && !symbolSvg(99).includes('<circle'))
})

const conv = { temp: (v) => v, rain: (v) => v, wind: (v) => v, press: (v) => v, units: { temp: '°C', rain: 'mm', wind: 'km/h', press: 'hPa' }, decimals: { temp: 1, rain: 1, wind: 0, press: 1 }, decimal: ',' }
const steps = Array.from({ length: 6 }, (_, i) => ({ t: Date.parse('2026-12-02T10:00:00Z') + i * HOUR, from: Date.parse('2026-12-02T10:00:00Z') + (i - 1) * HOUR, temp: i - 2, wind: 10 + i, gust: i === 3 ? null : 20 + i, rain: i === 2 ? 3.4 : 0 }))

test('what a chart shows: the values in the chosen unit and a scale that holds them', async () => {
  const { chartOf } = await load()
  const temp = chartOf('temp', steps, { ...conv, temp: (v) => (v * 9) / 5 + 32, units: { ...conv.units, temp: '°F' } })
  assert.equal(temp.unit, '°F')
  assert.equal(temp.series.temp[0], 28.4)
  assert.ok(temp.scale.min <= 28.4 && temp.scale.max >= 37.4)
  const rain = chartOf('rain', steps, conv)
  assert.equal(rain.scale.min, 0)
  assert.ok(rain.scale.max >= 3.4)
  // (a drizzle is not scaled up to a storm: at least two millimetres)
  assert.ok(chartOf('rain', steps.map((s) => ({ ...s, rain: 0.1 })), conv).scale.max >= 2)
  const wind = chartOf('wind', steps, conv)
  assert.equal(wind.series.gust[3], null, 'a gust that is missing is a gap')
  assert.equal(wind.scale.min, 0)
  assert.ok(wind.scale.max >= 25)
})

test('numbers as text with the decimal sign of the language', async () => {
  const { formatNumber } = await load()
  assert.equal(formatNumber(3.14159, 1, ','), '3,1')
  assert.equal(formatNumber(3, 0, ','), '3')
  assert.equal(formatNumber(NaN), '–')
  assert.equal(formatNumber(null), '–')
})

test('the detail texts are in every language', async () => {
  const { TEXTS } = await import('../texts.js')
  for (const [lang, t] of Object.entries(TEXTS)) for (const key of ['table', 'precip', 'windChart', 'gusts', 'noForecast', 'radar', 'noRadar']) assert.ok(typeof t[key] === 'string' && t[key].length > 0, `${lang}.${key}`)
})

test('the units of the detail page follow the settings', async () => {
  const { convFor } = await import('../display.js')
  const c = convFor({ tempUnit: 'f', windUnit: 'ms', rainUnit: 'inch', pressUnit: 'inhg' })
  assert.equal(c.units.temp, '°F')
  assert.equal(c.units.wind, 'm/s')
  assert.equal(Math.round(c.wind(36)), 10)
  assert.equal(c.temp(0), 32)
  assert.equal(c.decimal, ',')
  assert.equal(convFor({}).units.rain, 'mm')
})
