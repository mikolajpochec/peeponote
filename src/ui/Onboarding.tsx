import { useSettings } from '../store/settings'
import { Peepo } from './Peepo'
import { kbd } from './keys'
import { openFromGitHub } from './dialogs'
import { openFolder } from './openFolder'
import { supportsFolderAccess } from '../fs'

const primary = 'rounded-lg bg-frog-500 px-4 py-2 text-[14px] font-bold text-white hover:bg-frog-400'
const ghost = 'rounded-lg px-4 py-2 text-[14px] font-semibold text-frog-200 hover:bg-(--hover-strong)'

/**
 * First run: one screen. Boards work on this device straight away; GitHub is for later, per board, when you want to
 * share one. Someone who was sent a shared board goes straight to opening it.
 */
export function Onboarding({ onFinish }: { onFinish: () => void }) {
  const set = useSettings((s) => s.set)
  const finish = (then?: () => void) => {
    // the default plugins stay on; Settings → Plugins changes them any time, so the old one-time question never comes
    set({ onboarded: true, pluginsChosen: true })
    onFinish()
    then?.()
  }
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-full w-full max-w-lg flex-col overflow-auto rounded-2xl border border-(--hair) bg-swamp-800 p-6 shadow-2xl scrollbar-thin">
        <div className="mb-4 flex items-start gap-3">
          <Peepo name="peepoHey" size={56} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-2xl font-black tracking-tight">Welcome to peeponote</h2>
            <p className="text-[13px] text-frog-200/70">Endless boards for notes, pictures, to-dos and files.</p>
          </div>
        </div>
        <ul className="space-y-1.5 text-[13px] text-frog-200/80">
          <li>· Everything is kept on this device as you work. No account, nothing to save by hand.</li>
          <li>· Grab cards from the palette, or double-click the board for a note. Drop any file onto it.</li>
          <li>· Several workspaces, one per project, switched at the top of the list. Each one can be shared on GitHub whenever you like, for a backup or to work on it together.</li>
          <li>· {kbd('⌘Z')} undoes, History goes back further.</li>
        </ul>
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button className={primary} autoFocus onClick={() => finish()}>
            Start
          </button>
          {supportsFolderAccess && (
            <button className={ghost} onClick={() => finish(() => void openFolder())}>
              Open a folder…
            </button>
          )}
          <button className={ghost} onClick={() => finish(openFromGitHub)}>
            Open from GitHub…
          </button>
        </div>
      </div>
    </div>
  )
}
