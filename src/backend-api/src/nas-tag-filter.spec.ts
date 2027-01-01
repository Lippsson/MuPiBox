import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type AudioTags, readAudioTags } from './audio-tags'
import { applyNasTagFilters, cleanNasTagFilters, filtersFor, localFilterPath, type NasTagFilter, tagsMatchFilter } from './nas-tag-filter'

// A file in memory, read like the server reads it (an inclusive range, short at the end)
const reader = (file: Buffer) => async (start: number, end: number) => file.subarray(start, Math.min(end + 1, file.length))

const u32be = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
const u32le = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
const syncsafe = (n: number) => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])

// an ID3v2.3 text frame (UTF-16 with a byte order mark) / a latin-1 one
const utf16 = (s: string) => Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, 'utf16le'), Buffer.from([0, 0])])
const frame3 = (id: string, body: Buffer) => Buffer.concat([Buffer.from(id), u32be(body.length), Buffer.from([0, 0]), body])
const latin1 = (s: string) => Buffer.concat([Buffer.from([0]), Buffer.from(s, 'latin1'), Buffer.from([0])])
const id3 = (frames: Buffer[], version = 3) => {
  const body = Buffer.concat(frames)
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([version, 0, 0]), syncsafe(body.length), body])
}

describe('audio-tags', () => {
  it('reads the text frames of an ID3v2.3 tag, UTF-16 and latin-1', async () => {
    const file = Buffer.concat([
      id3([frame3('TIT2', utf16('Für immer')), frame3('TLAN', latin1('deu')), frame3('TCON', latin1('(17)Rock')), frame3('TYER', latin1('2011'))]),
      Buffer.alloc(2000),
    ])
    const tags = await readAudioTags(reader(file))
    assert.deepEqual(tags?.TITLE, ['Für immer'])
    assert.deepEqual(tags?.LANGUAGE, ['deu'])
    assert.deepEqual(tags?.GENRE, ['Rock'])
    assert.deepEqual(tags?.YEAR, ['2011'])
  })

  it('reads a field of its own (TXXX) and skips a big picture frame in front of it', async () => {
    const picture = frame3('APIC', Buffer.alloc(200_000, 7))
    const txxx = frame3('TXXX', Buffer.concat([Buffer.from([0]), Buffer.from('AGE'), Buffer.from([0]), Buffer.from('3-8'), Buffer.from([0])]))
    const file = Buffer.concat([id3([frame3('TLAN', latin1('swe')), picture, txxx]), Buffer.alloc(100)])
    const tags = await readAudioTags(reader(file))
    assert.deepEqual(tags?.AGE, ['3-8'])
    assert.deepEqual(tags?.LANGUAGE, ['swe'])
  })

  it('reads the comments of a FLAC file', async () => {
    const comment = (s: string) => Buffer.concat([u32le(Buffer.byteLength(s)), Buffer.from(s)])
    const block = Buffer.concat([u32le(5), Buffer.from('tests'), u32le(3), comment('language=deu'), comment('Age=9-13'), comment('DATE=2005-03-01')])
    const info = Buffer.concat([Buffer.from([0, 0, 0, 34]), Buffer.alloc(34)])
    const vorbis = Buffer.concat([Buffer.from([0x84, (block.length >> 16) & 255, (block.length >> 8) & 255, block.length & 255]), block])
    const tags = await readAudioTags(reader(Buffer.concat([Buffer.from('fLaC'), info, vorbis])))
    assert.deepEqual(tags?.LANGUAGE, ['deu'])
    assert.deepEqual(tags?.AGE, ['9-13'])
    assert.deepEqual(tags?.YEAR, ['2005-03-01'])
  })

  it('gives undefined for a file that is no known format', async () => {
    assert.equal(await readAudioTags(reader(Buffer.alloc(500, 1))), undefined)
  })
})

const filter = (tag: string, value: string, folders: string[]): NasTagFilter => ({ id: `${tag}${value}`, tag, value, folders })

