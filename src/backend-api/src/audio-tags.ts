/**
 * The text tags of an audio file, read from its head without the audio: ID3v2 (MP3, versions 2.2 to 2.4), FLAC and Ogg
 * (Opus, Vorbis) comments, MP4 / M4A (ilst), WMA (ASF), WAV (RIFF INFO, or an ID3 chunk).
 * `read(start, end)` gives the bytes of a range (a file, or an HTTP range request to the NAS). The keys of the result
 * are upper case and the same for every format: TITLE, ARTIST, ALBUMARTIST, ALBUM, GENRE, YEAR, LANGUAGE, COMPOSER,
 * COMMENT, and any field of its own (ID3 TXXX, Vorbis comment, MP4 free form atom) under its own name, e.g. AGE.
 */

export type AudioTags = Record<string, string[]>
type Reader = (start: number, end: number) => Promise<Buffer>

const CHUNK = 64 * 1024
const MAX_FRAME_BYTES = 16 * 1024
const MAX_VALUES = 8
const MAX_VALUE_LENGTH = 200
const MAX_KEYS = 60
const MAX_MOOV_BYTES = 8 * 1024 * 1024
const MAX_COMMENT_BYTES = 2 * 1024 * 1024

const ID3_FRAMES: Record<string, string> = {
  TIT2: 'TITLE',
  TPE1: 'ARTIST',
  TPE2: 'ALBUMARTIST',
  TALB: 'ALBUM',
  TCON: 'GENRE',
  TYER: 'YEAR',
  TDRC: 'YEAR',
  TLAN: 'LANGUAGE',
  TCOM: 'COMPOSER',
  TPUB: 'LABEL',
  TRCK: 'TRACK',
  // (ID3v2.2 names)
  TT2: 'TITLE',
  TP1: 'ARTIST',
  TP2: 'ALBUMARTIST',
  TAL: 'ALBUM',
  TCO: 'GENRE',
  TYE: 'YEAR',
  TLA: 'LANGUAGE',
  TCM: 'COMPOSER',
}

const VORBIS_KEYS: Record<string, string> = { DATE: 'YEAR', ORIGINALDATE: 'YEAR', TRACKNUMBER: 'TRACK', ORGANIZATION: 'LABEL', PERFORMER: 'ARTIST' }

const MP4_ATOMS: Record<string, string> = {
  '\u00a9nam': 'TITLE',
  '\u00a9ART': 'ARTIST',
  aART: 'ALBUMARTIST',
  '\u00a9alb': 'ALBUM',
  '\u00a9gen': 'GENRE',
  '\u00a9day': 'YEAR',
  '\u00a9wrt': 'COMPOSER',
  '\u00a9cmt': 'COMMENT',
}

// the keys as they are compared: upper case, no surrounding blanks
export const tagKey = (name: string): string => name.normalize('NFC').trim().toUpperCase()

function add(tags: AudioTags, key: string, value: string): void {
  const text = value.replace(/\0+$/g, '').trim()
  if (!text) return
  const k = tagKey(key)
  if (!k || k.length > 60) return
  if (!(k in tags) && Object.keys(tags).length >= MAX_KEYS) return
  const list = (tags[k] ??= [])
  if (list.length < MAX_VALUES && !list.includes(text.slice(0, MAX_VALUE_LENGTH))) list.push(text.slice(0, MAX_VALUE_LENGTH))
}

function syncsafe(b: Buffer, offset: number): number {
  return ((b[offset] & 0x7f) << 21) | ((b[offset + 1] & 0x7f) << 14) | ((b[offset + 2] & 0x7f) << 7) | (b[offset + 3] & 0x7f)
}

// ID3 "unsynchronisation": every 0xFF 0x00 stands for 0xFF.
function resync(b: Buffer): Buffer {
  const out = Buffer.alloc(b.length)
  let n = 0
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i]
    if (b[i] === 0xff && b[i + 1] === 0x00) i++
  }
  return out.subarray(0, n)
}

