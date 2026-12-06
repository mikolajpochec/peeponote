import { createBrowserFS, wipeBrowserFS } from './lightning'
import { createFolderFS, supportsFolderAccess } from './fsa'
import { kvDel, kvGet, kvSet } from './handleStore'
import type { PeepoFS } from './types'
import { DEFAULT_SLOT, LEGACY_FOLDER_KEY, type Space } from '../spaces/spaces'

export * from './types'
export { supportsFolderAccess }

export type MountResult =
  | { status: 'ok'; fs: PeepoFS }
  | { status: 'needs-permission'; handle: FileSystemDirectoryHandle }
  | { status: 'missing' }

/** before 1.9: which browser slot was active ('peeponote' = the original single slot). Read once by the move to the board list. */
const SLOT_KEY = 'peeponote-slot'
export function legacyActiveSlot(): string | null {
  try {
    const raw = localStorage.getItem(SLOT_KEY)
    if (raw) return (JSON.parse(raw) as { name: string }).name || null
  } catch {
    /* fall through */
  }
  return null
}

/** name of the folder whose handle was stored before 1.9, or null when there is none */
export async function legacyFolderName(): Promise<string | null> {
  if (!supportsFolderAccess) return null
  const h = await kvGet<FileSystemDirectoryHandle>(LEGACY_FOLDER_KEY).catch(() => undefined)
  return h ? h.name : null
}

/**
 * A storage label per space. It keys a few per-device memories (which folder of a monorepo is the workspace), so
 * spaces that existed before 1.9 keep the label they had then.
 */
export function spaceLabel(space: Space, folderName?: string): string {
  if (space.store.kind === 'folder') return `Folder: ${folderName ?? space.name}`
  if (space.store.slot === DEFAULT_SLOT) return 'Browser storage (IndexedDB)'
  if (space.remote && space.store.slot.startsWith('peeponote:')) return `Browser storage · ${space.remote.trim().replace(/^https?:\/\//, '').replace(/\.git$/, '')}`
  return `Browser storage · ${space.store.slot}`
}

/** Mounts a space. A folder may need a click to re-grant access, or may be gone. */
export async function mountSpace(space: Space): Promise<MountResult> {
  if (space.store.kind === 'browser') return { status: 'ok', fs: createBrowserFS(space.store.slot, spaceLabel(space)) }
  const handle = await kvGet<FileSystemDirectoryHandle>(space.store.handleKey).catch(() => undefined)
  if (!handle || !supportsFolderAccess) return { status: 'missing' }
  const perm = await handle.queryPermission({ mode: 'readwrite' })
  if (perm === 'granted') return { status: 'ok', fs: createFolderFS(handle) }
  return { status: 'needs-permission', handle }
}

export async function requestFolderPermission(handle: FileSystemDirectoryHandle): Promise<PeepoFS | null> {
  const perm = await handle.requestPermission({ mode: 'readwrite' })
  if (perm !== 'granted') return null
  return createFolderFS(handle)
}

/** Ask for a folder and remember it under `handleKey`. Null when the picker was cancelled. */
export async function pickFolder(handleKey: string): Promise<{ fs: PeepoFS; name: string } | null> {
  if (!supportsFolderAccess) return null
  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' })
    await kvSet(handleKey, handle)
    return { fs: createFolderFS(handle), name: handle.name }
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return null
    throw e
  }
}

/** Remove a space's data from this device: a browser slot is wiped, a folder is only forgotten (its files stay). */
export async function forgetSpaceStorage(space: Space): Promise<void> {
  if (space.store.kind === 'browser') {
    await wipeBrowserFS(space.store.slot)
    // the emptied database goes as well (best effort: a connection still open just leaves it empty)
    for (const name of [space.store.slot, `${space.store.slot}_lock`]) indexedDB.deleteDatabase(name)
  } else await kvDel(space.store.handleKey).catch(() => {})
}

/**
 * Show where a folder is. A web page can't open Finder/Explorer for a folder it holds a handle to
 * (there's no path and no "reveal" API), so we open the system folder picker *at* that folder — the closest
 * thing available. Returns true when a picker was shown.
 */
export async function revealFolder(space: Space): Promise<boolean> {
  if (!supportsFolderAccess || space.store.kind !== 'folder') return false
  const handle = await kvGet<FileSystemDirectoryHandle>(space.store.handleKey).catch(() => undefined)
  if (!handle) return false
  try {
    await window.showDirectoryPicker({ mode: 'read', startIn: handle })
  } catch (e) {
    if ((e as DOMException)?.name !== 'AbortError') throw e
  }
  return true
}
