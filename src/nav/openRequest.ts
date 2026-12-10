/**
 * "Open this workspace" links, written by `peepo open` in a terminal:
 *
 *   …/#/open?ws=<rootBoardId>[&b=<boardId>[&c=<cardId>]][&remote=<git url>][&dir=<folder, as shown to people>]
 *
 * A page never learns where its folders are on the disk, so a workspace is recognised by its root board's id
 * (or the git remote, for one this browser hasn't opened since ids were remembered). `dir` is only ever shown.
 */
import { sameRemote, type Space } from '../spaces/spaces'

export interface OpenRequest {
  /** the root board's id: what tells workspaces apart */
  rootId: string
  boardId?: string
  cardId?: string
  remote?: string
  /** the folder to pick, for a person to read */
  dir?: string
}

const ID = /^[\w-]+$/
const id = (v: string | null) => (v && ID.test(v) ? v : undefined)
/** longer than any sensible path; a link can say anything, and this ends up on screen */
const DIR_MAX = 300

export function parseOpenRequest(hash: string): OpenRequest | null {
  const m = /^#\/open\?(.*)$/.exec(hash)
  if (!m) return null
  const q = new URLSearchParams(m[1])
  const rootId = id(q.get('ws'))
  if (!rootId) return null
  const boardId = id(q.get('b'))
  const cardId = boardId && id(q.get('c'))
  const remote = q.get('remote')?.trim()
  const dir = q.get('dir')?.trim().slice(0, DIR_MAX)
  return { rootId, ...(boardId && { boardId }), ...(cardId && { cardId }), ...(remote && { remote }), ...(dir && { dir }) }
}

/** the hash of the board (or card) asked for, null when it's just the workspace */
export function targetHash(req: OpenRequest): string | null {
  if (!req.boardId) return null
  return `#/b/${req.boardId}${req.cardId ? `/c/${req.cardId}` : ''}`
}

/**
 * `folder`: the workspace's folder, already known here, ready to open.
 * `copy`: the same workspace kept in this browser (downloaded from GitHub), which may lag behind the folder.
 */
export function matchSpaces(req: OpenRequest, spaces: Space[]): { folder: Space | null; copy: Space | null } {
  const find = (kind: Space['store']['kind']) => {
    const own = spaces.filter((s) => s.store.kind === kind)
    // the remote only speaks for a space whose id we don't know: one repo may hold several workspaces
    return own.find((s) => s.rootId === req.rootId) ?? own.find((s) => !s.rootId && sameRemote(s.remote, req.remote)) ?? null
  }
  return { folder: find('folder'), copy: find('browser') }
}
