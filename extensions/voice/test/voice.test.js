'use strict'
// node --test extensions/voice/test/voice.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const logic = require('../logic.js')
const media = require('../media.js')
const { readEvent, createRunner } = require('../runner.js')
const { activate } = require('../api.js')

const ALBUMS = ['Bibi Blocksberg', 'Bibi und Tina', 'Pumuckl', 'Die drei ??? Folge 12', 'Benjamin Blümchen', 'Räuber Hotzenplotz', 'Wickie und die starken Männer'].map((title, i) => ({
  title,
  artist: '',
  label: title,
  media: { type: 'library', category: 'audiobook', title, libraryPath: `audiobook/${title}`, id: String(i) },
}))
const TRACKS = {
  'Bibi Blocksberg': ['Das Hexenhaus', 'Der Ausflug', 'Die Schulfeier'],
  'Bibi und Tina': ['Das Turnier', 'Der Ausflug zum See'],
  Pumuckl: ['Das Schlossgespenst', 'Pumuckl und der Nikolaus'],
}

test('normalize: umlauts, accents, signs', () => {
  assert.equal(logic.normalize('  Räuber Hotzenplotz!? Café '), 'raeuber hotzenplotz cafe')
  assert.equal(logic.normalize('Föregående spår'), 'foeregaaende spaar')
})

test('phonetic: words that sound alike get the same code', () => {
  assert.equal(logic.phonetic('mueller'), '657')
  assert.equal(logic.phonetic('meier'), logic.phonetic('maier'))
  assert.equal(logic.phonetic(''), '')
  assert.equal(logic.phonetic('h'), '')
})

test('languageOf: the setting, else the language of the box, else German', () => {
  assert.equal(logic.languageOf('sv', 'de'), 'sv')
  assert.equal(logic.languageOf('auto', 'en-US'), 'en')
  assert.equal(logic.languageOf('auto', 'fr'), 'de')
  assert.equal(logic.languageOf('auto', undefined), 'de')
})

test('parseCommand: the five commands, in three languages', () => {
  const type = (text, lang) => logic.parseCommand(text, lang).type
  assert.equal(type('Pause', 'de'), 'pause')
  assert.equal(type('bitte nächster Titel', 'de'), 'next')
  assert.equal(type('vorheriger Titel', 'de'), 'prev')
  assert.equal(type('Stopp', 'de'), 'stop')
  assert.equal(type('weiter', 'de'), 'resume')
  assert.equal(type('next track', 'en'), 'next')
  assert.equal(type('go back', 'en'), 'prev')
  assert.equal(type('nästa spår', 'sv'), 'next')
  assert.equal(type('föregående spår', 'sv'), 'prev')
  assert.equal(type('pausa', 'sv'), 'pause')
  assert.equal(type('hmm', 'de'), 'unknown')
  assert.equal(type('', 'de'), 'unknown')
})

test('parseCommand: an album, a title, a title in an album', () => {
  assert.deepEqual(logic.parseCommand('spiel Bibi und Tina', 'de'), { type: 'album', query: 'bibi und tina' })
  assert.deepEqual(logic.parseCommand('ich möchte gerne Pumuckl hören', 'de'), { type: 'album', query: 'pumuckl' })
  assert.deepEqual(logic.parseCommand('spiel das Album Pumuckl bitte', 'de'), { type: 'album', query: 'pumuckl' })
  assert.deepEqual(logic.parseCommand('spiel den Titel Hexenhaus', 'de'), { type: 'track', query: 'hexenhaus', album: '' })
  assert.deepEqual(logic.parseCommand('spiel den Titel Hexenhaus im Album Bibi Blocksberg', 'de'), { type: 'track', query: 'hexenhaus', album: 'bibi blocksberg' })
  assert.deepEqual(logic.parseCommand('finde das Lied Der Ausflug aus dem Album Bibi und Tina', 'de'), { type: 'track', query: 'ausflug', album: 'bibi und tina' })
  assert.deepEqual(logic.parseCommand('play the album Pumuckl', 'en'), { type: 'album', query: 'pumuckl' })
  assert.deepEqual(logic.parseCommand('play the track haunted house in the album bibi', 'en'), { type: 'track', query: 'haunted house', album: 'bibi' })
  assert.deepEqual(logic.parseCommand('spela Pumuckl', 'sv'), { type: 'album', query: 'pumuckl' })
  // (a verb alone is no album)
  assert.equal(logic.parseCommand('spiel', 'de').type, 'unknown')
  assert.equal(logic.parseCommand('spiel weiter', 'de').type, 'resume')
})