function decode(b: Buffer, encoding: number): string {
  if (encoding === 1) {
    // UTF-16 with a byte order mark (none: little endian, as Windows tools write it)
    if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2)).swap16().toString('utf16le')
    return b.toString('utf16le', b[0] === 0xff && b[1] === 0xfe ? 2 : 0)
  }
  if (encoding === 2) return Buffer.from(b).swap16().toString('utf16le')
  if (encoding === 3) return b.toString('utf8')
  return b.toString('latin1')
}

// The text of a text frame: its values (a zero or, in ID3v2.4, several strings), without the encoding byte.
function frameStrings(body: Buffer, encoding: number): string[] {
  const wide = encoding === 1 || encoding === 2
  const parts: Buffer[] = []
  let start = 0
  for (let i = 0; i < body.length; i += wide ? 2 : 1) {
    if (wide ? body[i] === 0 && body[i + 1] === 0 : body[i] === 0) {
      parts.push(body.subarray(start, i))
      start = i + (wide ? 2 : 1)
    }
  }
  if (start < body.length) parts.push(body.subarray(start))
  return parts.map((p) => decode(p, encoding)).filter((s) => s.length > 0)
}

// A chunked view of the file: a range is asked for once and the following bytes come with it.
function chunked(read: Reader) {
  let base = -1
  let buffer: Buffer = Buffer.alloc(0)
  return async (start: number, length: number): Promise<Buffer> => {
    if (base >= 0 && start >= base && start + length <= base + buffer.length) return buffer.subarray(start - base, start - base + length)
    const size = Math.max(length, CHUNK)
    const got = await read(start, start + size - 1)
    base = start
    buffer = got
    return got.subarray(0, length)
  }
}

function genreName(text: string): string {
  // "(17)Rock" / "(17)" of the older versions: the number is no name, keep what follows it
  const m = /^\((\d{1,3})\)(.*)$/.exec(text)
  return m ? m[2] || '' : /^\d{1,3}$/.test(text) ? '' : text
}

async function readId3(get: (start: number, length: number) => Promise<Buffer>): Promise<{ tags: AudioTags; end: number } | undefined> {
  const head = await get(0, 10)
  if (head.length < 10 || head.toString('latin1', 0, 3) !== 'ID3') return undefined
  const version = head[3]
  if (version < 2 || version > 4) return undefined
  const flags = head[5]
  const size = syncsafe(head, 6)
  const tags: AudioTags = {}
  const end = 10 + size
  let offset = 10
  // (an extended header in ID3v2.3 / 2.4 comes first)
  if (flags & 0x40 && version >= 3) {
    const ext = await get(offset, 6)
    offset += version === 4 ? syncsafe(ext, 0) : ext.readUInt32BE(0) + 4
  }
  const tagUnsync = (flags & 0x80) !== 0 && version < 4
  const headerSize = version === 2 ? 6 : 10
  while (offset + headerSize <= end) {
    const header = await get(offset, headerSize)
    if (header.length < headerSize) break
    const id = header.toString('latin1', 0, version === 2 ? 3 : 4)
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break // padding
    let frameSize: number
    let frameFlags = 0
    if (version === 2) frameSize = (header[3] << 16) | (header[4] << 8) | header[5]
    else if (version === 4) frameSize = syncsafe(header, 4)
    else frameSize = header.readUInt32BE(4)
    if (version !== 2) frameFlags = header.readUInt16BE(8)
    const start = offset + headerSize
    offset = start + frameSize
    if (frameSize <= 0 || offset > end + 1) break
    const wanted = id in ID3_FRAMES || id === 'TXXX' || id === 'TXX' || id === 'COMM' || id === 'COM'
    if (!wanted || frameSize > MAX_FRAME_BYTES) continue
    let body = await get(start, frameSize)
    if (body.length < frameSize) break
    if (tagUnsync || (version === 4 && frameFlags & 0x0002)) body = resync(body)
    if (version === 4 && frameFlags & 0x0001) body = body.subarray(4) // data length indicator
    if (body.length < 2) continue
    const encoding = body[0]
    if (id === 'TXXX' || id === 'TXX') {
      // a description and a value, each ended by a zero (an empty value: nothing to add)
      const wide = encoding === 1 || encoding === 2
      let split = -1
      for (let i = 1; i < body.length; i += wide ? 2 : 1) {
        if (wide ? body[i] === 0 && body[i + 1] === 0 : body[i] === 0) {
          split = i
          break
        }
      }
      if (split > 0) {
        const description = decode(body.subarray(1, split), encoding)
        for (const value of frameStrings(body.subarray(split + (wide ? 2 : 1)), encoding)) add(tags, VORBIS_KEYS[tagKey(description)] ?? description, value)
      }
    } else if (id === 'COMM' || id === 'COM') {
      // encoding, language (3), a short description, the text
      const rest = body.subarray(4)
      const wide = encoding === 1 || encoding === 2
      let split = -1
      for (let i = 0; i < rest.length; i += wide ? 2 : 1) {
        if (wide ? rest[i] === 0 && rest[i + 1] === 0 : rest[i] === 0) {
          split = i
          break
        }
      }
      if (split >= 0) add(tags, 'COMMENT', decode(rest.subarray(split + (wide ? 2 : 1)), encoding))
    } else {
      const key = ID3_FRAMES[id]
      for (const value of frameStrings(body.subarray(1), encoding)) {
        if (key === 'GENRE') {
          const g = genreName(value)
          if (g) add(tags, key, g)
        } else if (key === 'YEAR') {
          // (a date 2011-12-21 in TDRC: the year is the first four digits)
          add(tags, key, /^\d{4}/.test(value) ? value.slice(0, 4) : value)
        } else {
          add(tags, key ?? id, value)
        }
      }
    }
  }
  return { tags, end }
}

