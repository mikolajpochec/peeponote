import { describe, expect, test } from 'bun:test'
import { answerOtherTabs, askOtherTabs } from './otherTabs'

describe('asking the other tabs', () => {
  test('nobody there', async () => expect(await askOtherTabs({ rootId: 'r' }, 60)).toBe(false))
  test('a tab that has it goes there and says so', async () => {
    const seen: string[] = []
    const stop = answerOtherTabs((r) => (seen.push(`${r.rootId}/${r.boardId}`), true))
    expect(await askOtherTabs({ rootId: 'r', boardId: 'b' }, 500)).toBe(true)
    expect(seen).toEqual(['r/b'])
    stop()
  })
  test('a tab with another workspace keeps quiet', async () => {
    const stop = answerOtherTabs((r) => r.rootId === 'other')
    expect(await askOtherTabs({ rootId: 'r' }, 60)).toBe(false)
    stop()
  })
  test('a stopped tab does not answer', async () => {
    answerOtherTabs(() => true)()
    expect(await askOtherTabs({ rootId: 'r' }, 60)).toBe(false)
  })
  test('answers to somebody else are not ours', async () => {
    const stop = answerOtherTabs((r) => r.rootId === 'a')
    const [a, b] = await Promise.all([askOtherTabs({ rootId: 'a' }, 300), askOtherTabs({ rootId: 'b' }, 300)])
    expect([a, b]).toEqual([true, false])
    stop()
  })
})
