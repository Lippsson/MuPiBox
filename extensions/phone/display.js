// Phone stream, display part: a "Phone" tab after the categories while a phone (or another device) is connected over Bluetooth as
// the sender of audio. A tap opens a page that is built like the player page: the cover, the title, the progress, the keys
// (previous, play / pause, next), the volume of the box and - when the box can see it - the queue of the phone.

/** The texts of the page (the language of the display; English when it is not one of these). */
export const TEXTS = {
  de: { title: 'Handy', idle: 'Verbunden – spielt nichts', playing: 'Spielt', prev: 'Zurück', next: 'Weiter', play: 'Abspielen', pause: 'Pause', louder: 'Lauter', quieter: 'Leiser', queue: 'Warteschlange' },
  sv: { title: 'Mobil', idle: 'Ansluten – spelar inget', playing: 'Spelar', prev: 'Föregående', next: 'Nästa', play: 'Spela', pause: 'Paus', louder: 'Högre', quieter: 'Lägre', queue: 'Kö' },
  en: { title: 'Phone', idle: 'Connected – nothing playing', playing: 'Playing', prev: 'Previous', next: 'Next', play: 'Play', pause: 'Pause', louder: 'Louder', quieter: 'Quieter', queue: 'Queue' },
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

export function activate(api) {
  let state = { connected: false }
  let stateAt = 0
  let language = ''

  const loadLanguage = async () => {
    try {
      const config = await (await fetch(`${api.apiUrl}/config`)).json()
      language = typeof config?.displayLanguage === 'string' ? config.displayLanguage : ''
    } catch {
      // (the last language stays)
    }
  }

  const key = (name) => {
    void fetch(`${api.apiUrl}/ext/${api.id}/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: name }) }).catch(() => undefined)
  }

  const PREV = '<path d="M6 6h2v12H6zM9.5 12 18 18V6z"/>'
  const NEXT = '<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>'
  const PLAY = '<path d="M8 5v14l11-7z"/>'
  const PAUSE = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
  const MINUS = '<path d="M5 11h14v2H5z"/>'
  const PLUS = '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/>'
  const PHONE = '<path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v12h8V5zm4 14.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/>'
  const icon = (path, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${path}</svg>`

  async function open() {
    await loadLanguage()
    const tx = textsFor(language)
    api.overlay.open({
      title: tx.title,
      mount(content) {
        const box = document.createElement('div')
        box.style.cssText = 'position:absolute;inset:0;display:flex;gap:28px;align-items:center;justify-content:center;padding:8px 24px 16px;font-family:var(--ion-font-family,inherit);overflow:hidden'

        // the cover: the album's picture, else a phone on a coloured ground
        const cover = document.createElement('div')
        cover.style.cssText = 'flex:none;height:min(100%,380px);aspect-ratio:1;border-radius:10px;overflow:hidden;background:linear-gradient(135deg,#3b6fd8,#7b3fd8);display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.85);box-shadow:0 6px 24px rgba(0,0,0,.45)'
        const picture = document.createElement('img')
        picture.alt = ''
        picture.style.cssText = 'width:100%;height:100%;object-fit:cover;display:none'
        const placeholder = document.createElement('div')
        placeholder.innerHTML = icon(PHONE, 120)
        cover.append(picture, placeholder)
        picture.addEventListener('error', () => {
          picture.style.display = 'none'
          placeholder.style.display = ''
        })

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

        // the right: the queue of the phone (only when the box can read it; a tap plays the track on the phone)
        const side = document.createElement('div')
        side.style.cssText = 'flex:1 1 260px;min-width:220px;max-width:400px;height:100%;display:none;flex-direction:column;gap:6px;min-height:0'
        const head = document.createElement('div')
        head.style.cssText = 'font-weight:700;font-size:18px;opacity:.85'
        head.textContent = tx.queue
        const list = document.createElement('div')
        list.style.cssText = 'flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:2px;scrollbar-width:thin;touch-action:pan-y'
        side.append(head, list)

        box.append(cover, middle, side)
        content.append(box)

        let queue = { available: false, items: [], current: -1 }
        let queueFor = ''
        let queueAt = 0
        let queueBusy = false
        let shown = ''
        const drawQueue = () => {
          side.style.display = queue.available && queue.items.length ? 'flex' : 'none'
          const next = JSON.stringify([queue.items, queue.current])
          if (next === shown) return
          shown = next
          list.replaceChildren()
          queue.items.forEach((item, index) => {
            const row = document.createElement('button')
            row.type = 'button'
            const current = index === queue.current
            row.style.cssText = `text-align:left;border:0;color:inherit;font:inherit;padding:6px 10px;border-radius:8px;font-size:16px;line-height:1.2;cursor:pointer;background:${current ? 'rgba(255,255,255,.18)' : 'transparent'};${current ? 'font-weight:700;' : 'opacity:.85;'}`
            row.textContent = `${index + 1}. ${item.title}`
            row.addEventListener('click', () => {
              void fetch(`${api.apiUrl}/ext/${api.id}/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item: item.path }) }).catch(() => undefined)
            })
            list.append(row)
          })
          // (the playing track is brought into view)
          const at = list.children[queue.current]
          if (at) at.scrollIntoView({ block: 'center' })
        }
        // (asked again when the track changes, else every ten seconds)
        const refreshQueue = async () => {
          const key = `${state.title}|${state.artist}`
          if (queueBusy || (key === queueFor && Date.now() - queueAt < 10000)) return
          queueBusy = true
          try {
            const next = await api.fetchApi('/queue')
            if (next) queue = next
            queueFor = key
            queueAt = Date.now()
          } finally {
            queueBusy = false
          }
        }

        const draw = () => {
          device.textContent = state.name || tx.title
          titleLine.textContent = state.title || nowLine(state, tx)
          artistLine.textContent = state.title ? [state.artist, state.album].filter(Boolean).join(' · ') : ''
          toggle.innerHTML = icon(state.playing ? PAUSE : PLAY, 42)
          toggle.setAttribute('aria-label', state.playing ? tx.pause : tx.play)
          level.textContent = Number(state.volume) >= 0 ? `${state.volume} %` : ''

          if (state.cover) {
            if (picture.getAttribute('src') !== state.cover) picture.src = state.cover
            picture.style.display = ''
            placeholder.style.display = 'none'
          } else {
            picture.style.display = 'none'
            placeholder.style.display = ''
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
          void refreshQueue().then(drawQueue)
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