describe('tag filters', () => {
  it('match a value without regard to case, and a year by its first four digits', () => {
    const tags: AudioTags = { LANGUAGE: ['SWE'], YEAR: ['2011-12-21'], AGE: ['14-18'] }
    assert.equal(tagsMatchFilter(tags, filter('LANGUAGE', 'swe', ['/'])), true)
    assert.equal(tagsMatchFilter(tags, filter('LANGUAGE', 'deu', ['/'])), false)
    assert.equal(tagsMatchFilter(tags, filter('YEAR', '2011', ['/'])), true)
    assert.equal(tagsMatchFilter(tags, filter('AGE', '14-18', ['/'])), true)
    assert.equal(tagsMatchFilter(tags, filter('GENRE', 'Rock', ['/'])), false)
    assert.equal(tagsMatchFilter(undefined, filter('LANGUAGE', 'swe', ['/'])), false)
  })

  it('hold for the folder and everything below it, not for a folder next to it', () => {
    const f = [filter('LANGUAGE', 'swe', ['/Musik/Christlich'])]
    assert.equal(filtersFor(f, '/Musik/Christlich/Album/01.mp3').length, 1)
    assert.equal(filtersFor(f, '/Musik/Christlich').length, 1)
    assert.equal(filtersFor(f, '/Musik/Christlich 2/Album/01.mp3').length, 0)
    assert.equal(filtersFor(f, '/Musik/Anderes/01.mp3').length, 0)
    assert.equal(filtersFor([filter('AGE', '0-4', ['/'])], '/egal/wo.mp3').length, 1)
  })

  it('leave the matching tracks out and keep those that cannot be read', async () => {
    const files = [{ path: '/M/a.mp3' }, { path: '/M/b.mp3' }, { path: '/M/c.mp3' }, { path: '/Other/d.mp3' }]
    const tags: Record<string, AudioTags | undefined> = {
      '/M/a.mp3': { LANGUAGE: ['swe'] },
      '/M/b.mp3': { LANGUAGE: ['deu'] },
      '/M/c.mp3': undefined,
      '/Other/d.mp3': { LANGUAGE: ['swe'] },
    }
    let reads = 0
    const kept = await applyNasTagFilters([filter('LANGUAGE', 'swe', ['/M'])], files, async (f) => {
      reads++
      return tags[f.path]
    })
    assert.deepEqual(kept.map((f) => f.path), ['/M/b.mp3', '/M/c.mp3', '/Other/d.mp3'])
    assert.equal(reads, 3) // (nothing is read for a file no filter is for)
    assert.equal((await applyNasTagFilters([], files, async () => ({}))).length, 4)
  })

  it('keep a track when reading its tags fails', async () => {
    const kept = await applyNasTagFilters([filter('LANGUAGE', 'swe', ['/'])], [{ path: '/a.mp3' }], async () => {
      throw new Error('NAS away')
    })
    assert.equal(kept.length, 1)
  })

  it('keep folders of the box apart from folders of the NAS', () => {
    const local: NasTagFilter = { id: 'l', tag: 'LANGUAGE', value: 'swe', folders: ['sd:/audiobook/Bibi'] }
    const nas: NasTagFilter = { id: 'n', tag: 'LANGUAGE', value: 'swe', folders: ['/audiobook/Bibi'] }
    const all: NasTagFilter = { id: 'a', tag: 'LANGUAGE', value: 'swe', folders: ['sd:/'] }
    const root: NasTagFilter = { id: 'r', tag: 'LANGUAGE', value: 'swe', folders: ['/'] }
    const file = localFilterPath('audiobook/Bibi/01.mp3')
    assert.equal(file, 'sd:/audiobook/Bibi/01.mp3')
    assert.deepEqual(filtersFor([local, nas, all, root], file).map((f) => f.id), ['l', 'a'])
    assert.deepEqual(filtersFor([local, nas, all, root], '/audiobook/Bibi/01.mp3').map((f) => f.id), ['n', 'r'])
    assert.deepEqual(filtersFor([local], localFilterPath('audiobook/Bibi Blocksberg/01.mp3')), [])
  })

  it('store folders of the box with their marker', () => {
    const cleaned = cleanNasTagFilters([{ tag: 'Age', value: '14-18', folders: ['sd:/audiobook/../music/Pop/', '/Kinder'] }])
    assert.deepEqual(cleaned[0].folders, ['sd:/audiobook/music/Pop', '/Kinder'])
  })

  it('are cleaned when they are stored', () => {
    const raw = [
      { id: 'x1', tag: ' language ', value: ' swe ', folders: ['/Musik/Christlich/', '\\Musik\\..\\Hörspiele'] },
      { tag: 'Age', value: '', folders: ['/a'] },
      { tag: 'Age', value: '0-4', folders: [] },
      { tag: '<script>', value: 'x', folders: ['/a'] },
      'nonsense',
    ]
    const cleaned = cleanNasTagFilters(raw)
    assert.equal(cleaned.length, 1)
    assert.equal(cleaned[0].id, 'x1')
    assert.equal(cleaned[0].tag, 'LANGUAGE')
    assert.equal(cleaned[0].value, 'swe')
    assert.deepEqual(cleaned[0].folders, ['/Musik/Christlich', '/Musik/Hörspiele'])
    assert.deepEqual(cleanNasTagFilters('x'), [])
  })
})