function parseVorbisComments(block: Buffer, tags: AudioTags, at: number): void {
  try {
    let p = at
    p += 4 + block.readUInt32LE(p) // vendor
    const count = block.readUInt32LE(p)
    p += 4
    for (let i = 0; i < count && p + 4 <= block.length; i++) {
      const length = block.readUInt32LE(p)
      p += 4
      if (p + length > block.length) break
      const comment = block.toString('utf8', p, p + length)
      p += length
      const eq = comment.indexOf('=')
      if (eq <= 0) continue
      const key = tagKey(comment.slice(0, eq))
      if (key === 'METADATA_BLOCK_PICTURE' || key === 'COVERART') continue
      add(tags, VORBIS_KEYS[key] ?? key, comment.slice(eq + 1))
    }
  } catch {
    // a broken comment block: what was read stays
  }
}

async function readFlac(get: (start: number, length: number) => Promise<Buffer>, from: number): Promise<AudioTags | undefined> {
  const magic = await get(from, 4)
  if (magic.toString('latin1', 0, 4) !== 'fLaC') return undefined
  const tags: AudioTags = {}
  let offset = from + 4
  for (let blocks = 0; blocks < 64; blocks++) {
    const header = await get(offset, 4)
    if (header.length < 4) break
    const last = (header[0] & 0x80) !== 0
    const type = header[0] & 0x7f
    const size = (header[1] << 16) | (header[2] << 8) | header[3]
    if (type === 4) {
      if (size > MAX_COMMENT_BYTES) break
      const block = await get(offset + 4, size)
      parseVorbisComments(block, tags, 0)
      break
    }
    offset += 4 + size
    if (last) break
  }
  return tags
}

async function readOgg(read: Reader): Promise<AudioTags | undefined> {
  const first = await read(0, 4)
  if (first.toString('latin1', 0, 4) !== 'OggS') return undefined
  let offset = 0
  let packetNumber = 0
  let packet: Buffer[] = []
  let size = 0
  let comments: Buffer | undefined
  for (let pages = 0; pages < 200 && !comments; pages++) {
    const head = await read(offset, offset + 27 + 255 - 1)
    if (head.length < 27 || head.toString('latin1', 0, 4) !== 'OggS') return undefined
    const segments = head[26]
    const table = head.subarray(27, 27 + segments)
    if (table.length < segments) return undefined
    const bodyLength = table.reduce((sum, n) => sum + n, 0)
    const body = bodyLength > 0 ? await read(offset + 27 + segments, offset + 27 + segments + bodyLength - 1) : Buffer.alloc(0)
    if (body.length < bodyLength) return undefined
    let at = 0
    for (let i = 0; i < segments; i++) {
      const length = table[i]
      packet.push(body.subarray(at, at + length))
      size += length
      at += length
      if (size > MAX_COMMENT_BYTES) return undefined
      if (length < 255) {
        if (packetNumber === 1) comments = Buffer.concat(packet)
        packetNumber++
        packet = []
        size = 0
        if (comments) break
      }
    }
    offset += 27 + segments + bodyLength
  }
  if (!comments) return undefined
  const tags: AudioTags = {}
  if (comments.toString('latin1', 0, 8) === 'OpusTags') parseVorbisComments(comments, tags, 8)
  else if (comments[0] === 3 && comments.toString('latin1', 1, 7) === 'vorbis') parseVorbisComments(comments, tags, 7)
  else return undefined
  return tags
}

