// Phone stream, display part: a "Phone" tab after the categories while a phone (or another device) is connected over Bluetooth as
// the sender of audio. A tap opens a page with the device, what it plays and the keys: previous, play / pause, next.

/** The texts of the page (the language of the display; English when it is not one of these). */
export const TEXTS = {
  de: { title: 'Handy', idle: 'Verbunden – spielt nichts', playing: 'Spielt', nothing: 'Kein Titel bekannt', prev: 'Zurück', next: 'Weiter', play: 'Abspielen', pause: 'Pause' },
  sv: { title: 'Mobil', idle: 'Ansluten – spelar inget', playing: 'Spelar', nothing: 'Ingen titel känd', prev: 'Föregående', next: 'Nästa', play: 'Spela', pause: 'Paus' },
  en: { title: 'Phone', idle: 'Connected – nothing playing', playing: 'Playing', nothing: 'No title known', prev: 'Previous', next: 'Next', play: 'Play', pause: 'Pause' },
}

export function textsFor(lang) {
  return TEXTS[String(lang ?? '').slice(0, 2).toLowerCase()] ?? TEXTS.en
}

/** The line under the name: artist and title, else the state. */
export function nowLine(state, tx) {
  if (state?.title) return state.artist ? `${state.artist} – ${state.title}` : state.title
  return state?.playing ? tx.playing : tx.idle
}

export function activate(api) {
  let state = { connected: false }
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

  async function open() {
    await loadLanguage()
    const tx = textsFor(language)
    api.overlay.open({
      title: tx.title,
      mount(content) {
        const box = document.createElement('div')
        box.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:16px;text-align:center;font-family:var(--ion-font-family,inherit)'
        const name = document.createElement('div')
        name.style.cssText = 'font-weight:700;font-size:30px;line-height:1.1'
        const line = document.createElement('div')
        line.style.cssText = 'font-size:22px;opacity:.8;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
        const keys = document.createElement('div')
        keys.style.cssText = 'display:flex;gap:28px;align-items:center'
        const button = (label, path, onTap, size) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.setAttribute('aria-label', label)
          b.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;border:2px solid currentColor;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer`
          b.innerHTML = `<svg viewBox="0 0 24 24" width="${size / 2}" height="${size / 2}" fill="currentColor" aria-hidden="true">${path}</svg>`
          b.addEventListener('click', onTap)
          return b
        }
        const PREV = '<path d="M6 6h2v12H6zM9.5 12 18 18V6z"/>'
        const NEXT = '<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>'
        const PLAY = '<path d="M8 5v14l11-7z"/>'
        const PAUSE = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
        const toggle = button(tx.play, PLAY, () => key(state.playing ? 'pause' : 'play'), 84)
        keys.append(button(tx.prev, PREV, () => key('prev'), 64), toggle, button(tx.next, NEXT, () => key('next'), 64))
        box.append(name, line, keys)
        content.append(box)

        const draw = () => {
          name.textContent = state.name || tx.title
          line.textContent = nowLine(state, tx)
          toggle.innerHTML = `<svg viewBox="0 0 24 24" width="42" height="42" fill="currentColor" aria-hidden="true">${state.playing ? PAUSE : PLAY}</svg>`
          toggle.setAttribute('aria-label', state.playing ? tx.pause : tx.play)
        }
        draw()
        const timer = setInterval(() => {
          draw()
          // (the phone went away: the page closes with its tab)
          if (!state.connected) api.overlay.close()
        }, 1000)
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
    if (was !== !!next.connected) api.tabs.set({ id: 'phone', src: api.url('icon.svg'), visible: !!next.connected, onSelect: open })
  })
}
