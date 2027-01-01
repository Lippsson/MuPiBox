import { BOUNCE_MAX, EdgeBounceGesture, rubberBand } from './edge-bounce'

describe('edge bounce', () => {
  it('follows the finger less and less, up to a limit', () => {
    expect(rubberBand(0)).toBe(0)
    expect(rubberBand(-10)).toBe(0)
    expect(rubberBand(50)).toBeGreaterThan(0)
    expect(rubberBand(50)).toBeLessThan(50)
    expect(rubberBand(200)).toBeGreaterThan(rubberBand(100))
    expect(rubberBand(100000)).toBe(BOUNCE_MAX)
  })

  it('draws the row away from the start when it is pulled to the right there', () => {
    const g = new EdgeBounceGesture()
    g.begin(100, 100)
    expect(g.move(140, 102, 0, 1000)).toBeGreaterThan(0)
    expect(g.move(100, 102, 0, 1000)).toBe(0)
  })

  it('draws the row away from the end when it is pulled to the left there', () => {
    const g = new EdgeBounceGesture()
    g.begin(300, 100)
    expect(g.move(250, 100, 500, 1000)).toBe(0) // in the middle: a normal scroll
    expect(g.move(230, 100, 1000, 1000)).toBeLessThan(0) // at the end, going on
    expect(g.move(150, 100, 1000, 1000)).toBeLessThan(g.move(200, 100, 1000, 1000))
  })

  it('does nothing for a finger that goes up or down, or inwards at the start', () => {
    const g = new EdgeBounceGesture()
    g.begin(300, 100)
    expect(g.move(300, 200, 0, 1000)).toBe(0)
    expect(g.move(340, 260, 0, 1000)).toBe(0)
    g.begin(300, 100)
    expect(g.move(250, 100, 0, 1000)).toBe(0)
  })
})
