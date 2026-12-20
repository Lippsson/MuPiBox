// Voice control: what was said and what it means. Plain functions, no files, no timers: the API part (api.js) does the listening and the playing.
//
//   what was said (a text from the recogniser)  ->  an intent: pause, resume, next, prev, stop, album, track
//   which album / title was meant                ->  a score for each candidate (spelling-proof: a recogniser writes a name it does not know
//                                                    as other words, so the score compares sounds - Kölner Phonetik - as well as letters)
//   a yes or a no
//   what the box says back (per language)
'use strict'

const LANGS = ['de', 'en', 'sv']

// The recogniser (Vosk) models: small ones, they run on a Pi 4 and a Pi 5. Size and MD5 are those of the model list of alphacephei.com.
const BASE_URL = 'https://alphacephei.com/vosk/models/'
const MODELS = {
  de: { name: 'vosk-model-small-de-0.15', size: 46499967, md5: '4f21f92c0897b48287ef8839420608eb' },
  en: { name: 'vosk-model-small-en-us-0.15', size: 41205931, md5: '09ab50ccd62b674cbaa231b825f9c1cb' },
  sv: { name: 'vosk-model-small-sv-rhasspy-0.15', size: 303504931, md5: '5ae431c65fe8636692118792daa22ecc' },
}
const modelOf = (lang) => ({ ...MODELS[lang], url: `${BASE_URL}${MODELS[lang].name}.zip` })

// the word that wakes the box, when the user did not choose one (words every model knows)
const WAKE_DEFAULT = { de: 'hallo box', en: 'hey box', sv: 'hej box' }

/** The language of the commands: the setting, or - on "auto" - the language the box speaks in; de when it is none of ours. */
function languageOf(setting, boxLanguage) {
  if (LANGS.includes(setting)) return setting
  const own = String(boxLanguage ?? '').toLowerCase().slice(0, 2)
  return LANGS.includes(own) ? own : 'de'
}

// ---------------------------------------------------------------- text

