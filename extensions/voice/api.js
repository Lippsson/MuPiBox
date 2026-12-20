// Voice control - the API part (runs in the server of the box): a microphone (INMP441 on I2S) listens for the wake word, and what is said
// afterwards controls the player: play an album, find a title in the albums and play it after asking, pause, next, previous, stop.
//
//   what was said and what it means, which album was meant   ->  logic.js
//   the microphone and the speech recogniser (Vosk)          ->  listen.py, run by runner.js
//   the first set-up (a Python environment, the speech model) ->  setup.py
//   a speech server on the home network (optional)           ->  transcribe() below: the command is sent to it as a WAV, Vosk is the fallback
//   the albums and their titles                              ->  library.js, media.js
//   what the player is asked                                 ->  player.js
//
// When the settings are saved the listener is started anew (the language, the wake word or the microphone may have changed).
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const logic = require('./logic.js')
const { createRunner } = require('./runner.js')
const { createPlayer, isPlaying } = require('./player.js')
const { createLibrary } = require('./library.js')

const MAX_CHOICES = 3

// What the listener reports as an error, as fixed sentences for the page (anything else is shown as it is).
const ERRORS = {
  'no microphone found (arecord -l shows no capture card)': 'Kein Mikrofon gefunden – I2S einschalten, Box neu starten',
  'vosk is not installed': 'Spracherkennung fehlt',
  'the speech model is missing': 'Sprachmodell fehlt',
  'the microphone stopped': 'Das Mikrofon ist ausgefallen',
}
const errorText = (code) => ERRORS[String(code)] ?? String(code ?? '').slice(0, 160)

