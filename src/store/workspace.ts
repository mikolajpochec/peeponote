import { create } from 'zustand'
import { assetFiles, needsSplit, readAsset, wholePath } from '../model/assetParts'
import type { ReadCommitResult } from 'isomorphic-git'
import {
  abs, exists, forgetSpaceStorage, legacyActiveSlot, legacyFolderName, lookInside, mkdirp, mountSpace, pickFolder, readBytes, readText, rememberFolder, requestFolderPermission, spaceOfFolder,
  writeBytes, writeText, type PeepoFS,
} from '../fs'
import { createBrowserFS } from '../fs/lightning'
import {
  migrateLegacy, nameFromUrl, newBrowserSpace, patchSpace, removeSpace, sameRemote, spaceForRemote, spaceTitle, uniqueName, upsertSpace, type Space,
} from '../spaces/spaces'
import { judgeFolder } from '../spaces/folder'
import { createCheckpointer } from '../spaces/checkpoint'
import { versionTitle } from '../spaces/versionTitle'
import * as repo from '../git/repo'
import { repoAccess, type Access } from '../git/permissions'
import { chooseTransport, compare, fetchRemote, remoteHasContent, mergeBoardJson, mergeJsonShallow, mergeRemote, pushRemote, resetTo, type SyncCtx, type SyncState } from '../git/sync'
import { API_FILE_LIMIT, GIT_FILE_LIMIT, NotFastForwardError, ghClone, isBadKey, parseGitHubUrl } from '../git/githubApi'
import { findBigFiles, shrinkBigFiles } from '../git/bigFiles'
import { useBigFiles } from '../ui/bigFiles'
import {
  ASSETS_DIR, BOARDS_DIR, WORKSPACE_FILE, boardPath, newId,
  type Board, type BoardStyle, type Card, type CardStyle, type Connector, type ConnectorStyle, type ShapeKind, type WorkspaceMeta, type WorkspaceSettings,
} from '../model/types'
import { parseBoard, parseWorkspace } from '../model/schema'
import { detectKind } from '../model/assetKind'
import { tutorialBoards } from '../model/tutorial'
import { useSettings } from './settings'
import { toast } from './toast'
import { whenIdle } from './whenIdle'
import { confirm } from '../ui/confirm'
import { kbd } from '../ui/keys'
import { diffWorkspaces, formatAuthors, useArrivals } from '../canvas/arrivals'
import { rememberedStyle, styleKeyOf, useLastStyle } from './lastStyle'
import { boardSlug, cardSlug, validateSlug } from '../nav/peepoUrl'
import { slotFor } from '../fs/lightning'
import { useReview } from './review'
import { REVIEW_DIR } from '../model/review'
import { findWorkspaces, rootHasOtherFiles, setWsPrefix, unwp, wp, wsPrefix } from '../fs/wsroot'
import { cardSummary } from '../nav/links'

export type Busy = 'saving' | 'pushing' | 'pulling' | 'syncing' | 'cloning' | 'loading' | null
export type Resolution = 'merge-ours' | 'merge-theirs' | 'force-push' | 'take-theirs'

interface WorkspaceState {
  fs: PeepoFS | null
  status: 'booting' | 'needs-permission' | 'ready' | 'error'
  pendingHandle: FileSystemDirectoryHandle | null
  error: string | null

  meta: WorkspaceMeta | null
  boards: Record<string, Board>
  currentBoardId: string | null
  /** repo-relative folder holding peeponote.json ('' = repo root) and every folder that has one */
  wsRoot: string
  wsCandidates: string[]
  setWsRoot: (root: string) => Promise<void>
  /** boards visited before the current one (most recent last) — the floating Back button walks it */
  navStack: string[]
  /** boards edited in memory but not yet written to the working tree */
  dirtyBoards: Set<string>
  deletedBoards: Set<string>
  assetsTouched: boolean
  /** peeponote.json edited in memory, not yet written */
  metaDirty: boolean
  /** working tree differs from HEAD (uncommitted changes, survives reloads) */
  treeDirty: boolean
  selection: Set<string>
  busy: Busy
  /** what the current long operation is doing right now */
  busyDetail: string | null
  /** local and remote both have new commits — waiting for the user to pick a resolution */
  divergence: SyncState | null
  remoteUrl: string | null
  /** who we last auto-merged with (for the toast) */
  lastCombinedWith: string | null
  /** something was committed while offline and still needs to go out */
  pendingSync: boolean
  head: ReadCommitResult | null
  commits: ReadCommitResult[]
  /** the log has been walked to the root — nothing more to load */
  historyDone: boolean
  historyLoading: boolean
  /** append the next page of commits to `commits` (History panel scrolls) */
  loadMoreHistory: () => Promise<void>
  /** what GitHub lets this browser do with the repo behind this workspace */
  access: Access
  /** boards may be changed and saved (GitHub push access, or a workspace that lives only here) */
  canWrite: boolean
  /** ask GitHub again who we are on this repo (after signing in, switching repo, pulling) */
  refreshAccess: (force?: boolean) => Promise<void>
  /**
   * GitHub stopped accepting the key (expired or revoked). Nothing is locked: boards stay open, saves stay in
   * this browser, and they go out once a new key is pasted.
   */
  keyExpired: boolean
  /** the "paste a new key" dialog is up */
  keyPrompt: boolean
  askForKey: (open: boolean) => void
  /** a working key was just pasted: learn who we are and what we may do again, then send what waited */
  keyRenewed: () => Promise<void>
  /** when set, we're read-only viewing an old commit */
  viewingRef: string | null
  viewingBoards: Record<string, Board>

  // lifecycle
  /** which top-level board (space) is open: an id from `settings.spaces` */
  spaceId: string | null
  boot: () => Promise<void>
  grantFolder: () => Promise<void>
  /** open another top-level board from the list (its folder may need a click to re-grant access) */
  openSpace: (id: string) => Promise<boolean>
  /** a new, empty top-level board on this device; opens it and returns its id */
  createSpace: (name: string) => Promise<string | null>
  /**
   * a workspace kept in a folder on disk (asks for the folder). `wantRootId`: only the workspace with this root
   * board will do, anything else is 'other' and stays untouched.
   */
  addFolderSpace: (wantRootId?: string) => Promise<'opened' | 'cancelled' | 'other'>
  /** a board shared on GitHub (or another git host): downloaded once into its own storage, then opened */
  openRemote: (url: string, token?: string) => Promise<boolean>
  /** take a top-level board off this device (its GitHub copy, or its folder's files, stay where they are) */
  forgetSpace: (id: string) => Promise<void>
  /** rename the open top-level board (its workspace name and its root board, so both say the same) */
  renameSpace: (name: string) => void
  /** share the open top-level board on an empty remote; returns an error in plain words, or null */
  connectRemote: (url: string) => Promise<string | null>
  /** stop sharing the open top-level board: it stays here, as it is, and keeps its history */
  disconnectRemote: () => Promise<void>
  /** a board on this device only: turn what changed since the last version into a new one (no-op when shared) */
  checkpoint: () => Promise<void>

  // navigation / selection
  navigate: (boardId: string) => void
  goBack: () => void
  /** selecting any member of a group selects the whole group */
  select: (ids: string[], additive?: boolean) => void
  clearSelection: () => void

  // editing
  addCard: (boardId: string, card: Card) => void
  /** `session`: consecutive updates with the same id (typing in one editor) share one undo step */
  updateCard: (boardId: string, cardId: string, patch: Partial<Card>, opts?: { quiet?: boolean; session?: string }) => void
  /** pin / unpin cards (no move, resize, edit while locked) */
  lockCards: (boardId: string, ids: string[], locked: boolean) => void
  moveCards: (boardId: string, deltas: Record<string, { x: number; y: number }>) => void
  removeCards: (boardId: string, ids: string[]) => void
  groupCards: (boardId: string, ids: string[]) => void
  /** whole-workspace undo / redo of board edits (⌘Z / ⇧⌘Z); text typing has its own history inside the editor */
  undo: () => boolean
  redo: () => boolean
  undoRemoval: () => boolean
  ungroupCards: (boardId: string, ids: string[]) => void
  bringToFront: (boardId: string, cardId: string) => void
  sendToBack: (boardId: string, ids: string[]) => void
  /** one step up / down in the stacking order (swap z with the next card above / below) */
  stepZ: (boardId: string, ids: string[], dir: 1 | -1) => void
  /** insert ready-made cards + connectors (ids already fresh) */
  insert: (boardId: string, cards: Card[], connectors: Connector[]) => void
  createBoard: (parentId: string, name: string, at: { x: number; y: number }) => string
  renameBoard: (boardId: string, name: string) => void
  setBoardIcon: (boardId: string, icon: string | undefined) => void
  /** peepo:// path segment; validated for uniqueness among siblings, '' clears */
  setBoardSlug: (boardId: string, slug: string) => boolean
  setCardSlug: (boardId: string, cardId: string, slug: string) => boolean
  /** shared workspace settings + name (committed) */
  updateMeta: (patch: { name?: string; settings?: Partial<WorkspaceSettings> }) => void
  styleCards: (boardId: string, ids: string[], patch: Partial<CardStyle>) => void
  styleConnectors: (boardId: string, ids: string[], patch: Partial<ConnectorStyle>) => void
  setBoardStyle: (boardId: string, patch: Partial<BoardStyle>) => void
  addConnector: (boardId: string, c: Connector) => void
  updateConnector: (boardId: string, id: string, patch: Partial<Connector>) => void
  removeConnectors: (boardId: string, ids: string[]) => void
  addAssets: (boardId: string, files: File[], at: { x: number; y: number }) => Promise<void>

  // persistence
  /** write pending in-memory edits to the working tree (not a commit) */
  flush: () => Promise<void>