/** Lower case, no accents, ä -> ae and so on, only letters and digits, single blanks. */
function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/å/g, 'aa')
    .replace(/ø/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const NUMBERS = {
  de: ['null', 'eins', 'zwei', 'drei', 'vier', 'fuenf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwoelf', 'dreizehn', 'vierzehn', 'fuenfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn', 'zwanzig'],
  en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'],
  sv: ['noll', 'ett', 'tvaa', 'tre', 'fyra', 'fem', 'sex', 'sju', 'aatta', 'nio', 'tio', 'elva', 'tolv', 'tretton', 'fjorton', 'femton', 'sexton', 'sjutton', 'arton', 'nitton', 'tjugo'],
}
// (other spellings of a number that are heard: "ein", "eine", "en", "tva")
const NUMBER_ALIASES = { de: { ein: 1, eine: 1, einen: 1 }, en: {}, sv: { en: 1, tva: 2, atta: 8 } }

const STOPWORDS = {
  de: ['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'und', 'von', 'vom', 'mit', 'im', 'in', 'am', 'an', 'zu', 'zum', 'zur', 'auf', 'bitte', 'mal'],
  en: ['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'please'],
  sv: ['och', 'en', 'ett', 'den', 'det', 'av', 'i', 'paa', 'till', 'med'],
}

/** The words of a text for the comparison: normalised, without the small words, number words as digits. */
function tokensOf(text, lang = 'de') {
  const stop = new Set(STOPWORDS[lang] ?? [])
  const numbers = NUMBERS[lang] ?? []
  const aliases = NUMBER_ALIASES[lang] ?? {}
  const out = []
  for (const word of normalize(text).split(' ')) {
    if (!word || stop.has(word)) continue
    const at = numbers.indexOf(word)
    out.push(at >= 0 ? String(at) : aliases[word] !== undefined ? String(aliases[word]) : word)
  }
  return out
}

// ---------------------------------------------------------------- sound

/** Kölner Phonetik of one normalised word: words that sound alike get the same digits. Used for every language - good enough to compare. */
function phonetic(word) {
  const w = String(word ?? '').replace(/[^a-z]/g, '')
  if (!w) return ''
  const code = []
  for (let i = 0; i < w.length; i++) {
    const c = w[i]
    const prev = w[i - 1] ?? ''
    const next = w[i + 1] ?? ''
    let d
    if ('aeiouyj'.includes(c)) d = '0'
    else if (c === 'h') d = ''
    else if (c === 'b') d = '1'
    else if (c === 'p') d = next === 'h' ? '3' : '1'
    else if (c === 'd' || c === 't') d = 'csz'.includes(next) && next !== '' ? '8' : '2'
    else if ('fvw'.includes(c)) d = '3'
    else if (c === 'g' || c === 'k' || c === 'q') d = '4'
    else if (c === 'c') {
      if (i === 0) d = 'ahkloqrux'.includes(next) && next !== '' ? '4' : '8'
      else d = 'ahkoqux'.includes(next) && next !== '' && !'sz'.includes(prev) ? '4' : '8'
    } else if (c === 'x') d = 'ckq'.includes(prev) && prev !== '' ? '8' : '48'
    else if (c === 'l') d = '5'
    else if (c === 'm' || c === 'n') d = '6'
    else if (c === 'r') d = '7'
    else if (c === 's' || c === 'z') d = '8'
    else d = ''
    code.push(d)
  }
  // (twice the same digit in a row counts once; a 0 - a vowel - only counts at the start)
  let out = ''
  let last = ''
  for (const part of code.join('')) {
    if (part === last) continue
    last = part
    out += part
  }
  return out === '' ? '' : out[0] + out.slice(1).replace(/0/g, '')
}

function distance(a, b) {
  if (a === b) return 0
  if (!a) return b.length
  if (!b) return a.length
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** 1 for the same text, 0 for nothing in common. */
function similarity(a, b) {
  const longest = Math.max(a.length, b.length)
  return longest === 0 ? 1 : 1 - distance(a, b) / longest
}

// (a number must be the same number; a short word has too few sounds to compare)
function tokenSimilarity(a, b) {
  if (a === b) return 1
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return 0
  const letters = similarity(a, b)
  if (a.length < 3 || b.length < 3) return letters
  const pa = phonetic(a)
  const pb = phonetic(b)
  return Math.max(letters, pa && pb ? similarity(pa, pb) * 0.95 : 0)
}

const soundOf = (tokens) => tokens.map(phonetic).join('')

/**
 * How well a spoken text fits a name (an album, a title): 0 to 1. The words said against the words of the name (each said word with its
 * best partner), and the sound of everything said against the sound of every run of words of the name - so "Pump Mockel" finds
 * "Pumuckl", and "Bibi Blocksberg" finds "Bibi Blocksberg 12 – Das Hexenhaus". A longer name loses a little against a shorter one that fits
 * as well.
 */
function score(spoken, name, lang = 'de') {
  const q = tokensOf(spoken, lang)
  const t = tokensOf(name, lang)
  if (q.length === 0 || t.length === 0) return 0
  let sum = 0
  for (const word of q) sum += Math.max(...t.map((other) => tokenSimilarity(word, other)))
  const byWord = sum / q.length
  const sound = soundOf(q)
  let byRun = 0
  if (sound) {
    for (let size = Math.max(1, q.length - 1); size <= Math.min(t.length, q.length + 1); size++) {
      for (let at = 0; at + size <= t.length; at++) byRun = Math.max(byRun, similarity(sound, soundOf(t.slice(at, at + size))))
    }
  }
  const best = Math.max(byWord, byRun * 0.96)
  return Math.max(0, best - Math.min(0.08, 0.01 * Math.max(0, t.length - q.length)))
}

/**
 * The candidates ({ name, ...}) in the order of how well they fit, with their score: [{ item, score }], the best first. `names` gives the
 * texts of a candidate that are compared (the best one counts).
 */
function rank(spoken, items, names, lang = 'de', limit = 5) {
  const ranked = []
  for (const item of items) {
    let best = 0
    for (const name of names(item)) best = Math.max(best, score(spoken, name, lang))
    if (best > 0.3) ranked.push({ item, score: best })
  }
  ranked.sort((a, b) => b.score - a.score)
  return ranked.slice(0, limit)
}

// What to do with a ranking: play (sure), ask (unsure), none (nothing fits). `confirm`: unsure | always | never.
const SURE = 0.82
const MARGIN = 0.07
// (a title is the same in many albums: another that fits nearly as well makes it unsure)
const TRACK_MARGIN = 0.15
const UNSURE = 0.55

function decide(ranked, confirm = 'unsure', margin = MARGIN) {
  if (ranked.length === 0 || ranked[0].score < UNSURE) return { action: 'none' }
  const sure = ranked[0].score >= SURE && (ranked.length === 1 || ranked[0].score - ranked[1].score >= margin)
  const top = { pick: ranked[0].item, score: ranked[0].score }
  if (confirm === 'never') return { action: 'play', ...top }
  if (confirm === 'always' || !sure) return { action: 'ask', ...top, others: ranked.slice(1).filter((r) => r.score >= UNSURE).map((r) => r.item) }
  return { action: 'play', ...top }
}

// ---------------------------------------------------------------- commands

const RULES = {
  de: {
    fillers: ['bitte', 'mal', 'doch', 'jetzt', 'die', 'das', 'musik', 'wiedergabe', 'wieder', 'gerne'],
    pause: ['pause', 'pausiere', 'pausieren', 'pausiert', 'halt an', 'anhalten', 'moment', 'warte'],
    resume: ['weiter', 'weiterspielen', 'spiel weiter', 'spiele weiter', 'fortsetzen', 'setze fort', 'play', 'abspielen', 'weitermachen', 'mach weiter'],
    next: ['naechster titel', 'naechster', 'naechstes', 'naechstes lied', 'naechster song', 'naechstes kapitel', 'naechsten titel', 'naechstes stueck', 'ueberspringen', 'skip', 'spring weiter'],
    prev: ['vorheriger titel', 'vorheriger', 'voriger titel', 'vorheriges lied', 'voriges lied', 'vorherigen titel', 'vorheriges', 'zurueck', 'spring zurueck', 'letzter titel', 'vorheriges kapitel'],
    stop: ['stop', 'stopp', 'stoppe', 'stoppen', 'beenden', 'beende', 'schluss', 'aus', 'ausschalten', 'ende'],
    verbStems: ['spiel'],
    verbs: [['ich', 'moechte', 'gern'], ['ich', 'will', 'gern'], ['ich', 'moechte'], ['ich', 'will'], ['spiel', 'ab'], ['spiele', 'ab'], ['spiel'], ['spiele'], ['spielt'], ['starte'], ['starten'], ['oeffne'], ['oeffnen'], ['leg', 'auf'], ['lege', 'auf'], ['hoer'], ['hoere'], ['hoeren'], ['mach'], ['mache'], ['such'], ['suche'], ['finde'], ['find']],
    lead: ['mal', 'bitte', 'doch', 'gern', 'gerne', 'das', 'die', 'den', 'dem', 'der', 'ein', 'eine', 'einen', 'album', 'hoerspiel', 'hoerbuch', 'geschichte', 'cd', 'platte', 'musik', 'von', 'etwas'],
    trail: ['bitte', 'ab', 'abspielen', 'an', 'hoeren', 'anhoeren', 'mal', 'spielen', 'starten'],
    trackWords: ['titel', 'lied', 'song', 'track', 'stueck', 'kapitel', 'folge'],
    albumMarks: [['im', 'album'], ['aus', 'dem', 'album'], ['aus', 'album'], ['vom', 'album'], ['von', 'dem', 'album'], ['aus', 'dem'], ['aus', 'der'], ['im'], ['aus']],
    yes: ['ja', 'jawohl', 'genau', 'richtig', 'stimmt', 'okay', 'ok', 'gerne', 'klar', 'yes', 'jep', 'mach', 'bitte', 'gut', 'doch'],
    no: ['nein', 'nee', 'falsch', 'nicht', 'abbrechen', 'stopp', 'lieber', 'no'],
  },
  en: {
    fillers: ['please', 'now', 'the', 'music', 'playback', 'again'],
    pause: ['pause', 'pause it', 'hold on', 'wait'],
    resume: ['resume', 'continue', 'play', 'go on', 'keep playing', 'play on', 'unpause'],
    next: ['next', 'next track', 'next song', 'next title', 'next chapter', 'skip', 'skip track', 'skip song'],
    prev: ['previous', 'previous track', 'previous song', 'previous title', 'go back', 'back', 'last track', 'last song'],
    stop: ['stop', 'stop it', 'stop playing', 'end', 'quit', 'off', 'turn off'],
    verbStems: ['play'],
    verbs: [['i', 'would', 'like', 'to', 'listen', 'to'], ['i', 'would', 'like', 'to', 'hear'], ['i', 'want', 'to', 'listen', 'to'], ['i', 'want', 'to', 'hear'], ['i', 'want'], ['put', 'on'], ['play'], ['start'], ['open'], ['find'], ['search', 'for'], ['search']],
    lead: ['please', 'the', 'a', 'an', 'album', 'audiobook', 'story', 'cd', 'some', 'me', 'something'],
    trail: ['please', 'now', 'again'],
    trackWords: ['track', 'song', 'title', 'chapter', 'episode'],
    albumMarks: [['in', 'the', 'album'], ['from', 'the', 'album'], ['on', 'the', 'album'], ['from', 'the'], ['in', 'the'], ['in'], ['from']],
    yes: ['yes', 'yeah', 'yep', 'sure', 'right', 'correct', 'ok', 'okay', 'please', 'do', 'good'],
    no: ['no', 'nope', 'wrong', 'cancel', 'not', 'stop', 'nah'],
  },
  sv: {
    fillers: ['snaella', 'snaell', 'nu', 'musiken', 'musik', 'uppspelningen'],
    pause: ['paus', 'pausa', 'vaenta', 'ta paus'],
    resume: ['fortsaett', 'spela vidare', 'vidare', 'spela', 'spela igen', 'fortsaetta'],
    next: ['naesta', 'naesta spaar', 'naesta laat', 'naesta titel', 'naesta kapitel', 'hoppa oever', 'hoppa vidare'],
    prev: ['foeregaaende', 'foeregaaende spaar', 'foeregaaende laat', 'foerra', 'foerra spaaret', 'foerra laaten', 'tillbaka', 'gaa tillbaka', 'foerra kapitlet'],
    stop: ['stopp', 'stoppa', 'avsluta', 'sluta', 'sluta spela', 'slaa av', 'av'],
    verbStems: ['spel'],
    verbs: [['jag', 'skulle', 'vilja', 'hoera'], ['jag', 'skulle', 'vilja', 'lyssna', 'paa'], ['jag', 'vill', 'hoera'], ['jag', 'vill', 'lyssna', 'paa'], ['jag', 'vill'], ['spela', 'upp'], ['spela'], ['starta'], ['oeppna'], ['hitta'], ['soek', 'efter'], ['soek']],
    lead: ['snaella', 'snaell', 'en', 'ett', 'den', 'det', 'albumet', 'album', 'boken', 'sagan', 'cd', 'lite', 'naagot'],
    trail: ['tack', 'nu', 'igen'],
    trackWords: ['spaaret', 'spaar', 'laaten', 'laat', 'titeln', 'titel', 'kapitlet', 'kapitel', 'avsnittet'],
    albumMarks: [['i', 'albumet'], ['fraan', 'albumet'], ['paa', 'albumet'], ['fraan'], ['i']],
    yes: ['ja', 'japp', 'jo', 'precis', 'raett', 'ok', 'okej', 'gaerna', 'visst', 'bra'],
    no: ['nej', 'nae', 'naa', 'fel', 'avbryt', 'inte', 'stopp'],
  },
}

const sameWords = (words, list) => words.length === list.length && words.every((w, i) => w === list[i])
const startsWith = (words, prefix) => prefix.length <= words.length && prefix.every((w, i) => words[i] === w)

/** Takes the wake word (and a "hey" in front of it) off the start of a text. */
function stripWake(text, wake) {
  const words = normalize(text).split(' ').filter(Boolean)
  const w = normalize(wake).split(' ').filter(Boolean)
  return startsWith(words, w) ? words.slice(w.length).join(' ') : words.join(' ')
}

/**
 * What a text means: { type: 'pause' | 'resume' | 'next' | 'prev' | 'stop' } or { type: 'album', query } or
 * { type: 'track', query, album } (`album`: the album the user named, or '') or { type: 'unknown' }.
 */
function parseCommand(text, lang = 'de') {
  const rules = RULES[lang] ?? RULES.de
  const words = normalize(text).split(' ').filter(Boolean)
  if (words.length === 0) return { type: 'unknown' }
  // a short command, whatever else stands around it ("bitte", "die Musik")
  const bare = words.filter((w) => !rules.fillers.includes(w))
  const phrase = bare.join(' ')
  for (const type of ['stop', 'pause', 'next', 'prev', 'resume']) if (rules[type].includes(phrase)) return { type }
  // a command with a verb: play X, play the track X in the album Y
  let verb = [...rules.verbs].sort((a, b) => b.length - a.length).find((v) => startsWith(words, v))
  // (the recogniser lets the end of the verb run into the next word: "spielerei stadion frankfurt" is "spiele Waldstadion Frankfurt")
  if (!verb && words.length > 1 && (rules.verbStems ?? []).some((stem) => words[0].startsWith(stem) && words[0].length <= stem.length + 5)) verb = [words[0]]
  if (!verb) return { type: 'unknown' }
  let rest = words.slice(verb.length)
  const dropLead = () => {
    while (rest.length > 0 && rules.lead.includes(rest[0])) rest = rest.slice(1)
  }
  const dropTrail = () => {
    while (rest.length > 0 && rules.trail.includes(rest[rest.length - 1])) rest = rest.slice(0, -1)
  }
  dropLead()
  dropTrail()
  // ("spiel weiter", "spiel ab", "play" without a name are no album)
  if (rest.length === 0) return rules.resume.includes(words.join(' ')) ? { type: 'resume' } : { type: 'unknown' }
  if (rules.trackWords.includes(rest[0]) && rest.length > 1) {
    rest = rest.slice(1)
    dropLead()
    let album = ''
    // (the album named after the title: "... im Album ...")
    for (let at = 1; at < rest.length; at++) {
      const mark = [...rules.albumMarks].sort((a, b) => b.length - a.length).find((m) => startsWith(rest.slice(at), m))
      if (mark) {
        album = rest.slice(at + mark.length).filter((w, i, all) => !(i === 0 && rules.lead.includes(w) && all.length > 1)).join(' ')
        rest = rest.slice(0, at)
        break
      }
    }
    return rest.length > 0 ? { type: 'track', query: rest.join(' '), album } : { type: 'unknown' }
  }
  return { type: 'album', query: rest.join(' ') }
}

/** 'yes', 'no' or null for a text said as the answer to a question. A no wins ("nein, nicht"). */
function parseYesNo(text, lang = 'de') {
  const rules = RULES[lang] ?? RULES.de
  const words = normalize(text).split(' ').filter(Boolean)
  if (words.some((w) => rules.no.includes(w))) return 'no'
  return words.some((w) => rules.yes.includes(w)) ? 'yes' : null
}

// ---------------------------------------------------------------- what the box says

const SAY = {
  de: {
    askAlbum: (title) => `Meinst du ${title}?`,
    askTrack: (track, album) => `Meinst du ${track} aus ${album}?`,
    notFound: 'Das habe ich nicht gefunden.',
    notUnderstood: 'Das habe ich nicht verstanden.',
    noAnswer: 'Gut, dann lasse ich es.',
    ready: 'Ich höre.',
  },
  en: {
    askAlbum: (title) => `Do you mean ${title}?`,
    askTrack: (track, album) => `Do you mean ${track} from ${album}?`,
    notFound: "I couldn't find that.",
    notUnderstood: "I didn't understand that.",
    noAnswer: 'Okay, I leave it.',
    ready: 'I am listening.',
  },
  sv: {
    askAlbum: (title) => `Menar du ${title}?`,
    askTrack: (track, album) => `Menar du ${track} från ${album}?`,
    notFound: 'Det hittade jag inte.',
    notUnderstood: 'Det förstod jag inte.',
    noAnswer: 'Okej, då låter jag bli.',
    ready: 'Jag lyssnar.',
  },
}
const sayOf = (lang) => SAY[lang] ?? SAY.de

/** The words the recogniser is held to when it listens for the answer to a question (a yes or a no). */
function yesNoWords(lang = 'de') {
  const rules = RULES[lang] ?? RULES.de
  return [...new Set([...rules.yes, ...rules.no])]
}

// ---------------------------------------------------------------- settings

/** Like parseCommand, but a garbled start is let go: the recogniser hears "hallo box" as "du vox" and the command follows it. */
function parseLoose(text, lang = 'de') {
  const words = String(text ?? '').split(/\s+/).filter(Boolean)
  for (let skip = 0; skip <= Math.min(3, words.length - 1); skip++) {
    const found = parseCommand(words.slice(skip).join(' '), lang)
    if (found.type !== 'unknown') return found
  }
  return { type: 'unknown' }
}

const ONE_OF = (value, list, fallback) => (list.includes(value) ? value : fallback)

/** A text that is only a scrap and no command: one or two words that are no command (the garbled wake word, "ja"). */
function isScrap(text, lang = 'de') {
  const words = String(text ?? '').split(/\s+/).filter(Boolean)
  return words.length <= 2 && parseLoose(text, lang).type === 'unknown'
}

/** The settings of the extension as the program uses them (anything odd is replaced by the default). */
// ---- the speech server (a Whisper server on the home network, OpenAI-compatible): it hears what the small model on the box cannot ----
const SERVER_MODEL = 'Systran/faster-whisper-base'
// (Whisper takes a text as a hint of what it will hear: the words of the commands and the names of the albums, so it spells them right)
const PROMPT_HEAD = {
  de: 'Befehle: Spiel, Spiel den Titel, Pause, Weiter, Nächster Titel, Vorheriger Titel, Stopp. Alben: ',
  en: 'Commands: play, play the track, pause, resume, next track, previous track, stop. Albums: ',
  sv: 'Kommandon: spela, spela låten, paus, fortsätt, nästa låt, föregående låt, stopp. Album: ',
}
const PROMPT_MAX = 480 // (Whisper reads about 220 tokens of it)

/** The hint for the speech server: the commands and as many album names as fit. */
function serverPrompt(names, lang) {
  let out = PROMPT_HEAD[lang] ?? PROMPT_HEAD.de
  const seen = new Set()
  for (const raw of names) {
    const name = String(raw ?? '').replace(/\s+/g, ' ').trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    if (out.length + name.length + 2 > PROMPT_MAX) break
    out += `${seen.size > 1 ? ', ' : ''}${name}`
  }
  return out
}

function readSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const text = (value, pattern, max) => (typeof value === 'string' && pattern.test(value.trim()) ? value.trim().slice(0, max) : '')
  const gain = Number(s.gain)
  const seconds = Number(s.seconds)
  return {
    language: ONE_OF(s.language, ['auto', ...LANGS], 'auto'),
    wakeWord: text(s.wakeWord, /^[\p{L} ]{0,40}$/u, 40),
    device: text(s.device, /^[A-Za-z0-9:,._=-]{0,60}$/, 60),
    gain: [1, 2, 4, 8, 16].includes(gain) ? gain : 4,
    pause: s.pauseWhileListening !== false,
    confirm: ONE_OF(s.confirm, ['unsure', 'always', 'never'], 'unsure'),
    speak: s.speak !== false,
    seconds: [6, 8, 12].includes(seconds) ? seconds : 8,
    server: text(s.server, /^(https?:\/\/[A-Za-z0-9._-]+(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?)?$/, 120).replace(/\/+$/, ''),
    serverModel: text(s.serverModel, /^[A-Za-z0-9._/-]{0,80}$/, 80) || SERVER_MODEL,
  }
}

module.exports = { SERVER_MODEL, serverPrompt, parseLoose, isScrap, yesNoWords, readSettings, LANGS, MODELS, modelOf, WAKE_DEFAULT, languageOf, normalize, tokensOf, phonetic, similarity, score, rank, decide, parseCommand, parseYesNo, stripWake, sayOf, SURE, MARGIN, TRACK_MARGIN, UNSURE }
