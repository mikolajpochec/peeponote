import { describe, expect, test } from 'bun:test'
import { PART_SIZE, SPLIT_OVER, assetFiles, needsSplit, partPath, readAsset, wholePath } from './assetParts'

const bytes = (n: number, seed = 1) => {
  const b = new Uint8Array(n)
  for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 0xff
  return b
}

/** a fake file system: path → bytes, missing paths fail like a real read */
const store = (files: { path: string; bytes: Uint8Array }[]) => {
  const m = new Map(files.map((f) => [f.path, f.bytes]))
  return async (p: string) => {
    const b = m.get(p)
    if (!b) throw new Error(`ENOENT: ${p}`)
    return b
  }
}

describe('parts', () => {
  test('stays under what the GitHub API accepts', () => {
    expect(PART_SIZE).toBeLessThanOrEqual(40 * 1024 * 1024)
    expect(PART_SIZE).toBeGreaterThanOrEqual(8 * 1024 * 1024)
  })

  test('part names are numbered from 001 next to the whole file', () => {
    expect(partPath('assets/ab-film.mov', 0)).toBe('assets/ab-film.mov.part-001')
    expect(partPath('assets/ab-film.mov', 11)).toBe('assets/ab-film.mov.part-012')
  })

  test('wholePath maps a part to its file and leaves other names alone', () => {
    expect(wholePath('assets/ab-film.mov.part-003')).toBe('assets/ab-film.mov')
    expect(wholePath('ab-film.mov.part-120')).toBe('ab-film.mov')
    expect(wholePath('assets/ab-cat.png')).toBe('assets/ab-cat.png')
    expect(wholePath('assets/ab-notes.part-one.txt')).toBe('assets/ab-notes.part-one.txt')
  })

  test('a small file is written whole', () => {
    const b = bytes(1000)
    expect(assetFiles('assets/a-x.png', b)).toEqual([{ path: 'assets/a-x.png', bytes: b }])
    const edge = bytes(PART_SIZE)
    expect(assetFiles('assets/a-y.bin', edge).map((f) => f.path)).toEqual(['assets/a-y.bin'])
  })

  test('a big file is written in parts no bigger than PART_SIZE', () => {
    const b = bytes(PART_SIZE * 2 + 5)
    const files = assetFiles('assets/a-film.mov', b)
    expect(files.map((f) => f.path)).toEqual(['assets/a-film.mov.part-001', 'assets/a-film.mov.part-002', 'assets/a-film.mov.part-003'])
    expect(files.map((f) => f.bytes.length)).toEqual([PART_SIZE, PART_SIZE, 5])
  })

  test('reading a whole file returns it', async () => {
    const b = bytes(10)
    expect(await readAsset(store([{ path: 'assets/a-x.png', bytes: b }]), 'assets/a-x.png')).toEqual(b)
  })

  test('reading a file kept in parts joins them back', async () => {
    const b = bytes(PART_SIZE + 123, 7)
    const got = await readAsset(store(assetFiles('assets/a-film.mov', b)), 'assets/a-film.mov')
    expect(got.length).toBe(b.length)
    expect(got).toEqual(b)
  })

  test('a missing file fails with the original error', async () => {
    await expect(readAsset(store([]), 'assets/a-gone.png')).rejects.toThrow('ENOENT: assets/a-gone.png')
  })

  test('a whole file already stored is split only when the API would refuse it', () => {
    expect(SPLIT_OVER).toBeGreaterThanOrEqual(PART_SIZE)
    expect(SPLIT_OVER).toBeLessThanOrEqual(40 * 1024 * 1024)
    expect(needsSplit('ab-film.mov', 360 * 1024 * 1024)).toBe(true)
    expect(needsSplit('ab-film.mov', SPLIT_OVER + 1)).toBe(true)
    expect(needsSplit('ab-model.obj', SPLIT_OVER)).toBe(false)
    expect(needsSplit('ab-model.obj', 20 * 1024 * 1024)).toBe(false)
    expect(needsSplit('ab-film.mov.part-001', SPLIT_OVER + 1)).toBe(false)
  })
})
