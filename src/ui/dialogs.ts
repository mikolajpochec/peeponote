import { create } from 'zustand'
import type { OpenRequest } from '../nav/openRequest'
import type { Space } from '../spaces/spaces'

/** Dialogs any part of the app can open: sharing the open board on GitHub, opening a board from GitHub or from a terminal. */
interface Dialogs {
  share: boolean
  openRemote: boolean
  /** `peepo open` needs a person: to pick the folder (or the copy kept in this browser), or it went to another tab */
  request: { req: OpenRequest; step: 'pick'; copy: Space | null } | { req: OpenRequest; step: 'elsewhere' } | null
  set: (patch: Partial<Omit<Dialogs, 'set'>>) => void
}

export const useDialogs = create<Dialogs>((set) => ({
  share: false,
  openRemote: false,
  request: null,
  set: (patch) => set(patch),
}))

export const openShare = () => useDialogs.getState().set({ share: true })
export const openFromGitHub = () => useDialogs.getState().set({ openRemote: true })
