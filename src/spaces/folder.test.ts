import { describe, expect, test } from 'bun:test'
import { judgeFolder } from './folder'

const empty = { workspaces: [], isRepo: false, hasFiles: false }

describe('a folder you picked yourself', () => {
  test('a workspace with history opens', () => expect(judgeFolder({ workspaces: [{ dir: '', rootId: 'r' }], isRepo: true, hasFiles: true })).toEqual({ kind: 'open' }))
  test('a project with the workspace inside opens', () => expect(judgeFolder({ workspaces: [{ dir: 'board', rootId: 'r' }], isRepo: true, hasFiles: true })).toEqual({ kind: 'open' }))
  test('boards without history: asks, it may be a part of a bigger project', () =>
    expect(judgeFolder({ workspaces: [{ dir: '', rootId: 'r' }], isRepo: false, hasFiles: true })).toEqual({ kind: 'ask-nested' }))
  test('an empty folder starts one', () => expect(judgeFolder(empty)).toEqual({ kind: 'start' }))
  test('a folder of other things asks first', () => expect(judgeFolder({ ...empty, hasFiles: true })).toEqual({ kind: 'ask-start' }))
  test('an empty repo starts one', () => expect(judgeFolder({ ...empty, isRepo: true })).toEqual({ kind: 'start' }))
})

describe('a folder asked for by `peepo open`', () => {
  test('it is the one', () => expect(judgeFolder({ workspaces: [{ dir: 'board', rootId: 'r' }], isRepo: true, hasFiles: true }, 'r')).toEqual({ kind: 'open', dir: 'board' }))
  test('one of several', () =>
    expect(judgeFolder({ workspaces: [{ dir: 'a', rootId: 'q' }, { dir: 'b', rootId: 'r' }], isRepo: true, hasFiles: true }, 'r')).toEqual({ kind: 'open', dir: 'b' }))
  test('only the inner folder was picked', () => expect(judgeFolder({ workspaces: [{ dir: '', rootId: 'r' }], isRepo: false, hasFiles: true }, 'r')).toEqual({ kind: 'ask-nested', dir: '' }))
  test('another workspace', () => expect(judgeFolder({ workspaces: [{ dir: '', rootId: 'q' }], isRepo: true, hasFiles: true }, 'r')).toEqual({ kind: 'other' }))
  test('no boards at all: never starts one', () => {
    expect(judgeFolder(empty, 'r')).toEqual({ kind: 'other' })
    expect(judgeFolder({ ...empty, hasFiles: true }, 'r')).toEqual({ kind: 'other' })
  })
  test('a workspace whose file could not be read is not it', () => expect(judgeFolder({ workspaces: [{ dir: '' }], isRepo: true, hasFiles: true }, 'r')).toEqual({ kind: 'other' }))
})
