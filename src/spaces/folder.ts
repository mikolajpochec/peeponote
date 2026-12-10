/** What to do with a folder someone just picked, before anything is written into it. */

export interface FolderContents {
  /** folders inside it that hold a workspace ('' = itself), with that workspace's root board id */
  workspaces: { dir: string; rootId?: string }[]
  /** it has a .git of its own */
  isRepo: boolean
  /** it holds anything else than git's and the system's files */
  hasFiles: boolean
}

export type FolderVerdict =
  /** open the workspace in `dir` (undefined: whichever the app prefers) */
  | { kind: 'open'; dir?: string }
  /** empty: start a workspace here */
  | { kind: 'start' }
  /** a folder of other things: starting a workspace here adds files to it, so ask */
  | { kind: 'ask-start' }
  /** boards without a history of their own, maybe a part of a bigger project: ask before starting a history inside it */
  | { kind: 'ask-nested'; dir?: string }
  /** not the workspace that was asked for */
  | { kind: 'other' }

export function judgeFolder(c: FolderContents, wantRootId?: string): FolderVerdict {
  if (wantRootId) {
    const hit = c.workspaces.find((w) => w.rootId === wantRootId)
    if (!hit) return { kind: 'other' }
    return { kind: c.isRepo ? 'open' : 'ask-nested', dir: hit.dir }
  }
  if (c.workspaces.length) return { kind: c.isRepo ? 'open' : 'ask-nested' }
  return { kind: c.hasFiles ? 'ask-start' : 'start' }
}
