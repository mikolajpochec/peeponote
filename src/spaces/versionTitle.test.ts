import { describe, expect, test } from 'bun:test'
import { versionTitle } from './versionTitle'

const names = { a1: 'Ideas', b2: 'Story', c3: 'Levels', d4: 'Music' }
const none = { added: [], modified: [], deleted: [] }

describe('versionTitle', () => {
  test('one changed board', () => expect(versionTitle({ ...none, modified: ['boards/a1.json'] }, names)).toBe('Changed Ideas'))
  test('two', () => expect(versionTitle({ ...none, modified: ['boards/a1.json', 'boards/b2.json'] }, names)).toBe('Changed Ideas and Story'))
  test('more than two', () =>
    expect(versionTitle({ ...none, modified: ['boards/a1.json', 'boards/b2.json', 'boards/c3.json', 'boards/d4.json'] }, names)).toBe('Changed Ideas, Story and 2 more'))
  test('under a prefix', () => expect(versionTitle({ ...none, modified: ['board/boards/a1.json'] }, names)).toBe('Changed Ideas'))
  test('a new board, named', () => expect(versionTitle({ ...none, added: ['boards/b2.json'], modified: ['boards/a1.json'] }, names)).toBe('New board Story, changed Ideas'))
  test('a removed board has no name left', () => expect(versionTitle({ ...none, deleted: ['boards/zz.json'] }, names)).toBe('Removed a board'))
  test('two removed', () => expect(versionTitle({ ...none, deleted: ['boards/zz.json', 'boards/yy.json'] }, names)).toBe('Removed 2 boards'))
  test('files', () => {
    expect(versionTitle({ ...none, added: ['assets/ab-cat.png'], modified: ['boards/a1.json'] }, names)).toBe('Changed Ideas, added a file')
    expect(versionTitle({ ...none, added: ['assets/1-x.png', 'assets/2-y.png'] }, names)).toBe('Added 2 files')
    expect(versionTitle({ ...none, deleted: ['assets/1-x.png'] }, names)).toBe('Removed a file')
    // a big file kept in parts is still one file
    expect(versionTitle({ ...none, added: ['assets/1-film.mov.part-001', 'assets/1-film.mov.part-002', 'assets/2-y.png'] }, names)).toBe('Added 2 files')
    expect(versionTitle({ ...none, deleted: ['assets/1-film.mov.part-001', 'assets/1-film.mov.part-002'] }, names)).toBe('Removed a file')
  })
  test('settings only', () => expect(versionTitle({ ...none, modified: ['peeponote.json'] }, names)).toBe('Board settings'))
  test('settings with a board change: the board is what matters', () =>
    expect(versionTitle({ ...none, modified: ['peeponote.json', 'boards/a1.json'] }, names)).toBe('Changed Ideas'))
  test('an unknown board id is still a board', () => expect(versionTitle({ ...none, modified: ['boards/qq.json'] }, names)).toBe('Changed a board'))
  test('an empty name is "Untitled"', () => expect(versionTitle({ ...none, modified: ['boards/e5.json'] }, { e5: '' })).toBe('Changed Untitled'))
  test('nothing recognisable', () => {
    expect(versionTitle({ ...none, modified: ['README.md'] }, names)).toBe('Changes')
    expect(versionTitle(none, names)).toBe('Changes')
  })
})
