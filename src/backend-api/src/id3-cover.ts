/**
 * Puts a picture into an MP3 file as its cover (an ID3v2 "attached picture", front cover) - the other way round of
 * embedded-cover.ts, which reads it. The library then shows the episode's own picture for the file (a downloaded podcast
 * episode), also in players that open the file on their own.
 *
 * The audio is copied as it is, behind a tag that is new or the file's own with the picture added (ID3v2.3 and 2.4; its
 * frames are kept byte for byte). A picture the file has is left alone - or taken out for the new one (`replace`: many
 * podcast files carry the show's picture, not the episode's). Anything else - an older tag version, a
 * tag with unsynchronisation, an extended header or a footer, a file that is no MP3 - is not touched at all.
 */

import { createReadStream, createWriteStream } from 'node:fs'
import { open, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

export type CoverResult = 'written' | 'present' | 'unsupported'

const MAX_PICTURE_BYTES = 4 * 1024 * 1024
const MAX_TAG_BYTES = 8 * 1024 * 1024

/** "image/jpeg" or "image/png" for a picture's bytes, or null (anything else is not embedded) */
export function pictureMime(data: Buffer): string | null {
  if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.length > 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png'
  return null
}

const syncsafe = (b: Buffer, o: number) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)

function syncsafeBytes(n: number): Buffer {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])
}

function uint32(n: number): Buffer {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}

/** The APIC frame (front cover) of a picture, in the size notation of the tag's version */
export function apicFrame(picture: Buffer, mime: string, version: 3 | 4): Buffer {
  const body = Buffer.concat([Buffer.from([0]), Buffer.from(`${mime}\0`, 'latin1'), Buffer.from([3]), Buffer.from([0]), picture])
  return Buffer.concat([Buffer.from('APIC', 'latin1'), version === 4 ? syncsafeBytes(body.length) : uint32(body.length), Buffer.from([0, 0]), body])
}

/** The frames of an ID3v2.3/2.4 tag body up to its padding (without its pictures), and whether it had one */
function framesOf(body: Buffer, version: 3 | 4): { frames: Buffer; hasPicture: boolean } | null {
  let offset = 0
  let hasPicture = false
  const kept: Buffer[] = []
  while (offset + 10 <= body.length) {
    const id = body.toString('latin1', offset, offset + 4)
    if (!/^[A-Z0-9]{4}$/.test(id)) break // padding
    const size = version === 4 ? syncsafe(body, offset + 4) : body.readUInt32BE(offset + 4)
    if (offset + 10 + size > body.length) return null // a broken tag: not touched
    if (id === 'APIC') hasPicture = true
    else kept.push(body.subarray(offset, offset + 10 + size))
    offset += 10 + size
  }
  return { frames: Buffer.concat(kept), hasPicture }
}

/**
 * Adds `picture` to the MP3 `file` as its front cover. 'written': done; 'present': the file has a picture (and `replace`
 * is not set: it stays); 'unsupported':
 * not an MP3 this can write to, or no JPEG/PNG - nothing was changed then. Throws only on a disk error (the file is as
 * it was: the new one is written beside it and put in place at the end).
 */
export async function embedCover(file: string, picture: Buffer, replace = false): Promise<CoverResult> {
  const mime = pictureMime(picture)
  if (!mime || picture.length > MAX_PICTURE_BYTES) return 'unsupported'
  const handle = await open(file, 'r')
  let tag: Buffer
  let audioStart: number
  let version: 3 | 4 = 3
  try {
    const head = Buffer.alloc(10)
    const { bytesRead } = await handle.read(head, 0, 10, 0)
    if (bytesRead < 10) return 'unsupported'
    if (head.toString('latin1', 0, 3) === 'ID3') {
      const major = head[3]
      const flags = head[5]
      const size = syncsafe(head, 6)
      if ((major !== 3 && major !== 4) || (flags & 0xd0) !== 0 || size > MAX_TAG_BYTES) return 'unsupported'
      version = major
      const body = Buffer.alloc(size)
      const read = await handle.read(body, 0, size, 10)
      if (read.bytesRead < size) return 'unsupported'
      const found = framesOf(body, version)
      if (!found) return 'unsupported'
      if (found.hasPicture && !replace) return 'present'
      tag = found.frames
      audioStart = 10 + size
    } else if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) {
      tag = Buffer.alloc(0) // an MP3 without a tag
      audioStart = 0
    } else {
      return 'unsupported'
    }
  } finally {
    await handle.close()
  }
  const frames = Buffer.concat([tag, apicFrame(picture, mime, version)])
  const header = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([version, 0, 0]), syncsafeBytes(frames.length)])
  // (hidden and ending in ".part": a leftover of a cut power is tidied away like a half download, never listed)
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.cover.part`)
  try {
    const out = createWriteStream(tmp)
    await new Promise<void>((resolve, reject) => out.write(Buffer.concat([header, frames]), (e) => (e ? reject(e) : resolve())))
    await pipeline(createReadStream(file, { start: audioStart }), out)
    await rename(tmp, file)
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
  return 'written'
}