  // git
  save: (message?: string) => Promise<boolean>
  /** fetch, then push / fast-forward / ask about a merge — the one entry point for talking to the remote */
  sync: (opts?: { silent?: boolean }) => Promise<void>
  resolveDivergence: (mode: Resolution) => Promise<void>
  push: () => Promise<boolean>
  /** background check: pull others' commits when it's a clean fast-forward; never blocks, never dialogs */
  autoSync: () => Promise<void>
  pull: () => Promise<void>
  setRemote: (url: string) => Promise<void>
  refreshGit: () => Promise<void>
  viewCommit: (oid: string | null) => Promise<void>
  restoreCommit: (oid: string) => Promise<void>
  /** drop every unsaved edit and go back to the last save (asks first) */
  discardChanges: () => Promise<void>
}

const HISTORY_PAGE = 40

const isDirty = (s: Pick<WorkspaceState, 'dirtyBoards' | 'deletedBoards' | 'assetsTouched' | 'treeDirty' | 'metaDirty'>) =>
  s.dirtyBoards.size > 0 || s.deletedBoards.size > 0 || s.assetsTouched || s.treeDirty || s.metaDirty

export const selectDirty = (s: WorkspaceState) => isDirty(s)
/** edits that live only in memory so far — the working tree doesn't have them yet (a write is pending or running) */
export const selectUnwritten = (s: Pick<WorkspaceState, 'dirtyBoards' | 'deletedBoards' | 'metaDirty'>) => s.dirtyBoards.size > 0 || s.deletedBoards.size > 0 || s.metaDirty

function identity() {
  const s = useSettings.getState()
  return { name: s.authorName, email: s.authorEmail }
}
/** the key for a space: the account's, or one remembered with that repo before 1.9 when nobody is signed in */
function remoteAuthFor(space: Space | undefined) {
  const s = useSettings.getState()
  return { token: s.token || space?.token || '', username: s.username, corsProxy: s.corsProxy }
}
function remoteAuth() {
  const s = useSettings.getState()
  return remoteAuthFor(s.spaces.find((x) => x.id === s.activeSpace))
}

async function loadBoards(fs: PeepoFS): Promise<{ meta: WorkspaceMeta; boards: Record<string, Board> }> {
  const meta = parseWorkspace(await readText(fs, abs(fs, wp(WORKSPACE_FILE))))
  const boards: Record<string, Board> = {}
  const dir = abs(fs, wp(BOARDS_DIR))
  if (await exists(fs, dir)) {
    for (const f of await fs.promises.readdir(dir)) {
      if (!f.endsWith('.json')) continue
      try {
        const b = parseBoard(await readText(fs, `${dir}/${f}`))
        boards[b.id] = b
      } catch (e) {
        console.warn('bad board file', f, e)
      }
    }
  }
  return { meta, boards }
}

/** what the next fresh workspace is seeded with: the guide (first one ever), or an empty board with a name */
let nextSeed: { name: string } | null = null

/** delete files under assets/ that no card uses any more (parts of a big one go with it); true when something went */
async function collectUnusedAssets(fs: PeepoFS, boards: Record<string, Board>): Promise<boolean> {
  const referenced = new Set<string>()
  for (const b of Object.values(boards)) for (const c of b.cards) if (c.type === 'asset') referenced.add(c.path)
  const assetsDir = abs(fs, wp(ASSETS_DIR))
  if (!(await exists(fs, assetsDir))) return false
  let removed = false
  for (const f of await fs.promises.readdir(assetsDir)) {
    if (!referenced.has(`${ASSETS_DIR}/${wholePath(f)}`)) {
      await fs.promises.unlink(`${assetsDir}/${f}`)
      removed = true
    }
  }
  return removed
}

/**
 * files under assets/ stored whole that GitHub's API would refuse (dropped in before big files were kept in parts)
 * are rewritten as parts, so the next version can be shared; true when something changed
 */
async function splitBigAssets(fs: PeepoFS): Promise<boolean> {
  const assetsDir = abs(fs, wp(ASSETS_DIR))
  if (!(await exists(fs, assetsDir))) return false
  let split = false
  for (const f of await fs.promises.readdir(assetsDir)) {
    const file = `${assetsDir}/${f}`
    if (!needsSplit(f, (await fs.promises.stat(file)).size)) continue
    for (const part of assetFiles(file, await readBytes(fs, file))) await writeBytes(fs, part.path, part.bytes)
    await fs.promises.unlink(file)
    split = true
  }
  return split
}

async function seedWorkspace(fs: PeepoFS): Promise<void> {
  if (wsPrefix()) await mkdirp(fs, abs(fs, wsPrefix()))
  const rootId = newId()
  const seed = nextSeed
  nextSeed = null
  const meta: WorkspaceMeta = { version: 1, name: seed?.name ?? 'peeponote', rootBoardId: rootId }
  await writeText(fs, abs(fs, wp(WORKSPACE_FILE)), JSON.stringify(meta, null, 2))
  // a new top-level board starts empty; the very first one gets Home + the "How to use peeponote" walkthrough
  const boards: Board[] = seed ? [{ id: rootId, name: seed.name, parentId: null, createdAt: new Date().toISOString(), cards: [], connectors: [] }] : tutorialBoards(rootId)
  for (const b of boards) await writeText(fs, abs(fs, wp(boardPath(b.id))), JSON.stringify(b, null, 2))
  await writeText(fs, abs(fs, wp('.gitignore')), '.DS_Store\n')
  await writeText(fs, abs(fs, wp('README.md')), workspaceReadme())
}

const PROJECT_URL = 'https://github.com/mikolajpochec/peeponote'

/** README committed into every fresh workspace repo: says what this is and how to open it */
function workspaceReadme(): string {
  // the app that created this workspace — hosted URL or wherever it runs
  const app = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : PROJECT_URL
  return [
    '# peeponote board',
    '',
    `This repository is a [peeponote](${PROJECT_URL}) workspace — a visual board app where every Save is a git commit.`,
    '',
    `**Open it:** go to [${app}](${app}) → **+** next to *Boards* → *Open from GitHub* → pick this repository.`,
    '',
    '## Layout',
    '',
    '- `peeponote.json` — workspace name, root board id, shared settings',
    '- `boards/<id>.json` — one file per board: cards, connectors, style',
    '- `assets/<sha>-<name>` — files dropped onto boards (images, audio, 3D models, code, …), content-addressed',
    '',
    'Everything is plain JSON and regular files, so it diffs, merges and greps like any other repo.',
    '',
  ].join('\n')
}

/** every member of every group touched by `ids` */
export function expandGroups(cards: Card[], ids: Iterable<string>): string[] {
  const want = new Set(ids)
  const groups = new Set<string>()
  for (const c of cards) if (want.has(c.id) && c.groupId) groups.add(c.groupId)
  if (groups.size) for (const c of cards) if (c.groupId && groups.has(c.groupId)) want.add(c.id)
  return [...want]
}

/** a group of one is no group */
function dissolveSingletons(cards: Card[]): Card[] {
  const count = new Map<string, number>()
  for (const c of cards) if (c.groupId) count.set(c.groupId, (count.get(c.groupId) ?? 0) + 1)
  if (![...count.values()].some((n) => n < 2)) return cards
  return cards.map((c) => {
    if (c.groupId && (count.get(c.groupId) ?? 0) < 2) {
      const { groupId: _g, ...rest } = c
      return rest as Card
    }
    return c
  })
}

/** natural aspect of a dropped picture, scaled to fit the default card footprint */
async function pictureSize(file: File): Promise<{ w: number; h: number } | null> {
  try {
    const bmp = await createImageBitmap(file)
    const { width, height } = bmp
    bmp.close()
    if (!width || !height) return null
    const k = Math.min(1, 360 / width, 360 / height)
    return { w: Math.max(40, Math.round(width * k)), h: Math.max(40, Math.round(height * k)) }
  } catch {
    return null // svg without intrinsic size, or an undecodable file
  }
}

let lastNotifiedRemote: string | null = null

// ---- undo / redo: whole-workspace snapshots (cheap — they share the untouched board objects) ------
interface Snapshot {
  boards: Record<string, Board>
  dirtyBoards: Set<string>
  deletedBoards: Set<string>
  currentBoardId: string | null
}
const undoStack: Snapshot[] = []
const redoStack: Snapshot[] = []
let lastMutationAt = 0
/** the editing session the previous mutation belonged to (typing in one card) — it keeps sharing that undo step */
let lastSession: string | null = null
const UNDO_LIMIT = 100
/** mutations closer than this are one gesture (a drag, a resize) and share one undo step */
const COALESCE_MS = 350

function withRemembered(card: Card): Card {
  if (card.style) return card
  const style = rememberedStyle(styleKeyOf(card))
  return style ? ({ ...card, style } as Card) : card
}

// where you were, per workspace — survives a refresh
const navKey = (rootId: string) => `peeponote-nav:${rootId}`
function saveNav(rootId: string | undefined, current: string, stack: string[]) {
  if (!rootId) return
  try {
    localStorage.setItem(navKey(rootId), JSON.stringify({ current, stack }))
  } catch {
    /* storage unavailable */
  }
}
function loadNav(rootId: string, boards: Record<string, Board>): { current: string; stack: string[] } {
  try {
    const raw = localStorage.getItem(navKey(rootId))
    if (raw) {
      const v = JSON.parse(raw) as { current?: string; stack?: string[] }
      const stack = (v.stack ?? []).filter((id) => boards[id])
      if (v.current && boards[v.current]) return { current: v.current, stack }
    }
  } catch {
    /* ignore */
  }
  return { current: rootId, stack: [] }
}

/** display names of everyone who committed between `from` (exclusive) and `to` (inclusive) */
async function authorsBetween(fs: PeepoFS, to: string, from: string | null): Promise<string> {
  try {
    const log = await repo.log(fs, 50, to)
    const names: string[] = []
    for (const c of log) {
      if (c.oid === from) break
      names.push(c.commit.author.name)
    }
    return formatAuthors(names)
  } catch {
    return 'Someone'
  }
}

async function sha1Short(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-1', buf)
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 8)
}

function safeName(name: string) {
  return name.replace(/[^\w.\-]+/g, '_')
}

/**
 * Which of the discovered workspace folders to use. Folders whose peeponote.json is committed beat
 * stray ones (an app instance that kept writing drafts to the old location after the workspace moved
 * leaves an untracked peeponote.json behind — that must not win). Then the user's pick, then the first.
 */