// The atoms inside `buffer` from `start` to `end`: [type, body start, body end]
function atoms(buffer: Buffer, start: number, end: number): [string, number, number][] {
  const out: [string, number, number][] = []
  let p = start
  while (p + 8 <= end) {
    let size = buffer.readUInt32BE(p)
    const type = buffer.toString('latin1', p + 4, p + 8)
    let header = 8
    if (size === 1 && p + 16 <= end) {
      size = Number(buffer.readBigUInt64BE(p + 8))
      header = 16
    } else if (size === 0) {
      size = end - p
    }
    if (size < header || p + size > end) break
    out.push([type, p + header, p + size])
    p += size
  }
  return out
}

function parseMp4(moov: Buffer): AudioTags {
  const tags: AudioTags = {}
  const find = (type: string, start: number, end: number) => atoms(moov, start, end).find((a) => a[0] === type)
  const udta = find('udta', 8, moov.length)
  const meta = udta && find('meta', udta[1], udta[2])
  // (the meta atom has a version and flags, 4 bytes, before its children)
  const ilst = meta && find('ilst', meta[1] + 4, meta[2])
  if (!ilst) return tags
  for (const [type, start, end] of atoms(moov, ilst[1], ilst[2])) {
    const children = atoms(moov, start, end)
    const dataText = (from: [string, number, number] | undefined) => (from ? moov.toString('utf8', from[1] + 8, from[2]) : '')
    if (type === '----') {
      const name = children.find((c) => c[0] === 'name')
      const data = children.find((c) => c[0] === 'data')
      if (name && data) add(tags, moov.toString('utf8', name[1] + 4, name[2]), dataText(data))
      continue
    }
    const data = children.find((c) => c[0] === 'data')
    if (!data) continue
    const key = MP4_ATOMS[type]
    if (!key) continue
    const value = dataText(data)
    add(tags, key, key === 'YEAR' ? value.slice(0, 4) : value)
  }
  return tags
}

async function readMp4(read: Reader): Promise<AudioTags | undefined> {
  const head = await read(0, 15)
  if (head.length < 12 || head.toString('latin1', 4, 8) !== 'ftyp') return undefined
  let offset = 0
  for (let n = 0; n < 40; n++) {
    const header = await read(offset, offset + 15)
    if (header.length < 8) return undefined
    let size = header.readUInt32BE(0)
    const type = header.toString('latin1', 4, 8)
    let headerSize = 8
    if (size === 1 && header.length >= 16) {
      size = Number(header.readBigUInt64BE(8))
      headerSize = 16
    }
    if (type === 'moov') {
      if (size > MAX_MOOV_BYTES || size < headerSize) return undefined
      const moov = await read(offset + headerSize, offset + size - 1)
      // (parseMp4 reads from the body: the atoms inside start at 0 of the buffer)
      return parseMp4(Buffer.concat([Buffer.alloc(8), moov]))
    }
    if (size < 8) return undefined
    offset += size
  }
  return undefined
}