test('parseLoose: a garbled wake word in front of the command is let go', () => {
  assert.deepEqual(logic.parseLoose('du vox spiel wald frankfurt stadion', 'de'), { type: 'album', query: 'wald frankfurt stadion' })
  assert.equal(logic.parseLoose('du vox pause', 'de').type, 'pause')
  assert.equal(logic.parseLoose('die box nächster titel', 'de').type, 'next')
  assert.equal(logic.parseLoose('pause', 'de').type, 'pause')
  assert.equal(logic.parseLoose('ein zwei drei vier fünf', 'de').type, 'unknown')
  assert.equal(logic.parseLoose('', 'de').type, 'unknown')
})

test('parseLoose: a verb that runs into the next word still counts', () => {
  assert.deepEqual(logic.parseLoose('spielerei stadion frankfurt', 'de'), { type: 'album', query: 'stadion frankfurt' })
  assert.equal(logic.parseLoose('spielerei', 'de').type, 'unknown')
})

test('isScrap: one or two words that are no command', () => {
  assert.equal(logic.isScrap('mobil box', 'de'), true)
  assert.equal(logic.isScrap('ja', 'de'), true)
  assert.equal(logic.isScrap('pause', 'de'), false)
  assert.equal(logic.isScrap('spiele alf', 'de'), false)
  assert.equal(logic.isScrap('', 'de'), true)
  assert.equal(logic.isScrap('eins zwei drei', 'de'), false)
})

test('stripWake: the wake word at the start goes, nowhere else', () => {
  assert.equal(logic.stripWake('hallo box pause', 'hallo box'), 'pause')
  assert.equal(logic.stripWake('Hallo Box, spiel Pumuckl', 'Hallo Box'), 'spiel pumuckl')
  assert.equal(logic.stripWake('spiel hallo box', 'hallo box'), 'spiel hallo box')
})

test('parseYesNo: a no wins over a yes', () => {
  assert.equal(logic.parseYesNo('ja bitte', 'de'), 'yes')
  assert.equal(logic.parseYesNo('nein', 'de'), 'no')
  assert.equal(logic.parseYesNo('nein danke ja', 'de'), 'no')
  assert.equal(logic.parseYesNo('äh', 'de'), null)
  assert.equal(logic.parseYesNo('nej', 'sv'), 'no')
  assert.equal(logic.parseYesNo('yeah', 'en'), 'yes')
})

test('rank and decide: sure, unsure, nothing', () => {
  const names = (a) => [a.title]
  const exact = logic.rank('bibi blocksberg', ALBUMS, names)
  assert.equal(exact[0].item.title, 'Bibi Blocksberg')
  assert.equal(logic.decide(exact).action, 'play')
  // (a name the recogniser wrote as two words: unsure, so it asks)
  const heard = logic.rank('pump mockel', ALBUMS, names)
  assert.equal(heard[0].item.title, 'Pumuckl')
  assert.equal(logic.decide(heard).action, 'ask')
  // (a number as a word, an album that is a number of a series)
  assert.equal(logic.rank('die drei fragezeichen folge zwölf', ALBUMS, names)[0].item.title, 'Die drei ??? Folge 12')
  assert.equal(logic.decide(logic.rank('meine lieblingsoper', ALBUMS, names)).action, 'none')
  assert.equal(logic.decide([]).action, 'none')
  assert.equal(logic.decide(exact, 'always').action, 'ask')
  assert.equal(logic.decide(heard, 'never').action, 'play')
})

test('rank: two albums that fit the same are asked about, with the second as the other choice', () => {
  const ranked = logic.rank('bibi', ALBUMS, (a) => [a.title])
  const verdict = logic.decide(ranked)
  assert.equal(verdict.action, 'ask')
  assert.ok(verdict.others.length >= 1)
})

test('readSettings: odd values give the defaults', () => {
  const s = logic.readSettings({ language: 'xx', gain: 3, seconds: 99, wakeWord: 'rm -rf /', device: 'x y', confirm: 'maybe' })
  assert.deepEqual(s, { language: 'auto', wakeWord: '', device: '', gain: 4, pause: true, confirm: 'unsure', speak: true, seconds: 8, server: '', serverModel: logic.SERVER_MODEL })
  assert.equal(logic.readSettings({ wakeWord: 'Hallo Mupi', language: 'sv', gain: 8 }).wakeWord, 'Hallo Mupi')
  assert.equal(logic.readSettings({ pauseWhileListening: false, speak: false }).pause, false)
})

