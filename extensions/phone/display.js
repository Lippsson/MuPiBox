// Phone stream, display part: a "Phone" tab after the categories while a phone (or another device) is connected over Bluetooth as
// the sender of audio. A tap opens a page that is built like the player page: the cover, the title, the progress, the keys
// (previous, play / pause, next), the volume of the box and - when the box can see the queue of the phone - a button at the
// bottom edge of the cover that opens the queue as a track list, looking like the one of an album.

/** The texts of the page (the language of the display; English when it is not one of these). */
export const TEXTS = {
  de: { title: 'Handy', idle: 'Verbunden – spielt nichts', playing: 'Spielt', prev: 'Zurück', next: 'Weiter', play: 'Abspielen', pause: 'Pause', louder: 'Lauter', quieter: 'Leiser', queue: 'Warteschlange', close: 'Zu' },
  sv: { title: 'Mobil', idle: 'Ansluten – spelar inget', playing: 'Spelar', prev: 'Föregående', next: 'Nästa', play: 'Spela', pause: 'Paus', louder: 'Högre', quieter: 'Lägre', queue: 'Kö', close: 'Stäng' },
  en: { title: 'Phone', idle: 'Connected – nothing playing', playing: 'Playing', prev: 'Previous', next: 'Next', play: 'Play', pause: 'Pause', louder: 'Louder', quieter: 'Quieter', queue: 'Queue', close: 'Close' },
}

export function textsFor(lang) {
  return TEXTS[String(lang ?? '').slice(0, 2).toLowerCase()] ?? TEXTS.en
}

/** The line under the name: artist and title, else the state. */
export function nowLine(state, tx) {
  if (state?.title) return state.artist ? `${state.artist} – ${state.title}` : state.title
  return state?.playing ? tx.playing : tx.idle
}