// --- WMA (ASF): objects of the header, each a GUID (first three fields little endian) and a 64 bit size ---
const ASF_HEADER = Buffer.from('3026b2758e66cf11a6d900aa0062ce6c', 'hex')
const ASF_CONTENT = Buffer.from('3326b2758e66cf11a6d900aa0062ce6c', 'hex') // title, author, copyright, description, rating
const ASF_EXTENDED = Buffer.from('40a4d0d207e3d21197f000a0c95ea850', 'hex') // name/value pairs (WM/Language, own fields …)
const ASF_METADATA = Buffer.from('eacbf8c5af5b77488467aa8c44fa4cca', 'hex')
const ASF_METADATA_LIBRARY = Buffer.from('941c23449894d149a1411d134e457054', 'hex')
const MAX_ASF_OBJECT = 512 * 1024

const ASF_KEYS: Record<string, string> = {
  'WM/ALBUMTITLE': 'ALBUM',
  'WM/ALBUMARTIST': 'ALBUMARTIST',
  'WM/GENRE': 'GENRE',
  'WM/YEAR': 'YEAR',
  'WM/LANGUAGE': 'LANGUAGE',
  'WM/COMPOSER': 'COMPOSER',
  'WM/PUBLISHER': 'LABEL',
  'WM/TRACKNUMBER': 'TRACK',
  'WM/TEXT': 'COMMENT',
  'WM/ORIGINALRELEASEYEAR': 'YEAR',
}

const asfString = (b: Buffer): string => b.toString('utf16le').replace(/\0+$/g, '')

// one value of a descriptor: type 0 is text, 2 to 5 are numbers (2: yes/no); a byte array (a picture …) or a GUID is no tag
function asfValue(type: number, data: Buffer): string | undefined {
  if (type === 0) return asfString(data)
  if (type === 3 && data.length >= 4) return String(data.readUInt32LE(0))
  if (type === 4 && data.length >= 8) return String(data.readBigUInt64LE(0))
  if (type === 5 && data.length >= 2) return String(data.readUInt16LE(0))
  return undefined
}

function asfName(raw: string): string {
  const key = tagKey(raw)
  return ASF_KEYS[key] ?? key
}

function parseAsfContent(body: Buffer, tags: AudioTags): void {
  if (body.length < 10) return
  const lengths = [0, 1, 2, 3, 4].map((i) => body.readUInt16LE(i * 2))
  let at = 10
  const names = ['TITLE', 'ARTIST', '', 'COMMENT', '']
  lengths.forEach((length, i) => {
    if (at + length > body.length) return
    if (names[i]) add(tags, names[i], asfString(body.subarray(at, at + length)))
    at += length
  })
}

// The Extended Content Description: count, then (name length, name, type, value length (16 bit), value) each
function parseAsfExtended(body: Buffer, tags: AudioTags): void {
  if (body.length < 2) return
  const count = body.readUInt16LE(0)
  let at = 2
  for (let n = 0; n < count && at + 2 <= body.length; n++) {
    const nameLength = body.readUInt16LE(at)
    const typeAt = at + 2 + nameLength
    if (typeAt + 4 > body.length) return
    const name = asfString(body.subarray(at + 2, typeAt))
    const type = body.readUInt16LE(typeAt)
    const length = body.readUInt16LE(typeAt + 2)
    const end = typeAt + 4 + length
    if (end > body.length) return
    const value = asfValue(type, body.subarray(typeAt + 4, end))
    if (value !== undefined) add(tags, asfName(name), value)
    at = end
  }
}

// The Metadata (Library) Object: count, then (reserved, stream, name length, type, value length (32 bit), name, value) each
function parseAsfMetadata(body: Buffer, tags: AudioTags): void {
  if (body.length < 2) return
  const count = body.readUInt16LE(0)
  let at = 2
  for (let n = 0; n < count && at + 12 <= body.length; n++) {
    const nameLength = body.readUInt16LE(at + 4)
    const type = body.readUInt16LE(at + 6)
    const length = body.readUInt32LE(at + 8)
    const nameEnd = at + 12 + nameLength
    const end = nameEnd + length
    if (end > body.length) return
    const value = length <= MAX_FRAME_BYTES ? asfValue(type, body.subarray(nameEnd, end)) : undefined
    if (value !== undefined) add(tags, asfName(asfString(body.subarray(at + 12, nameEnd))), value)
    at = end
  }
}