test('readSettings: the speech server is an http address of the home network, nothing else', () => {
  assert.equal(logic.readSettings({ server: ' http://192.168.1.25:8123/ ' }).server, 'http://192.168.1.25:8123')
  assert.equal(logic.readSettings({ server: 'https://nas.local/whisper' }).server, 'https://nas.local/whisper')
  for (const bad of ['192.168.1.25', 'ftp://nas', 'http://nas:8123/?x=1', 'javascript:alert(1)', 'http://a b']) assert.equal(logic.readSettings({ server: bad }).server, '', bad)
  assert.equal(logic.readSettings({ serverModel: 'Systran/faster-whisper-small' }).serverModel, 'Systran/faster-whisper-small')
  assert.equal(logic.readSettings({ serverModel: 'a b;c' }).serverModel, logic.SERVER_MODEL)
})

test('serverPrompt: the commands and as many album names as fit, once each', () => {
  const prompt = logic.serverPrompt(['Bibi und Tina', 'bibi und tina', ' Pumuckl ', ''], 'de')
  assert.ok(prompt.startsWith('Befehle: Spiel'))
  assert.ok(prompt.endsWith('Alben: Bibi und Tina, Pumuckl'))
  const many = logic.serverPrompt(Array.from({ length: 200 }, (_, i) => `Album Nummer ${i}`), 'en')
  assert.ok(many.length <= 480 && many.startsWith('Commands:'), String(many.length))
})

test('media: the addresses the player takes', () => {
  assert.equal(media.playerPathOf({ type: 'library', libraryPath: 'audiobook/Bibi Blocksberg/Folge 1' }), 'musicsearch/library/album/audiobook:Bibi%20Blocksberg:Folge%201')
  assert.equal(media.trackPathOf({ type: 'library', libraryPath: 'audiobook/Bibi/Folge 1' }, 3), 'musicsearch/library/resume/audiobook:Bibi:Folge%201:3:0')
  assert.equal(media.trackPathOf({ type: 'spotify', id: 'x' }, 3), null)
  assert.equal(media.trackPathOf({ type: 'library', libraryPath: 'a/b' }, 0), null)
  assert.equal(media.isStartable({ type: 'library', libraryPath: 'a/b', libraryIsContainer: true }), false)
  assert.equal(media.isStartable({ type: 'spotify', artistid: 'a' }), false)
  assert.equal(media.isStartable({ type: 'spotify', id: 'a' }), true)
})

test('runner: reads the lines that are reports, writes commands, starts again', async () => {
  assert.equal(readEvent('{"event":"wake"}').event, 'wake')
  assert.equal(readEvent('no json'), null)
  assert.equal(readEvent('[1]'), null)
  const { EventEmitter } = require('node:events')
  const children = []
  const spawnFn = () => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.written = []
    child.stdin = { writable: true, write: (t) => child.written.push(t), on: () => undefined }
    child.kill = () => child.emit('exit', null, 'SIGTERM')
    children.push(child)
    return child
  }
  const timers = []
  const events = []
  const runner = createRunner({ command: 'x', args: [], onEvent: (e) => events.push(e), spawnFn, setTimer: (fn) => timers.push(fn), clearTimer: () => undefined, log: { warn: () => undefined, info: () => undefined } })
  runner.start()
  children[0].stdout.emit('data', Buffer.from('{"event":"ready"}\n{"event":"wa'))
  children[0].stdout.emit('data', Buffer.from('ke"}\n'))
  assert.deepEqual(events.map((e) => e.event), ['ready', 'wake'])
  assert.equal(runner.send({ cmd: 'listen' }), true)
  assert.equal(children[0].written[0], '{"cmd":"listen"}\n')
  children[0].emit('exit', 2, null)
  assert.equal(timers.length, 1)
  timers[0]()
  assert.equal(children.length, 2)
})

// ---- the whole round with a played microphone and a played player ----

