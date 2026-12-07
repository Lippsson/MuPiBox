import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type PodcastHit, startingWith, withPrefixHits } from './podcast-search'

const hit = (title: string, feedUrl = `https://x/${title}`): PodcastHit => ({
  title,
  author: '',
  feedUrl,
  image: '',
  genre: '',
  episodes: 0,
  country: 'SE',
  kids: true,
  explicit: false,
})

describe('startingWith', () => {
  const list = [hit('Kylskåpsradion'), hit('Berättelser för barn'), hit('Den stora Kylskåpsresan')]
  it('finds a show by the start of a word, without accents and case', () => {
    assert.deepEqual(startingWith(list, 'Kyl').map((h) => h.title), ['Kylskåpsradion', 'Den stora Kylskåpsresan'])
    assert.deepEqual(startingWith(list, 'kylskap').map((h) => h.title), ['Kylskåpsradion', 'Den stora Kylskåpsresan'])
    assert.deepEqual(startingWith(list, 'barn').map((h) => h.title), ['Berättelser för barn'])
  })
  it('not from the middle of a word, not for one character', () => {
    assert.deepEqual(startingWith(list, 'skåp'), [])
    assert.deepEqual(startingWith(list, 'k'), [])
  })
})

describe('withPrefixHits', () => {
  it('puts prefix hits first and keeps each feed once', () => {
    const a = hit('A', 'f1')
    const b = hit('B', 'f2')
    assert.deepEqual(withPrefixHits([b], [a, hit('B again', 'f2')]).map((h) => h.feedUrl), ['f2', 'f1'])
  })
})