/** "3:05" for a time in ms ('' when it is not known). */
export function clockText(ms) {
  if (!(ms >= 0)) return ''
  const total = Math.floor(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Where the position is now: the answer is a second or two old, and a playing track goes on meanwhile (never past its end). */
export function positionNow(state, age) {
  if (!(state?.position >= 0)) return -1
  const ms = state.position + (state.playing ? Math.max(0, age) : 0)
  return state.duration > 0 ? Math.min(ms, state.duration) : ms
}

/** The text of the queue button under the cover: "3 / 12" (just the count when the playing track is not in the list). */
export function queueCount(queue) {
  const total = queue?.items?.length ?? 0
  if (!total) return ''
  return queue.current >= 0 ? `${queue.current + 1} / ${total}` : String(total)
}

export function activate(api) {
  let state = { connected: false }
  let stateAt = 0
  let language = ''
  let queue = { available: false, items: [], current: -1 }
  let queueFor = ''
  let queueAt = 0
  let queueBusy = false

  const loadLanguage = async () => {
    try {
      const config = await (await fetch(`${api.apiUrl}/config`)).json()
      language = typeof config?.displayLanguage === 'string' ? config.displayLanguage : ''
    } catch {
      // (the last language stays)
    }
  }

  const post = (body) => {
    void fetch(`${api.apiUrl}/ext/${api.id}/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined)
  }
  const key = (name) => post({ key: name })

  // The queue is asked again when the track changes, else every ten seconds (and `force` asks at once).
  const refreshQueue = async (force) => {
    const at = `${state.title}|${state.artist}`
    if (queueBusy || (!force && at === queueFor && Date.now() - queueAt < 10000)) return
    queueBusy = true
    try {
      const next = await api.fetchApi('/queue')
      if (next) queue = next
      queueFor = at
      queueAt = Date.now()
    } finally {
      queueBusy = false
    }
  }
  const hasQueue = () => queue.available && queue.items.length > 0

  const PREV = '<path d="M6 6h2v12H6zM9.5 12 18 18V6z"/>'
  const NEXT = '<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>'
  const PLAY = '<path d="M8 5v14l11-7z"/>'
  const PAUSE = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
  const MINUS = '<path d="M5 11h14v2H5z"/>'
  const PLUS = '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/>'
  const CLOSE = '<path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/>'
  const PHONE = '<path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v12h8V5zm4 14.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/>'
  const icon = (path, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${path}</svg>`
  // (the "list" sign of the player's track button)
  const LIST = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>'

  /** The cover (the album's picture, else a phone on a coloured ground); `draw` sets the picture from the state. */
  function makeCover() {
    const cover = document.createElement('div')
    cover.style.cssText = 'position:relative;width:100%;height:100%;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#3b6fd8,#7b3fd8);display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.85);box-shadow:0 6px 24px rgba(0,0,0,.45)'
    const picture = document.createElement('img')
    picture.alt = ''
    picture.draggable = false
    picture.style.cssText = 'width:100%;height:100%;object-fit:cover;display:none'
    const placeholder = document.createElement('div')
    placeholder.innerHTML = icon(PHONE, 120)
    cover.append(picture, placeholder)
    picture.addEventListener('error', () => {
      picture.style.display = 'none'
      placeholder.style.display = ''
    })
    const draw = () => {
      if (state.cover) {
        if (picture.getAttribute('src') !== state.cover) picture.src = state.cover
        picture.style.display = ''
        placeholder.style.display = 'none'
      } else {
        picture.style.display = 'none'
        placeholder.style.display = ''
      }
    }
    return { cover, draw }
  }

  async function open() {
    await loadLanguage()
    const tx = textsFor(language)
    api.overlay.open({
      title: tx.title,
      mount(content) {
        const box = document.createElement('div')
        box.style.cssText = 'position:absolute;inset:0;display:flex;gap:36px;align-items:center;justify-content:center;padding:8px 24px 16px;font-family:var(--ion-font-family,inherit);overflow:hidden'

        // the cover with the queue button on its bottom edge (like the track button of the player); the room below is for the half of the button
        const coverBox = document.createElement('div')
        coverBox.style.cssText = 'position:relative;flex:none;height:min(calc(100% - 28px),380px);aspect-ratio:1'
        const { cover, draw: drawCover } = makeCover()
        const handle = document.createElement('button')
        handle.type = 'button'
        handle.setAttribute('aria-label', tx.queue)
        handle.style.cssText = 'position:absolute;left:50%;bottom:-24px;transform:translateX(-50%);width:160px;height:48px;border-radius:24px;border:0;padding:0;background:var(--ion-color-primary,#2dd6c7);color:var(--ion-color-primary-contrast,#000);box-shadow:0 4px 12px rgba(0,0,0,.45);display:none;align-items:center;justify-content:center;gap:8px;font:inherit;font-size:20px;font-weight:700;cursor:pointer;-webkit-tap-highlight-color:transparent'
        handle.addEventListener('click', () => void openQueue())
        coverBox.append(cover, handle)

        // the middle: name, title, progress, keys, volume
        const middle = document.createElement('div')
        middle.style.cssText = 'flex:1 1 320px;min-width:260px;max-width:520px;display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center'
        const device = document.createElement('div')
        device.style.cssText = 'font-size:18px;opacity:.7'
        const titleLine = document.createElement('div')
        titleLine.style.cssText = 'font-weight:700;font-size:28px;line-height:1.15;max-width:100%;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical'
        const artistLine = document.createElement('div')
        artistLine.style.cssText = 'font-size:20px;opacity:.85;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'

        const progress = document.createElement('div')
        progress.style.cssText = 'width:100%;display:flex;align-items:center;gap:10px;font-size:15px;font-variant-numeric:tabular-nums;opacity:.85'
        const elapsed = document.createElement('span')
        const track = document.createElement('div')
        track.style.cssText = 'flex:1;height:6px;border-radius:3px;background:rgba(255,255,255,.25);overflow:hidden'
        const bar = document.createElement('div')
        bar.style.cssText = 'height:100%;width:0;background:currentColor;border-radius:3px'
        track.append(bar)
        const total = document.createElement('span')
        progress.append(elapsed, track, total)

        const button = (label, path, onTap, size) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.setAttribute('aria-label', label)
          b.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;border:2px solid currentColor;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer`
          b.innerHTML = icon(path, size / 2)
          b.addEventListener('click', onTap)
          return b
        }
        const keys = document.createElement('div')
        keys.style.cssText = 'display:flex;gap:26px;align-items:center'
        const toggle = button(tx.play, PLAY, () => key(state.playing ? 'pause' : 'play'), 84)
        keys.append(button(tx.prev, PREV, () => key('prev'), 62), toggle, button(tx.next, NEXT, () => key('next'), 62))

        // the volume of the box (the phone's sound goes through the same speaker as everything the box plays)
        const volume = document.createElement('div')
        volume.style.cssText = 'display:flex;gap:18px;align-items:center'
        const level = document.createElement('div')
        level.style.cssText = 'min-width:64px;font-size:20px;font-variant-numeric:tabular-nums'
        volume.append(button(tx.quieter, MINUS, () => key('voldown'), 48), level, button(tx.louder, PLUS, () => key('volup'), 48))
        middle.append(device, titleLine, artistLine, progress, keys, volume)

        box.append(coverBox, middle)
        content.append(box)

        let shownCount = ''
        const draw = () => {
          device.textContent = state.name || tx.title
          titleLine.textContent = state.title || nowLine(state, tx)
          artistLine.textContent = state.title ? [state.artist, state.album].filter(Boolean).join(' · ') : ''
          toggle.innerHTML = icon(state.playing ? PAUSE : PLAY, 42)
          toggle.setAttribute('aria-label', state.playing ? tx.pause : tx.play)
          level.textContent = Number(state.volume) >= 0 ? `${state.volume} %` : ''
          drawCover()

          const count = hasQueue() ? queueCount(queue) : ''
          if (count !== shownCount) {
            shownCount = count
            handle.style.display = count ? 'flex' : 'none'
            handle.innerHTML = count ? `${LIST}<span>${count}</span>` : ''
          }

          const at = positionNow(state, Date.now() - stateAt)
          elapsed.textContent = clockText(at)
          total.textContent = clockText(state.duration)
          bar.style.width = at >= 0 && state.duration > 0 ? `${Math.min(100, (at / state.duration) * 100)}%` : '0'
          progress.style.visibility = at >= 0 ? 'visible' : 'hidden'
        }
        draw()
        void refreshQueue()
        const timer = setInterval(() => {
          draw()
          void refreshQueue()
          // (the phone went away: the page closes with its tab)
          if (!state.connected) api.overlay.close()
        }, 500)
        return () => {
          clearInterval(timer)
          box.remove()
        }
      },
    })
  }

  // The queue as a window of its own, built like the track list of an album: the cover and "Close" on the left, the titles as rows
  // on the right (number or play sign, title, artist); the playing one in the accent colour. A tap plays a track on the phone.
  async function openQueue() {
    await refreshQueue(true)
    const tx = textsFor(language)
    api.overlay.open({
      title: tx.queue,
      mount(content) {
        const wrap = document.createElement('div')
        wrap.style.cssText = 'position:absolute;inset:0 16px 16px;display:flex;border-radius:28px;background:#161616;overflow:hidden;font-family:var(--ion-font-family,inherit);color:#f2f2f2'

        const side = document.createElement('div')
        side.style.cssText = 'flex:0 0 200px;padding:20px;box-sizing:border-box;display:flex;flex-direction:column;gap:14px'
        const { cover, draw: drawCover } = makeCover()
        cover.style.cssText += ';flex:none;width:160px;height:160px;border-radius:20px;box-shadow:none'
        const closeButton = document.createElement('button')
        closeButton.type = 'button'
        closeButton.style.cssText = 'width:160px;height:64px;border:0;border-radius:32px;background:var(--ion-color-primary,#2dd6c7);color:var(--ion-color-primary-contrast,#000);font:inherit;font-size:20px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer'
        closeButton.innerHTML = `${icon(CLOSE, 26)}<span>${tx.close}</span>`
        // (back to the player page of the phone)
        closeButton.addEventListener('click', () => void open())
        side.append(cover, closeButton)

        const list = document.createElement('div')
        list.style.cssText = 'flex:1 1 auto;min-width:0;overflow-y:auto;scrollbar-width:none;padding:16px 16px 16px 0;touch-action:pan-y'
        wrap.append(side, list)
        content.append(wrap)
        drawCover()

        let shown = ''
        const drawList = () => {
          const next = JSON.stringify([queue.items, queue.current])
          if (next === shown) return
          shown = next
          list.replaceChildren()
          queue.items.forEach((item, index) => {
            const current = index === queue.current
            const row = document.createElement('button')
            row.type = 'button'
            row.style.cssText = `display:flex;align-items:center;gap:14px;width:100%;min-height:64px;margin:0 0 6px;padding:8px 10px;box-sizing:border-box;border:0;border-radius:20px;text-align:left;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;background:${current ? 'var(--ion-color-primary,#2dd6c7)' : '#262626'};color:${current ? 'var(--ion-color-primary-contrast,#000)' : '#f2f2f2'}`
            const number = document.createElement('div')
            number.style.cssText = `flex:none;display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:22px;background:${current ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.1)'};font-size:18px;font-weight:600`
            if (current) number.innerHTML = icon(PLAY, 22)
            else number.textContent = String(index + 1)
            const text = document.createElement('div')
            text.style.cssText = 'flex:1;min-width:0'
            const name = document.createElement('div')
            name.style.cssText = 'font-size:20px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
            name.textContent = item.title
            text.append(name)
            if (item.artist) {
              const artist = document.createElement('div')
              artist.style.cssText = 'font-size:14px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
              artist.textContent = item.artist
              text.append(artist)
            }
            row.append(number, text)
            row.addEventListener('click', () => {
              post({ item: item.path })
              void open()
            })
            list.append(row)
          })
          // (the playing track is brought into view)
          const at = list.children[queue.current]
          if (at) at.scrollIntoView({ block: 'center' })
        }
        drawList()
        const timer = setInterval(() => {
          drawCover()
          void refreshQueue().then(drawList)
          // (the phone went away: the page closes with its tab)
          if (!state.connected) api.overlay.close()
        }, 1000)
        return () => {
          clearInterval(timer)
          wrap.remove()
        }
      },
    })
  }

  api.tabs.set({ id: 'phone', src: api.url('icon.svg'), visible: false, onSelect: open })

  api.every(2000, async () => {
    const next = await api.fetchApi('/now')
    // (a server that does not answer for a moment: no change)
    if (!next) return
    const was = !!state.connected
    state = next
    stateAt = Date.now()
    if (was !== !!next.connected) api.tabs.set({ id: 'phone', src: api.url('icon.svg'), visible: !!next.connected, onSelect: open })
  })
}
