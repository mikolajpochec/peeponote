import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import * as nodeFs from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { gunzipSync } from 'node:zlib'
import git from 'isomorphic-git'
import type { PeepoFS } from '../fs'
import { findBigFiles, shrinkBigFiles } from './bigFiles'

let dir = ''
let fs: PeepoFS
const author = { name: 'Mik', email: 'm@x.y', timestamp: 1765000000, timezoneOffset: -60 }

const bytes = (n: number, seed = 1) => {
  const b = new Uint8Array(n)
  for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 0xff
  return b
}
const write = (path: string, data: Uint8Array | string) => {
  nodeFs.mkdirSync(`${dir}/${path.split('/').slice(0, -1).join('/')}`, { recursive: true })
  nodeFs.writeFileSync(`${dir}/${path}`, data)
}
const commit = async (message: string, paths: string[]) => {
  for (const p of paths) await git.add({ fs: nodeFs, dir, filepath: p })
  return git.commit({ fs: nodeFs, dir, message, author })
}
const readAt = async (ref: string, filepath: string) => {
  try {
    return (await git.readBlob({ fs: nodeFs, dir, oid: ref, filepath })).blob
  } catch {
    return null
  }
}
const filesAt = async (ref: string) => (await git.listFiles({ fs: nodeFs, dir, ref })).sort()

beforeEach(async () => {
  dir = await mkdtemp(`${tmpdir()}/pn-big-`)
  fs = { kind: 'opfs', label: 'test', dir, promises: nodeFs.promises } as unknown as PeepoFS
  await git.init({ fs: nodeFs, dir, defaultBranch: 'main' })
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** base (shared) → c1 adds a big model → c2 edits a small file (the model rides along unchanged) */
async function history() {
  write('README.md', 'hi')
  write('old/huge.bin', bytes(5000, 9))
  const base = await commit('Start', ['README.md', 'old/huge.bin'])
  write('game/models/hoglin.sfproj', bytes(2500, 3))
  write('game/a.txt', 'small')
  const c1 = await commit('Add the hoglin\n\nwith a body', ['game/models/hoglin.sfproj', 'game/a.txt'])
  write('game/a.txt', 'small, edited')
  const c2 = await commit('Edit a', ['game/a.txt'])
  return { base, c1, c2 }
}

describe('findBigFiles', () => {
  test('lists files over the limit in unshared versions, once, with the first version holding them', async () => {
    const { base, c1, c2 } = await history()
    const found = await findBigFiles(fs, c2, base, 1000)
    expect(found).toEqual([
      { path: 'game/models/hoglin.sfproj', size: 2500, oid: expect.any(String), commit: { oid: c1, message: 'Add the hoglin\n\nwith a body\n' } },
    ])
  })

  test('nothing over the limit: empty', async () => {
    const { base, c2 } = await history()
    expect(await findBigFiles(fs, c2, base, 10_000)).toEqual([])
  })

  test('empty remote: everything counts, the old big file too', async () => {
    const { c2 } = await history()
    expect((await findBigFiles(fs, c2, null, 1000)).map((f) => f.path).sort()).toEqual(['game/models/hoglin.sfproj', 'old/huge.bin'])
  })
})

describe('shrinkBigFiles', () => {
  test('split: unshared versions hold parts instead, bytes join back, the rest stays', async () => {
    const { base, c2 } = await history()
    const found = await findBigFiles(fs, c2, base, 1000)
    const r = await shrinkBigFiles(fs, c2, base, found, 'split', 1000)
    expect(r.replaced).toEqual([{ path: 'game/models/hoglin.sfproj', into: ['game/models/hoglin.sfproj.part-001', 'game/models/hoglin.sfproj.part-002', 'game/models/hoglin.sfproj.part-003'] }])
    expect(await git.resolveRef({ fs: nodeFs, dir, ref: 'main' })).toBe(r.head)
    const log = await git.log({ fs: nodeFs, dir, ref: r.head })
    expect(log.map((c) => c.commit.message)).toEqual(['Edit a\n', 'Add the hoglin\n\nwith a body\n', 'Start\n'])
    expect(log[2].oid).toBe(base)
    expect(log[0].commit.author).toEqual(author)
    for (const c of log.slice(0, 2)) {
      expect(await readAt(c.oid, 'game/models/hoglin.sfproj')).toBeNull()
      const parts = await Promise.all([1, 2, 3].map((i) => readAt(c.oid, `game/models/hoglin.sfproj.part-00${i}`)))
      expect(parts.map((p) => p?.length)).toEqual([1000, 1000, 500])
      expect(Buffer.concat(parts.map((p) => Buffer.from(p!)))).toEqual(Buffer.from(bytes(2500, 3)))
    }
    expect(new TextDecoder().decode((await readAt(r.head, 'game/a.txt'))!)).toBe('small, edited')
    expect(new TextDecoder().decode((await readAt(r.head, '.gitignore'))!)).toContain('/game/models/hoglin.sfproj\n')
    expect(await findBigFiles(fs, r.head, base, 1000)).toEqual([])
  })

  test('split: the working tree is clean afterwards and the whole file is still on disk', async () => {
    const { base, c2 } = await history()
    const r = await shrinkBigFiles(fs, c2, base, await findBigFiles(fs, c2, base, 1000), 'split', 1000)
    expect(nodeFs.readFileSync(`${dir}/game/models/hoglin.sfproj`).length).toBe(2500)
    expect(nodeFs.readFileSync(`${dir}/game/models/hoglin.sfproj.part-003`).length).toBe(500)
    const matrix = await git.statusMatrix({ fs: nodeFs, dir })
    const unclean = matrix.filter(([, h, w, s]) => !(h === 1 && w === 1 && s === 1)).map(([f]) => f)
    expect(unclean).toEqual([])
    expect(await filesAt(r.head)).toEqual(await filesAt('HEAD'))
  })

  test('compress: a gzip of the file, in parts only when still too big', async () => {
    const { base, c2 } = await history()
    const found = await findBigFiles(fs, c2, base, 1000)
    const r = await shrinkBigFiles(fs, c2, base, found, 'compress', 1000)
    expect(r.replaced).toEqual([{ path: 'game/models/hoglin.sfproj', into: ['game/models/hoglin.sfproj.gz'] }])
    const gz = await readAt(r.head, 'game/models/hoglin.sfproj.gz')
    expect(Buffer.from(gunzipSync(gz!))).toEqual(Buffer.from(bytes(2500, 3)))

    // random bytes don't shrink: the gzip itself goes in parts
    write('game/noise.bin', crypto.getRandomValues(new Uint8Array(3000)))
    const c3 = await commit('Noise', ['game/noise.bin'])
    const r2 = await shrinkBigFiles(fs, c3, r.head, await findBigFiles(fs, c3, r.head, 1000), 'compress', 1000)
    expect(r2.replaced[0].into[0]).toBe('game/noise.bin.gz.part-001')
    expect(r2.replaced[0].into.length).toBeGreaterThanOrEqual(3)
  })
})
