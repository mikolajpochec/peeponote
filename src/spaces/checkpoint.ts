/**
 * Automatic history points for boards that live only on this device. Edits already reach the disk within a
 * quarter second; a checkpoint turns them into a version you can go back to in History.
 *
 * Requirements:
 *  - a checkpoint is taken after `idleMs` without a new edit (each edit restarts the wait),
 *  - but never later than `maxWaitMs` after the first edit since the last one, so a long session still gets versions,
 *  - `now()` takes it at once (switching boards, leaving the page) and cancels the wait,
 *  - `cancel()` forgets the wait without running,
 *  - nothing runs when no edit came in since the last checkpoint,
 *  - a run that is still going is never started twice: an edit during it schedules the next one.
 */

export interface Timers {
  set: (fn: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
  now: () => number
}

export interface Checkpointer {
  /** an edit happened */
  poke: () => void
  /** take it now, if there's anything to take */
  now: () => Promise<void>
  cancel: () => void
}

export const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
}

export function createCheckpointer(run: () => Promise<void>, opts: { idleMs: number; maxWaitMs: number; timers?: Timers }): Checkpointer {
  const t = opts.timers ?? realTimers
  let timer: unknown = null
  /** when the first edit since the last checkpoint came in (null = nothing waiting) */
  let firstEditAt: number | null = null
  let running: Promise<void> | null = null

  const stop = () => {
    if (timer !== null) t.clear(timer)
    timer = null
  }
  const schedule = () => {
    stop()
    if (firstEditAt === null) return
    const wait = Math.max(0, Math.min(opts.idleMs, firstEditAt + opts.maxWaitMs - t.now()))
    timer = t.set(() => {
      timer = null
      void take()
    }, wait)
  }
  async function take(): Promise<void> {
    if (running) {
      // an edit landed while writing: the next one is scheduled once this one ends
      await running
      return
    }
    if (firstEditAt === null) return
    stop()
    firstEditAt = null
    running = run()
      .catch((e) => console.warn('peeponote: automatic save failed', e))
      .finally(() => {
        running = null
        schedule()
      })
    await running
  }

  return {
    poke: () => {
      if (firstEditAt === null) firstEditAt = t.now()
      if (!running) schedule()
    },
    now: take,
    cancel: () => {
      stop()
      firstEditAt = null
    },
  }
}
