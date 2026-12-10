/**
 * What happens when the app is opened by `peepo open`: a tab that already has the workspace goes to the board;
 * otherwise this one opens its folder when the browser knows it, and asks for the folder when it doesn't.
 */
import { useSettings } from '../store/settings'
import { useWorkspace } from '../store/workspace'
import { useDialogs } from '../ui/dialogs'
import { openLink, parseLink } from './links'
import { matchSpaces, parseOpenRequest, targetHash, type OpenRequest } from './openRequest'
import { answerOtherTabs, askOtherTabs } from './otherTabs'

/** leave the board asked for in the address: the app goes there as soon as the workspace is open */
function aim(req: OpenRequest) {
  history.replaceState(null, '', targetHash(req) ?? location.pathname + location.search)
}

function goTo(req: OpenRequest) {
  const t = parseLink(targetHash(req) ?? '')
  if (t) openLink(t)
}

let started: Promise<void> | null = null

/** the app's start: the last workspace, or the one the address asks for */
export function startApp(): Promise<void> {
  return (started ??= start())
}

async function start() {
  const req = parseOpenRequest(location.hash)
  if (!req) return useWorkspace.getState().boot()
  aim(req)
  if (await askOtherTabs(req)) return useDialogs.getState().set({ request: { req, step: 'elsewhere' } })
  await openHere(req)
}

/** open what was asked for in this tab */
export async function openHere(req: OpenRequest): Promise<void> {
  useDialogs.getState().set({ request: null })
  const ws = useWorkspace.getState()
  const { folder, copy } = matchSpaces(req, useSettings.getState().spaces)
  if (folder) {
    if (ws.status === 'booting') {
      useSettings.getState().set({ activeSpace: folder.id })
      return ws.boot()
    }
    if (await ws.openSpace(folder.id)) goTo(req)
    return
  }
  // not known here yet: the last workspace opens as usual, and the folder is asked for on top of it
  if (ws.status === 'booting') await ws.boot()
  useDialogs.getState().set({ request: { req, step: 'pick', copy } })
}

/** the answer to "pick the folder"; false when it wasn't the right one */
export async function pickFor(req: OpenRequest): Promise<boolean> {
  aim(req)
  const r = await useWorkspace.getState().addFolderSpace(req.rootId)
  if (r === 'opened') {
    useDialogs.getState().set({ request: null })
    goTo(req)
  }
  return r !== 'other'
}

/** the answer "open the copy in this browser" */
export async function openCopy(req: OpenRequest, id: string): Promise<void> {
  aim(req)
  useDialogs.getState().set({ request: null })
  if (await useWorkspace.getState().openSpace(id)) goTo(req)
}

/** an address with a request pasted into a running app */
export function onHash() {
  const req = parseOpenRequest(location.hash)
  if (!req) return
  aim(req)
  void openHere(req)
}

/** other tabs asking for the folder that is open here */
export const listenToOtherTabs = () =>
  answerOtherTabs((req) => {
    const { status, meta, spaceId } = useWorkspace.getState()
    const space = useSettings.getState().spaces.find((s) => s.id === spaceId)
    if (status !== 'ready' || meta?.rootBoardId !== req.rootId || space?.store.kind !== 'folder') return false
    goTo(req)
    window.focus()
    return true
  })
