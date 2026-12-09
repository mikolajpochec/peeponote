/**
 * Files too big for GitHub in versions that are not shared yet.
 *
 * Requirements:
 *  - `findBigFiles` lists every file over `limit` that a push from `base` (the remote head, null = empty remote) to
 *    `head` would have to send: its path, size and the first unshared version that holds it. A file already on the
 *    remote is not listed; the same file in several versions is listed once.
 *  - `shrinkBigFiles` rewrites only those unshared versions (never `base` or anything before it), replacing each
 *    listed file by
 *      'split'    → `<path>.part-001`, `.part-002`, … (bytes unchanged, `cat <path>.part-* > <path>` joins them),
 *      'compress' → `<path>.gz` (gzip), itself in parts when still too big.
 *    Messages, authors and dates stay; the current branch moves to the new head.
 *  - the whole file stays on disk, ignored (`/<path>` in the root .gitignore, recorded in the newest version), and the
 *    replacement files are written next to it and staged, so the working tree is clean afterwards.
 */
import git, { type CommitObject, type TreeEntry } from 'isomorphic-git'
import type { PeepoFS } from '../fs'
import { PART_SIZE, partPath } from '../model/assetParts'

export interface BigFile {
  path: string
  size: number
  oid: string
  commit: { oid: string; message: string }
}

export type Shrink = 'split' | 'compress'

/** the versions a push from `base` to `head` sends, parents before children */
async function unshared(fs: PeepoFS, head: string, base: string | null): Promise<{ oid: string; commit: CommitObject }[]> {
  const dir = fs.dir
  const shared = new Set<string>()
  if (base) for (const c of await git.log({ fs, dir, ref: base })) shared.add(c.oid)
  const out: { oid: string; commit: CommitObject }[] = []
  const done = new Set<string>()
  const visit = async (oid: string) => {
    if (shared.has(oid) || done.has(oid)) return
    done.add(oid)
    const { commit } = await git.readCommit({ fs, dir, oid })
    for (const p of commit.parent) await visit(p)
    out.push({ oid, commit })
  }
  await visit(head)
  return out
}

/** every tree and file the remote already holds at `base` */
async function sharedObjects(fs: PeepoFS, base: string | null): Promise<Set<string>> {
  const known = new Set<string>()
  if (!base) return known
  const walk = async (oid: string) => {
    if (known.has(oid)) return
    known.add(oid)
    for (const e of (await git.readTree({ fs, dir: fs.dir, oid })).tree) {
      if (e.type === 'tree') await walk(e.oid)
      else known.add(e.oid)
    }
  }
  await walk((await git.readCommit({ fs, dir: fs.dir, oid: base })).commit.tree)
  return known
}

/** limit → trees and files already checked to hold nothing over it (objects never change, so this stays true) */
const fitting = new Map<number, Set<string>>()

export async function findBigFiles(fs: PeepoFS, head: string, base: string | null, limit: number): Promise<BigFile[]> {
  const known = await sharedObjects(fs, base)
  const fits = fitting.get(limit) ?? new Set<string>()
  fitting.set(limit, fits)
  const found: BigFile[] = []
  /** true when everything under `oid` is known to fit, so the tree can be skipped next time whatever the base */
  const walk = async (oid: string, prefix: string, commit: BigFile['commit']): Promise<boolean> => {
    if (fits.has(oid)) return true
    if (known.has(oid)) return false
    known.add(oid)
    let all = true
    for (const e of (await git.readTree({ fs, dir: fs.dir, oid })).tree) {
      if (e.type === 'tree') all = (await walk(e.oid, `${prefix}${e.path}/`, commit)) && all
      else if (e.type !== 'blob' || fits.has(e.oid)) continue
      else if (known.has(e.oid)) all = false
      else {
        known.add(e.oid)
        const size = (await git.readBlob({ fs, dir: fs.dir, oid: e.oid })).blob.length
        if (size > limit) {
          found.push({ path: prefix + e.path, size, oid: e.oid, commit })
          all = false
        } else fits.add(e.oid)
      }
    }
    if (all) fits.add(oid)
    return all
  }
  for (const c of await unshared(fs, head, base)) await walk(c.commit.tree, '', { oid: c.oid, message: c.commit.message })
  return found
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function chunks(bytes: Uint8Array, size: number): Uint8Array[] {
  const out: Uint8Array[] = []
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.subarray(i, i + size))
  return out
}

/** git orders tree entries by name, a folder as if it ended in "/" */
const treeKey = (e: TreeEntry) => (e.type === 'tree' ? `${e.path}/` : e.path)
const byGitOrder = (a: TreeEntry, b: TreeEntry) => (treeKey(a) < treeKey(b) ? -1 : treeKey(a) > treeKey(b) ? 1 : 0)