function box({ playing = false, voice = true, settings = {}, boxLanguage = 'de', fetchFn } = {}) {
  const calls = []
  const said = []
  const sent = []
  const player = {
    pause: async () => (calls.push('pause'), true),
    play: async () => (calls.push('play'), true),
    next: async () => (calls.push('next'), true),
    previous: async () => (calls.push('previous'), true),
    stop: async () => (calls.push('stop'), true),
    start: async (m) => (calls.push(`start ${m.title}`), true),
    startTrack: async (m, nr) => (calls.push(`track ${m.title} #${nr}`), true),
    meta: async () => ({ currentPlayer: 'mplayer', playing }),
  }
  const library = {
    albums: async () => ALBUMS,
    namesOf: (a) => [a.title],
    tracksOf: async (album) => (TRACKS[album.title] ?? []).map((name, i) => ({ position: i + 1, name })),
    trackIndex: async () => ALBUMS.flatMap((album) => (TRACKS[album.title] ?? []).map((name, i) => ({ album, position: i + 1, name }))),
  }
  const runner = { start: () => undefined, stop: async () => undefined, kill: () => undefined, send: (o) => (sent.push(o), true), state: () => ({}) }
  const routes = {}
  const host = {
    log: { info: () => undefined, warn: () => undefined },
    dataDir: '/x',
    playerUrl: 'http://p',
    apiUrl: 'http://a',
    config: () => ({ mupibox: { ttsLanguage: boxLanguage } }),
    settings: async () => settings,
    onSettings: () => undefined,
    route: (method, sub, handler) => (routes[`${method} ${sub}`] = handler),
    say: voice ? async (t) => (said.push(t), true) : async () => false,
  }
  const api = activate(host, { player, library, fetchFn, createRunner: () => runner, exists: () => true, sleep: async () => undefined })
  return { api, calls, said, sent, routes }
}
const simulate = async (b, text, answers = []) => {
  let out
  await b.routes['post /simulate']({ body: { text, answers } }, { status: () => ({ json: () => undefined }), json: (o) => (out = o) })
  return out
}
const ready = async (b, settings = {}) => {
  await b.api.apply(settings)
  b.api._state.phase = 'ready'
}

test('a round: pause, next, previous, stop, resume', async () => {
  const b = box()
  await ready(b)
  for (const [text, call] of [['pause', 'pause'], ['nächster Titel', 'next'], ['vorheriger Titel', 'previous'], ['stopp', 'stop'], ['weiter', 'play']]) {
    b.calls.length = 0
    await simulate(b, text)
    assert.ok(b.calls.includes(call), `${text}: ${b.calls}`)
  }
})

test('a round: an album that is understood well is played without asking', async () => {
  const b = box()
  await ready(b)
  const out = await simulate(b, 'spiel Pumuckl')
  assert.deepEqual(b.calls, ['start Pumuckl'])
  assert.deepEqual(b.said, [])
  assert.equal(out.did, 'Album abspielen · Pumuckl')
})

test('a round: an album that is not sure is asked about, a yes plays it', async () => {
  const b = box()
  await ready(b)
  await simulate(b, 'spiel pump mockel', ['ja'])
  assert.deepEqual(b.said, ['Meinst du Pumuckl?'])
  assert.deepEqual(b.calls, ['start Pumuckl'])
})

test('a round: a no goes on to the next album that fits, silence stops', async () => {
  const b = box()
  await ready(b)
  await simulate(b, 'spiel bibi', ['nein', 'ja'])
  assert.equal(b.said.length, 2)
  assert.equal(b.calls.length, 1)
  assert.ok(/^start Bibi/.test(b.calls[0]))
  const c = box()
  await ready(c)
  const out = await simulate(c, 'spiel bibi', ['hm'])
  assert.deepEqual(c.calls, [])
  assert.equal(out.did, 'Abgebrochen')
})

test('a round: nothing that fits says so and plays nothing', async () => {
  const b = box()
  await ready(b)
  const out = await simulate(b, 'spiel Meine Lieblingsoper')
  assert.deepEqual(b.calls, [])
  assert.deepEqual(b.said, ['Das habe ich nicht gefunden.'])
  assert.equal(out.did, 'Nicht gefunden')
})

test('a round: a title is always asked about, and it is played at its place in the album', async () => {
  const b = box()
  await ready(b)
  await simulate(b, 'spiel den Titel Hexenhaus', ['ja'])
  assert.deepEqual(b.said, ['Meinst du Das Hexenhaus aus Bibi Blocksberg?'])
  assert.deepEqual(b.calls, ['track Bibi Blocksberg #1'])
  const c = box()
  await ready(c)
  await simulate(c, 'spiel den Titel Ausflug im Album Bibi und Tina', ['ja'])
  assert.deepEqual(c.calls, ['track Bibi und Tina #2'])
  const d = box()
  await ready(d)
  await simulate(d, 'spiel den Titel Hexenhaus', ['nein'])
  assert.deepEqual(d.calls, [])
})

