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
