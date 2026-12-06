import { describe, expect, test } from 'bun:test'
import { createCheckpointer, type Timers } from './checkpoint'

/** a hand-driven clock: `advance(ms)` fires whatever came due */
function fakeTimers() {
  let t = 0
  let seq = 0
  const pending = new Map<number, { at: number; fn: () => void }>()
  const timers: Timers = {
    set: (fn, ms) => {
      const id = ++seq
      pending.set(id, { at: t + ms, fn })
      return id
    },
    clear: (h) => void pending.delete(h as number),
    now: () => t,
  }
  /** let promise callbacks that are already queued run, as a real event loop would between timers */
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const advance = async (ms: number) => {
    const end = t + ms
    for (;;) {
      await settle()
      const due = [...pending.entries()].filter(([, p]) => p.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      pending.delete(due[0])
      t = due[1].at
      due[1].fn()
    }
    t = end
    await settle()
  }
  return { timers, advance }
}

function setup(run: () => Promise<void> = async () => {}) {
  const clock = fakeTimers()
  let runs = 0
  const cp = createCheckpointer(
    async () => {
      runs++
      await run()
    },
    { idleMs: 1000, maxWaitMs: 5000, timers: clock.timers },
  )
  return { cp, clock, runs: () => runs }
}

describe('createCheckpointer', () => {
  test('nothing happens without an edit', async () => {
    const { clock, runs } = setup()
    await clock.advance(60_000)
    expect(runs()).toBe(0)
  })

  test('runs once after the idle time', async () => {
    const { cp, clock, runs } = setup()
    cp.poke()
    await clock.advance(999)
    expect(runs()).toBe(0)
    await clock.advance(1)
    expect(runs()).toBe(1)
    await clock.advance(10_000)
    expect(runs()).toBe(1)
  })

  test('each edit restarts the wait', async () => {
    const { cp, clock, runs } = setup()
    cp.poke()
    await clock.advance(800)
    cp.poke()
    await clock.advance(800)
    expect(runs()).toBe(0)
    await clock.advance(200)
    expect(runs()).toBe(1)
  })

  test('steady editing still gets a version by the max wait', async () => {
    const { cp, clock, runs } = setup()
    for (let i = 0; i < 12; i++) {
      cp.poke()
      await clock.advance(500)
    }
    // 6 s of edits every 0.5 s: the idle wait never ends, the max wait (5 s) does
    expect(runs()).toBe(1)
  })

  test('now() runs at once and cancels the wait', async () => {
    const { cp, clock, runs } = setup()
    cp.poke()
    await cp.now()
    expect(runs()).toBe(1)
    await clock.advance(10_000)
    expect(runs()).toBe(1)
  })

  test('now() without an edit does nothing', async () => {
    const { cp, runs } = setup()
    await cp.now()
    expect(runs()).toBe(0)
  })

  test('cancel() forgets the edit', async () => {
    const { cp, clock, runs } = setup()
    cp.poke()
    cp.cancel()
    await clock.advance(10_000)
    await cp.now()
    expect(runs()).toBe(0)
  })

  test('an edit during a run schedules the next one instead of overlapping', async () => {
    let release!: () => void
    let running = 0
    let maxRunning = 0
    const { cp, clock, runs } = setup(async () => {
      running++
      maxRunning = Math.max(maxRunning, running)
      await new Promise<void>((r) => (release = r))
      running--
    })
    cp.poke()
    await clock.advance(1000)
    expect(runs()).toBe(1)
    cp.poke() // while the first is still writing
    await clock.advance(1000)
    expect(maxRunning).toBe(1)
    release()
    await clock.advance(0)
    await clock.advance(1000)
    expect(runs()).toBe(2)
    release()
    expect(maxRunning).toBe(1)
  })

  test('a failing run does not stop later ones', async () => {
    let fail = true
    const { cp, clock, runs } = setup(async () => {
      if (fail) throw new Error('disk full')
    })
    cp.poke()
    await clock.advance(1000)
    fail = false
    cp.poke()
    await clock.advance(1000)
    expect(runs()).toBe(2)
  })
})