test('a round: with "never ask" a title is played at once', async () => {
  const b = box({ settings: { confirm: 'never' } })
  await ready(b)
  await simulate(b, 'spiel den Titel Schlossgespenst')
  assert.deepEqual(b.calls, ['track Pumuckl #1'])
  assert.deepEqual(b.said, [])
})

test('a round: a box without a voice asks nothing and plays only what fits clearly', async () => {
  const b = box({ voice: false })
  await ready(b)
  // (two titles that fit the same: it would have to ask)
  await simulate(b, 'spiel den Titel Ausflug', ['ja'])
  assert.deepEqual(b.calls, [])
  // (one that fits clearly)
  await simulate(b, 'spiel den Titel Hexenhaus', ['ja'])
  assert.deepEqual(b.calls, ['track Bibi Blocksberg #1'])
  const c = box({ voice: false })
  await ready(c)
  await simulate(c, 'spiel Pumuckl')
  assert.deepEqual(c.calls, ['start Pumuckl'])
})

test('a round: what played is paused while listening and goes on when nothing was asked of it', async () => {
  const b = box({ playing: true })
  await ready(b)
  // (a typed text has no listening: nothing is paused for it)
  await simulate(b, 'hmm')
  assert.deepEqual(b.calls, [])
  // the microphone: the wake word, then something that is no command: the music goes on
  const c = box({ playing: true })
  await ready(c)
  c.api._event({ event: 'wake' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(c.sent.filter((s) => s.cmd === 'listen').length, 1)
  c.api._event({ event: 'text', text: 'ähm' })
  // (a scrap of one or two words may be the garbled wake word: the box listens once more)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(c.sent.filter((s) => s.cmd === 'listen').length, 2)
  assert.deepEqual(c.calls, ['pause'])
  c.api._event({ event: 'text', text: 'ähm' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(c.calls, ['pause', 'play'])
  // ... and a command that asks for the music to stay paused: it stays
  const d = box({ playing: true })
  await ready(d)
  d.api._event({ event: 'wake' })
  await new Promise((resolve) => setImmediate(resolve))
  d.api._event({ event: 'text', text: 'pause' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(d.calls, ['pause', 'pause'])
  // ... a wake word while it is busy is ignored
  const e = box({ playing: false })
  await ready(e)
  e.api._event({ event: 'wake' })
  e.api._event({ event: 'wake' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(e.sent.filter((s) => s.cmd === 'listen').length, 1)
  e.api._event({ event: 'text', text: 'stopp' })
  await new Promise((resolve) => setTimeout(resolve, 20))
})

test('the wake word is answered first, the command is waited for afterwards', async () => {
  const b = box({ playing: true })
  await ready(b)
  b.api._event({ event: 'wake' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(b.said, ['Ich höre.'])
  const listens = b.sent.filter((s) => s.cmd === 'listen')
  assert.equal(listens.length, 1)
  assert.equal(listens[0].replay, false)
  b.api._event({ event: 'text', text: 'pause' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(b.calls, ['pause', 'pause'])
})

// ---- the speech server ----

const withAudio = (b, vosk = '') => {
  const file = path.join(require('node:os').tmpdir(), `voice-command-test-${process.pid}-${Math.random().toString(36).slice(2)}.wav`)
  fs.writeFileSync(file, 'RIFF')
  b.api._event({ event: 'text', text: vosk, audio: file })
  return file
}
const until = async (condition) => {
  for (let i = 0; i < 100 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
}
const wakeAndWait = async (b) => {
  b.api._event({ event: 'wake' })
  await new Promise((resolve) => setTimeout(resolve, 20))
}

test('the speech server: the recording is sent with the album names, its text is what is acted on', async () => {
  const requests = []
  const fetchFn = async (url, init) => {
    requests.push({ url, form: init.body })
    return { ok: true, json: async () => ({ text: 'Spiel Pumuckl.' }) }
  }
  const own = { server: 'http://nas:8123', serverModel: 'Systran/faster-whisper-tiny' }
  const b = box({ fetchFn, settings: own })
  await ready(b, own)
  await wakeAndWait(b)
  assert.equal(b.sent.filter((s) => s.cmd === 'listen')[0].capture, true)
  const file = withAudio(b, 'spiel pump mockel')
  await until(() => b.calls.length > 0)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'http://nas:8123/v1/audio/transcriptions')
  assert.equal(requests[0].form.get('model'), 'Systran/faster-whisper-tiny')
  assert.equal(requests[0].form.get('language'), 'de')
  assert.match(requests[0].form.get('prompt'), /Pumuckl/)
  assert.deepEqual(b.calls, ['start Pumuckl'])
  assert.equal(fs.existsSync(file), false, 'the recording is deleted')
})

test('the speech server: when it does not answer the box uses what it understood itself', async () => {
  const fetchFn = async () => {
    throw new Error('connect ECONNREFUSED')
  }
  const own = { server: 'http://nas:8123' }
  const b = box({ fetchFn, settings: own })
  await ready(b, own)
  await wakeAndWait(b)
  const file = withAudio(b, 'spiel pumuckl')
  await until(() => b.calls.length > 0)
  assert.deepEqual(b.calls, ['start Pumuckl'])
  assert.equal(fs.existsSync(file), false)
  assert.equal(b.api._state.server, 'down')
  b.api._state.phase = 'ready'
  assert.match(JSON.stringify(b.api._rows()), /antwortet nicht/)
})

test('the speech server: not asked without an address, and a file that is not the listener\'s is left alone', async () => {
  const fetchFn = async () => assert.fail('no server is set')
  const b = box({ fetchFn })
  await ready(b)
  await wakeAndWait(b)
  assert.equal(b.sent.filter((s) => s.cmd === 'listen')[0].capture, false)
  b.api._event({ event: 'text', text: 'pause' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(b.calls, ['pause'])

  const requests = []
  const own = { server: 'http://nas:8123' }
  const b2 = box({ settings: own, fetchFn: async (...a) => (requests.push(a), { ok: true, json: async () => ({ text: 'stopp' }) }) })
  await ready(b2, own)
  await wakeAndWait(b2)
  b2.api._event({ event: 'text', text: 'pause', audio: '/etc/passwd' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(requests.length, 0)
  assert.deepEqual(b2.calls, ['pause'])
})

test('a text typed in does not make the page say the microphone is ready', async () => {
  const b = box()
  await b.api.apply({})
  b.api._state.phase = 'starting'
  await simulate(b, 'pause')
  assert.equal(b.api._state.phase, 'starting')
})

test('the page: rows for the set-up, an error, the signal and what was done', async () => {
  const b = box()
  await ready(b)
  const rows = b.api._rows()
  assert.equal(rows[0].value, 'Bereit · „hallo box“')
  b.api._state.level = 0
  assert.equal(b.api._rows().find((r) => r.label === 'Signal').tone, 'warn')
  b.api._state.phase = 'error'
  b.api._state.error = 'no microphone found'
  assert.equal(b.api._rows()[0].tone, 'error')
  assert.equal(b.api._rows()[0].button.post, '/api/ext/voice/retry')
  b.api._state.phase = 'setup'
  b.api._state.step = 'model'
  b.api._state.done = 50
  b.api._state.total = 200
  assert.equal(b.api._rows()[0].value, 'Wird eingerichtet · Sprachmodell wird geladen · 25 %')
})

test('the manifest and the package: the files it names are there, the settings fit the code', () => {
  const dir = path.join(__dirname, '..')
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.id, 'voice')
  assert.ok(fs.existsSync(path.join(dir, manifest.api)) && fs.existsSync(path.join(dir, manifest.icon)))
  for (const file of ['listen.py', 'setup.py']) assert.ok(fs.existsSync(path.join(dir, file)))
  // (every default of the manifest is what readSettings gives for it)
  const defaults = Object.fromEntries(Object.entries(manifest.settings).map(([k, v]) => [k, v.default]))
  const read = logic.readSettings(defaults)
  assert.equal(read.language, defaults.language)
  assert.equal(read.gain, defaults.gain)
  assert.equal(read.confirm, defaults.confirm)
  assert.equal(read.seconds, defaults.seconds)
  assert.equal(read.pause, defaults.pauseWhileListening)
  assert.equal(read.speak, defaults.speak)
  assert.deepEqual(manifest.settings.language.options, ['auto', ...logic.LANGS])
  // (the models: a size and an MD5 for each language, an address of the Vosk site)
  for (const lang of logic.LANGS) {
    const model = logic.modelOf(lang)
    assert.match(model.md5, /^[0-9a-f]{32}$/)
    assert.ok(model.size > 1e6 && model.url.startsWith('https://alphacephei.com/vosk/models/'))
  }
})
