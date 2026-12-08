/**
 * The line History shows for a version peeponote keeps by itself (or a Save without a note), in words:
 * "Changed Ideas and Story", "New board Thesis", "Added 2 files", not "update 3 files".
 *
 * Requirements:
 *  - paths are repo-relative and may sit under a prefix (`board/boards/x.json` in a bigger repo),
 *  - a changed board is named; a new one is "new board <name>"; a deleted one has no name left: "removed a board",
 *  - up to two names are listed, more become "and N more",
 *  - files under assets/ count as files, added or removed; a big file kept in parts counts once,
 *  - only peeponote.json changed: "Board settings",
 *  - nothing recognisable: "Changes",
 *  - parts are joined with ", " and the first letter is upper case.
 */
import { wholePath } from '../model/assetParts'

export interface Changes {
  added: string[]
  modified: string[]
  deleted: string[]
}

const boardId = (path: string) => /(?:^|\/)boards\/([^/]+)\.json$/.exec(path)?.[1]
const isAsset = (path: string) => /(?:^|\/)assets\/[^/]+$/.test(path)
/** distinct attachments among `paths`: a big file kept in parts counts once */
const files = (paths: string[]) => new Set(paths.filter(isAsset).map(wholePath)).size
const isMeta = (path: string) => /(?:^|\/)peeponote\.json$/.test(path)

/** "Ideas", "Ideas and Story", "Ideas, Story and 2 more" */
function list(items: string[]): string {
  if (items.length <= 2) return items.join(' and ')
  return `${items.slice(0, 2).join(', ')} and ${items.length - 2} more`
}
const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)

export function versionTitle(changes: Changes, names: Record<string, string>): string {
  const nameOf = (id: string) => (id in names ? names[id] || 'Untitled' : null)
  const named = (paths: string[]) => {
    const ids = paths.map(boardId).filter((x): x is string => !!x)
    const known = ids.map(nameOf).filter((x): x is string => x !== null)
    return { known, unknown: ids.length - known.length }
  }
  const parts: string[] = []
  const added = named(changes.added)
  if (added.known.length) parts.push(`new board ${list(added.known)}`)
  const changed = named(changes.modified)
  if (changed.known.length || changed.unknown) parts.push(`changed ${changed.known.length ? list(changed.known) : count(changed.unknown, 'a board', 'boards')}`)
  const removed = changes.deleted.filter((p) => boardId(p)).length
  if (removed) parts.push(`removed ${count(removed, 'a board', 'boards')}`)
  const newFiles = files(changes.added)
  if (newFiles) parts.push(`added ${count(newFiles, 'a file', 'files')}`)
  const goneFiles = files(changes.deleted)
  if (goneFiles) parts.push(`removed ${count(goneFiles, 'a file', 'files')}`)
  if (!parts.length && [...changes.added, ...changes.modified].some(isMeta)) parts.push('board settings')
  const text = parts.join(', ') || 'changes'
  return text[0].toUpperCase() + text.slice(1)
}
