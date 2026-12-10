import { useState } from 'react'
import { supportsFolderAccess } from '../fs'
import { openCopy, openHere, pickFor } from '../nav/openFlow'
import { toast } from '../store/toast'
import { useWorkspace } from '../store/workspace'
import { useDialogs } from './dialogs'
import { Frame } from './GitHubDialogs'
import { Problem } from './KeyForm'
import { MOD } from './keys'

const primary = 'rounded-lg bg-frog-500 px-4 py-2 text-[14px] font-bold text-white hover:bg-frog-400 disabled:cursor-not-allowed disabled:opacity-40'
const ghost = 'rounded-lg px-4 py-2 text-[14px] font-semibold text-frog-200 hover:bg-(--hover-strong) disabled:opacity-40'

/** browsers let a page close a tab that has shown nothing else, which the one a terminal just opened hasn't */
function closeTab() {
  window.close()
  setTimeout(() => toast.info("The browser won't let a page close this tab. Close it yourself."), 500)
}

/** `peepo open` in a terminal, when it can't be answered without asking */
export function OpenRequestDialog() {
  const request = useDialogs((s) => s.request)
  const busy = useWorkspace((s) => s.busy)
  const [wrong, setWrong] = useState(false)
  if (!request) return null
  const { req } = request
  const close = () => useDialogs.getState().set({ request: null })

  if (request.step === 'elsewhere')
    return (
      <Frame peepo="peepoHey" title="Open in your other tab" sub="This workspace is already open there, and that tab is now showing the board.">
        <p className="text-[13px] text-frog-200/80">You can close this tab. Two tabs changing the same workspace would write over each other.</p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} autoFocus onClick={closeTab}>
            Close this tab
          </button>
          <button className={ghost} onClick={() => void openHere(req)}>
            Open it here anyway
          </button>
        </div>
      </Frame>
    )

  const folder = req.dir?.split(/[\\/]/).pop()
  const pick = async () => {
    setWrong(false)
    try {
      setWrong(!(await pickFor(req)))
    } catch (e) {
      toast.fail('Could not open the folder', e)
    }
  }
  return (
    <Frame peepo="peepoThink" title={folder ? `Open ${folder}` : 'Open the folder'} sub={supportsFolderAccess ? 'A browser only lets a page into a folder you pick yourself. Pick it once, and next time it opens right away.' : undefined} onClose={close}>
      {req.dir && (
        <div className="flex items-center gap-2 rounded-lg bg-swamp-700/60 px-3 py-2">
          <code className="min-w-0 flex-1 break-all text-[13px]">{req.dir}</code>
          <button
            className="shrink-0 text-[12px] font-semibold text-frog-200/70 hover:text-white"
            onClick={() =>
              void navigator.clipboard.writeText(req.dir!).then(
                () => toast.ok('Path copied.'),
                () => toast.err('Could not copy it.'),
              )
            }
          >
            Copy
          </button>
        </div>
      )}
      {wrong && <Problem>{`That folder doesn't hold this workspace.${req.dir ? ` Pick ${req.dir}.` : ''}`}</Problem>}
      {supportsFolderAccess ? (
        MOD === '⌘' && req.dir && <p className="text-[12px] text-frog-200/60">Copy the path, then press ⇧⌘G in the folder window and paste it.</p>
      ) : (
        <p className="text-[13px] text-frog-200/80">This browser can't open folders. Run the command again with <code>--browser "Google Chrome"</code> (Edge works too).</p>
      )}
      <div className="flex flex-wrap gap-2">
        {supportsFolderAccess && (
          <button className={primary} autoFocus disabled={!!busy} onClick={() => void pick()}>
            Choose the folder…
          </button>
        )}
        {request.copy && (
          <button className={ghost} disabled={!!busy} title="What this browser downloaded from GitHub, which may differ from the folder" onClick={() => void openCopy(req, request.copy!.id)}>
            Open the copy in this browser
          </button>
        )}
      </div>
    </Frame>
  )
}
