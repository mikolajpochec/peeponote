import { describe, expect, test } from 'bun:test'
import { API_FILE_LIMIT, FileTooLargeError, GIT_FILE_LIMIT } from './githubApi'

const commit = { oid: 'b46ab27c0ffee00000000000000000000000000', message: 'Add slide kick-off, shaft section and town rooftop run\n\nbody' }

describe('FileTooLargeError', () => {
  test('limits match what GitHub was measured to accept', () => {
    expect(GIT_FILE_LIMIT).toBe(100 * 1024 * 1024)
    expect(API_FILE_LIMIT).toBeLessThan(GIT_FILE_LIMIT)
  })

  test('over the git limit: names the file, its size, the commit and the way out', () => {
    const e = new FileTooLargeError('game/assets/models/hoglin/hoglin.sfproj', 188433753, 'git', commit)
    expect(e.message).toContain('game/assets/models/hoglin/hoglin.sfproj')
    expect(e.message).toContain('180 MB')
    expect(e.message).toContain('100 MB')
    expect(e.message).toContain('b46ab27')
    expect(e.message).toContain('Add slide kick-off, shaft section and town rooftop run')
    expect(e.message).not.toContain('body')
    expect(e.message).toMatch(/LFS/)
  })

  test('over the API limit only: points at git over HTTP', () => {
    const e = new FileTooLargeError('game/big.blend', 45 * 1024 * 1024, 'api', commit)
    expect(e.message).toContain('game/big.blend')
    expect(e.message).toContain('45 MB')
    expect(e.message).toContain('git over HTTP')
    expect(e.limit).toBe('api')
  })
})

describe('ghPush and files GitHub refuses', () => {
  test('a file the API calls too large stops the push with its path and commit', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises')
    const nodeFs = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const git = (await import('isomorphic-git')).default
    const { ghPush } = await import('./githubApi')
    const dir = await mkdtemp(`${tmpdir()}/pn-push-`)
    const realFetch = globalThis.fetch
    try {
      await git.init({ fs: nodeFs, dir, defaultBranch: 'main' })
      nodeFs.mkdirSync(`${dir}/game/models`, { recursive: true })
      nodeFs.writeFileSync(`${dir}/game/models/hoglin.sfproj`, 'pretend this is huge')
      await git.add({ fs: nodeFs, dir, filepath: '.' })
      const oid = await git.commit({ fs: nodeFs, dir, message: 'Add the hoglin project', author: { name: 'a', email: 'a@b.c' } })
      const calls: string[] = []
      globalThis.fetch = (async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`)
        if (String(url).endsWith('/git/blobs') && init?.method === 'POST')
          return new Response(JSON.stringify({ message: 'Sorry, your input was too large to process. Consider creating the blob in a local clone of the repository and then pushing it to GitHub.' }), { status: 422 })
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
      }) as typeof fetch
      const fs = { kind: 'opfs', label: 'test', dir, promises: nodeFs.promises } as unknown as Parameters<typeof ghPush>[0]
      const err = await ghPush(fs, { owner: 'o', repo: 'r', branch: 'main', token: 't' }).then(
        () => null,
        (e: unknown) => e,
      )
      expect(err).toBeInstanceOf(FileTooLargeError)
      const e = err as FileTooLargeError
      expect(e.path).toBe('game/models/hoglin.sfproj')
      expect(e.limit).toBe('api')
      expect(e.message).toContain(oid.slice(0, 7))
      expect(e.message).toContain('Add the hoglin project')
      expect(calls.some((c) => c.includes('/git/refs') && c.startsWith('POST'))).toBe(false)
    } finally {
      globalThis.fetch = realFetch
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('ghPush when GitHub will not move the branch', () => {
  /** a repo with two commits, the first already on GitHub; `patch` answers each attempt to move the branch */
  async function push(patch: (attempt: number, setRemote: (sha: string) => void, local: string) => Response, force = false) {
    const { mkdtemp, rm } = await import('node:fs/promises')
    const nodeFs = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const git = (await import('isomorphic-git')).default
    const { ghPush } = await import('./githubApi')
    const dir = await mkdtemp(`${tmpdir()}/pn-ref-`)
    const realFetch = globalThis.fetch
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    try {
      const author = { name: 'a', email: 'a@b.c' }
      await git.init({ fs: nodeFs, dir, defaultBranch: 'main' })
      nodeFs.writeFileSync(`${dir}/a.txt`, 'a')
      await git.add({ fs: nodeFs, dir, filepath: 'a.txt' })
      const first = await git.commit({ fs: nodeFs, dir, message: 'one', author })
      const local = await git.commit({ fs: nodeFs, dir, message: 'two', author })
      const { commit } = await git.readCommit({ fs: nodeFs, dir, oid: first })
      let remote = first
      let attempts = 0
      globalThis.fetch = (async (url: string, init?: RequestInit) => {
        const path = String(url).replace('https://api.github.com/repos/o/r', '')
        const method = init?.method ?? 'GET'
        if (method === 'PATCH') return patch(++attempts, (sha) => (remote = sha), local)
        if (method === 'POST' && path === '/git/commits') return json({ sha: local }, 201)
        if (path.startsWith('/git/ref/')) return json({ object: { sha: remote } })
        if (path.startsWith('/git/commits/')) return json({ tree: { sha: commit.tree } })
        if (path.startsWith('/git/trees/')) return json({ tree: [] })
        return json({ message: `unexpected ${method} ${path}` }, 500)
      }) as typeof fetch
      const fs = { kind: 'opfs', label: 'test', dir, promises: nodeFs.promises } as unknown as Parameters<typeof ghPush>[0]
      const result = await ghPush(fs, { owner: 'o', repo: 'r', branch: 'main', token: 't' }, undefined, force).catch((e: unknown) => e)
      const tracked = await git.resolveRef({ fs: nodeFs, dir, ref: 'refs/remotes/origin/main' }).catch(() => null)
      return { result, attempts, tracked, local }
    } finally {
      globalThis.fetch = realFetch
      await rm(dir, { recursive: true, force: true })
    }
  }
  const refused = (message = 'Reference cannot be updated') => new Response(JSON.stringify({ message }), { status: 422 })

  test('another push already put the same commit there: shared', async () => {
    const r = await push((_n, setRemote, local) => (setRemote(local), refused()))
    expect(r.result).toEqual({ pushed: 1 })
    expect(r.attempts).toBe(1)
    expect(r.tracked).toBe(r.local)
  })

  test('someone else moved the branch: fetch and combine', async () => {
    const r = await push((_n, setRemote) => (setRemote('f'.repeat(40)), refused()))
    expect((r.result as Error).name).toBe('NotFastForwardError')
  })

  test('GitHub is busy with the branch for a moment: tries again', async () => {
    const r = await push((n) => (n === 1 ? refused() : new Response('{}')))
    expect(r.result).toEqual({ pushed: 1 })
    expect(r.attempts).toBe(2)
  })

  test('GitHub keeps refusing a branch nobody moved: its own message comes out', async () => {
    const r = await push(() => refused())
    expect((r.result as Error).message).toBe('Reference cannot be updated')
    expect(r.attempts).toBe(4)
  }, 15_000)

  test('a refusal that is not about a race is not retried', async () => {
    const r = await push(() => refused('Repository rule violations found'))
    expect((r.result as Error).message).toBe('Repository rule violations found')
    expect(r.attempts).toBe(1)
  })
})
