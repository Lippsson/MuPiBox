// node --test extensions/weather/test/map.test.js
const test = require('node:test')
const assert = require('node:assert/strict')

const load = () => import('../map.js')

test('SWEREF 99 TM: Stockholm and the way back', async () => {
  const { toSweref, fromSweref } = await load()
  const s = toSweref(59.3293, 18.0686)
  // (Stockholm lies near E 674 000, N 6 580 000)
  assert.ok(Math.abs(s.e - 674500) < 1500 && Math.abs(s.n - 6580700) < 1500, JSON.stringify(s))
  // (on the central meridian the easting is the false easting)
  assert.ok(Math.abs(toSweref(60, 15).e - 500000) < 0.001)
  for (const [lat, lon] of [[58.1333, 14.5833], [55.6, 13.0], [67.85, 20.2], [63.8, 20.3]]) {
    const back = fromSweref(toSweref(lat, lon).e, toSweref(lat, lon).n)
    assert.ok(Math.abs(back.lat - lat) < 1e-7 && Math.abs(back.lon - lon) < 1e-7, `${lat},${lon}`)
  }
})

test('the radar picture covers Sweden: the corners and the place of Ödeshög in it', async () => {
  const { RADAR, fromSweref, toSweref } = await load()
  const topLeft = fromSweref(RADAR.x0, RADAR.y0)
  const bottomRight = fromSweref(RADAR.x0 + RADAR.width * RADAR.size, RADAR.y0 - RADAR.height * RADAR.size)
  assert.ok(topLeft.lat > 69 && topLeft.lon < 8, JSON.stringify(topLeft))
  assert.ok(bottomRight.lat < 55 && bottomRight.lon > 22, JSON.stringify(bottomRight))
  const p = toSweref(58.1333, 14.5833)
  const col = (p.e - RADAR.x0) / RADAR.size
  const row = (RADAR.y0 - p.n) / RADAR.size
  assert.ok(col > 0 && col < RADAR.width && row > 0 && row < RADAR.height)
})

test('the world map: a place and back, the middle of the world, the poles are cut off', async () => {
  const { worldOf, lonLatOf } = await load()
  assert.deepEqual(worldOf(0, 0), { x: 0.5, y: 0.5 })
  const w = worldOf(58.1333, 14.5833)
  const back = lonLatOf(w.x, w.y)
  assert.ok(Math.abs(back.lat - 58.1333) < 1e-9 && Math.abs(back.lon - 14.5833) < 1e-9)
  assert.ok(worldOf(90, 0).y > 0 && worldOf(-90, 0).y < 1)
})

test('the tiles a view needs, with their places on it', async () => {
  const { tilesFor, TILE } = await load()
  // (a view of 500 x 300 pixels whose top left is in the middle of tile 4/5)
  const tiles = tilesFor(3, 4 * TILE + 128, 5 * TILE + 128, 500, 300)
  assert.deepEqual(tiles[0], { z: 3, x: 4, y: 5, left: -128, top: -128 })
  assert.deepEqual(tiles.map((t) => `${t.x}/${t.y}`), ['4/5', '5/5', '6/5', '4/6', '5/6', '6/6'])
  // (above the top and below the bottom of the world there are none; to the left of it the world goes round)
  assert.ok(tilesFor(2, -300, -300, 200, 200).every((t) => t.y >= 0 && t.y < 4))
  assert.ok(tilesFor(2, -300, 0, 200, 200).some((t) => t.x === 3))
})

test('the echoes of a radar picture: coloured squares only, in groups of one colour; the shading and the logo are none', async () => {
  const { radarEchoes, RADAR, fromSweref, worldOf } = await load()
  const w = 4
  const h = 3
  const rgba = new Uint8ClampedArray(w * h * 4)
  const set = (i, j, r, g, b, a) => rgba.set([r, g, b, a], (j * w + i) * 4)
  set(0, 0, 0, 0, 0, 0) // nothing
  set(1, 0, 0, 0, 0, 15) // the shading of the area the radars reach
  set(2, 0, 0, 0, 0, 255) // the logo
  set(0, 1, 255, 220, 15, 255)
  set(1, 1, 255, 220, 15, 255)
  set(2, 2, 0, 50, 255, 255)
  const groups = radarEchoes(rgba, w, h)
  assert.equal(groups.length, 2)
  const yellow = groups.find((g) => g.color === 'rgb(255,220,15)')
  const blue = groups.find((g) => g.color === 'rgb(0,50,255)')
  assert.equal(yellow.squares.length, 6, 'two squares of three numbers')
  assert.equal(blue.squares.length, 3)
  // (the first yellow square: the middle of the pixel (0, 1), as a place on the world map)
  const at = fromSweref(RADAR.x0 + 0.5 * RADAR.size, RADAR.y0 - 1.5 * RADAR.size)
  const world = worldOf(at.lat, at.lon)
  assert.ok(Math.abs(yellow.squares[0] - world.x) < 1e-6 && Math.abs(yellow.squares[1] - world.y) < 1e-6)
  // (a pixel is 2 km: 2 / 40075 of the world, longer on the map in the north)
  assert.ok(yellow.squares[2] > 2015 / 40075016 && yellow.squares[2] < 2 * 2015 / 40075016 * 2)
})