async function readAsf(get: (start: number, length: number) => Promise<Buffer>): Promise<AudioTags | undefined> {
  const head = await get(0, 30)
  if (head.length < 30 || !head.subarray(0, 16).equals(ASF_HEADER)) return undefined
  const headerSize = Number(head.readBigUInt64LE(16))
  const count = head.readUInt32LE(24)
  const tags: AudioTags = {}
  let offset = 30
  for (let n = 0; n < count && n < 100 && offset + 24 <= headerSize; n++) {
    const entry = await get(offset, 24)
    if (entry.length < 24) break
    const size = Number(entry.readBigUInt64LE(16))
    if (size < 24) break
    const guid = entry.subarray(0, 16)
    const parser = guid.equals(ASF_CONTENT)
      ? parseAsfContent
      : guid.equals(ASF_EXTENDED)
        ? parseAsfExtended
        : guid.equals(ASF_METADATA) || guid.equals(ASF_METADATA_LIBRARY)
          ? parseAsfMetadata
          : undefined
    if (parser && size - 24 <= MAX_ASF_OBJECT) {
      const body = await get(offset + 24, size - 24)
      if (body.length === size - 24) parser(body, tags)
    }
    offset += size
  }
  return tags
}

// --- WAV: RIFF chunks; the tags are a LIST chunk of type INFO (four letter fields), or an "id3 " chunk holding an ID3v2 tag ---
const WAV_INFO: Record<string, string> = {
  INAM: 'TITLE',
  IART: 'ARTIST',
  IPRD: 'ALBUM',
  IGNR: 'GENRE',
  ICRD: 'YEAR',
  ICMT: 'COMMENT',
  ILNG: 'LANGUAGE',
  ITRK: 'TRACK',
  IPRT: 'TRACK',
  IMUS: 'COMPOSER',
  IENG: 'COMPOSER',
}

async function readWav(get: (start: number, length: number) => Promise<Buffer>): Promise<AudioTags | undefined> {
  const head = await get(0, 12)
  if (head.length < 12 || head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') return undefined
  const tags: AudioTags = {}
  let offset = 12
  // (the data chunk is skipped by its size: a file has a handful of chunks)
  for (let n = 0; n < 30; n++) {
    const header = await get(offset, 8)
    if (header.length < 8) break
    const id = header.toString('latin1', 0, 4)
    const size = header.readUInt32LE(4)
    const body = offset + 8
    if (id === 'LIST' && size >= 4 && size <= MAX_ASF_OBJECT) {
      const list = await get(body, size)
      if (list.length === size && list.toString('latin1', 0, 4) === 'INFO') {
        let at = 4
        while (at + 8 <= list.length) {
          const fieldSize = list.readUInt32LE(at + 4)
          const field = list.toString('latin1', at, at + 4)
          if (at + 8 + fieldSize > list.length) break
          add(tags, WAV_INFO[field] ?? field, list.toString('utf8', at + 8, at + 8 + fieldSize))
          at += 8 + fieldSize + (fieldSize % 2)
        }
      }
    } else if (id.toLowerCase() === 'id3 ') {
      const id3 = await readId3((start, length) => get(body + start, length)).catch(() => undefined)
      if (id3) for (const [key, values] of Object.entries(id3.tags)) for (const value of values) add(tags, key, value)
    }
    offset = body + size + (size % 2)
  }
  return tags
}

/** The tags of the file, {} for a file without any; undefined when it is none of the formats above. */
export async function readAudioTags(read: Reader): Promise<AudioTags | undefined> {
  const get = chunked(read)
  const id3 = await readId3(get)
  if (id3) {
    // (an MP3 ends here; a FLAC or Ogg may have an ID3 tag in front of it)
    const flac = await readFlac(get, id3.end).catch(() => undefined)
    return flac ? { ...flac, ...id3.tags } : id3.tags
  }
  const flac = await readFlac(get, 0).catch(() => undefined)
  if (flac) return flac
  const asf = await readAsf(get).catch(() => undefined)
  if (asf) return asf
  const wav = await readWav(get).catch(() => undefined)
  if (wav) return wav
  const ogg = await readOgg(read).catch(() => undefined)
  if (ogg) return ogg
  return await readMp4(read).catch(() => undefined)
}