async function chooseWorkspace(fs: PeepoFS, found: string[], preferred: string | null): Promise<string | undefined> {
  if (!found.length) return undefined
  const committed: string[] = []
  for (const dir of found) if (await repo.existsAt(fs, 'HEAD', dir ? `${dir}/${WORKSPACE_FILE}` : WORKSPACE_FILE)) committed.push(dir)
  const pool = committed.length ? committed : found
  return preferred !== null && pool.includes(preferred) ? preferred : pool[0]
}

export const useWorkspace = create<WorkspaceState>((set, get) => {
  /** keep the open space's entry in the list up to date: its title and where it's shared */
  function noteSpace() {
    const id = get().spaceId
    const st = useSettings.getState()
    const space = st.spaces.find((x) => x.id === id)
    if (!space) return
    const { meta, boards, remoteUrl } = get()
    const name = spaceTitle(meta?.name, meta ? boards[meta.rootBoardId]?.name : undefined, space.name)
    const remote = remoteUrl ?? undefined
    const rootId = meta?.rootBoardId ?? space.rootId
    if (name !== space.name || remote !== space.remote || rootId !== space.rootId) st.setSpaces((l) => patchSpace(l, space.id, { name, remote, rootId }))
  }

  /** leave the open space tidy: last edits written, and on a device-only board, kept as a version */
  async function leaveSpace() {
    await get().flush()
    if (!get().remoteUrl) await checkpointer.now()
    checkpointer.cancel()
  }

  /** mount a space from the list and open it; a folder that needs permission asks (we're inside a click) */
  async function enterSpace(space: Space, ask: boolean): Promise<boolean> {
    useSettings.getState().set({ activeSpace: space.id })
    set({ spaceId: space.id })
    const m = await mountSpace(space)
    if (m.status === 'missing') {
      set({ status: 'error', fs: null, error: `The folder of "${space.name}" can't be found on this device any more.` })
      return false
    }
    if (m.status === 'needs-permission') {
      const fs = ask ? await requestFolderPermission(m.handle).catch(() => null) : null
      if (!fs) {
        set({ status: 'needs-permission', pendingHandle: m.handle })
        return false
      }
      await openFs(fs)
      return true
    }
    // a shared board without its copy here yet (wiped, or remembered from elsewhere): download it, never seed a new one
    if (space.remote && space.store.kind === 'browser' && !(await repo.isRepo(m.fs))) {
      set({ status: 'booting', meta: null, boards: {}, busy: 'cloning', busyDetail: 'downloading…' })
      try {
        await download(m.fs, space.remote, space)
      } catch (e) {
        set({ status: 'error', fs: null, error: `"${space.name}" could not be downloaded: ${(e as Error).message}` })
        return false
      } finally {
        set({ busy: null, busyDetail: null })
      }
    }
    await openFs(m.fs)
    return get().status === 'ready'
  }

  /** first copy of a shared board onto this device */
  async function download(fs: PeepoFS, url: string, space: Space) {
    if (chooseTransport(url, useSettings.getState().transport) === 'api' && parseGitHubUrl(url)) await ghClone(fs, url, remoteAuthFor(space).token, progress)
    else await repo.clone(fs, url, remoteAuthFor(space))
  }

  async function openFs(fs: PeepoFS) {
    // 'booting' until the boards are read, so nothing shows the previous board's tree under this one's name
    set({ busy: 'loading', fs, status: 'booting', error: null, meta: null, boards: {}, currentBoardId: null, viewingRef: null, viewingBoards: {}, pendingHandle: null, divergence: null, keyExpired: false, pendingSync: false })
    undoStack.length = 0
    redoStack.length = 0
    try {
      if (!(await repo.isRepo(fs))) {
        await repo.initRepo(fs)
      }
      // monorepo-friendly: the workspace is wherever peeponote.json lives (root, or one subfolder)
      let found = await findWorkspaces(fs)
      if (!found.length) {
        // nothing on disk, but the last commit has a workspace → the folder was deleted by accident; bring it
        // back instead of seeding a second, empty workspace next to it
        const committed = await repo.workspacesAt(fs, 'HEAD')
        if (committed.length) {
          await repo.restorePaths(fs, committed)
          found = await findWorkspaces(fs)
          if (found.length) toast.info(`Restored the boards folder${committed[0] ? ` /${committed[0]}/` : ''} from the last save.`, 'peepoThink')
        }
      }
      const preferred = localStorage.getItem(`peeponote-wsroot:${fs.label}`)
      const chosen = await chooseWorkspace(fs, found, preferred)
      // fresh workspace in a non-empty repo → its own folder
      const root = chosen ?? ((await rootHasOtherFiles(fs)) ? 'peeponote' : '')
      setWsPrefix(root)
      if (!found.length && wsPrefix()) await mkdirp(fs, abs(fs, wsPrefix()))
      set({ wsRoot: wsPrefix(), wsCandidates: found })
      if (!(await exists(fs, abs(fs, wp(WORKSPACE_FILE))))) {
        const fresh = nextSeed?.name
        await seedWorkspace(fs)
        await repo.stageAll(fs)
        await repo.commit(fs, fresh ? `Started ${fresh}` : 'Welcome board', identity())
      }
      const { meta, boards } = await loadBoards(fs)
      const nav = loadNav(meta.rootBoardId, boards)
      set({
        meta,
        boards,
        currentBoardId: nav.current,
        navStack: nav.stack,
        dirtyBoards: new Set(),
        deletedBoards: new Set(),
        assetsTouched: false,
        metaDirty: false,
        treeDirty: await repo.hasChanges(fs, wsPrefix(), wp(REVIEW_DIR)),
        selection: new Set(),
        status: 'ready',
      })
      await get().refreshGit()
      await useReview.getState().load(fs)
      // the list remembers what this board is called and where it's shared, for when it isn't open
      noteSpace()
      // a board on this device only: files nobody uses any more go (nothing to undo yet at this point),
      // and whatever was left unsaved last time becomes a version
      if (!get().remoteUrl) {
        const removed = await collectUnusedAssets(fs, get().boards)
        if ((await splitBigAssets(fs)) || removed) set({ treeDirty: true })
        if (isDirty(get())) checkpointer.poke()
      }
    } catch (e) {
      console.error(e)
      set({ status: 'error', error: (e as Error).message })
    } finally {
      set({ busy: null })
    }
  }

  /** call before changing boards: pushes an undo step (coalescing rapid-fire changes) and clears redo */
  function record(force = false) {
    const now = Date.now()
    lastSession = null
    if (!force && now - lastMutationAt < COALESCE_MS && undoStack.length) {
      lastMutationAt = now
      return
    }
    lastMutationAt = now
    undoStack.push({ boards: get().boards, dirtyBoards: new Set(get().dirtyBoards), deletedBoards: new Set(get().deletedBoards), currentBoardId: get().currentBoardId })
    if (undoStack.length > UNDO_LIMIT) undoStack.shift()
    redoStack.length = 0
  }
  function restore(snap: Snapshot) {
    const dirty = new Set(snap.dirtyBoards)
    for (const id of Object.keys(snap.boards)) if (!get().boards[id] || JSON.stringify(snap.boards[id]) !== JSON.stringify(get().boards[id])) dirty.add(id)
    // boards that exist now but not in the snapshot were created after it → their files must go
    const deleted = new Set([...get().deletedBoards].filter((id) => !snap.boards[id]))
    for (const id of Object.keys(get().boards)) if (!snap.boards[id]) deleted.add(id)
    const cur = get().currentBoardId
    set({ boards: snap.boards, dirtyBoards: dirty, deletedBoards: deleted, selection: new Set(), currentBoardId: cur && snap.boards[cur] ? cur : snap.currentBoardId })
    scheduleFlush()
  }

  /**
   * `quiet`: a layout correction (auto-sized text, a picture snapping to its aspect ratio) — shown, but not
   * counted as your edit: no undo step, no "unsaved" state, no commit. It rides along with the next real edit
   * of that board. Otherwise two machines with different font rendering would "fix" each other's sizes forever.
   */
  function mutateBoard(boardId: string, fn: (b: Board) => Board, quiet = false, session?: string) {
    const b = get().boards[boardId]
    if (!b || get().viewingRef) return
    const next = fn(b)
    if (next === b) return // a no-op (e.g. bringing the top card to front) must not mark anything unsaved
    if (quiet) {
      set({ boards: { ...get().boards, [boardId]: next } })
      return
    }
    // `session`: keystrokes of one edit are written out as they happen (so a crash loses seconds, not the whole
    // text) but stay one undo step — only the first change of the session snapshots
    if (!session || session !== lastSession) record()
    lastSession = session ?? null
    const dirtyBoards = new Set(get().dirtyBoards)
    dirtyBoards.add(boardId)
    set({ boards: { ...get().boards, [boardId]: next }, dirtyBoards })
    scheduleFlush()
  }

  function syncCtx(): SyncCtx | null {
    const { fs, remoteUrl } = get()
    if (!fs || !remoteUrl) return null
    return { fs, remoteUrl, auth: remoteAuth(), transport: chooseTransport(remoteUrl, useSettings.getState().transport), who: identity() }
  }
  const progress = (m: string) => set({ busyDetail: m })

  /** the remote said no to the key: remember it, and ask for a new one (once by itself, again when `ask`) */
  function keyDied(ask: boolean) {
    const first = !get().keyExpired
    set({ keyExpired: true, pendingSync: true, ...(first || ask ? { keyPrompt: true } : {}) })
  }
  /** a failed fetch or push that means "this key is dead" rather than "something broke" */
  const diedOfBadKey = (e: unknown, ctx: SyncCtx) => !!ctx.auth.token.trim() && !!parseGitHubUrl(ctx.remoteUrl) && isBadKey(e)

  /** re-read boards from the working tree (after pull / merge / restore); highlights what changed */
  async function reloadBoards(fs: PeepoFS) {
    const prev = get().boards
    undoStack.length = 0
    redoStack.length = 0
    // the workspace folder may have moved in the commits we just pulled (e.g. repo turned into a monorepo):
    // re-pick, preferring the committed location over leftovers at the old one
    const found = await findWorkspaces(fs)
    const chosen = await chooseWorkspace(fs, found, wsPrefix())
    if (chosen !== undefined && chosen !== wsPrefix()) setWsPrefix(chosen)
    set({ wsRoot: wsPrefix(), wsCandidates: found })
    const { meta, boards } = await loadBoards(fs)
    const arrived = diffWorkspaces(prev, boards)
    useArrivals.getState().mark(arrived.cards, arrived.boards)
    const cur = get().currentBoardId
    set({
      meta,
      boards,
      currentBoardId: cur && boards[cur] ? cur : meta.rootBoardId,
      dirtyBoards: new Set(),
      deletedBoards: new Set(),
      assetsTouched: false,
      metaDirty: false,
      treeDirty: await repo.hasChanges(fs, wsPrefix(), wp(REVIEW_DIR)),
      selection: new Set(),
    })
    await get().refreshGit() // also re-reads review files when HEAD moved
  }

  /**
   * Fast-forward to `remote` while keeping uncommitted edits: for every board I changed, three-way merge
   * (base = my HEAD version, ours = my draft, theirs = remote version). Refuses (returns false, changes
   * nothing) when the same card / board setting was touched on both sides.
   */
  async function pullUnderDrafts(fs: PeepoFS, local: string, remote: string): Promise<boolean> {
    await get().flush()
    const s = get()
    const at = async (ref: string, rel: string) => {
      try {
        return await repo.readTextAt(fs, ref, wp(rel))
      } catch {
        return undefined
      }
    }
    // the workspace itself moved on the remote (monorepo restructuring) → take the full merge path instead
    if ((await at(remote, WORKSPACE_FILE)) === undefined) return false
    const plan: { id: string; json: string }[] = []
    for (const id of s.dirtyBoards) {
      const mine = s.boards[id]
      if (!mine) continue
      const rel = boardPath(id)
      const [base, theirs] = await Promise.all([at(local, rel), at(remote, rel)])
      if (theirs === undefined) {
        if (base !== undefined) return false // they deleted a board I'm editing
        plan.push({ id, json: JSON.stringify(mine, null, 2) }) // my new board
        continue
      }
      if (base === theirs) {
        plan.push({ id, json: JSON.stringify(mine, null, 2) }) // untouched by them: keep my draft
        continue
      }
      const m = mergeBoardJson(base, JSON.stringify(mine, null, 2), theirs, 'ours')
      if (m.conflicts > 0) return false
      plan.push({ id, json: m.json })
    }
    for (const id of s.deletedBoards) {
      const rel = boardPath(id)
      const [base, theirs] = await Promise.all([at(local, rel), at(remote, rel)])
      if (theirs !== undefined && theirs !== base) return false // I deleted it, they changed it
    }
    let metaJson: string | undefined
    if (s.metaDirty && s.meta) {
      const [base, theirs] = await Promise.all([at(local, WORKSPACE_FILE), at(remote, WORKSPACE_FILE)])
      if (theirs !== undefined && theirs !== base) metaJson = mergeJsonShallow(base, JSON.stringify(s.meta, null, 2), theirs, 'ours')
    }

    // nothing clashes: move HEAD, then lay the drafts back on top
    await resetTo(fs, remote)
    await reloadBoards(fs)
    const boards = { ...get().boards }
    const dirty = new Set<string>()
    for (const p of plan) {
      boards[p.id] = parseBoard(p.json)
      dirty.add(p.id)
    }
    for (const id of s.deletedBoards) delete boards[id]
    const meta = metaJson ? parseWorkspace(metaJson) : s.metaDirty ? s.meta : get().meta
    set({ boards, dirtyBoards: dirty, deletedBoards: new Set(s.deletedBoards), meta, metaDirty: s.metaDirty, assetsTouched: s.assetsTouched })
    await get().flush()
    return true
  }

  // edits reach the working tree this soon after the last change: it's the most a power cut can take
  const FLUSH_MS = 250
  let flushTimer: ReturnType<typeof setTimeout> | undefined
  function scheduleFlush() {
    clearTimeout(flushTimer)
    flushTimer = setTimeout(() => void get().flush(), FLUSH_MS)
    // a board on this device only keeps versions by itself: one after a pause, or every couple of minutes of steady work
    if (!get().remoteUrl) checkpointer.poke()
  }
  const checkpointer = createCheckpointer(() => get().checkpoint(), { idleMs: 20_000, maxWaitMs: 120_000 })

  return {
    fs: null,
    status: 'booting',
    pendingHandle: null,
    error: null,
    meta: null,
    boards: {},
    currentBoardId: null,
    wsRoot: '',
    wsCandidates: [],
    navStack: [],
    dirtyBoards: new Set(),
    deletedBoards: new Set(),
    assetsTouched: false,
    metaDirty: false,
    treeDirty: false,
    selection: new Set(),
    busy: null,
    busyDetail: null,
    divergence: null,
    remoteUrl: null,
    access: 'write',
    canWrite: true,
    keyExpired: false,
    keyPrompt: false,
    lastCombinedWith: null,
    pendingSync: false,
    head: null,
    commits: [],
    historyDone: false,
    historyLoading: false,
    viewingRef: null,
    viewingBoards: {},

    spaceId: null,

    boot: async () => {
      try {
        const st = useSettings.getState()
        // before 1.9 there was one open repo plus a list of remembered ones: make them the board list, once
        if (!st.spaces.length || !st.activeSpace) {
          const legacy = migrateLegacy({ activeSlot: legacyActiveSlot(), folder: await legacyFolderName(), repos: st.repos }, Date.now())
          // a key remembered per repo that's the same as the account's key adds nothing
          const spaces = legacy.spaces.map((x) => (x.token && x.token === st.token ? { ...x, token: undefined } : x))
          st.set({ spaces, activeSpace: legacy.activeId })
        }
        const { spaces, activeSpace } = useSettings.getState()
        const space = spaces.find((x) => x.id === activeSpace) ?? spaces[0]
        await enterSpace(space, false)
      } catch (e) {
        set({ status: 'error', error: (e as Error).message })
      }
    },

    grantFolder: async () => {
      const h = get().pendingHandle
      if (!h) return
      const fs = await requestFolderPermission(h)
      if (fs) await openFs(fs)
      else toast.err('Folder access denied', 'peepoSad')
    },

    openSpace: async (id) => {
      const space = useSettings.getState().spaces.find((x) => x.id === id)
      if (!space) return false
      if (id === get().spaceId && get().status === 'ready') return true
      if (get().status === 'ready') await leaveSpace()
      return enterSpace(space, true)
    },

    createSpace: async (name) => {
      const st = useSettings.getState()
      const space = newBrowserSpace(uniqueName(st.spaces, name), newId(), Date.now())
      st.setSpaces((l) => upsertSpace(l, space))
      if (get().status === 'ready') await leaveSpace()
      nextSeed = { name: space.name }
      const ok = await enterSpace(space, false)
      nextSeed = null
      return ok ? space.id : null
    },

    addFolderSpace: async (wantRootId) => {
      const picked = await pickFolder()
      if (!picked) return 'cancelled'
      const { fs, handle } = picked
      set({ busy: 'loading' }) // looking through a big folder takes a while
      const inside = await lookInside(fs).finally(() => set({ busy: null }))
      const verdict = judgeFolder(inside, wantRootId)
      if (verdict.kind === 'other') return 'other'
      // a workspace picked again: the one in the list, not a second one on the same files
      const known = await spaceOfFolder(handle, useSettings.getState().spaces)
      if (!known && verdict.kind === 'ask-start') {
        const ok = await confirm({
          title: `Start a workspace in ${handle.name}?`,
          message: 'There are no boards in this folder yet. peeponote would keep its own files next to what is already there.',
          confirmLabel: 'Start one here',
          peepo: 'peepoThink',
        })
        if (!ok) return 'cancelled'
      }
      if (!known && verdict.kind === 'ask-nested') {
        const ok = await confirm({
          title: `Is ${handle.name} a part of a bigger project?`,
          message: 'Its boards have no history of their own. If they belong to a project with Git, cancel and pick the folder of the whole project instead.',
          confirmLabel: 'No, open it',
          peepo: 'peepoThink',
        })
        if (!ok) return 'cancelled'
      }
      if ('dir' in verdict && verdict.dir !== undefined) localStorage.setItem(`peeponote-wsroot:${fs.label}`, verdict.dir)
      if (known) return (await get().openSpace(known.id)) ? 'opened' : 'cancelled'
      const handleKey = `folder:${newId()}`
      await rememberFolder(handleKey, handle)
      const space: Space = { id: handleKey, name: handle.name, store: { kind: 'folder', handleKey }, addedAt: Date.now() }
      useSettings.getState().setSpaces((l) => upsertSpace(l, space))
      if (get().status === 'ready') await leaveSpace()
      nextSeed = { name: handle.name }
      useSettings.getState().set({ activeSpace: space.id })
      set({ spaceId: space.id })
      await openFs(fs)
      nextSeed = null
      return get().status === 'ready' ? 'opened' : 'cancelled'
    },

    openRemote: async (url, token) => {
      const u = url.trim()
      const st = useSettings.getState()
      // a key typed for this one repo (another host, another account) is kept with it; otherwise the account's key
      if (token?.trim() && !st.token) st.set({ token: token.trim() })
      const known = spaceForRemote(st.spaces, u)
      if (known) return get().openSpace(known.id)
      const slot = slotFor(u)
      const space: Space = {
        id: slot,
        name: nameFromUrl(u),
        store: { kind: 'browser', slot },
        remote: u,
        ...(token?.trim() && token.trim() !== useSettings.getState().token ? { token: token.trim() } : {}),
        addedAt: Date.now(),
      }
      if (get().status === 'ready') await leaveSpace()
      const fs = createBrowserFS(slot, `Browser storage · ${u.replace(/^https?:\/\//, '').replace(/\.git$/, '')}`)
      set({ busy: 'cloning', busyDetail: 'downloading…' })
      try {
        if (!(await repo.isRepo(fs))) await download(fs, u, space)
        useSettings.getState().setSpaces((l) => upsertSpace(l, space))
        useSettings.getState().set({ activeSpace: space.id })
        set({ spaceId: space.id, busy: null, busyDetail: null })
        await openFs(fs)
        if (!sameRemote(await repo.getRemoteUrl(fs), u)) await get().setRemote(u)
        noteSpace()
        toast.ok(`Opened ${space.name}.`, 'peepoPog')
        return true
      } catch (e) {
        // the half-downloaded copy goes; the board that was open comes back
        await forgetSpaceStorage(space).catch(() => {})
        toast.fail('Could not open it', e, { url: u })
        const back = useSettings.getState().spaces.find((x) => x.id === useSettings.getState().activeSpace)
        if (back && get().status !== 'ready') await enterSpace(back, false)
        else if (back && get().fs?.label !== fs.label) set({ spaceId: back.id })
        return false
      } finally {
        set({ busy: null, busyDetail: null })
      }
    },

    forgetSpace: async (id) => {
      const st = useSettings.getState()
      const space = st.spaces.find((x) => x.id === id)
      if (!space) return
      if (id === get().spaceId) {
        // step onto another board first (or a fresh one, when this was the last)
        checkpointer.cancel()
        clearTimeout(flushTimer)
        set({ dirtyBoards: new Set(), deletedBoards: new Set(), metaDirty: false })
        const other = st.spaces.find((x) => x.id !== id)
        if (other) await enterSpace(other, false)
        else {
          const fresh = newBrowserSpace('My boards', newId(), Date.now())
          useSettings.getState().setSpaces((l) => upsertSpace(l, fresh))
          nextSeed = { name: fresh.name }
          await enterSpace(fresh, false)
          nextSeed = null
        }
      }
      useSettings.getState().setSpaces((l) => removeSpace(l, id))
      await forgetSpaceStorage(space).catch((e) => console.warn('peeponote: could not clear storage', e))
    },

    renameSpace: (name) => {
      const { meta, boards } = get()
      const n = name.trim()
      if (!meta || !n || get().viewingRef) return
      get().updateMeta({ name: n })
      if (boards[meta.rootBoardId] && boards[meta.rootBoardId].name !== n) get().renameBoard(meta.rootBoardId, n)
      noteSpace()
    },

    connectRemote: async (url) => {
      const fs = get().fs
      const u = url.trim()
      if (!fs || !u) return 'Nothing to connect.'
      if (get().remoteUrl) return 'This workspace is already shared.'
      await get().flush()
      await checkpointer.now()
      checkpointer.cancel()
      // only an empty repo: joining two unrelated histories would make a mess of both
      set({ busy: 'syncing', busyDetail: 'checking the repo…' })
      try {
        if (await remoteHasContent(u, remoteAuth(), chooseTransport(u, useSettings.getState().transport)))
          return 'That repo already has something in it. Pick an empty one, or open it as a workspace of its own.'
      } catch (e) {
        return `Could not reach it: ${(e as Error).message}`
      } finally {
        set({ busy: null, busyDetail: null })
      }
      await get().setRemote(u)
      noteSpace()
      await get().refreshAccess(true)
      // whatever wasn't a version yet becomes one, so everything goes out
      if (isDirty(get())) await get().save()
      else await get().sync({ silent: true })
      return null
    },

    disconnectRemote: async () => {
      await get().flush()
      await get().setRemote('')
      set({ pendingSync: false, keyExpired: false, divergence: null })
      noteSpace()
      await get().refreshAccess(true)
      if (isDirty(get())) checkpointer.poke()
    },

    checkpoint: async () => {
      const fs = get().fs
      if (!fs || get().remoteUrl || get().viewingRef || get().busy || get().status !== 'ready') return
      await get().flush()
      if (!isDirty(get())) return
      const before = get().boards
      try {
        const changes = await repo.stageAll(fs, wsPrefix(), wp(REVIEW_DIR))
        if (changes.added.length + changes.modified.length + changes.deleted.length > 0) await repo.commit(fs, defaultMessage(changes), identity())
        // only what was written is a version now: an edit that landed meanwhile stays unsaved and pokes again
        if (get().boards === before && !selectUnwritten(get())) set({ assetsTouched: false, treeDirty: false, metaDirty: false })
        await get().refreshGit()
      } catch (e) {
        console.warn('peeponote: could not keep a version', e)
      }
    },

    setWsRoot: async (root) => {
      const fs = get().fs
      if (!fs) return
      localStorage.setItem(`peeponote-wsroot:${fs.label}`, root)
      await get().flush()
      await openFs(fs)
    },

    navigate: (boardId) =>
      set((s) => {
        if (boardId === s.currentBoardId) return s
        const stack = s.currentBoardId ? [...s.navStack.filter((id) => id !== boardId), s.currentBoardId].slice(-30) : s.navStack
        saveNav(s.meta?.rootBoardId, boardId, stack)
        return { currentBoardId: boardId, navStack: stack, selection: new Set() }
      }),
    goBack: () =>
      set((s) => {
        const stack = [...s.navStack]
        let target: string | undefined
        while (stack.length && !target) {
          const id = stack.pop()!
          if (s.boards[id]) target = id
        }
        if (!target) return s
        saveNav(s.meta?.rootBoardId, target, stack)
        return { currentBoardId: target, navStack: stack, selection: new Set() }
      }),
    select: (ids, additive) =>
      set((s) => {
        const sel = additive ? new Set(s.selection) : new Set<string>()
        const cards = s.currentBoardId ? (s.viewingRef ? s.viewingBoards : s.boards)[s.currentBoardId]?.cards ?? [] : []
        for (const id of expandGroups(cards, ids)) sel.add(id)
        return { selection: sel }
      }),

    groupCards: (boardId, ids) => {
      if (ids.length < 2) return
      const gid = newId()
      const set_ = new Set(ids)
      mutateBoard(boardId, (b) => ({ ...b, cards: dissolveSingletons(b.cards.map((c) => (set_.has(c.id) ? { ...c, groupId: gid } : c))) }))
    },
    ungroupCards: (boardId, ids) => {
      const set_ = new Set(ids)
      mutateBoard(boardId, (b) => ({
        ...b,
        cards: dissolveSingletons(
          b.cards.map((c) => {
            if (!set_.has(c.id) || !c.groupId) return c
            const { groupId: _g, ...rest } = c
            return rest as Card
          }),
        ),
      }))
    },
    clearSelection: () => set({ selection: new Set() }),

    // new cards start with the style you last gave a card of that kind
    addCard: (boardId, card) => mutateBoard(boardId, (b) => ({ ...b, cards: [...b.cards, withRemembered(card)] })),

    updateCard: (boardId, cardId, patch, opts) => {
      if ('shape' in patch && patch.shape) useLastStyle.getState().rememberShape(patch.shape as ShapeKind)
      mutateBoard(
        boardId,
        (b) => ({
          ...b,
          cards: b.cards.map((c) => (c.id === cardId ? ({ ...c, ...patch } as Card) : c)),
        }),
        opts?.quiet,
        opts?.session,
      )
    },

    moveCards: (boardId, deltas) =>
      mutateBoard(boardId, (b) => ({
        ...b,
        cards: b.cards.map((c) => {
          const d = deltas[c.id]
          return d && !c.locked ? { ...c, x: c.x + d.x, y: c.y + d.y } : c
        }),
      })),

    lockCards: (boardId, ids, locked) =>
      mutateBoard(boardId, (b) => ({ ...b, cards: b.cards.map((c) => (ids.includes(c.id) ? { ...c, locked: locked || undefined } : c)) })),

    removeCards: (boardId, ids) => {
      const b = get().boards[boardId]
      if (!b) return
      const removed = b.cards.filter((c) => ids.includes(c.id))
      if (!removed.length) return
      record(true)
      const nestedBoards = removed.filter((c) => c.type === 'board').length
      // recursively delete nested boards
      const deleted = new Set(get().deletedBoards)
      const boards = { ...get().boards }
      const dirtyBoards = new Set(get().dirtyBoards)
      const rm = (id: string) => {
        const nb = boards[id]
        if (!nb) return
        for (const c of nb.cards) if (c.type === 'board') rm(c.boardId)
        delete boards[id]
        deleted.add(id)
        dirtyBoards.delete(id)
      }
      for (const c of removed) if (c.type === 'board') rm(c.boardId)
      const assetsTouched = get().assetsTouched || removed.some((c) => c.type === 'asset')
      const gone = new Set(ids)
      boards[boardId] = {
        ...b,
        cards: dissolveSingletons(b.cards.filter((c) => !gone.has(c.id))),
        // drop connectors glued to removed cards
        connectors: b.connectors.filter((k) => !('cardId' in k.from && gone.has(k.from.cardId)) && !('cardId' in k.to && gone.has(k.to.cardId))),
      }
      dirtyBoards.add(boardId)
      set({ boards, deletedBoards: deleted, dirtyBoards, assetsTouched, selection: new Set() })
      scheduleFlush()
      const what = nestedBoards ? `${nestedBoards === 1 ? 'Board' : `${nestedBoards} boards`} and ${removed.length - nestedBoards ? `${removed.length - nestedBoards} more ` : ''}` : removed.length === 1 ? cardSummary(removed[0]) : `${removed.length} items`
      toast.action(`${what} deleted (${kbd('⌘Z')} to undo)`, 'Undo', () => get().undoRemoval(), nestedBoards ? 'PepeHands' : 'peepoShy')
    },

    undo: () => {
      const snap = undoStack.pop()
      if (!snap) return false
      redoStack.push({ boards: get().boards, dirtyBoards: new Set(get().dirtyBoards), deletedBoards: new Set(get().deletedBoards), currentBoardId: get().currentBoardId })
      restore(snap)
      return true
    },
    redo: () => {
      const snap = redoStack.pop()
      if (!snap) return false
      undoStack.push({ boards: get().boards, dirtyBoards: new Set(get().dirtyBoards), deletedBoards: new Set(get().deletedBoards), currentBoardId: get().currentBoardId })
      lastMutationAt = 0
      restore(snap)
      return true
    },
    undoRemoval: () => get().undo(),

    bringToFront: (boardId, cardId) =>
      mutateBoard(boardId, (b) => {
        const maxZ = b.cards.reduce((m, c) => Math.max(m, c.z), 0)
        const card = b.cards.find((c) => c.id === cardId)
        if (!card || card.z === maxZ) return b
        return { ...b, cards: b.cards.map((c) => (c.id === cardId ? { ...c, z: maxZ + 1 } : c)) }
      }),

    sendToBack: (boardId, ids) =>
      mutateBoard(boardId, (b) => {
        const minZ = b.cards.reduce((m, c) => Math.min(m, c.z), 0)
        return { ...b, cards: b.cards.map((c) => (ids.includes(c.id) ? { ...c, z: minZ - ids.length + ids.indexOf(c.id) } : c)) }
      }),

    stepZ: (boardId, ids, dir) =>
      mutateBoard(boardId, (b) => {
        const order = [...b.cards].sort((a, c) => a.z - c.z)
        const idx = order.map((c, i) => (ids.includes(c.id) ? i : -1)).filter((i) => i >= 0)
        if (!idx.length) return b
        const lo = Math.min(...idx)
        const hi = Math.max(...idx)
        // the neighbour just beyond the selection in that direction jumps to its other side; nothing to do at the edge
        const edge = dir > 0 ? hi + 1 : lo - 1
        if (edge < 0 || edge >= order.length) return b
        const neighbour = order[edge]
        const rest = order.filter((c) => c !== neighbour)
        rest.splice(dir > 0 ? lo : hi, 0, neighbour)
        const zOf = new Map(rest.map((c, i) => [c.id, i + 1]))
        return { ...b, cards: b.cards.map((c) => (zOf.get(c.id) !== c.z ? { ...c, z: zOf.get(c.id)! } : c)) }
      }),

    insert: (boardId, cards, connectors) => {
      mutateBoard(boardId, (b) => {
        const maxZ = b.cards.reduce((m, c) => Math.max(m, c.z), 0)
        // the newcomers go on top of everything, but keep their own stacking: what lay above stays above
        // (the list is in creation order, so numbering by position would put an older rectangle over newer text)
        const rank = new Map(
          cards
            .map((c, i) => ({ i, z: c.z ?? 0 }))
            .sort((x, y) => x.z - y.z || x.i - y.i)
            .map((o, n) => [o.i, n]),
        )
        return {
          ...b,
          cards: [...b.cards, ...cards.map((c, i) => ({ ...c, z: maxZ + 1 + rank.get(i)! }))],
          connectors: [...b.connectors, ...connectors],
        }
      })
      if (cards.some((c) => c.type === 'asset')) set({ assetsTouched: true, treeDirty: true })
    },

    createBoard: (parentId, name, at) => {
      const id = newId()
      const board: Board = { id, name, parentId, createdAt: new Date().toISOString(), cards: [], connectors: [] }
      const parent = get().boards[parentId]
      const z = parent ? parent.cards.reduce((m, c) => Math.max(m, c.z), 0) + 1 : 1
      record(true)
      const dirtyBoards = new Set(get().dirtyBoards)
      dirtyBoards.add(id)
      set({ boards: { ...get().boards, [id]: board }, dirtyBoards })
      scheduleFlush()
      lastMutationAt = Date.now() // the parent's card below is the same step
      mutateBoard(parentId, (b) => ({
        ...b,
        cards: [...b.cards, withRemembered({ id: newId(), type: 'board', boardId: id, x: at.x, y: at.y, w: 200, h: 96, z })],
      }))
      return id
    },

    renameBoard: (boardId, name) => mutateBoard(boardId, (b) => ({ ...b, name })),
    setBoardIcon: (boardId, icon) => mutateBoard(boardId, (b) => ({ ...b, icon })),
    setBoardSlug: (boardId, slugRaw) => {
      const slug = slugRaw.trim()
      const b = get().boards[boardId]
      if (!b) return false
      if (slug) {
        const siblings = Object.values(get().boards).filter((x) => x.parentId === b.parentId && x.id !== boardId)
        const err = validateSlug(slug, siblings.map(boardSlug), undefined)
        if (err) {
          toast.err(err)
          return false
        }
      }
      mutateBoard(boardId, (x) => {
        const { slug: _s, ...rest } = x
        return slug ? { ...rest, slug } : (rest as Board)
      })
      return true
    },
    setCardSlug: (boardId, cardId, slugRaw) => {
      const slug = slugRaw.trim()
      const b = get().boards[boardId]
      if (!b) return false
      if (slug) {
        const err = validateSlug(slug, b.cards.filter((c) => c.id !== cardId).map(cardSlug))
        if (err) {
          toast.err(err)
          return false
        }
      }
      mutateBoard(boardId, (x) => ({
        ...x,
        cards: x.cards.map((c) => {
          if (c.id !== cardId) return c
          const { slug: _s, ...rest } = c
          return (slug ? { ...rest, slug } : rest) as Card
        }),
      }))
      return true
    },

    updateMeta: (patch) => {
      const meta = get().meta
      if (!meta || get().viewingRef) return
      const settings = { ...(meta.settings ?? {}), ...(patch.settings ?? {}) }
      set({ meta: { ...meta, ...(patch.name !== undefined ? { name: patch.name } : {}), settings }, metaDirty: true })
      scheduleFlush()
    },

    styleCards: (boardId, ids, patch) => {
      const keys = new Set((get().boards[boardId]?.cards ?? []).filter((c) => ids.includes(c.id)).map(styleKeyOf))
      for (const k of keys) useLastStyle.getState().rememberCard(k, patch)
      mutateBoard(boardId, (b) => ({
        ...b,
        cards: b.cards.map((c) => (ids.includes(c.id) ? ({ ...c, style: mergeStyle(c.style, patch) } as Card) : c)),
      }))
    },
    styleConnectors: (boardId, ids, patch) => {
      useLastStyle.getState().rememberConnector(patch)
      mutateBoard(boardId, (b) => ({
        ...b,
        connectors: b.connectors.map((k) => (ids.includes(k.id) ? { ...k, style: mergeStyle(k.style, patch) } : k)),
      }))
    },
    setBoardStyle: (boardId, patch) => mutateBoard(boardId, (b) => ({ ...b, style: mergeStyle(b.style, patch) })),

    addConnector: (boardId, c) => {
      const last = useLastStyle.getState()
      const style = c.style ?? (Object.keys(last.connector).length ? { ...last.connector } : undefined)
      mutateBoard(boardId, (b) => ({ ...b, connectors: [...b.connectors, { ...c, style }] }))
    },
    updateConnector: (boardId, id, patch) => {
      if (patch.arrows) useLastStyle.getState().rememberArrows(patch.arrows)
      mutateBoard(boardId, (b) => ({ ...b, connectors: b.connectors.map((k) => (k.id === id ? { ...k, ...patch } : k)) }))
    },
    removeConnectors: (boardId, ids) => {
      mutateBoard(boardId, (b) => ({ ...b, connectors: b.connectors.filter((k) => !ids.includes(k.id)) }))
      set({ selection: new Set() })
    },

    addAssets: async (boardId, files, at) => {
      const fs = get().fs
      if (!fs || get().viewingRef) return
      let dx = 0
      for (const file of files) {
        const buf = await file.arrayBuffer()
        const hash = await sha1Short(buf)
        const path = `${ASSETS_DIR}/${hash}-${safeName(file.name)}`
        for (const f of assetFiles(path, new Uint8Array(buf))) await writeBytes(fs, abs(fs, wp(f.path)), f.bytes)
        const kind = detectKind(file.name, file.type)
        let size = kind === 'audio' ? { w: 300, h: 130 } : kind === 'code' || kind === 'data' ? { w: 320, h: 260 } : { w: 280, h: 280 }
        if (kind === 'image' || kind === 'texture') size = (await pictureSize(file)) ?? size
        const b = get().boards[boardId]
        const z = b ? b.cards.reduce((m, c) => Math.max(m, c.z), 0) + 1 : 1
        get().addCard(boardId, {
          id: newId(),
          type: 'asset',
          x: at.x + dx,
          y: at.y,
          ...size,
          z,
          path,
          name: file.name,
          mime: file.type,
          size: file.size,
          kind,
        })
        dx += size.w + 20
      }
      set({ assetsTouched: true, treeDirty: true })
    },

    flush: async () => {
      clearTimeout(flushTimer)
      const { fs, boards, dirtyBoards, deletedBoards, meta, metaDirty } = get()
      if (!fs || get().viewingRef || (dirtyBoards.size === 0 && deletedBoards.size === 0 && !metaDirty)) return
      if (metaDirty && meta) {
        await writeText(fs, abs(fs, wp(WORKSPACE_FILE)), JSON.stringify(meta, null, 2))
        if (get().meta === meta) set({ metaDirty: false })
      }
      const written: [string, Board][] = []
      for (const id of dirtyBoards) {
        const b = boards[id]
        if (!b) continue
        await writeText(fs, abs(fs, wp(boardPath(id))), JSON.stringify(b, null, 2))
        written.push([id, b])
      }
      const removed: string[] = []
      for (const id of deletedBoards) {
        const p = abs(fs, wp(boardPath(id)))
        if (await exists(fs, p)) await fs.promises.unlink(p)
        removed.push(id)
      }
      // browser storage keeps its directory table in memory for a while — make it durable now
      await fs.persist?.()
      // only clear what hasn't changed again while we were writing
      const nextDirty = new Set(get().dirtyBoards)
      for (const [id, b] of written) if (get().boards[id] === b) nextDirty.delete(id)
      const nextDeleted = new Set(get().deletedBoards)
      for (const id of removed) nextDeleted.delete(id)
      set({ dirtyBoards: nextDirty, deletedBoards: nextDeleted, treeDirty: true })
      // a board changed under us while we were writing (e.g. a quiet auto-size right after an edit): go again
      if (nextDirty.size || nextDeleted.size) scheduleFlush()
    },

    save: async (message) => {
      if (!get().canWrite) {
        // GitHub says this account may not push here: never start a commit that could not go out
        if (useReview.getState().identity.kind === 'github') toast.err('Read only: you are not a collaborator on this repo.', 'peepoSad')
        else toast.action('Sign in with GitHub to save.', 'Sign in', () => window.dispatchEvent(new CustomEvent('peeponote:identify')), 'peepoShy')
        return false
      }
      const fs = get().fs
      if (!fs || get().viewingRef) return false
      if (!get().remoteUrl) {
        // on this device only, saving is automatic: ⌘S just doesn't wait for the pause
        await checkpointer.now()
        await get().checkpoint()
        toast.ok('Saved on this device.', 'peepoClap')
        return true
      }
      // one save or sync at a time: a second ⌘S during a slow one used to make an empty version and race it to GitHub
      let waited = false
      while (get().busy) {
        waited = true
        await whenIdle(useWorkspace)
      }
      if (get().fs !== fs || get().viewingRef) return false
      if (waited && !isDirty(get()) && !get().pendingSync) return true // the one before took everything
      if (!isDirty(get())) {
        if (get().pendingSync) {
          await get().sync()
          return true
        }
        toast.info('Nothing new to share.', 'peepoSit')
        return false
      }
      set({ busy: 'saving' })
      let mine = true // `busy` is ours to clear, until the sync takes over
      try {
        await get().flush()
        await collectUnusedAssets(fs, get().boards)
        await splitBigAssets(fs)
        const changes = await repo.stageAll(fs, wsPrefix(), wp(REVIEW_DIR))
        const n = changes.added.length + changes.modified.length + changes.deleted.length
        if (n === 0) {
          set({ dirtyBoards: new Set(), deletedBoards: new Set(), assetsTouched: false, metaDirty: false, treeDirty: false })
          toast.info('Nothing changed.', 'peepoSit')
          return false
        }
        const msg = message?.trim() || defaultMessage(changes)
        await repo.commit(fs, msg, identity())
        set({ dirtyBoards: new Set(), deletedBoards: new Set(), assetsTouched: false, metaDirty: false, treeDirty: false })
        await get().refreshGit()
        if (!useSettings.getState().token) toast.ok('Saved.', 'peepoClap')
        // a save also syncs when a remote is set up: pull others' work, merge if needed, push
        if (get().remoteUrl && useSettings.getState().token) {
          set({ busy: null })
          mine = false
          if (get().keyExpired) {
            keyDied(true)
            toast.info('Saved in this browser. It goes out once you paste a new GitHub key.', 'peepoSit')
          } else if (navigator.onLine) await get().sync({ silent: true })
          else {
            set({ pendingSync: true })
            toast.info("You're offline — saved here; it goes out as soon as you're back online.", 'peepoSit')
          }
        }
        return true
      } catch (e) {
        console.error(e)
        toast.fail('Save failed', e, { storage: get().fs?.label, head: get().head?.oid, remote: get().remoteUrl })
        return false
      } finally {
        if (mine) set({ busy: null })
      }
    },

    sync: async ({ silent } = {}) => {
      const ctx = syncCtx()
      if (!ctx) {
        toast.err('This workspace is not shared.', 'monkaS')
        return
      }
      const { fs } = ctx
      if (get().busy) return
      if (!navigator.onLine) {
        set({ pendingSync: true })
        if (!silent) toast.info("You're offline — will sync when the connection is back.", 'peepoSit')
        return
      }
      // a dead key fails every time: ask for a new one instead of trying (a new key clears this)
      if (get().keyExpired) return keyDied(!silent)
      set({ busy: 'syncing', busyDetail: null, pendingSync: false })
      /**
       * both sides have new commits: with no unsaved edits and no card touched by both → merge quietly
       * (returns true, nothing pushed yet); otherwise the plain-language dialog takes over (returns false)
       */
      const combine = async (local: string, remote: string, st: SyncState): Promise<boolean> => {
        const dirty = isDirty(get())
        const who = await authorsBetween(fs, remote, local)
        if (dirty) {
          set({ divergence: { ...st, who, dirty } })
          return false
        }
        const probe = await mergeRemote(fs, local, remote, 'ours', identity(), progress, true)
        if (probe.conflicts !== 0) {
          set({ divergence: { ...st, who, dirty } })
          return false
        }
        await mergeRemote(fs, local, remote, 'ours', identity(), progress)
        await reloadBoards(fs)
        set({ lastCombinedWith: who })
        return true
      }
      /**
       * versions not shared yet may hold files GitHub refuses (e.g. committed from a terminal into a folder workspace):
       * list them and let the person split or compress them before anything is sent; false = they said not now
       */
      const shrinkTooBig = async (): Promise<boolean> => {
        const local = await repo.headOid(fs)
        if (!local) return true
        progress('checking file sizes…')
        const base = await repo.remoteHead(fs)
        const limit = ctx.transport === 'api' ? API_FILE_LIMIT : GIT_FILE_LIMIT
        const files = await findBigFiles(fs, local, base, limit)
        if (!files.length) return true
        const how = await useBigFiles.getState().ask(files, limit)
        if (!how) {
          toast.info(`Not shared: ${files.length === 1 ? `${files[0].path} is` : `${files.length} files are`} too big for GitHub.`, 'peepoSit')
          return false
        }
        progress(how === 'split' ? 'splitting big files…' : 'compressing big files…')
        await shrinkBigFiles(fs, local, base, files, how)
        await get().refreshGit()
        return true
      }
      /** push; when the remote moved meanwhile (someone's auto-commit landed), fetch, combine and try again */
      const pushWithRetry = async (): Promise<boolean> => {
        if (!ctx.auth.token) throw new Error('Sign in with GitHub to share.')
        for (let attempt = 0; attempt < 4; attempt++) {
          if (!(await shrinkTooBig())) return false
          try {
            await pushRemote(ctx, progress)
            return true
          } catch (e) {
            if (!(e instanceof NotFastForwardError)) throw e
            const remote2 = await fetchRemote(ctx, progress)
            const local2 = await repo.headOid(fs)
            const st2 = await compare(fs, local2, remote2)
            if (st2.relation === 'diverged') {
              if (!(await combine(local2!, remote2!, st2))) return false // dialog is up
            } else if (st2.relation === 'behind') {
              await resetTo(fs, remote2!)
              await reloadBoards(fs)
              return true
            } else if (st2.relation === 'same') return true
          }
        }
        throw new Error('The remote keeps changing under us — try again in a moment.')
      }
      try {
        const remote = await fetchRemote(ctx, progress)
        const local = await repo.headOid(fs)
        const st = await compare(fs, local, remote)
        const dirty = isDirty(get())
        switch (st.relation) {
          case 'same':
            if (!silent) toast.info('Up to date.', 'peepoSit')
            break
          case 'remote-empty':
          case 'ahead': {
            if (await pushWithRetry()) toast.ok('Shared.', 'peepoRun')
            break
          }
          case 'local-empty':
          case 'behind':
            if (dirty) {
              if (local && (await pullUnderDrafts(fs, local, remote!))) {
                toast.ok("Brought in others' changes. Yours are still here.", 'peepoGlad')
              } else toast.err('Others changed a card you are editing — Save yours first, then they get combined.', 'peepoShy')
              break
            }
            progress('updating working tree…')
            await resetTo(fs, remote!)
            await reloadBoards(fs)
            toast.ok("Brought in others' changes.", 'peepoGlad')
            break
          case 'diverged':
            if ((await combine(local!, remote!, st)) && (await pushWithRetry())) toast.ok(`Combined with ${get().lastCombinedWith}'s changes and shared.`, 'peepoClap')
            break
        }
        await get().refreshGit()
      } catch (e) {
        console.error(e)
        if (diedOfBadKey(e, ctx)) keyDied(true)
        else toast.fail('Sync failed', e, { remote: ctx.remoteUrl, transport: ctx.transport, head: get().head?.oid, hasToken: !!ctx.auth.token, storage: fs.label })
      } finally {
        set({ busy: null, busyDetail: null })
      }
    },

    autoSync: async () => {
      const ctx = syncCtx()
      if (!ctx || get().busy || get().viewingRef || get().divergence || get().keyExpired || document.visibilityState === 'hidden' || !navigator.onLine) return
      const { fs } = ctx
      let mine = false // `busy` is ours to clear; a save or sync may start while we are still looking
      try {
        const remote = await fetchRemote(ctx)
        const local = await repo.headOid(fs)
        if (!remote || remote === local) return
        const st = await compare(fs, local, remote)
        if (st.relation !== 'behind' && st.relation !== 'local-empty') {
          // diverged: something to decide — say so once per remote head, don't nag
          if (st.relation === 'diverged' && lastNotifiedRemote !== remote) {
            lastNotifiedRemote = remote
            const who = await authorsBetween(fs, remote, local)
            const dirty = isDirty(get())
            // both sides moved. Clean tree + nobody edited the same card → combine and push by ourselves
            if (!dirty && ctx.auth.token) {
              const probe = await mergeRemote(fs, local!, remote, 'ours', identity(), progress, true)
              if (probe.conflicts === 0) {
                if (get().busy) return
                set({ busy: 'syncing', busyDetail: 'combining changes…' })
                mine = true
                await mergeRemote(fs, local!, remote, 'ours', identity(), progress)
                await reloadBoards(fs)
                await pushRemote(ctx, progress)
                toast.ok(`Combined with ${who}'s changes and shared.`, 'peepoClap')
                return
              }
            }
            // real clashes (or unsaved edits): ask, in plain words
            set({ divergence: { ...st, who, dirty } })
          }
          return
        }
        if (isDirty(get()) && useSettings.getState().autoPull && !get().busy) {
          // others' commits don't touch what I'm editing → pull them in and keep my drafts on top
          set({ busy: 'syncing', busyDetail: 'bringing in changes…' })
          mine = true
          const who = await authorsBetween(fs, remote, local)
          const ok = await pullUnderDrafts(fs, local!, remote)
          set({ busy: null, busyDetail: null })
          mine = false
          if (ok) {
            lastNotifiedRemote = remote
            toast.ok(`${who} made changes. Yours are still here.`, 'peepoHey')
            return
          }
        }
        if (isDirty(get()) || !useSettings.getState().autoPull) {
          // can't (or shouldn't) pull automatically — say so, once per remote head
          if (lastNotifiedRemote !== remote) {
            lastNotifiedRemote = remote
            const who = await authorsBetween(fs, remote, local)
            toast.action(
              isDirty(get()) ? `${who} made changes. Save yours to bring theirs in.` : `${who} made changes.`,
              isDirty(get()) ? 'Save' : 'Bring in',
              () => void (isDirty(get()) ? get().save() : get().sync()),
              'peepoShy',
            )
          }
          return
        }
        if (get().busy) return // a save started meanwhile
        set({ busy: 'syncing', busyDetail: 'pulling changes…' })
        mine = true
        const who = await authorsBetween(fs, remote, local)
        await resetTo(fs, remote)
        await reloadBoards(fs)
        lastNotifiedRemote = remote
        toast.ok(`${who} made changes.`, 'peepoHey')
      } catch (e) {
        // background job: log, don't toast on every flaky network tick
        console.warn('auto-sync', e)
        if (diedOfBadKey(e, ctx)) keyDied(false)
      } finally {
        if (mine) set({ busy: null, busyDetail: null })
      }
    },

    resolveDivergence: async (mode) => {
      const d = get().divergence
      const ctx = syncCtx()
      if (!d || !ctx || !d.local || !d.remote) return
      set({ divergence: null, busy: 'syncing', busyDetail: null })
      try {
        const { fs } = ctx
        if (mode === 'force-push') {
          await pushRemote(ctx, progress, true)
          toast.ok('Shared your version over theirs.', 'monkaS')
        } else if (mode === 'take-theirs') {
          // "throw away mine" includes stray uncommitted files (e.g. drafts written to an old workspace location)
          clearTimeout(flushTimer)
          set({ dirtyBoards: new Set(), deletedBoards: new Set(), metaDirty: false, assetsTouched: false })
          await repo.discardWorktree(fs)
          await resetTo(fs, d.remote)
          await reloadBoards(fs)
          toast.ok("Took their version. Your changes since the last time you shared are gone.", 'FeelsOkayMan')
        } else {
          const r = await mergeRemote(fs, d.local, d.remote, mode === 'merge-ours' ? 'ours' : 'theirs', identity(), progress)
          await reloadBoards(fs)
          await pushRemote(ctx, progress)
          toast.ok(
            `Combined${r.conflicts ? `, ${r.conflicts} clash${r.conflicts === 1 ? '' : 'es'} settled,` : ''} and shared.`,
            'peepoClap',
          )
        }
        await get().refreshGit()
      } catch (e) {
        console.error(e)
        toast.fail('Could not resolve', e, { mode, local: d.local, remote: d.remote, transport: ctx.transport })
      } finally {
        set({ busy: null, busyDetail: null })
      }
    },

    push: async () => {
      await get().sync()
      return true
    },

    pull: async () => {
      await get().sync()
    },

    setRemote: async (url) => {
      const fs = get().fs
      if (!fs) return
      await repo.setRemoteUrl(fs, url)
      set({ remoteUrl: url.trim() || null })
    },

    refreshAccess: async (force) => {
      const { remoteUrl } = get()
      const { access, badKey } = await repoAccess(remoteUrl, useSettings.getState().token, force)
      // the dialog comes up by itself once, the moment the key is found dead; after "Later" the top bar keeps saying it
      set({ access, canWrite: access === 'write', keyExpired: badKey, ...(badKey && !get().keyExpired ? { keyPrompt: true } : {}) })
    },

    askForKey: (open) => set({ keyPrompt: open }),

    keyRenewed: async () => {
      set({ keyPrompt: false })
      await get().refreshAccess(true)
      await useReview.getState().refreshIdentity()
      if (get().status === 'ready' && get().remoteUrl && navigator.onLine && !get().keyExpired && get().access !== 'locked') await get().sync({ silent: true })
    },

    refreshGit: async () => {
      const fs = get().fs
      if (!fs) return
      // first page only; the History panel asks for more as you scroll (a long log would stall the UI otherwise)
      const [commits, remoteUrl] = await Promise.all([repo.log(fs, HISTORY_PAGE), repo.getRemoteUrl(fs)])
      set({ commits, head: commits[0] ?? null, remoteUrl, historyDone: commits.length < HISTORY_PAGE })
      await get().refreshAccess()
      // review files change with commits we didn't make here (a pull, or another tab on the same storage) → re-read
      const rv = useReview.getState()
      if (rv.loaded && rv.loadedHead !== (commits[0]?.oid ?? null)) await rv.load(fs)
    },

    loadMoreHistory: async () => {
      const { fs, commits, historyDone, historyLoading } = get()
      if (!fs || historyDone || historyLoading || !commits.length) return
      set({ historyLoading: true })
      try {
        const last = commits[commits.length - 1]
        // log from the last commit we have (inclusive) → drop it, keep the rest
        const more = (await repo.log(fs, HISTORY_PAGE + 1, last.oid)).slice(1)
        const seen = new Set(commits.map((c) => c.oid))
        const fresh = more.filter((c) => !seen.has(c.oid))
        set({ commits: [...get().commits, ...fresh], historyDone: more.length < HISTORY_PAGE })
      } finally {
        set({ historyLoading: false })
      }
    },

    viewCommit: async (oid) => {
      const fs = get().fs
      if (!fs) return
      if (!oid) {
        set({ viewingRef: null, viewingBoards: {}, selection: new Set() })
        return
      }
      set({ busy: 'loading' })
      try {
        const files = await repo.listFilesAt(fs, oid)
        const boards: Record<string, Board> = {}
        for (const f of files) {
          const rel = unwp(f)
          if (!rel || !rel.startsWith(`${BOARDS_DIR}/`) || !rel.endsWith('.json')) continue
          try {
            const b = parseBoard(await repo.readTextAt(fs, oid, f))
            boards[b.id] = b
          } catch {
            /* skip */
          }
        }
        const cur = get().currentBoardId
        const meta = get().meta
        set({
          viewingRef: oid,
          viewingBoards: boards,
          selection: new Set(),
          currentBoardId: cur && boards[cur] ? cur : meta && boards[meta.rootBoardId] ? meta.rootBoardId : Object.keys(boards)[0] ?? cur,
        })
      } catch (e) {
        toast.fail('Could not open that version', e, { commit: oid })
      } finally {
        set({ busy: null })
      }
    },

    discardChanges: async () => {
      const fs = get().fs
      if (!fs || !isDirty(get())) return
      const n = get().dirtyBoards.size + get().deletedBoards.size
      const ok = await confirm({
        title: 'Throw away your unsaved changes?',
        message: `Everything since your last save goes${n ? ` — edits on ${n} board${n === 1 ? '' : 's'}${get().assetsTouched || get().treeDirty ? ', plus added files' : ''}` : ''}. This cannot be undone.`,
        confirmLabel: 'Discard changes',
        danger: true,
        peepo: 'peepoThink',
      })
      if (!ok) return
      // a pending draft flush must not write the edits back while we're resetting
      clearTimeout(flushTimer)
      set({ busy: 'loading', dirtyBoards: new Set(), deletedBoards: new Set(), metaDirty: false, assetsTouched: false })
      try {
        if (await repo.headOid(fs)) await repo.discardWorktree(fs)
        await reloadBoards(fs)
        toast.ok('Back to your last save.', 'peepoSit')
      } catch (e) {
        toast.fail('Discard failed', e)
      } finally {
        set({ busy: null })
      }
    },
    restoreCommit: async (oid) => {
      const fs = get().fs
      if (!fs) return
      set({ busy: 'loading' })
      try {
        await repo.hardResetTo(fs, oid)
        const { meta, boards } = await loadBoards(fs)
        set({
          meta,
          boards,
          viewingRef: null,
          viewingBoards: {},
          dirtyBoards: new Set(),
          deletedBoards: new Set(),
          assetsTouched: false,
          metaDirty: false,
          treeDirty: false,
          currentBoardId: meta.rootBoardId,
        })
        await get().refreshGit()
        toast.ok('Restored. Time travel complete.', 'peepoPog')
      } catch (e) {
        toast.fail('Restore failed', e, { commit: oid })
      } finally {
        set({ busy: null })
      }
    },
  }
})

