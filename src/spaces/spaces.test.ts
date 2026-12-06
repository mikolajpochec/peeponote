import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_SLOT,
  LEGACY_FOLDER_KEY,
  migrateLegacy,
  nameFromUrl,
  newBrowserSpace,
  patchSpace,
  removeSpace,
  sameRemote,
  spaceForRemote,
  spaceId,
  spaceTitle,
  uniqueName,
  upsertSpace,
  type Space,
} from './spaces'

const NOW = 1_000_000
const browser = (slot: string, extra: Partial<Space> = {}): Space => ({ id: slot, name: slot, store: { kind: 'browser', slot }, addedAt: NOW, ...extra })

describe('nameFromUrl', () => {
  test('GitHub https with .git', () => expect(nameFromUrl('https://github.com/a/vampire-game.git')).toBe('vampire-game'))
  test('without .git and with a trailing slash', () => expect(nameFromUrl('https://github.com/a/boards/')).toBe('boards'))
  test('other hosts and nested groups', () => expect(nameFromUrl('https://gitlab.com/g/sub/notes.git')).toBe('notes'))
  test('garbage falls back to the whole string, trimmed', () => expect(nameFromUrl('  weird  ')).toBe('weird'))
})

describe('sameRemote', () => {
  test('ignores .git, case, scheme and trailing slash', () => {
    expect(sameRemote('https://github.com/A/B.git', 'http://github.com/a/b/')).toBe(true)
  })
  test('different repos differ', () => expect(sameRemote('https://github.com/a/b', 'https://github.com/a/c')).toBe(false))
  test('empty never matches', () => {
    expect(sameRemote('', '')).toBe(false)
    expect(sameRemote(null, 'https://github.com/a/b')).toBe(false)
  })
})

describe('migrateLegacy', () => {
  test('a fresh install: just the default browser slot, named "My boards"', () => {
    const { spaces, activeId } = migrateLegacy({ activeSlot: null, folder: null, repos: [] }, NOW)
    expect(spaces).toEqual([{ id: DEFAULT_SLOT, name: 'My boards', store: { kind: 'browser', slot: DEFAULT_SLOT }, addedAt: NOW }])
    expect(activeId).toBe(DEFAULT_SLOT)
  })

  test('every remembered repo becomes a space with its remote and key, newest first after the active one', () => {
    const { spaces, activeId } = migrateLegacy(
      {
        activeSlot: 'peeponote:github.com_a_one',
        folder: null,
        repos: [
          { url: 'https://github.com/a/two.git', token: 't2', slot: 'peeponote:github.com_a_two', lastUsed: 5 },
          { url: 'https://github.com/a/one.git', token: 't1', slot: 'peeponote:github.com_a_one', lastUsed: 9 },
          { url: 'https://github.com/a/three.git', token: 't3', slot: 'peeponote:github.com_a_three', lastUsed: 7 },
        ],
      },
      NOW,
    )
    expect(activeId).toBe('peeponote:github.com_a_one')
    expect(spaces.map((s) => s.name)).toEqual(['one', 'three', 'two'])
    expect(spaces[0]).toEqual({
      id: 'peeponote:github.com_a_one',
      name: 'one',
      store: { kind: 'browser', slot: 'peeponote:github.com_a_one' },
      remote: 'https://github.com/a/one.git',
      token: 't1',
      addedAt: NOW,
    })
  })

  test('the default slot stays listed next to remembered repos, without duplicates', () => {
    const { spaces } = migrateLegacy(
      { activeSlot: null, folder: null, repos: [{ url: 'https://github.com/a/x.git', token: '', slot: 'peeponote:github.com_a_x', lastUsed: 1 }] },
      NOW,
    )
    expect(spaces.map((s) => s.id)).toEqual([DEFAULT_SLOT, 'peeponote:github.com_a_x'])
    expect(spaces[1].token).toBeUndefined() // an empty key is not a key
  })

  test('a stored folder comes first and is the one that opens', () => {
    const { spaces, activeId } = migrateLegacy({ activeSlot: null, folder: 'vampire', repos: [] }, NOW)
    expect(activeId).toBe(LEGACY_FOLDER_KEY)
    expect(spaces[0]).toEqual({ id: LEGACY_FOLDER_KEY, name: 'vampire', store: { kind: 'folder', handleKey: LEGACY_FOLDER_KEY }, addedAt: NOW })
    expect(spaces[1].id).toBe(DEFAULT_SLOT)
  })
})

describe('newBrowserSpace', () => {
  test('gets its own slot, named after the id', () => {
    const s = newBrowserSpace('Thesis', 'abc123', NOW)
    expect(s).toEqual({ id: 'peeponote-space-abc123', name: 'Thesis', store: { kind: 'browser', slot: 'peeponote-space-abc123' }, addedAt: NOW })
    expect(spaceId(s.store)).toBe(s.id)
  })
})

describe('list edits', () => {
  const list = [browser('a', { remote: 'https://github.com/x/a.git' }), browser('b')]

  test('spaceForRemote finds the space by its remote, however typed', () => {
    expect(spaceForRemote(list, 'https://github.com/X/a')?.id).toBe('a')
    expect(spaceForRemote(list, 'https://github.com/x/zzz')).toBeUndefined()
  })
  test('upsert replaces by id in place, or appends', () => {
    expect(upsertSpace(list, browser('a', { name: 'renamed' })).map((s) => s.name)).toEqual(['renamed', 'b'])
    expect(upsertSpace(list, browser('c')).map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })
  test('patch changes only the named space, and can clear a remote', () => {
    const next = patchSpace(list, 'a', { remote: undefined, name: 'A' })
    expect(next[0].remote).toBeUndefined()
    expect(next[0].name).toBe('A')
    expect(next[1]).toBe(list[1])
  })
  test('patch of an unknown id changes nothing', () => expect(patchSpace(list, 'zzz', { name: 'x' })).toEqual(list))
  test('remove', () => expect(removeSpace(list, 'a').map((s) => s.id)).toEqual(['b']))
  test('edits never mutate the input', () => {
    const copy = JSON.parse(JSON.stringify(list))
    upsertSpace(list, browser('c'))
    patchSpace(list, 'a', { name: 'x' })
    removeSpace(list, 'a')
    expect(list).toEqual(copy)
  })
})

describe('spaceTitle', () => {
  test('a real workspace name wins', () => expect(spaceTitle('Vampire', 'Home', 'vampire-game')).toBe('Vampire'))
  test('the default workspace name falls through to the root board', () => expect(spaceTitle('peeponote', 'Game design', 'x')).toBe('Game design'))
  test('both defaults fall through to what we knew it as', () => expect(spaceTitle('peeponote', 'Home', 'vampire-game')).toBe('vampire-game'))
  test('with nothing else known, the root board name still beats "Untitled"', () => expect(spaceTitle(undefined, 'Home', '')).toBe('Home'))
  test('nothing at all', () => expect(spaceTitle('', '', '')).toBe('Untitled'))
  test('whitespace does not count as a name', () => expect(spaceTitle('  ', 'Ideas', 'x')).toBe('Ideas'))
})

describe('uniqueName', () => {
  const list = [browser('a', { name: 'Ideas' }), browser('b', { name: 'ideas 2' })]
  test('free names stay', () => expect(uniqueName(list, 'Thesis')).toBe('Thesis'))
  test('taken names get the next free number, case-insensitively', () => expect(uniqueName(list, 'ideas')).toBe('ideas 3'))
  test('blank becomes "New board"', () => expect(uniqueName([], '  ')).toBe('New board'))
})
