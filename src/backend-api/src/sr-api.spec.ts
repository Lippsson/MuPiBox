import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SR_SOURCE, srEpisodesOf, srFeedWith, srProgramId } from './sr-api'

const file = (url: string, duration = 570) => ({ url, duration })
const raw = (id: number, title: string, ms: number, url: string | null) => ({
  id,
  title,
  imageurl: `https://static-cdn.sr.se/images/${id}.jpg`,
  publishdateutc: `/Date(${ms})/`,
  downloadpodfile: url ? file(url) : null,
  listenpodfile: null,
})

describe('sr-api', () => {
  it('reads the programme id from a feed of SR and from no other', () => {
    assert.equal(srProgramId('<item><sr:programid>6680</sr:programid></item>'), '6680')
    assert.equal(srProgramId('<channel><title>Another</title></channel>'), null)
    assert.equal(srProgramId('<sr:programid>12; drop</sr:programid>'), null)
  })

  it('lists published episodes with a file, newest first', () => {
    const now = new Date(2_000_000_000_000)
    const list = srEpisodesOf(
      {
        episodes: [
          raw(1, 'Old', 1_000_000_000_000, 'https://x/1.mp3'),
          raw(2, 'No file', 1_500_000_000_000, null),
          raw(3, 'New', 1_900_000_000_000, 'https://x/3.mp3'),
          raw(4, 'Tomorrow', 2_100_000_000_000, 'https://x/4.mp3'),
        ],
      },
      now,
    )
    assert.deepEqual(
      list.map((e) => e.title),
      ['New', 'Old'],
    )
    assert.equal(list[0].url, 'https://x/3.mp3')
    assert.equal(list[0].duration, 570)
  })

  it('puts the episodes into the feed and keeps its title and cover', () => {
    const feed = { _slim: 3, rss: { channel: { title: { _text: 'Show' }, image: { url: { _text: 'c.jpg' } }, item: [{ title: { _text: 'old' } }] } } }
    const out = srFeedWith(feed, srEpisodesOf({ episodes: [raw(7, 'Del 7', 1_700_000_000_000, 'https://x/7.mp3')] }))
    assert.equal(out._source, SR_SOURCE)
    assert.equal(out.rss.channel.title._text, 'Show')
    assert.equal(out.rss.channel.item.length, 1)
    assert.equal(out.rss.channel.item[0].enclosure._attributes.url, 'https://x/7.mp3')
    assert.equal(out.rss.channel.item[0].guid._text, 'sr:7')
    assert.equal(out.rss.channel.item[0]['itunes:duration']._text, '9:30')
    assert.equal(feed.rss.channel.item.length, 1) // the input stays untouched
  })
})
