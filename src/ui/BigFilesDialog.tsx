import { useEffect } from 'react'
import { useBigFiles } from './bigFiles'
import { Peepo } from './Peepo'

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`

/** Asked before a push when versions not shared yet hold files GitHub refuses. */
export function BigFilesDialog() {
  const current = useBigFiles((s) => s.current)
  const answer = useBigFiles((s) => s.answer)
  useEffect(() => {
    if (!current) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') answer(null)
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [current, answer])
  if (!current) return null
  const many = current.files.length > 1
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" onClick={() => answer(null)}>
      <div role="dialog" aria-label="Files too big for GitHub" className="flex max-h-full w-full max-w-lg flex-col rounded-2xl border border-(--hair) bg-swamp-800 p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <Peepo name="monkaS" size={44} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-black tracking-tight">{many ? `${current.files.length} files are too big for GitHub` : 'A file is too big for GitHub'}</h2>
            <p className="mt-1 text-[13px] text-frog-200/70">
              GitHub takes files up to {mb(current.limit)} here. Peeponote can store {many ? 'them' : 'it'} in smaller pieces and share as usual. Only versions not shared yet change; the whole {many ? 'files stay' : 'file stays'} on this computer, left out of git.
            </p>
          </div>
        </div>
        <ul className="mt-3 min-h-0 overflow-auto rounded-lg bg-swamp-900/60 p-2 text-[12px]">
          {current.files.map((f) => (
            <li key={f.oid + f.path} className="flex items-baseline gap-2 py-0.5">
              <span className="min-w-0 flex-1 truncate font-mono text-frog-100" title={f.path}>
                {f.path}
              </span>
              <span className="shrink-0 font-semibold">{mb(f.size)}</span>
              <span className="hidden max-w-[40%] shrink truncate text-frog-200/50 sm:inline" title={`${f.commit.oid.slice(0, 7)} ${f.commit.message.split('\n')[0]}`}>
                {f.commit.message.split('\n')[0]}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid gap-2">
          <button autoFocus onClick={() => answer('split')} className="rounded-lg bg-frog-500 px-3 py-2 text-left text-white hover:bg-frog-400">
            <div className="text-[13px] font-bold">Split into parts</div>
            <div className="text-[12px] text-white/80">Same bytes in pieces (name.part-001, …). To join on another computer: cat name.part-* &gt; name</div>
          </button>
          <button onClick={() => answer('compress')} className="rounded-lg bg-swamp-700 px-3 py-2 text-left hover:bg-swamp-600">
            <div className="text-[13px] font-bold">Compress</div>
            <div className="text-[12px] text-frog-200/70">Zipped as name.gz (in parts if still too big). Smaller on GitHub; unzip to use it.</div>
          </button>
          <button onClick={() => answer(null)} className="justify-self-end rounded-md px-3 py-1.5 text-[13px] font-semibold hover:bg-swamp-700">
            Not now
          </button>
        </div>
      </div>
    </div>
  )
}
