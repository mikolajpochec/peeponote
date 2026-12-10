import { describe, expect, test } from 'bun:test'
import { matchSpaces, parseOpenRequest, targetHash } from './openRequest'
import type { Space } from '../spaces/spaces'

const folder = (id: string, extra: Partial<Space> = {}): Space => ({ id, name: id, store: { kind: 'folder', handleKey: id }, addedAt: 1, ...extra })
const browser = (id: string, extra: Partial<Space> = {}): Space => ({ id, name: id, store: { kind: 'browser', slot: id }, addedAt: 1, ...extra })
const REMOTE = 'https://github.com/a/vampire-game.git'

describe('parseOpenRequest', () => {
  test('everything', () =>
    expect(parseOpenRequest('#/open?ws=ffb890fca785&b=abc123&c=card_9&remote=https%3A%2F%2Fgithub.com%2Fa%2Fb.git&dir=~%2Fgames%2FMoja%20gra')).toEqual({
      rootId: 'ffb890fca785',
      boardId: 'abc123',
      cardId: 'card_9',
      remote: 'https://github.com/a/b.git',
      dir: '~/games/Moja gra',
    }))
  test('only the workspace', () => expect(parseOpenRequest('#/open?ws=abc')).toEqual({ rootId: 'abc' }))
  test('other hashes are not ours', () => {
    for (const h of ['', '#', '#/b/abc', '#/open', '#/open?', '#/opener?ws=abc']) expect(parseOpenRequest(h)).toBeNull()
  })
  test('no workspace id, or one that is not an id: ignored', () => {
    expect(parseOpenRequest('#/open?b=abc')).toBeNull()
    expect(parseOpenRequest('#/open?ws=../../x')).toBeNull()
  })
  test('a board or card that is not an id is dropped', () => expect(parseOpenRequest('#/open?ws=abc&b=%3Cscript%3E&c=x')).toEqual({ rootId: 'abc' }))
  test('a card means nothing without its board', () => expect(parseOpenRequest('#/open?ws=abc&c=x')).toEqual({ rootId: 'abc' }))
  test('the folder is cut to a length that fits on screen', () => expect(parseOpenRequest(`#/open?ws=abc&dir=${'x'.repeat(900)}`)!.dir!.length).toBeLessThanOrEqual(300))
  test('broken escapes do not throw', () => expect(parseOpenRequest('#/open?ws=abc&dir=%E0%A4%A')?.rootId).toBe('abc'))
})

describe('targetHash', () => {
  test('board', () => expect(targetHash({ rootId: 'r', boardId: 'b1' })).toBe('#/b/b1'))
  test('card', () => expect(targetHash({ rootId: 'r', boardId: 'b1', cardId: 'c1' })).toBe('#/b/b1/c/c1'))
  test('just the workspace', () => expect(targetHash({ rootId: 'r' })).toBeNull())
})

describe('matchSpaces', () => {
  test('nothing known', () => expect(matchSpaces({ rootId: 'r' }, [])).toEqual({ folder: null, copy: null }))
  test('a folder with that workspace', () => {
    const f = folder('f', { rootId: 'r' })
    expect(matchSpaces({ rootId: 'r' }, [folder('g', { rootId: 'q' }), f])).toEqual({ folder: f, copy: null })
  })
  test('a browser copy is not the folder', () => {
    const b = browser('b', { rootId: 'r' })
    expect(matchSpaces({ rootId: 'r' }, [b])).toEqual({ folder: null, copy: b })
  })
  test('a folder not opened since ids are remembered: same remote', () => {
    const f = folder('f', { remote: 'https://github.com/A/vampire-game' })
    expect(matchSpaces({ rootId: 'r', remote: REMOTE }, [f]).folder).toBe(f)
  })
  test('the id beats the remote (two workspaces in one repo)', () => {
    const other = folder('f', { remote: REMOTE, rootId: 'q' })
    const mine = folder('g', { remote: REMOTE, rootId: 'r' })
    expect(matchSpaces({ rootId: 'r', remote: REMOTE }, [other, mine]).folder).toBe(mine)
    expect(matchSpaces({ rootId: 'r', remote: REMOTE }, [other]).folder).toBeNull()
  })
  test('a copy by its remote', () => {
    const b = browser('b', { remote: REMOTE })
    expect(matchSpaces({ rootId: 'r', remote: REMOTE }, [b]).copy).toBe(b)
  })
  test('no remote asked for: remotes never match', () => expect(matchSpaces({ rootId: 'r' }, [folder('f'), browser('b')])).toEqual({ folder: null, copy: null }))
})