export async function shrinkBigFiles(
  fs: PeepoFS,
  head: string,
  base: string | null,
  files: BigFile[],
  how: Shrink,
  partSize = PART_SIZE,
): Promise<{ head: string; replaced: { path: string; into: string[] }[] }> {
  const dir = fs.dir
  const big = new Set(files.map((f) => f.oid))
  /** file oid → what stands in for it: name suffixes and their contents */
  const standIns = new Map<string, { suffix: string; oid: string; bytes: Uint8Array }[]>()
  const standInFor = async (oid: string) => {
    let s = standIns.get(oid)
    if (s) return s
    const { blob } = await git.readBlob({ fs, dir, oid })
    const body = how === 'compress' ? await gzip(blob) : blob
    const ext = how === 'compress' ? '.gz' : ''
    const pieces = how === 'compress' && body.length <= partSize ? [{ suffix: ext, bytes: body }] : chunks(body, partSize).map((bytes, i) => ({ suffix: partPath(ext, i), bytes }))
    s = await Promise.all(pieces.map(async (p) => ({ ...p, oid: await git.writeBlob({ fs, dir, blob: p.bytes }) })))
    standIns.set(oid, s)
    return s
  }

  const rewritten = new Map<string, string>()
  const rewriteTree = async (oid: string, extra?: (entries: TreeEntry[]) => Promise<TreeEntry[]>): Promise<string> => {
    if (!extra && rewritten.has(oid)) return rewritten.get(oid)!
    const entries: TreeEntry[] = []
    for (const e of (await git.readTree({ fs, dir, oid })).tree) {
      if (e.type === 'blob' && big.has(e.oid)) for (const s of await standInFor(e.oid)) entries.push({ mode: '100644', path: e.path + s.suffix, oid: s.oid, type: 'blob' })
      else if (e.type === 'tree') entries.push({ ...e, oid: await rewriteTree(e.oid) })
      else entries.push(e)
    }
    const out = await git.writeTree({ fs, dir, tree: (extra ? await extra(entries) : entries).sort(byGitOrder) })
    if (!extra) rewritten.set(oid, out)
    return out
  }

  // the newest version also ignores the whole files, which stay on disk
  const ignoreLines = files.map((f) => `/${f.path}`)
  let gitignore = ''
  const withIgnore = async (entries: TreeEntry[]) => {
    const old = entries.find((e) => e.path === '.gitignore' && e.type === 'blob')
    gitignore = old ? new TextDecoder().decode((await git.readBlob({ fs, dir, oid: old.oid })).blob) : ''
    const missing = ignoreLines.filter((l) => !gitignore.split('\n').includes(l))
    if (missing.length) gitignore = `${gitignore}${gitignore && !gitignore.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`
    const oid = await git.writeBlob({ fs, dir, blob: new TextEncoder().encode(gitignore) })
    return [...entries.filter((e) => e !== old), { mode: '100644', path: '.gitignore', oid, type: 'blob' as const }]
  }

  const moved = new Map<string, string>()
  let newHead = head
  for (const c of await unshared(fs, head, base)) {
    const tree = await rewriteTree(c.commit.tree, c.oid === head ? withIgnore : undefined)
    const commit: CommitObject = { ...c.commit, tree, parent: c.commit.parent.map((p) => moved.get(p) ?? p) }
    delete commit.gpgsig
    const oid = await git.writeCommit({ fs, dir, commit })
    moved.set(c.oid, oid)
    if (c.oid === head) newHead = oid
  }
  const branch = await git.currentBranch({ fs, dir })
  await git.writeRef({ fs, dir, ref: branch ? `refs/heads/${branch}` : 'HEAD', value: newHead, force: true })

  // working tree: stand-ins written next to the whole files, the index follows the new head
  const root = dir.replace(/\/$/, '')
  await fs.promises.writeFile(`${root}/.gitignore`, gitignore)
  await git.add({ fs, dir, filepath: '.gitignore' })
  const replaced: { path: string; into: string[] }[] = []
  for (const f of files) {
    const s = await standInFor(f.oid)
    const into = s.map((x) => f.path + x.suffix)
    replaced.push({ path: f.path, into })
    let inHead = true
    try {
      await git.readBlob({ fs, dir, oid: newHead, filepath: into[0] })
    } catch {
      inHead = false
    }
    if (!inHead) continue
    await git.remove({ fs, dir, filepath: f.path })
    for (const x of s) {
      await fs.promises.writeFile(`${root}/${f.path}${x.suffix}`, x.bytes)
      await git.add({ fs, dir, filepath: f.path + x.suffix })
    }
  }
  return { head: newHead, replaced }
}