/** Merge a style patch; `undefined` values delete keys, empty result becomes undefined. */
function mergeStyle<T extends object>(cur: T | undefined, patch: Partial<T>): T | undefined {
  const next = { ...(cur ?? {}) } as Record<string, unknown>
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k]
    else next[k] = v
  }
  return Object.keys(next).length ? (next as T) : undefined
}

function defaultMessage(c: repo.ChangeSummary) {
  const names: Record<string, string> = {}
  const { boards, meta } = useWorkspace.getState()
  const st = useSettings.getState()
  const listed = st.spaces.find((x) => x.id === st.activeSpace)?.name ?? ''
  for (const b of Object.values(boards)) names[b.id] = b.parentId ? b.name : spaceTitle(meta?.name, b.name, listed || b.name)
  return versionTitle(c, names)
}

/** Boards as currently displayed (live or historical) */
export const selectBoards = (s: WorkspaceState) => (s.viewingRef ? s.viewingBoards : s.boards)

/** Read raw bytes for an asset path, honoring history view. */
export async function readAssetBytes(path: string): Promise<Uint8Array> {
  const { fs, viewingRef } = useWorkspace.getState()
  if (!fs) throw new Error('no fs')
  if (viewingRef) return readAsset((p) => repo.readBlobAt(fs, viewingRef, wp(p)), path)
  return readAsset((p) => readBytes(fs, abs(fs, wp(p))), path)
}
