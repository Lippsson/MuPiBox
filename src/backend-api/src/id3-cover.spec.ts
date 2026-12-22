import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { readEmbeddedPicture } from './embedded-cover'
import { embedCover, pictureMime } from './id3-cover'

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('a small picture')])
// two MPEG frame headers' worth of "audio" (0xFF 0xFB = MP3 sync)
const AUDIO = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(400, 7)])

let dir = ''
const fileOf = (name: string, content: Buffer) => {
  const f = path.join(dir, name)
  fs.writeFileSync(f, content)
  return f
}
const reader = (f: string) => async (start: number, end: number) => {
  const h = fs.openSync(f, 'r')
  try {
    const b = Buffer.alloc(end - start + 1) // (end is the last byte, as in an HTTP range)
    const n = fs.readSync(h, b, 0, b.length, start)
    return b.subarray(0, n)
  } finally {
    fs.closeSync(h)
  }
}
const syncsafe = (n: number) => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])
const tag = (version: number, frames: Buffer, flags = 0) => Buffer.concat([Buffer.from('ID3'), Buffer.from([version, 0, flags]), syncsafe(frames.length), frames])
const textFrame = (id: string, text: string, version: number) => {
  const body = Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')])
  const size = version === 4 ? syncsafe(body.length) : Buffer.from([0, 0, 0, body.length])
  return Buffer.concat([Buffer.from(id), size, Buffer.from([0, 0]), body])
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'id3-cover-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('id3-cover', () => {
  it('knows a JPEG and a PNG, nothing else', () => {
    assert.equal(pictureMime(JPEG), 'image/jpeg')
    assert.equal(pictureMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png')
    assert.equal(pictureMime(Buffer.from('RIFF....WEBPVP8 ')), null)
  })

  it('an MP3 without a tag gets one, the audio stays as it was', async () => {
    const f = fileOf('a.mp3', AUDIO)
    assert.equal(await embedCover(f, JPEG), 'written')
    const picture = await readEmbeddedPicture(reader(f))
    assert.deepEqual(picture?.data, JPEG)
    assert.equal(picture?.mime, 'image/jpeg')
    assert.ok(fs.readFileSync(f).subarray(-AUDIO.length).equals(AUDIO))
    assert.deepEqual(fs.readdirSync(dir), ['a.mp3']) // no leftover
  })

  for (const version of [3, 4]) {
    it(`keeps the frames of an ID3v2.${version} tag and adds the picture`, async () => {
      const frames = Buffer.concat([textFrame('TIT2', 'Folge 1', version), textFrame('TALB', 'Podcast', version), Buffer.alloc(40)]) // (with padding)
      const f = fileOf('b.mp3', Buffer.concat([tag(version, frames), AUDIO]))
      assert.equal(await embedCover(f, JPEG), 'written')
      const out = fs.readFileSync(f)
      assert.ok(out.includes(textFrame('TIT2', 'Folge 1', version)))
      assert.ok(out.includes(textFrame('TALB', 'Podcast', version)))
      assert.deepEqual((await readEmbeddedPicture(reader(f)))?.data, JPEG)
      assert.ok(out.subarray(-AUDIO.length).equals(AUDIO))
    })
  }

  it('leaves a file with a picture alone, and a second run changes nothing', async () => {
    const f = fileOf('c.mp3', AUDIO)
    await embedCover(f, JPEG)
    const before = fs.readFileSync(f)
    assert.equal(await embedCover(f, Buffer.concat([JPEG, Buffer.from(' other')])), 'present')
    assert.ok(fs.readFileSync(f).equals(before))
  })

  it('takes out the picture a file has for the new one, when asked to - the other frames stay', async () => {
    const frames = Buffer.concat([textFrame('TIT2', 'Folge 1', 4)])
    const f = fileOf('h.mp3', Buffer.concat([tag(4, frames), AUDIO]))
    await embedCover(f, Buffer.concat([JPEG, Buffer.from(' show')]))
    const own = Buffer.concat([JPEG, Buffer.from(' episode')])
    assert.equal(await embedCover(f, own), 'present')
    assert.equal(await embedCover(f, own, true), 'written')
    const out = fs.readFileSync(f)
    assert.deepEqual((await readEmbeddedPicture(reader(f)))?.data, own)
    assert.ok(out.includes(textFrame('TIT2', 'Folge 1', 4)))
    assert.equal(out.indexOf('APIC'), out.lastIndexOf('APIC')) // one picture only
    assert.ok(out.subarray(-AUDIO.length).equals(AUDIO))
  })

  it('touches nothing it cannot write: no MP3, an unsynchronised or old tag, a picture of another kind', async () => {
    const text = fileOf('d.mp3', Buffer.from('this is no audio at all'))
    const unsync = fileOf('e.mp3', Buffer.concat([tag(3, textFrame('TIT2', 'x', 3), 0x80), AUDIO]))
    const old = fileOf('f.mp3', Buffer.concat([tag(2, Buffer.alloc(30)), AUDIO]))
    const plain = fileOf('g.mp3', AUDIO)
    for (const f of [text, unsync, old]) {
      const before = fs.readFileSync(f)
      assert.equal(await embedCover(f, JPEG), 'unsupported')
      assert.ok(fs.readFileSync(f).equals(before))
    }
    assert.equal(await embedCover(plain, Buffer.from('RIFF....WEBPVP8 ')), 'unsupported')
    assert.ok(fs.readFileSync(plain).equals(AUDIO))
  })
})
