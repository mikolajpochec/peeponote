interface BusyStore {
  getState(): { busy: unknown }
  subscribe(listener: () => void): () => void
}

/**
 * Resolves once nothing is running. Several waiters wake together, so claim the turn with
 * `while (store.getState().busy) await whenIdle(store)` and set `busy` right after, with no await in between.
 */
export async function whenIdle(store: BusyStore): Promise<void> {
  while (store.getState().busy) {
    await new Promise<void>((resolve) => {
      const stop = store.subscribe(() => {
        if (store.getState().busy) return
        stop()
        resolve()
      })
    })
  }
}