exports.activate = (host, deps = {}) => {
  const log = host.log ?? console
  const player = deps.player ?? createPlayer({ playerUrl: host.playerUrl, log, fetchFn: deps.fetchFn })
  const library = deps.library ?? createLibrary({ apiUrl: host.apiUrl, playerUrl: host.playerUrl, log, fetchFn: deps.fetchFn })
  const makeRunner = deps.createRunner ?? createRunner
  const fetchFn = deps.fetchFn ?? ((...args) => fetch(...args))
  const exists = deps.exists ?? ((file) => fs.existsSync(file))
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const dataDir = host.dataDir ?? __dirname
  const venvPython = path.join(dataDir, 'venv', 'bin', 'python')

  let settings = logic.readSettings({})
  let lang = 'de'
  let wake = logic.WAKE_DEFAULT.de
  let listener = null
  let installer = null
  let busy = false
  let waiter = null // the one thing that waits for the next thing said: { resolve }
  let scripted = [] // answers that are given instead of the microphone (the test route)
  const state = { phase: 'off', step: '', done: 0, total: 0, error: '', warn: '', device: '', level: -1, heard: '', did: '', server: '' } // server: '' (none), 'ok' or 'down'

  const modelDir = () => path.join(dataDir, 'models', logic.MODELS[lang].name)
  const texts = () => logic.sayOf(lang)

  // ---- what the box says (the microphone is shut while it talks: it must not hear itself) ----
  const say = async (text, essential = true) => {
    if (!essential && !settings.speak) return false
    if (typeof host.say !== 'function') return false
    listener?.send({ cmd: 'mute', on: true })
    try {
      return (await host.say(text)) === true
    } catch (error) {
      log.warn(`[voice] could not speak: ${error?.message ?? error}`)
      return false
    } finally {
      await sleep(450)
      listener?.send({ cmd: 'mute', on: false })
    }
  }

  // ---- what is heard ----
  /** Waits for the next thing said (the answer of the listener): { text, audio }. `grammar`: only these words are understood.
   *  `capture`: the sound is kept (a WAV file, `audio`) to be sent to the speech server. Nothing came: { text: '' }. */
  const listenOnce = ({ seconds = settings.seconds, grammar = null, replay = false, capture = false } = {}) =>
    new Promise((resolve) => {
      if (scripted.length > 0) return resolve({ text: scripted.shift() })
      const timer = setTimeout(() => {
        waiter = null
        resolve({ text: '' })
      }, (seconds + 5) * 1000)
      waiter = {
        resolve: (heard) => {
          clearTimeout(timer)
          waiter = null
          resolve(heard)
        },
      }
      if (!listener?.send({ cmd: 'listen', seconds, grammar, replay, capture })) waiter.resolve({ text: '' })
    })
  const hear = async (options) => (await listenOnce(options)).text

  // ---- the speech server: the command is recorded, sent to it as a WAV and comes back as text (the audio does not leave the home network) ----
  const transcribe = async (file) => {
    const started = Date.now()
    try {
      const form = new FormData()
      form.append('file', new Blob([await fs.promises.readFile(file)], { type: 'audio/wav' }), 'command.wav')
      form.append('model', settings.serverModel)
      form.append('language', lang)
      form.append('temperature', '0')
      form.append('response_format', 'json')
      form.append('prompt', logic.serverPrompt((await library.albums()).map((album) => album.label), lang))
      const response = await fetchFn(`${settings.server}/v1/audio/transcriptions`, { method: 'POST', body: form, signal: AbortSignal.timeout(25000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const text = String((await response.json())?.text ?? '').trim()
      state.server = 'ok'
      log.info?.(`[voice] server "${text}" (${Date.now() - started} ms)`)
      return text
    } catch (error) {
      state.server = 'down'
      log.warn(`[voice] the speech server did not answer (${error?.message ?? error}) - the box understands it itself`)
      return ''
    }
  }

  /** The command after the wake word: what the server makes of the recording, else what the box understood itself. */
  const hearCommand = async () => {
    const heard = await listenOnce({ capture: Boolean(settings.server) })
    // (the file is the listener's own: a recording of the room, deleted as soon as it is sent)
    if (!heard.audio || !path.basename(heard.audio).startsWith('voice-command-')) return heard.text
    const text = await transcribe(heard.audio)
    await fs.promises.rm(heard.audio, { force: true }).catch(() => undefined)
    if (text) log.info?.(`[voice] the box itself heard "${heard.text}"`)
    return text || heard.text
  }

  const did = (text) => {
    state.did = text
  }

  // ---- asking: "Do you mean ...?" - yes plays it, no goes on to the next one that fits ----
  const confirm = async (choices, prompt, start, sureFirst) => {
    for (const choice of choices.slice(0, MAX_CHOICES)) {
      const question = prompt(choice)
      const spoken = await say(question)
      log.info?.(`[voice] asked "${question}"${spoken ? '' : ' (not spoken)'}`)
      if (!spoken) {
        // (the box cannot ask - its voice is off: it plays only what it is sure of)
        if (sureFirst) await start(choices[0])
        else {
          did('Nicht gefunden')
          return { keepPaused: false }
        }
        return { keepPaused: true }
      }
      const reply = await hear({ seconds: 6, grammar: logic.yesNoWords(lang) })
      const answer = logic.parseYesNo(reply, lang)
      log.info?.(`[voice] answer "${reply}" -> ${answer ?? 'unclear'}`)
      if (answer === 'yes') {
        await start(choice)
        return { keepPaused: true }
      }
      if (answer === null) break
    }
    did('Abgebrochen')
    await say(texts().noAnswer, false)
    return { keepPaused: false }
  }

  const startAlbum = async (album) => {
    const ok = await player.start(album.media)
    did(ok ? `Album abspielen · ${album.label}` : 'Nicht gefunden')
    return ok
  }
  const startTrack = async (entry) => {
    const ok = await player.startTrack(entry.album.media, entry.position)
    did(ok ? `Titel abspielen · ${entry.name}` : 'Nicht gefunden')
    return ok
  }

  const findAlbum = async (query) => {
    const all = await library.albums()
    const ranked = logic.rank(query, all, library.namesOf, lang)
    const verdict = logic.decide(ranked, settings.confirm)
    log.info?.(`[voice] album "${query}" -> ${verdict.action}: ${ranked.slice(0, 3).map((r) => `${r.item.label} ${r.score.toFixed(2)}`).join(', ')}`)
    if (verdict.action === 'none') {
      did('Nicht gefunden')
      await say(texts().notFound, false)
      return { keepPaused: false }
    }
    if (verdict.action === 'play') {
      await startAlbum(verdict.pick)
      return { keepPaused: true }
    }
    return confirm([verdict.pick, ...verdict.others], (album) => texts().askAlbum(album.label), startAlbum, logic.decide(ranked, 'unsure').action === 'play')
  }

  const findTrack = async (intent) => {
    const all = await library.albums()
    let entries = null
    if (intent.album) {
      const ranked = logic.rank(intent.album, all, library.namesOf, lang, 2).filter((r) => r.score >= logic.UNSURE)
      // (an album that is named clearly is the only one that is looked in; else the two that fit best)
      const named = logic.decide(ranked, 'unsure').action === 'play' ? ranked.slice(0, 1) : ranked
      if (named.length > 0) {
        entries = []
        for (const { item: album } of named) for (const t of await library.tracksOf(album)) entries.push({ album, position: t.position, name: t.name })
      }
    }
    if (!entries || entries.length === 0) entries = await library.trackIndex()
    // (a title is always asked about, unless the box is told never to ask)
    const ranked = logic.rank(intent.query, entries, (e) => [e.name], lang)
    const verdict = logic.decide(ranked, settings.confirm === 'never' ? 'never' : 'always', logic.TRACK_MARGIN)
    if (verdict.action === 'none') {
      did('Nicht gefunden')
      await say(texts().notFound, false)
      return { keepPaused: false }
    }
    if (verdict.action === 'play') {
      await startTrack(verdict.pick)
      return { keepPaused: true }
    }
    return confirm([verdict.pick, ...verdict.others], (entry) => texts().askTrack(entry.name, entry.album.label), startTrack, logic.decide(ranked, 'unsure', logic.TRACK_MARGIN).action === 'play')
  }

  /** Does what a text asks for. Resolves with { keepPaused }: false when what was paused for listening should go on. */
  const act = async (text) => {
    const intent = logic.parseLoose(logic.stripWake(text, wake), lang)
    log.info?.(`[voice] heard "${text}" -> ${intent.type}${intent.query ? ` "${intent.query}"` : ''}`)
    switch (intent.type) {
      case 'pause':
        await player.pause()
        did('Pause')
        return { keepPaused: true }
      case 'resume':
        await player.play()
        did('Weiter')
        return { keepPaused: true }
      case 'next':
        await player.next()
        did('Nächster Titel')
        return { keepPaused: false }
      case 'prev':
        await player.previous()
        did('Vorheriger Titel')
        return { keepPaused: false }
      case 'stop':
        await player.stop()
        did('Stopp')
        return { keepPaused: true }
      case 'album':
        return findAlbum(intent.query)
      case 'track':
        return findTrack(intent)
      default:
        did('Nicht verstanden')
        await say(texts().notUnderstood, false)
        return { keepPaused: false }
    }
  }

  /** One round: listen (what is playing is paused meanwhile), understand, do. `given`: a text that was typed, no microphone. */
  const session = async (given) => {
    if (busy) return false
    busy = true
    const before = state.phase
    state.phase = 'busy'
    let pausedByUs = false
    try {
      if (given === undefined && settings.pause && isPlaying(await player.meta())) pausedByUs = await player.pause()
      let text = given
      if (given === undefined) {
        // (the wake word is answered - "I am listening." - and only then the command is waited for)
        await say(texts().ready, false)
        text = await hearCommand()
      }
      if (given === undefined && text && logic.isScrap(logic.stripWake(text, wake), lang)) {
        // (a scrap of a word or two, no command: one more go)
        log.info?.(`[voice] heard only "${text}" - listening once more`)
        const again = await hearCommand()
        if (again) text = again
      }
      let result = { keepPaused: false }
      if (text) {
        state.heard = text
        result = await act(text)
      } else {
        did('Nicht verstanden')
      }
      if (pausedByUs && !result.keepPaused) await player.play()
    } catch (error) {
      log.warn(`[voice] a request failed: ${error?.message ?? error}`)
      if (pausedByUs) await player.play()
    } finally {
      busy = false
      // (back to what it was: a text typed in while the microphone is not there must not make the page say "ready")
      if (state.phase === 'busy') state.phase = before === 'busy' ? 'ready' : before
      listener?.send({ cmd: 'wake' })
    }
    return true
  }

  // ---- the listener ----
  const onEvent = (event) => {
    switch (event.event) {
      case 'ready':
        state.phase = 'ready'
        state.device = String(event.device ?? '')
        state.error = ''
        void library.trackIndex().catch(() => undefined)
        break
      case 'level':
        state.level = Number(event.rms) || 0
        break
      case 'error':
        // (a wake word the model does not know: it still runs, the page says which word)
        if (String(event.code).startsWith('the model does not know')) state.warn = String(event.code).slice(0, 160)
        else state.error = errorText(event.code)
        break
      case 'near':
        log.info?.(`[voice] almost the wake word: "${String(event.text ?? '').slice(0, 60)}"`)
        break
      case 'wake':
        if (!busy) void session()
        break
      case 'text':
        waiter?.resolve({ text: String(event.text ?? ''), audio: typeof event.audio === 'string' ? event.audio : '' })
        break
      default:
    }
  }

  const startListener = () => {
    state.phase = 'starting'
    state.error = ''
    state.warn = ''
    state.server = ''
    state.level = -1
    const args = [path.join(__dirname, 'listen.py'), '--model', modelDir(), '--wake', wake, '--gain', String(settings.gain)]
    if (settings.device) args.push('--device', settings.device)
    listener = makeRunner({
      command: venvPython,
      args,
      onEvent,
      onExit: () => {
        if (state.phase === 'ready' || state.phase === 'busy') state.phase = 'starting'
      },
      log,
    })
    listener.start()
  }

  // the first set-up: a Python environment with vosk, and the model of the language (a few minutes, and the Internet)
  const install = () =>
    new Promise((resolve) => {
      const model = logic.modelOf(lang)
      state.phase = 'setup'
      state.step = 'venv'
      state.done = 0
      state.total = 0
      state.error = ''
      installer = makeRunner({
        command: 'python3',
        args: [path.join(__dirname, 'setup.py'), '--dir', dataDir, '--name', model.name, '--url', model.url, '--size', String(model.size), '--md5', model.md5],
        restart: false,
        log,
        onEvent: (event) => {
          if (event.event === 'step') {
            state.step = String(event.step)
            state.done = Number(event.done) || 0
            state.total = Number(event.total) || 0
          } else if (event.event === 'error') state.error = String(event.code ?? '').slice(0, 160)
        },
        onExit: (code) => {
          installer = null
          resolve(code === 0)
        },
      })
      installer.start()
    })

  // (one change after the other: the microphone of the settings before is let go before the new one takes it)
  let chain = Promise.resolve()
  const apply = (raw) => {
    chain = chain
      .then(async () => {
        if (listener) await listener.stop()
        listener = null
        if (installer) await installer.stop()
        installer = null
        settings = logic.readSettings(raw)
        lang = logic.languageOf(settings.language, host.config?.()?.mupibox?.ttsLanguage)
        wake = settings.wakeWord || logic.WAKE_DEFAULT[lang]
        if (!exists(venvPython) || !exists(modelDir())) {
          const ok = await install()
          if (!ok) {
            state.phase = 'error'
            log.warn(`[voice] set-up failed: ${state.error}`)
            return
          }
        }
        startListener()
        log.info?.(`[voice] listening for "${wake}" (${lang})`)
      })
      .catch((error) => {
        state.phase = 'error'
        state.error = String(error?.message ?? error).slice(0, 160)
        log.warn(`[voice] not started: ${state.error}`)
      })
    return chain
  }
  // (the server ends: the microphone must not stay held by a program that was left behind)
  process.once('exit', () => {
    listener?.kill?.()
    installer?.kill?.()
  })
  if (typeof host.onSettings === 'function') host.onSettings(apply)
  Promise.resolve(host.settings()).then(apply)

  // ---- routes ----
  const percent = () => (state.total > 0 ? ` · ${Math.min(99, Math.round((state.done / state.total) * 100))} %` : '')
  const STEPS = { venv: 'Python-Umgebung wird angelegt', vosk: 'Spracherkennung wird installiert', model: 'Sprachmodell wird geladen', unpack: 'Sprachmodell wird entpackt' }

  const rows = () => {
    const out = []
    if (state.phase === 'setup') out.push({ label: 'Mikrofon', value: `Wird eingerichtet · ${STEPS[state.step] ?? 'Einrichtung'}${state.step === 'model' ? percent() : ''}`, tone: 'warn' })
    else if (state.phase === 'error') out.push({ label: 'Mikrofon', value: `Nicht bereit · ${state.error || 'Unbekannter Fehler'}`, tone: 'error', button: { label: 'Neu versuchen', post: '/api/ext/voice/retry' } })
    else if (state.phase === 'starting') out.push({ label: 'Mikrofon', value: state.error ? `Startet · ${state.error}` : 'Startet …', tone: state.error ? 'error' : 'warn' })
    else if (state.phase === 'busy') out.push({ label: 'Mikrofon', value: 'Hört zu …', tone: 'ok' })
    else if (state.phase === 'ready') out.push({ label: 'Mikrofon', value: `Bereit · „${wake}“`, tone: 'ok' })
    else out.push({ label: 'Mikrofon', value: 'Aus', tone: 'warn' })
    if (state.warn) out.push({ label: 'Weckwort', value: state.warn.replace('the model does not know the wake word:', 'Das Sprachmodell kennt das Wort nicht ·').trim(), tone: 'warn' })
    if (state.device) out.push({ label: 'Gerät', value: state.device })
    if ((state.phase === 'ready' || state.phase === 'busy') && state.level >= 0) out.push(state.level < 2 ? { label: 'Signal', value: 'Kein Signal – Anschluss prüfen', tone: 'warn' } : { label: 'Signal', value: 'Signal da', tone: 'ok' })
    if (settings.server && (state.phase === 'ready' || state.phase === 'busy')) {
      const down = state.server === 'down'
      out.push({ label: 'Spracherkennung', value: down ? 'Server antwortet nicht – die Box erkennt selbst' : `Server im Heimnetz${state.server === 'ok' ? '' : ' (noch nicht gefragt)'}`, tone: down ? 'warn' : 'ok' })
    }
    if (state.heard) out.push({ label: 'Zuletzt gehört', value: `„${state.heard}“` })
    if (state.did) out.push({ label: 'Zuletzt getan', value: state.did })
    return out
  }

  host.route('get', '/state', (_req, res) => res.json({ rows: rows() }), { session: true })
  // "Jetzt zuhören": as if the wake word was said (to try it without it)
  host.route(
    'post',
    '/listen',
    (_req, res) => {
      if (state.phase !== 'ready') return res.json({ ok: false, message: 'Das Mikrofon ist noch nicht bereit.' })
      void session()
      return res.json({ ok: true, message: 'Ich höre zu.' })
    },
    { session: true },
  )
  host.route(
    'post',
    '/retry',
    (_req, res) => {
      Promise.resolve(host.settings()).then(apply)
      res.json({ ok: true, message: 'Die Einrichtung wird neu versucht.' })
    },
    { session: true },
  )
  // A text instead of the voice (for trying it without a microphone): { text, answers: ['ja', ...] } - the answers are given to the questions.
  host.route(
    'post',
    '/simulate',
    async (req, res) => {
      const body = req.body && typeof req.body === 'object' ? req.body : {}
      const text = typeof body.text === 'string' ? body.text.slice(0, 200) : ''
      if (!text) return res.status(400).json({ ok: false, message: 'Kein Text.' })
      scripted = Array.isArray(body.answers) ? body.answers.filter((a) => typeof a === 'string').slice(0, 5) : []
      const started = await session(text)
      scripted = []
      return res.json({ ok: started, did: state.did })
    },
    { session: true },
  )

  return { apply, session, act, _state: state, _rows: rows, _event: onEvent }
}
