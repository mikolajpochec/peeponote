import { useWorkspace } from '../store/workspace'
import { useSettings } from '../store/settings'
import { confirm } from './confirm'
import { Peepo } from './Peepo'

/**
 * What the board area shows while a board opens, or when it can't: a folder that needs a click before the browser
 * lets us in, or one that's gone. The board list stays next to it, so another board is always one click away.
 */
export function BootScreen({ onOpenSettings }: { onOpenSettings: () => void }) {
  const status = useWorkspace((s) => s.status)
  const error = useWorkspace((s) => s.error)
  const grantFolder = useWorkspace((s) => s.grantFolder)
  const pendingHandle = useWorkspace((s) => s.pendingHandle)
  const forgetSpace = useWorkspace((s) => s.forgetSpace)
  const spaceId = useWorkspace((s) => s.spaceId)
  const space = useSettings((s) => s.spaces.find((x) => x.id === spaceId))

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
      <Peepo name={status === 'error' ? 'PepeHands' : status === 'needs-permission' ? 'peepoShy' : 'peepoThink'} size={120} className={status === 'booting' ? 'peepo-bounce' : ''} />
      {status === 'booting' && <p className="text-frog-200/70">Opening your boards…</p>}
      {status === 'needs-permission' && (
        <>
          <p className="max-w-md text-frog-200/80">
            <b>{space?.name ?? pendingHandle?.name}</b> is kept in the folder <b>{pendingHandle?.name}</b>. Browsers ask once more before letting a page into a folder.
          </p>
          <button onClick={grantFolder} className="rounded-lg bg-frog-500 px-4 py-2 font-bold text-white hover:bg-frog-400">
            Open the folder
          </button>
        </>
      )}
      {status === 'error' && (
        <>
          <p className="max-w-lg text-frog-200/80">{error}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {space && (
              <button
                onClick={async () => {
                  const ok = await confirm({
                    title: `Remove ${space.name} from the list?`,
                    message: space.store.kind === 'folder' ? 'Nothing on your disk is touched.' : 'Whatever is left of it on this device goes too.',
                    confirmLabel: 'Remove',
                  })
                  if (ok) await forgetSpace(space.id)
                }}
                className="rounded-lg bg-swamp-600 px-4 py-2 font-bold hover:bg-swamp-500"
              >
                Remove from the list
              </button>
            )}
            <button onClick={onOpenSettings} className="rounded-lg bg-swamp-600 px-4 py-2 font-bold hover:bg-swamp-500">
              Settings
            </button>
          </div>
        </>
      )}
    </div>
  )
}
