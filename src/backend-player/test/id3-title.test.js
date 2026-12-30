// The title of a track from its ID3 tag (src/id3-title.js): MP3 files made here, byte by byte, as the taggers write them.
const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { readTitle } = require('../src/id3-title.js')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'id3-title-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))

let counter = 0
function write(...parts) {
  const file = path.join(dir, `track${counter++}.mp3`)
  fs.writeFileSync(file, Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p)))))
  return file
}

function syncsafe(n) {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])
}

// a frame of version 3 or 4: id, size (4: syncsafe), two flag bytes, data
function frame(id, data, version = 3, flags = 0) {
  const size = Buffer.alloc(4)
  if (version === 4) syncsafe(data.length).copy(size)
  else size.writeUInt32BE(data.length)
  const f = Buffer.alloc(2)
  f.writeUInt16BE(flags)
  return Buffer.concat([Buffer.from(id, 'latin1'), size, f, data])
}

function text(encoding, string, bytes) {
  return Buffer.concat([Buffer.from([encoding]), bytes ?? Buffer.from(string, encoding === 3 ? 'utf8' : 'latin1')])
}

function tag(version, frames, flags = 0, padding = 0) {
  const body = Buffer.concat([...frames, Buffer.alloc(padding)])
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([version, 0, flags]), syncsafe(body.length), body])
}

const audio = Buffer.alloc(2048, 0x55)

test('2.3: the title in latin-1', () => {
  const file = write(tag(3, [frame('TPE1', text(0, 'Artist')), frame('TIT2', text(0, 'Kapitel 3'))]), audio)
  assert.equal(readTitle(file), 'Kapitel 3')
})

test('2.4: UTF-8 with umlauts', () => {
  const file = write(tag(4, [frame('TIT2', text(3, 'Räuber Hotzenplotz – Älskade', undefined), 4)]), audio)
  assert.equal(readTitle(file), 'Räuber Hotzenplotz – Älskade')
})

test('a title under the latin-1 sign that is really UTF-8 (many taggers) is read as UTF-8', () => {
  const file = write(tag(3, [frame('TIT2', text(0, '', Buffer.from('Sångerna på ön', 'utf8')))]), audio)
  assert.equal(readTitle(file), 'Sångerna på ön')
})

test('a latin-1 title that is not UTF-8 stays latin-1', () => {
  const file = write(tag(3, [frame('TIT2', text(0, '', Buffer.from([0x4b, 0xe4, 0x73, 0x65])))]), audio)
  assert.equal(readTitle(file), 'Käse')
})

test('UTF-16 with a byte order mark, both orders', () => {
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Ärlig sång', 'utf16le')])
  const be = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('Ärlig sång', 'utf16le').swap16()])
  assert.equal(readTitle(write(tag(3, [frame('TIT2', text(1, '', le))]), audio)), 'Ärlig sång')
  assert.equal(readTitle(write(tag(3, [frame('TIT2', text(1, '', be))]), audio)), 'Ärlig sång')
  // 2.4: UTF-16BE without a mark
  const plain = Buffer.from('Ärlig sång', 'utf16le').swap16()
  assert.equal(readTitle(write(tag(4, [frame('TIT2', text(2, '', plain), 4)]), audio)), 'Ärlig sång')
})

test('several values: the first one; blanks and the end sign are cut', () => {
  const file = write(tag(4, [frame('TIT2', text(3, '', Buffer.from('Erster  \0Zweiter\0', 'utf8')), 4)]), audio)
  assert.equal(readTitle(file), 'Erster')
})

test('2.2: the frame TT2', () => {
  const data = text(0, 'Gammal låt')
  const f = Buffer.concat([Buffer.from('TT2'), Buffer.from([0, 0, data.length]), data])
  const file = write(Buffer.concat([Buffer.from('ID3'), Buffer.from([2, 0, 0]), syncsafe(f.length), f]), audio)
  assert.equal(readTitle(file), 'Gammal låt')
})

test('the title behind a cover of some megabytes: found, and the cover is not read', () => {
  const cover = frame('APIC', Buffer.alloc(3 * 1024 * 1024, 0x42), 4)
  const file = write(tag(4, [frame('TPE1', text(3, 'Artist'), 4), cover, frame('TIT2', text(3, 'Efter bilden'), 4)]), audio)
  const real = fs.readSync
  let bytesRead = 0
  fs.readSync = (...args) => {
    const n = real(...args)
    bytesRead += n
    return n
  }
  try {
    assert.equal(readTitle(file), 'Efter bilden')
  } finally {
    fs.readSync = real
  }
  assert.ok(bytesRead < 4096, `read ${bytesRead} bytes`)
})

test('padding after the frames, and no title in the tag: undefined', () => {
  assert.equal(readTitle(write(tag(3, [frame('TPE1', text(0, 'Artist'))], 0, 512), audio)), undefined)
})

test('an empty title is no title', () => {
  assert.equal(readTitle(write(tag(3, [frame('TIT2', text(0, '   '))]), audio)), undefined)
})

test('a tag written with unsynchronisation on the whole tag', () => {
  // on the disk an 0x00 follows every 0xFF; the title frame (encoding 0, "A", 0xFF) is 3 bytes long once that is put right
  const onDisk = Buffer.concat([Buffer.from('TIT2'), Buffer.from([0, 0, 0, 3, 0, 0]), Buffer.from([0x00, 0x41, 0xff, 0x00])])
  const file = write(Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0x80]), syncsafe(onDisk.length), onDisk]), audio)
  assert.equal(readTitle(file), 'A\u00ff')
})

test('compressed or encrypted title frames: not read', () => {
  assert.equal(readTitle(write(tag(3, [frame('TIT2', text(0, 'x'), 3, 0x0080)]), audio)), undefined)
  assert.equal(readTitle(write(tag(4, [frame('TIT2', text(3, 'x'), 4, 0x0004)]), audio)), undefined)
})

test('ID3v1 at the end of the file when there is no ID3v2', () => {
  const block = Buffer.alloc(128)
  block.write('TAG', 0, 'latin1')
  block.write('Gamla titeln', 3, 'latin1')
  assert.equal(readTitle(write(audio, block)), 'Gamla titeln')
})

test('ID3v2 first: the title of the new tag, not the one of the old block', () => {
  const block = Buffer.alloc(128)
  block.write('TAG', 0, 'latin1')
  block.write('Gamla titeln', 3, 'latin1')
  assert.equal(readTitle(write(tag(3, [frame('TIT2', text(0, 'Nya titeln'))]), audio, block)), 'Nya titeln')
})

test('no tag, a short or a missing file, garbage: undefined, never an error', () => {
  assert.equal(readTitle(write(audio)), undefined)
  assert.equal(readTitle(write('ID')), undefined)
  assert.equal(readTitle(path.join(dir, 'missing.mp3')), undefined)
  assert.equal(readTitle(write(Buffer.from('ID3'), Buffer.from([3, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f]), audio)), undefined)
  assert.equal(readTitle(write(tag(3, [Buffer.from('TIT2\xff\xff\xff\xff\0\0abc', 'latin1')]), audio)), undefined)
})

test('a file that changed is read again', () => {
  const file = write(tag(3, [frame('TIT2', text(0, 'Före'))]), audio)
  assert.equal(readTitle(file), 'Före')
  fs.writeFileSync(file, Buffer.concat([tag(3, [frame('TIT2', text(0, 'Efterr'))]), audio]))
  assert.equal(readTitle(file), 'Efterr')
})
