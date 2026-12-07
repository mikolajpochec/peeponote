import { selectDirty, useWorkspace } from '../store/workspace'
import type { Space } from '../spaces/spaces'
import { confirm } from './confirm'
import { shortRepo } from './GitHubDialogs'

/** what removing a workspace is called: a folder or a shared one is only taken off this device, a local one is deleted */
export const removeLabel = (space: Space) => (space.store.kind === 'folder' || space.remote ? `Remove ${space.name} from this device…` : `Delete ${space.name}…`)

/** take a workspace off this device, after saying exactly what that means for it */
export async function removeSpace(space: Space): Promise<void> {
  const ws = useWorkspace.getState()
  const unsent = space.id === ws.spaceId && (selectDirty(ws) || ws.pendingSync)
  const ok = await confirm(
    space.store.kind === 'folder'
      ? { title: `Remove ${space.name} from the list?`, message: 'The folder and everything in it stay on your disk. You can add it again with Open a folder.', confirmLabel: 'Remove' }
      : space.remote
        ? {
            title: `Remove ${space.name} from this device?`,
            message: `The copy on GitHub (${shortRepo(space.remote)}) stays, and you can open it again any time.${unsent ? ' Your changes that were not shared yet are lost.' : ''}`,
            confirmLabel: 'Remove',
            danger: !!unsent,
          }
        : {
            title: `Delete ${space.name}?`,
            message: 'It lives only on this device, so its boards, pictures and history are gone for good. Share it on GitHub first if you want to keep a copy.',
            confirmLabel: 'Delete for good',
            danger: true,
          },
  )
  if (ok) await useWorkspace.getState().forgetSpace(space.id)
}
