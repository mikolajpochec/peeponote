import { create } from 'zustand'

/** Dialogs any part of the app can open: sharing the open board on GitHub, opening a board from GitHub. */
interface Dialogs {
  share: boolean
  openRemote: boolean
  set: (patch: Partial<Omit<Dialogs, 'set'>>) => void
}

export const useDialogs = create<Dialogs>((set) => ({
  share: false,
  openRemote: false,
  set: (patch) => set(patch),
}))

export const openShare = () => useDialogs.getState().set({ share: true })
export const openFromGitHub = () => useDialogs.getState().set({ openRemote: true })
