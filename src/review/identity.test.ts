import { describe, expect, test } from 'bun:test'
import { own, ownKeys, userKey } from './identity'

const me = { name: 'Basia', email: 'Basia@Example.com', login: 'basia-k' }

describe('ownKeys', () => {
  test('login first, then email', () => {
    expect(ownKeys(me)).toEqual(['basia-k', 'basia_at_example.com'])
  })
  test('the first key is the one writers use', () => {
    expect(ownKeys(me)[0]).toBe(userKey(me))
  })
  test('no login (an object from before 1.7): just the email', () => {
    expect(ownKeys({ name: 'Old', email: 'old@x.org' })).toEqual(['old_at_x.org'])
  })
})

describe('own', () => {
  const seenByLogin = { seen: { r1: 't' } }
  const seenByEmail = { seen: { r0: 't' } }
  test('finds what was written under the login (markSeen, hide, mute)', () => {
    expect(own({ 'basia-k': seenByLogin }, me)).toBe(seenByLogin)
  })
  test('the login entry wins over an old email one', () => {
    expect(own({ 'basia_at_example.com': seenByEmail, 'basia-k': seenByLogin }, me)).toBe(seenByLogin)
  })
  test('falls back to an entry from before 1.7', () => {
    expect(own({ 'basia_at_example.com': seenByEmail }, me)).toBe(seenByEmail)
  })
  test('someone else\'s entry is not yours', () => {
    expect(own({ 'other': seenByLogin }, me)).toBeUndefined()
  })
  test('prefixed keys, as verdicts are stored', () => {
    const v = { verdict: 'approved' }
    expect(own({ 'rev1.basia-k': v }, me, 'rev1.')).toBe(v)
    expect(own({ 'rev2.basia-k': v }, me, 'rev1.')).toBeUndefined()
  })
})
