/**
 * Big attachments are kept in parts. GitHub's API takes a file of about 40 MB at most (measured 2026-12-09: 40 MiB
 * goes through, 50 MiB is refused as "input too large") and git itself takes 100 MB, so a file dropped onto a board
 * that is larger than PART_SIZE is written as `<path>.part-001`, `<path>.part-002`, … next to where the whole file
 * would be. The card keeps the whole file's path; reading joins the parts back.
 */

export const PART_SIZE = 24 * 1024 * 1024

/**
 * A file stored whole before parts existed is split only when the API would refuse it (40 MiB went through when
 * measured), so files that already sync fine are left alone.
 */
export const SPLIT_OVER = 40 * 1024 * 1024

/** should this stored file be rewritten as parts? */
export function needsSplit(name: string, size: number): boolean {
  return size > SPLIT_OVER && wholePath(name) === name
}

const PART = /\.part-(\d{3,})$/

/** `assets/ab-film.mov`, 0 → `assets/ab-film.mov.part-001` */
export function partPath(path: string, index: number): string {
  return `${path}.part-${String(index + 1).padStart(3, '0')}`
}

/** the file a stored name stands for: a part's whole file, anything else itself */
export function wholePath(path: string): string {
  return path.replace(PART, '')
}

/** the files to write for an attachment: the file itself when it is small enough, its parts otherwise */
export function assetFiles(path: string, bytes: Uint8Array): { path: string; bytes: Uint8Array }[] {
  if (bytes.length <= PART_SIZE) return [{ path, bytes }]
  const files: { path: string; bytes: Uint8Array }[] = []
  for (let i = 0; i * PART_SIZE < bytes.length; i++) files.push({ path: partPath(path, i), bytes: bytes.subarray(i * PART_SIZE, (i + 1) * PART_SIZE) })
  return files
}

/** read an attachment through `read`, whole or joined from its parts; fails like `read` when neither exists */
export async function readAsset(read: (path: string) => Promise<Uint8Array>, path: string): Promise<Uint8Array> {
  let whole: unknown
  try {
    return await read(path)
  } catch (e) {
    whole = e
  }
  const parts: Uint8Array[] = []
  for (let i = 0; ; i++) {
    try {
      parts.push(await read(partPath(path, i)))
    } catch {
      break
    }
  }
  if (!parts.length) throw whole
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
