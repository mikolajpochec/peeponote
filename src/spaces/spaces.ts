/**
 * Top-level boards. Each one is its own git repo on this device ("space" in the code, "board" on screen): a browser
 * storage slot or a folder on disk, optionally connected to a GitHub repo. The list lives in this browser's settings;
 * what a space holds (boards, history, remote) lives in its repo.
 *
 * Before 1.9 there was one active repo at a time (`peeponote-slot` or a folder handle) plus a list of remembered
 * remotes (`settings.repos`); `migrateLegacy` turns that into this list without losing any of them.
 */

export type SpaceStore = { kind: 'browser'; slot: string } | { kind: 'folder'; handleKey: string }

export interface Space {
  /** stable id on this device: the slot name or the folder handle key */
  id: string
  /** the title shown while the space isn't open (refreshed every time it is) */
  name: string
  store: SpaceStore
  /** where it's shared, when it is (cached; the repo's own git config is the truth) */
  remote?: string
  /** its root board's id (cached): how a link from the terminal finds it */
  rootId?: string
  /** a key remembered for this repo before 1.9; only used when no GitHub account is signed in */
  token?: string
  addedAt: number
}

/** the browser slot every install started with */
export const DEFAULT_SLOT = 'peeponote'
/** where the one folder handle lived before 1.9 */
export const LEGACY_FOLDER_KEY = 'folderHandle'
/** the name a fresh workspace got before 1.9 (meta.name), and the root board's name: neither tells spaces apart */
export const GENERIC_NAMES = ['peeponote', 'Home']

export interface LegacyState {
  /** the browser slot that was active (`peeponote-slot`), null = the default one */
  activeSlot: string | null
  /** name of the folder whose handle was stored, null when there was none */
  folder: string | null
  /** remembered remotes, each with its own browser slot */
  repos: { url: string; token: string; slot: string; lastUsed: number }[]
}

export const spaceId = (store: SpaceStore): string => (store.kind === 'browser' ? store.slot : store.handleKey)

/** 'https://github.com/a/vampire-game.git' → 'vampire-game' */
export function nameFromUrl(url: string): string {
  const clean = url.trim().replace(/\/+$/, '').replace(/\.git$/i, '')
  const last = clean.split('/').pop()?.trim()
  return last || clean
}

const normRemote = (u: string) =>
  u
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')

/** same repo, however it was typed: case, scheme, trailing slash and `.git` don't matter */
export function sameRemote(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a?.trim() || !b?.trim()) return false
  return normRemote(a) === normRemote(b)
}

const browserSpace = (slot: string, name: string, now: number, extra: Partial<Space> = {}): Space => ({
  id: slot,
  name,
  store: { kind: 'browser', slot },
  ...extra,
  addedAt: now,
})

/** the pre-1.9 state as a list, plus which one was open */
export function migrateLegacy(legacy: LegacyState, now: number): { spaces: Space[]; activeId: string } {
  const spaces: Space[] = []
  if (legacy.folder !== null) spaces.push({ id: LEGACY_FOLDER_KEY, name: legacy.folder || 'Folder', store: { kind: 'folder', handleKey: LEGACY_FOLDER_KEY }, addedAt: now })
  const repoSpace = (r: LegacyState['repos'][number]) => browserSpace(r.slot, nameFromUrl(r.url), now, { remote: r.url, ...(r.token ? { token: r.token } : {}) })
  const activeSlot = legacy.activeSlot || DEFAULT_SLOT
  const activeRepo = legacy.repos.find((r) => r.slot === activeSlot)
  spaces.push(activeRepo ? repoSpace(activeRepo) : browserSpace(activeSlot, 'My boards', now))
  const rest = legacy.repos.filter((r) => r.slot !== activeSlot).sort((a, b) => b.lastUsed - a.lastUsed)
  for (const r of rest) if (!spaces.some((s) => s.id === r.slot)) spaces.push(repoSpace(r))
  return { spaces, activeId: spaces[0].id }
}

/** a new, empty space in its own browser slot */
export function newBrowserSpace(name: string, rand: string, now: number): Space {
  return browserSpace(`peeponote-space-${rand}`, name, now)
}

export function spaceForRemote(spaces: Space[], url: string): Space | undefined {
  return spaces.find((s) => sameRemote(s.remote, url))
}

/** replace the space with the same id, or add it at the end */
export function upsertSpace(spaces: Space[], s: Space): Space[] {
  return spaces.some((x) => x.id === s.id) ? spaces.map((x) => (x.id === s.id ? s : x)) : [...spaces, s]
}

export function patchSpace(spaces: Space[], id: string, patch: Partial<Omit<Space, 'id' | 'store'>>): Space[] {
  return spaces.map((s) => {
    if (s.id !== id) return s
    const next: Space = { ...s, ...patch }
    // `remote: undefined` means "not shared any more": drop the key rather than keep an undefined field
    for (const k of Object.keys(patch) as (keyof Space)[]) if (next[k] === undefined) delete next[k]
    return next
  })
}

export function removeSpace(spaces: Space[], id: string): Space[] {
  return spaces.filter((s) => s.id !== id)
}

const meaningful = (n: string | undefined) => !!n?.trim() && !GENERIC_NAMES.includes(n.trim())

/**
 * What a space is called: the workspace name when someone gave it one, else its root board's name, else what we
 * knew it as before it was opened. The defaults ("peeponote", "Home") don't count, or every space would be "Home".
 */
export function spaceTitle(metaName: string | undefined, rootName: string | undefined, fallback: string): string {
  if (meaningful(metaName)) return metaName!.trim()
  if (meaningful(rootName)) return rootName!.trim()
  return fallback.trim() || rootName?.trim() || 'Untitled'
}

/** `base`, or `base 2`, `base 3`… when that name is taken (case-insensitive) */
export function uniqueName(spaces: Space[], base: string): string {
  const b = base.trim() || 'New board'
  const taken = new Set(spaces.map((s) => s.name.trim().toLowerCase()))
  if (!taken.has(b.toLowerCase())) return b
  for (let n = 2; ; n++) if (!taken.has(`${b} ${n}`.toLowerCase())) return `${b} ${n}`
}
