import { describe, expect, test } from 'bun:test'
import { saveStatus, type StatusInput } from './status'

const local: StatusInput = { remote: false, dirty: false, pendingSync: false, online: true, keyExpired: false, canWrite: true, signedIn: false, busy: null, viewing: false }
const shared: StatusInput = { ...local, remote: true, signedIn: true }

describe('a board on this device only', () => {
  test('says it is saved, with no button, even with fresh edits', () => {
    for (const dirty of [false, true]) {
      const s = saveStatus({ ...local, dirty })
      expect(s.kind).toBe('saved-here')
      expect(s.label).toBe('Saved on this device')
      expect(s.action).toBeNull()
      expect(s.tone).toBe('quiet')
    }
  })
  test('while a version is being written', () => expect(saveStatus({ ...local, busy: 'saving' }).kind).toBe('saving'))
  test('offline changes nothing for it', () => expect(saveStatus({ ...local, online: false }).kind).toBe('saved-here'))
})

describe('a board shared on GitHub', () => {
  test('up to date: no button', () => {
    const s = saveStatus(shared)
    expect(s.kind).toBe('up-to-date')
    expect(s.action).toBeNull()
  })
  test('edits: Save, and it asks for attention', () => {
    const s = saveStatus({ ...shared, dirty: true })
    expect(s.kind).toBe('changes')
    expect(s.label).toBe('Not shared yet')
    expect(s.action).toBe('save')
    expect(s.tone).toBe('attention')
  })
  test('saved but not sent: Send', () => {
    const s = saveStatus({ ...shared, pendingSync: true })
    expect(s.kind).toBe('waiting')
    expect(s.action).toBe('send')
  })
  test('offline with edits: still Save (it waits here), labelled offline', () => {
    const s = saveStatus({ ...shared, online: false, dirty: true })
    expect(s.kind).toBe('changes')
    expect(s.action).toBe('save')
  })
  test('offline with nothing new: says offline, no button', () => {
    const s = saveStatus({ ...shared, online: false, pendingSync: true })
    expect(s.kind).toBe('offline')
    expect(s.action).toBeNull()
  })
  test('sending', () => {
    for (const busy of ['saving', 'syncing', 'pushing', 'pulling'] as const) expect(saveStatus({ ...shared, dirty: true, busy }).kind).toBe('sending')
  })
  test('a dead key warns, and edits can still be saved here', () => {
    expect(saveStatus({ ...shared, keyExpired: true }).kind).toBe('key-expired')
    expect(saveStatus({ ...shared, keyExpired: true }).tone).toBe('warn')
    expect(saveStatus({ ...shared, keyExpired: true, dirty: true }).action).toBe('save')
    expect(saveStatus({ ...shared, keyExpired: true }).action).toBeNull()
  })
  test('no write access: read only when signed in, sign in otherwise', () => {
    expect(saveStatus({ ...shared, canWrite: false }).kind).toBe('read-only')
    expect(saveStatus({ ...shared, canWrite: false, signedIn: false }).kind).toBe('sign-in')
    expect(saveStatus({ ...shared, canWrite: false }).action).toBeNull()
  })
  test('a dead key without write access is still about the key', () => expect(saveStatus({ ...shared, canWrite: false, keyExpired: true }).kind).toBe('key-expired'))
})

test('an old version is shown: that is all the line says', () => {
  for (const base of [local, { ...shared, dirty: true }]) {
    const s = saveStatus({ ...base, viewing: true })
    expect(s.kind).toBe('history')
    expect(s.action).toBeNull()
  }
})

test('labels never use git words', () => {
  const inputs: StatusInput[] = [local, { ...local, busy: 'saving' }, shared, { ...shared, dirty: true }, { ...shared, pendingSync: true }, { ...shared, online: false }, { ...shared, busy: 'syncing' }, { ...shared, keyExpired: true }, { ...shared, canWrite: false }, { ...shared, canWrite: false, signedIn: false }, { ...local, viewing: true }]
  for (const i of inputs) {
    const s = saveStatus(i)
    expect(`${s.label} ${s.detail}`).not.toMatch(/commit|push|pull|repo|HEAD/i)
    expect(s.detail.length).toBeGreaterThan(0)
  }
})
