// Rubber band at the ends of a list that scrolls natively (Swiper's css-mode: there is no "resistance" there and a Chromium
// kiosk has no overscroll of its own). Pulled past the first or the last album, the whole row follows the finger a little - the
// further, the less - and on letting go it springs back to its place.

/** The farthest the row is drawn away from its end, in px. */
export const BOUNCE_MAX = 90
// (iOS' curve: the first pixels follow the finger almost one to one, then it gets stiff; DIMENSION says how soon)
const DIMENSION = 400
const STIFFNESS = 0.55
/** How long the row takes to get back, in ms. */
export const BOUNCE_BACK_MS = 420

/** How far (px) the row is drawn for a finger that has pulled `pull` px past the end. */
export function rubberBand(pull: number): number {
  if (!(pull > 0)) return 0
  return Math.min(BOUNCE_MAX, (1 - 1 / ((pull * STIFFNESS) / DIMENSION + 1)) * DIMENSION)
}

/**
 * The state of one touch: fed with the position of the finger and of the scroll, it says where the row is to be drawn.
 * +n = to the right (pulled past the start), -n = to the left (pulled past the end), 0 = in its place.
 */
export class EdgeBounceGesture {
  private startX = 0
  private startY = 0
  private lastX = 0
  private side: 0 | 1 | -1 = 0 // 1: the start is pulled, -1: the end
  private anchor = 0 // where the finger was when the row was pulled past its end

  public begin(x: number, y: number): void {
    this.startX = this.lastX = this.anchor = x
    this.startY = y
    this.side = 0
  }

  /** `left` = scrollLeft of the row, `max` = its greatest scrollLeft (scrollWidth - clientWidth). */
  public move(x: number, y: number, left: number, max: number): number {
    const atStart = left <= 1
    const atEnd = left >= max - 1
    if (this.side === 0) {
      // (only a finger that moves more sideways than up or down, and only once the row is at its end and the finger goes on outwards)
      const sideways = Math.abs(x - this.startX) > Math.abs(y - this.startY)
      if (sideways && atStart && x > this.lastX) {
        this.side = 1
        this.anchor = this.lastX
      } else if (sideways && atEnd && x < this.lastX) {
        this.side = -1
        this.anchor = this.lastX
      }
    }
    this.lastX = x
    if (this.side === 0) return 0
    const pull = this.side === 1 ? x - this.anchor : this.anchor - x
    if (pull <= 0) {
      // (the finger is back where it started to pull: the row scrolls again as usual)
      this.side = 0
      return 0
    }
    return this.side * rubberBand(pull)
  }
}

/**
 * Puts the rubber band on a `swiper-container` in css-mode. The returned function takes it off again.
 * The row is moved with the `translate` property, which Swiper itself never sets.
 */
export function attachEdgeBounce(container: HTMLElement): () => void {
  const wrapper = (): HTMLElement | null => (container as unknown as { swiper?: { wrapperEl?: HTMLElement } }).swiper?.wrapperEl ?? null
  const gesture = new EdgeBounceGesture()
  let shown = 0
  let backTimer: ReturnType<typeof setTimeout> | undefined

  const draw = (offset: number, animate: boolean): void => {
    const el = wrapper()
    if (!el) return
    shown = offset
    el.style.transition = animate ? `translate ${BOUNCE_BACK_MS}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none'
    el.style.translate = offset === 0 ? '' : `${offset}px 0`
  }
  const onStart = (event: TouchEvent): void => {
    const t = event.touches[0]
    if (!t || event.touches.length > 1) return
    clearTimeout(backTimer)
    // (touched while it is still springing back: that goes on, a new pull takes hold with the next move)
    gesture.begin(t.clientX, t.clientY)
  }
  const onMove = (event: TouchEvent): void => {
    const t = event.touches[0]
    const el = wrapper()
    if (!t || !el || event.touches.length > 1) return
    const offset = gesture.move(t.clientX, t.clientY, el.scrollLeft, el.scrollWidth - el.clientWidth)
    if (offset !== shown) draw(offset, false)
  }
  const onEnd = (): void => {
    if (shown === 0) return
    draw(0, true)
    clearTimeout(backTimer)
    backTimer = setTimeout(() => {
      const el = wrapper()
      if (el) el.style.transition = ''
    }, BOUNCE_BACK_MS + 50)
  }

  container.addEventListener('touchstart', onStart, { passive: true })
  container.addEventListener('touchmove', onMove, { passive: true })
  container.addEventListener('touchend', onEnd, { passive: true })
  container.addEventListener('touchcancel', onEnd, { passive: true })
  return () => {
    container.removeEventListener('touchstart', onStart)
    container.removeEventListener('touchmove', onMove)
    container.removeEventListener('touchend', onEnd)
    container.removeEventListener('touchcancel', onEnd)
    clearTimeout(backTimer)
    const el = wrapper()
    if (el) {
      el.style.translate = ''
      el.style.transition = ''
    }
  }
}
