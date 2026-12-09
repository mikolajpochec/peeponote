import { create } from 'zustand'
import type { BigFile, Shrink } from '../git/bigFiles'

interface BigFilesState {
  current: { files: BigFile[]; limit: number; resolve: (how: Shrink | null) => void } | null
  ask: (files: BigFile[], limit: number) => Promise<Shrink | null>
  answer: (how: Shrink | null) => void
}

/** "these files are too big for GitHub: split them, compress them or stop" before a push */
export const useBigFiles = create<BigFilesState>((set, get) => ({
  current: null,
  ask: (files, limit) =>
    new Promise<Shrink | null>((resolve) => {
      get().current?.resolve(null)
      set({ current: { files, limit, resolve } })
    }),
  answer: (how) => {
    get().current?.resolve(how)
    set({ current: null })
  },
}))
