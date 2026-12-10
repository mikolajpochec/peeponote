import { expect, test } from 'bun:test'
import { create } from 'zustand'
import { whenIdle } from './whenIdle'

const store = () => create<{ busy: string | null }>(() => ({ busy: null }))

test('goes straight on when nothing is running', async () => {
  await whenIdle(store())
})

test('waits for the running job', async () => {
  const s = store()
  s.setState({ busy: 'saving' })
  let done = false
  const waiting = whenIdle(s).then(() => (done = true))
  await Bun.sleep(5)
  expect(done).toBe(false)
  s.setState({ busy: null })
  await waiting
  expect(done).toBe(true)
})

test('a job handing over to the next one in the same breath is still one job', async () => {
  const s = store()
  s.setState({ busy: 'saving' })
  let done = false
  const waiting = whenIdle(s).then(() => (done = true))
  s.setState({ busy: null })
  s.setState({ busy: 'syncing' })
  await Bun.sleep(5)
  expect(done).toBe(false)
  s.setState({ busy: null })
  await waiting
})

test('two waiters take turns', async () => {
  const s = store()
  s.setState({ busy: 'saving' })
  let running = 0
  let most = 0
  const job = async () => {
    while (s.getState().busy) await whenIdle(s)
    s.setState({ busy: 'saving' })
    most = Math.max(most, ++running)
    await Bun.sleep(2)
    running--
    s.setState({ busy: null })
  }
  const both = Promise.all([job(), job()])
  s.setState({ busy: null })
  await both
  expect(most).toBe(1)
})
