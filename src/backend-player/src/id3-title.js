// The title of a track as its file says it: the ID3v2 title frame (TIT2, or TT2 of version 2.2) of an MP3 file, else the old
// ID3v1 block at the end. Used by the track list of a local album, which showed the file names only (src/spotify-control.js).
// Only the frame headers are read: a frame that is not the title (a cover of some megabytes) is jumped over with the file
// position, never read. A file without a title (or one that is not readable) gives `undefined` - the caller keeps the file name.

const fs = require('node:fs')

const MAX_TITLE_BYTES = 4096
// a tag written with "unsynchronisation" on the whole tag cannot be jumped through: it is read (and put right) as a whole
const MAX_UNSYNC_TAG_BYTES = 1024 * 1024

function syncsafe(b, o) {
  return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)
}

// every 0xFF 0x00 stands for 0xFF
function resync(b) {
  const out = Buffer.alloc(b.length)
  let n = 0
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i]
    if (b[i] === 0xff && b[i + 1] === 0x00) i++
  }
  return out.subarray(0, n)
}

const utf8 = new TextDecoder('utf-8', { fatal: true })

/** The text of a text frame (the byte of the encoding, then the text); only the first value of several. */
function decodeText(data) {
  if (data.length < 2) return undefined
  const encoding = data[0]
  let body = data.subarray(1)
  let text
  if (encoding === 1 || encoding === 2) {
    let bigEndian = encoding === 2
    if (body[0] === 0xff && body[1] === 0xfe) body = body.subarray(2)
    else if (body[0] === 0xfe && body[1] === 0xff) {
      bigEndian = true
      body = body.subarray(2)
    }
    body = body.subarray(0, body.length - (body.length % 2))
    text = (bigEndian ? Buffer.from(body).swap16() : body).toString('utf16le')
  } else if (encoding === 3) {
    text = body.toString('utf8')
  } else {
    // (latin-1 by the book; many taggers write UTF-8 under this sign, so a text that is valid UTF-8 is taken as such)
    try {
      text = utf8.decode(body)
    } catch {
      text = body.toString('latin1')
    }
  }
  const first = text.split('\0')[0].replace(/^\uFEFF/, '').trim()
  return first || undefined
}

/**
 * Looks through the frames of a tag. `read(position, length)` gives bytes of the tag body (behind the 10 bytes of its header).
 * Returns the title, or undefined.
 */
function titleOfFrames(read, version, bodySize, flags) {
  let offset = 0
  // (in 2.2 this bit says "compressed", which no one writes: left alone)
  if (version === 2 && flags & 0x40) return undefined
  if (version !== 2 && flags & 0x40) {
    // extended header: skipped (2.4: its size is a syncsafe number that counts itself, 2.3: it does not)
    const head = read(0, 4)
    if (head.length < 4) return undefined
    offset = version === 4 ? syncsafe(head, 0) : 4 + head.readUInt32BE(0)
  }
  const headerSize = version === 2 ? 6 : 10
  const wanted = version === 2 ? 'TT2' : 'TIT2'
  while (offset + headerSize <= bodySize) {
    const head = read(offset, headerSize)
    if (head.length < headerSize) return undefined
    const id = head.toString('latin1', 0, version === 2 ? 3 : 4)
    if (!/^[A-Z0-9]{3,4}$/.test(id)) return undefined // padding: no frames follow
    let size
    let frameFlags = 0
    if (version === 2) size = (head[3] << 16) | (head[4] << 8) | head[5]
    else {
      size = version === 4 ? syncsafe(head, 4) : head.readUInt32BE(4)
      frameFlags = head.readUInt16BE(8)
    }
    const dataStart = offset + headerSize
    if (size < 0 || dataStart + size > bodySize) return undefined
    if (id === wanted) {
      // (compressed or encrypted: not read - the file name stays)
      const compressed = version === 4 ? frameFlags & 0x0008 : version === 3 ? frameFlags & 0x0080 : 0
      const encrypted = version === 4 ? frameFlags & 0x0004 : version === 3 ? frameFlags & 0x0040 : 0
      if (compressed || encrypted || size > MAX_TITLE_BYTES) return undefined
      let data = read(dataStart, size)
      if (version === 4) {
        if (frameFlags & 0x0002) data = resync(data)
        if (frameFlags & 0x0001) data = data.subarray(4) // length of the unchanged data in front
      }
      return decodeText(data)
    }
    offset = dataStart + size
  }
  return undefined
}

function id3v2Title(fd, size) {
  const head = Buffer.alloc(10)
  if (fs.readSync(fd, head, 0, 10, 0) < 10 || head.toString('latin1', 0, 3) !== 'ID3') return undefined
  const version = head[3]
  if (version < 2 || version > 4) return undefined
  const flags = head[5]
  const bodySize = syncsafe(head, 6)
  if (bodySize <= 0 || 10 + bodySize > size) return undefined
  if (flags & 0x80) {
    if (bodySize > MAX_UNSYNC_TAG_BYTES) return undefined
    const whole = Buffer.alloc(bodySize)
    fs.readSync(fd, whole, 0, bodySize, 10)
    const body = resync(whole)
    return titleOfFrames((position, length) => body.subarray(position, position + length), version, body.length, flags)
  }
  return titleOfFrames(
    (position, length) => {
      const out = Buffer.alloc(length)
      const got = fs.readSync(fd, out, 0, length, 10 + position)
      return got < length ? out.subarray(0, got) : out
    },
    version,
    bodySize,
    flags,
  )
}

// ID3v1: the last 128 bytes, "TAG" and the title in the next 30 (latin-1, filled up with zeros or blanks)
function id3v1Title(fd, size) {
  if (size < 128) return undefined
  const block = Buffer.alloc(128)
  if (fs.readSync(fd, block, 0, 128, size - 128) < 128 || block.toString('latin1', 0, 3) !== 'TAG') return undefined
  const text = block.toString('latin1', 3, 33).split('\0')[0].trim()
  return text || undefined
}

const cache = new Map()
const CACHE_LIMIT = 5000

/** The title in the tags of the file at `file` (a path), or undefined. Asked again for the same unchanged file: from memory. */
function readTitle(file) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const stat = fs.fstatSync(fd)
    const key = `${file}|${stat.size}|${stat.mtimeMs}`
    if (cache.has(key)) return cache.get(key)
    const title = id3v2Title(fd, stat.size) ?? id3v1Title(fd, stat.size)
    if (cache.size >= CACHE_LIMIT) cache.clear()
    cache.set(key, title)
    return title
  } catch {
    return undefined
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        // (nothing to do)
      }
    }
  }
}

module.exports = { readTitle, decodeText }
