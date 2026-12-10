import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseOpenRequest } from '../src/nav/openRequest'

// every test starts a process or two, which takes seconds on a busy machine
setDefaultTimeout(60_000)

const CLI = join(import.meta.dir, 'peepo.mjs')
let tmp = ''
let game = ''
let board = ''

function run(args: string[], cwd = game, env: Record<string, string> = {}) {
  const r = Bun.spawnSync(['node', CLI, ...args], { cwd, env: { ...process.env, PEEPO_APP: '', PEEPO_BROWSER: '', ...env } })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}
const json = (p: string, v: unknown) => writeFileSync(p, JSON.stringify(v))
const sh = (cwd: string, ...cmd: string[]) => Bun.spawnSync(cmd, { cwd })

function workspace(dir: string, rootId: string, name: string) {
  mkdirSync(join(dir, 'boards'), { recursive: true })
  json(join(dir, 'peeponote.json'), { version: 1, name, rootBoardId: rootId })
  const todo = {
    id: 'todo1', type: 'todo', x: 0, y: 0, w: 1, h: 1, z: 1, title: 'This week',
    items: [{ id: 'i1', text: 'Draw **Dracula**', done: false }, { id: 'i2', text: 'Name the village', done: true }],
  }
  json(join(dir, 'boards', `${rootId}.json`), { id: rootId, name: 'Home', parentId: null, createdAt: '', cards: [{ id: 'k1', type: 'board', boardId: `${rootId}lore`, x: 0, y: 0, w: 1, h: 1, z: 1 }], connectors: [] })
  json(join(dir, 'boards', `${rootId}lore.json`), { id: `${rootId}lore`, name: 'Lore', parentId: rootId, createdAt: '', cards: [todo], connectors: [] })
}

beforeAll(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'peepo-')))
  game = join(tmp, 'My game')
  board = join(game, 'board')
  mkdirSync(join(game, 'src'), { recursive: true })
  workspace(board, 'aaa', 'Vampires')
  sh(game, 'git', 'init', '-q')
  sh(game, 'git', 'remote', 'add', 'origin', 'https://github.com/a/vampire.git')
  workspace(join(tmp, 'plain'), 'bbb', 'Plain')
  mkdirSync(join(tmp, 'nothing'))
})
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

/** `open --print` → the address, and what the app reads out of it */
function opened(args: string[], cwd?: string, env?: Record<string, string>) {
  const r = run(['open', '--print', ...args], cwd, env)
  expect(r.err).toBe('')
  expect(r.code).toBe(0)
  const url = r.out.trim()
  return { url, req: parseOpenRequest(url.slice(url.indexOf('#'))) }
}

describe('peepo open', () => {
  test('the workspace you are in, at its home board', () => {
    const { url, req } = opened([])
    expect(url).toStartWith('https://mikolajpochec.github.io/peeponote/#/open?')
    expect(req).toEqual({ rootId: 'aaa', boardId: 'aaa', remote: 'https://github.com/a/vampire.git', dir: game })
  })
  test('from deeper inside the project', () => expect(opened([], join(game, 'src')).req!.rootId).toBe('aaa'))
  test('a board by name', () => expect(opened(['lore']).req!.boardId).toBe('aaalore'))
  test('a board by peepo:// path', () => expect(opened(['peepo://Home/Lore']).req!.boardId).toBe('aaalore'))
  test('a card', () => expect(opened(['peepo://Home/Lore/todo1']).req).toMatchObject({ boardId: 'aaalore', cardId: 'todo1' }))
  test('a folder elsewhere, by path', () => expect(opened([join(tmp, 'plain')], join(tmp, 'nothing')).req).toEqual({ rootId: 'bbb', boardId: 'bbb', dir: join(tmp, 'plain') }))
  test('a relative path', () => expect(opened(['../plain'], join(tmp, 'nothing')).req!.rootId).toBe('bbb'))
  test('a path and a board in it', () => expect(opened([join(tmp, 'plain'), 'lore'], join(tmp, 'nothing')).req!.boardId).toBe('bbblore'))
  test('--root works too', () => expect(opened(['--root', join(tmp, 'plain'), 'Lore']).req!.boardId).toBe('bbblore'))
  test('the folder is the git project, the one to pick in the browser', () => expect(opened(['--root', board]).req!.dir).toBe(game))
  test('a key inside the remote never travels', () => {
    sh(game, 'git', 'remote', 'set-url', 'origin', 'https://me:ghp_secret@github.com/a/vampire.git')
    const { url, req } = opened([])
    sh(game, 'git', 'remote', 'set-url', 'origin', 'https://github.com/a/vampire.git')
    expect(url).not.toContain('ghp_secret')
    expect(req!.remote).toBe('https://github.com/a/vampire.git')
  })
  test('an ssh remote reads as its https address', () => {
    sh(game, 'git', 'remote', 'set-url', 'origin', 'git@github.com:a/vampire.git')
    const { req } = opened([])
    sh(game, 'git', 'remote', 'set-url', 'origin', 'https://github.com/a/vampire.git')
    expect(req!.remote).toBe('https://github.com/a/vampire.git')
  })
  test('the home folder is written as ~', () => expect(opened([], game, { HOME: tmp, USERPROFILE: tmp }).req!.dir).toBe('~/My game'))
  test('another copy of the app: --app, or PEEPO_APP', () => {
    expect(opened(['--app', 'http://localhost:5199']).url).toStartWith('http://localhost:5199/#/open?')
    expect(opened([], game, { PEEPO_APP: 'http://localhost:5298/x/' }).url).toStartWith('http://localhost:5298/x/#/open?')
  })
  test('an app address that is not a web page is refused', () => {
    const r = run(['open', '--print', '--app', 'file:///etc/passwd'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('--app')
  })
  test('a board that does not exist', () => {
    const r = run(['open', '--print', 'nope'])
    expect(r.code).toBe(2)
    expect(r.err).toContain('not found: nope')
  })
  test('a path with no boards in it', () => {
    const r = run(['open', '--print', join(tmp, 'nothing')])
    expect(r.code).toBe(1)
    expect(r.err).toContain('nothing')
  })
})

describe('peepo workspaces', () => {
  test('every workspace below a folder', () => {
    const { out, code } = run(['workspaces', tmp])
    expect(code).toBe(0)
    expect(out).toContain('Vampires')
    expect(out).toContain(board)
    expect(out).toContain('Plain')
    expect(out).toContain('2 boards')
  })
  test('none', () => expect(run(['workspaces', join(tmp, 'nothing')]).out).toContain('no workspaces'))
})

describe('peepo todo', () => {
  test('what is left to do, with addresses', () => {
    const { out } = run(['todo'])
    expect(out).toContain('[ ] Draw Dracula')
    expect(out).toContain('peepo://Home/Lore/todo1')
    expect(out).not.toContain('Name the village')
  })
  test('--all adds what is done', () => expect(run(['todo', '--all']).out).toContain('[x] Name the village'))
  test('on one board', () => expect(run(['todo', 'peepo://Home']).out).toContain('nothing to do'))
})

describe('help', () => {
  test('help, --help and -h, anywhere', () => {
    for (const a of ['help', '--help', '-h']) {
      const r = run([a], join(tmp, 'nothing'))
      expect(r.code).toBe(0)
      expect(r.out).toContain('peepo open')
    }
  })
  test('an option nobody knows is an error, not a board name', () => {
    const r = run(['open', '--print', '--nope'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('--nope')
  })
  test('tree still works, and is the default', () => {
    expect(run(['tree']).out).toContain('Lore')
    expect(run([]).out).toBe(run(['tree']).out)
  })
})
