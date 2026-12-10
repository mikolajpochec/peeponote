/**
 * Two tabs on one workspace would write over each other, and every `peepo open` starts a new tab. So a new tab
 * first asks the ones already open: whoever has that workspace goes to the board, and the new tab steps aside.
 */
import type { OpenRequest } from './openRequest'

const CHANNEL = 'peeponote-open'
type Message = { kind: 'ask'; id: string; req: OpenRequest } | { kind: 'mine'; id: string }

/** true when another tab has the workspace and went there */
export function askOtherTabs(req: OpenRequest, timeoutMs = 400): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(false)
  return new Promise((resolve) => {
    const ch = new BroadcastChannel(CHANNEL)
    const id = crypto.randomUUID()
    const done = (taken: boolean) => {
      clearTimeout(timer)
      ch.close()
      resolve(taken)
    }
    const timer = setTimeout(() => done(false), timeoutMs)
    ch.onmessage = (e: MessageEvent<Message>) => {
      if (e.data.kind === 'mine' && e.data.id === id) done(true)
    }
    ch.postMessage({ kind: 'ask', id, req } satisfies Message)
  })
}

/** answer other tabs' questions; `go` says whether this tab has the workspace (and goes there). Returns: stop. */
export function answerOtherTabs(go: (req: OpenRequest) => boolean): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const ch = new BroadcastChannel(CHANNEL)
  ch.onmessage = (e: MessageEvent<Message>) => {
    if (e.data.kind === 'ask' && go(e.data.req)) ch.postMessage({ kind: 'mine', id: e.data.id } satisfies Message)
  }
  return () => ch.close()
}
