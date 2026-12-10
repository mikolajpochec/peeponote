/**
 * GitHub, one board at a time.
 *
 * Share: the open top-level board goes to a repo of its own (a new private one by default, named after the board),
 * or, once shared, says where it lives and lets you stop. Open: a board someone shared (or you did, elsewhere)
 * comes onto this device as a new top-level board.
 *
 * Both start with signing in when nobody is: one key covers every board.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createRepo, GhError, listOrgs, listPushableRepos, plainGhError, slug, type GhRepo } from '../git/ghAccount'
import { checkAccess, type AccessResult } from '../git/access'
import { useReview } from '../store/review'
import { useSettings } from '../store/settings'
import { selectBoards, useWorkspace } from '../store/workspace'
import { spaceTitle } from '../spaces/spaces'
import { KeyForm, Problem, useSignIn } from './KeyForm'
import { TokenHelp } from './TokenHelp'
import { Peepo } from './Peepo'
import { confirm } from './confirm'
import { useDialogs } from './dialogs'
import type { PeepoName } from '../theme/peepos'

const field = 'w-full rounded-md bg-swamp-700 px-3 py-2 text-[14px] outline-none focus:ring-1 focus:ring-frog-400 placeholder:text-frog-200/30'
const primary = 'rounded-lg bg-frog-500 px-4 py-2 text-[14px] font-bold text-white hover:bg-frog-400 disabled:cursor-not-allowed disabled:opacity-40'
const ghost = 'rounded-lg px-4 py-2 text-[14px] font-semibold text-frog-200 hover:bg-(--hover-strong) disabled:opacity-40'
const hint = 'text-[12px] leading-relaxed text-frog-200/60'

export const shortRepo = (u: string) => u.replace(/^https?:\/\//, '').replace(/^github\.com\//, '').replace(/\.git$/, '')
/** where a shared board lives, in words: "On GitHub: me/boards", or the host for anything else */
export const whereShared = (u: string) => (webUrl(u) ? `On GitHub: ${shortRepo(u)}` : `Shared at ${shortRepo(u)}`)
export const webUrl = (u: string) => (/^https?:\/\/github\.com\//.test(u) ? u.replace(/\.git$/, '') : null)

/** the frame these dialogs share; without `onClose` only its own buttons lead out */
export function Frame({ peepo, title, sub, onClose, children }: { peepo: PeepoName; title: string; sub?: ReactNode; onClose?: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!onClose) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-lg flex-col gap-4 overflow-auto rounded-2xl border border-(--hair) bg-swamp-800 p-5 shadow-2xl scrollbar-thin" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <Peepo name={peepo} size={40} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-lg font-black">{title}</div>
            {sub && <div className={hint}>{sub}</div>}
          </div>
          {onClose && (
            <button onClick={onClose} className="text-frog-200/60 hover:text-white" aria-label="Close">
              ✕
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  )
}

/** sign in first; everything below needs the account */
function SignInFirst({ why }: { why: string }) {
  const form = useSignIn(async () => {
    await useReview.getState().refreshIdentity()
  })
  return (
    <div className="space-y-3">
      <p className={hint}>{why}</p>
      <KeyForm form={form} />
      <button className={primary} disabled={form.busy || !form.key.trim()} onClick={() => void form.check(form.key)}>
        {form.busy ? 'Checking…' : 'Sign in'}
      </button>
    </div>
  )
}

/** your GitHub repos, searchable; `pick` gets the clone URL */
function RepoList({ pick, busy, filter }: { pick: (url: string) => void; busy: boolean; filter?: (r: GhRepo) => boolean }) {
  const token = useSettings((s) => s.token)
  const [repos, setRepos] = useState<GhRepo[] | null>(null)
  const [query, setQuery] = useState('')
  const [problem, setProblem] = useState<string>()
  useEffect(() => {
    listPushableRepos(token).then(setRepos, (e: unknown) => {
      setRepos([])
      setProblem(plainGhError(e))
    })
  }, [token])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (repos ?? []).filter((r) => (!filter || filter(r)) && (!q || r.full_name.toLowerCase().includes(q))).slice(0, 40)
  }, [repos, query, filter])
  return (
    <div>
      <Problem>{problem}</Problem>
      <input className={`${field} mb-1`} placeholder="Search your repos" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="max-h-56 overflow-auto scrollbar-thin">
        {repos === null && <p className="px-2 py-1.5 text-[12px] text-frog-200/50">Looking…</p>}
        {repos && !shown.length && <p className="px-2 py-1.5 text-[12px] text-frog-200/50">Nothing found.</p>}
        {shown.map((r) => (
          <button
            key={r.full_name}
            disabled={busy}
            onClick={() => pick(`https://github.com/${r.full_name}.git`)}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-(--hover) disabled:opacity-40"
          >
            <span className="text-[13px]">{r.private ? '🔒' : '📂'}</span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{r.full_name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------- share

export function ShareDialog() {
  const open = useDialogs((s) => s.share)
  const close = () => useDialogs.getState().set({ share: false })
  if (!open) return null
  return <Share onClose={close} />
}

function Share({ onClose }: { onClose: () => void }) {
  const remoteUrl = useWorkspace((s) => s.remoteUrl)
  const meta = useWorkspace((s) => s.meta)
  const boards = useWorkspace(selectBoards)
  const listed = useSettings((s) => s.spaces.find((x) => x.id === s.activeSpace)?.name ?? '')
  const name = spaceTitle(meta?.name, meta ? boards[meta.rootBoardId]?.name : undefined, listed)
  if (remoteUrl) return <Shared name={name} url={remoteUrl} onClose={onClose} />
  return <Connect name={name} onClose={onClose} />
}

/** already on GitHub: where, who may change it, and the way back to this device only */
function Shared({ name, url, onClose }: { name: string; url: string; onClose: () => void }) {
  const access = useWorkspace((s) => s.access)
  const disconnect = useWorkspace((s) => s.disconnectRemote)
  const autoPull = useSettings((s) => s.autoPull)
  const set = useSettings((s) => s.set)
  const web = webUrl(url)
  return (
    <Frame peepo="peepoHappy" title={`${name} is ${web ? 'on GitHub' : 'shared'}`} sub="Everyone with access to the repo sees it. Save shares your changes; theirs come in by themselves." onClose={onClose}>
      <div className="flex items-center gap-3 rounded-xl bg-swamp-700/60 p-3">
        <span className="text-xl">☁️</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-bold">{shortRepo(url)}</div>
          <div className="text-[12px] text-frog-200/60">{access === 'write' ? 'You can change it' : access === 'read' ? 'You can look, not change' : 'No access with this account'}</div>
        </div>
        {web && (
          <a href={web} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-frog-300 hover:underline">
            Open ↗
          </a>
        )}
      </div>
      {web && (
        <p className={hint}>
          To let someone in, add them on GitHub:{' '}
          <a className="text-frog-300 hover:underline" href={`${web}/settings/access`} target="_blank" rel="noreferrer">
            repo → Settings → Collaborators ↗
          </a>
        </p>
      )}
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" checked={autoPull} onChange={(e) => set({ autoPull: e.target.checked })} className="mt-0.5 accent-frog-500" />
        <span>
          Bring in other people's changes by themselves
          <span className={`block ${hint}`}>When they don't touch what you are editing. Off: you are told, and pull them in yourself.</span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-2 border-t border-(--hair) pt-3">
        <button
          className={`${ghost} text-red-200 hover:bg-red-900/40`}
          onClick={async () => {
            const ok = await confirm({
              title: `Stop sharing ${name}?`,
              message: 'It stays on this device exactly as it is, with its history, and saves by itself again. The copy on GitHub is left untouched; you can delete it there.',
              confirmLabel: 'Stop sharing',
              danger: true,
            })
            if (!ok) return
            await disconnect()
            onClose()
          }}
        >
          Stop sharing
        </button>
        <button className={`${primary} ml-auto`} onClick={onClose}>
          Done
        </button>
      </div>
    </Frame>
  )
}

/** on this device only: one click makes a private repo for it, or pick an empty one you made */
function Connect({ name, onClose }: { name: string; onClose: () => void }) {
  const identity = useReview((s) => s.identity)
  const token = useSettings((s) => s.token)
  const connect = useWorkspace((s) => s.connectRemote)
  const busy = useWorkspace((s) => s.busy)
  const busyDetail = useWorkspace((s) => s.busyDetail)
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [orgs, setOrgs] = useState<string[]>([])
  const me = (identity.kind === 'github' ? identity.account.login : '') ?? ''
  const [owner, setOwner] = useState(me)
  const [repoName, setRepoName] = useState(() => slug(name) || 'peeponote-boards')
  const [working, setWorking] = useState(false)
  const [problem, setProblem] = useState<string>()

  useEffect(() => setOwner((o) => o || me), [me])
  useEffect(() => {
    if (token) listOrgs(token).then(setOrgs, () => {})
  }, [token])

  const signedIn = identity.kind === 'github' && !!token
  const finish = async (url: string) => {
    const err = await connect(url)
    if (err) return setProblem(err)
    onClose()
  }
  const create = async () => {
    const n = slug(repoName)
    if (!n || !owner) return
    setWorking(true)
    setProblem(undefined)
    try {
      await createRepo(token, owner, me, n)
      await finish(`https://github.com/${owner}/${n}.git`)
    } catch (e) {
      setProblem(
        e instanceof GhError && e.status === 422
          ? `There is already a repo called ${owner}/${n}. Pick another name.`
          : e instanceof GhError && e.status === 403
            ? `You cannot create repos in ${owner}. Choose yourself as the owner.`
            : plainGhError(e),
      )
    } finally {
      setWorking(false)
    }
  }

  return (
    <Frame peepo="peepoRun" title={`Share ${name || 'this workspace'} on GitHub`} sub="It gets a GitHub repo of its own, as a backup and a place to work on it with others. Your other workspaces stay as they are." onClose={onClose}>
      {!signedIn ? (
        <SignInFirst why="First, sign in with GitHub. You do this once; every workspace you share uses the same account." />
      ) : (
        <>
          <div className="flex gap-1 rounded-lg bg-swamp-900/60 p-1 text-[13px] font-semibold">
            {(
              [
                ['new', 'A new private repo'],
                ['existing', 'An empty repo I have'],
              ] as const
            ).map(([m, label]) => (
              <button key={m} onClick={() => setMode(m)} className={`flex-1 rounded-md px-2 py-1.5 ${mode === m ? 'bg-swamp-600 text-white' : 'text-frog-200/70 hover:text-white'}`}>
                {label}
              </button>
            ))}
          </div>
          {mode === 'new' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-[auto_1fr] items-center gap-2">
                <select className={`${field} w-auto`} value={owner} onChange={(e) => setOwner(e.target.value)}>
                  {me && <option value={me}>@{me}</option>}
                  {orgs.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
                <input className={`${field} font-mono`} value={repoName} onChange={(e) => setRepoName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} />
              </div>
              <p className={hint}>
                github.com/{owner}/{slug(repoName) || '…'} · private, only you until you invite someone
              </p>
            </div>
          ) : (
            <RepoList busy={working || !!busy} pick={(url) => void finish(url)} />
          )}
          <Problem>{problem}</Problem>
          <div className="flex items-center gap-2">
            {mode === 'new' && (
              <button className={primary} disabled={working || !!busy || !slug(repoName)} onClick={() => void create()}>
                {working || busy ? busyDetail || 'Sharing…' : 'Create and share'}
              </button>
            )}
            <button className={ghost} onClick={onClose}>
              Not now
            </button>
          </div>
        </>
      )}
    </Frame>
  )
}

// -------------------------------------------------------------------------------------------- open

export function OpenRemoteDialog() {
  const open = useDialogs((s) => s.openRemote)
  const close = () => useDialogs.getState().set({ openRemote: false })
  if (!open) return null
  return <OpenRemote onClose={close} />
}

function OpenRemote({ onClose }: { onClose: () => void }) {
  const identity = useReview((s) => s.identity)
  const token = useSettings((s) => s.token)
  const openRemote = useWorkspace((s) => s.openRemote)
  const busy = useWorkspace((s) => s.busy)
  const busyDetail = useWorkspace((s) => s.busyDetail)
  const signedIn = identity.kind === 'github' && !!token
  const go = async (url: string, key?: string) => {
    if (await openRemote(url, key)) onClose()
  }
  return (
    <Frame peepo="peepoLeave" title="Open a workspace from GitHub" sub="It is added to your workspaces and kept on this device, so it opens even offline." onClose={onClose}>
      {signedIn ? (
        <>
          <RepoList busy={!!busy} pick={(url) => void go(url)} />
          {busy === 'cloning' && <p className={hint}>{busyDetail || 'Downloading…'}</p>}
        </>
      ) : (
        <SignInFirst why="Sign in with GitHub to see your repos. A public workspace opens without it, by its address below." />
      )}
      <ByAddress busy={!!busy} open={go} />
    </Frame>
  )
}

/** any address, with a key of its own: another host, or a repo another account shared with you */
function ByAddress({ busy, open }: { busy: boolean; open: (url: string, key?: string) => void }) {
  const settings = useSettings()
  const [shown, setShown] = useState(false)
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<AccessResult | null>(null)
  const check = async () => {
    setChecking(true)
    const r = await checkAccess(url, key || settings.token, settings.transport, settings.corsProxy, settings.username)
    setChecking(false)
    setResult(r)
    if (r.ok) open(url, key || undefined)
  }
  if (!shown)
    return (
      <button className="self-start text-[12px] font-semibold text-frog-200/60 hover:text-white" onClick={() => setShown(true)}>
        ▸ Open by address (another host, or another key)
      </button>
    )
  return (
    <div className="space-y-2 rounded-xl bg-swamp-700/60 p-3">
      <input className={field} placeholder="https://github.com/team/boards.git" value={url} onChange={(e) => setUrl(e.target.value)} />
      <input className={field} type="password" placeholder="Key for this repo (optional)" value={key} onChange={(e) => setKey(e.target.value)} />
      <TokenHelp remote={url} />
      <div className="flex items-center gap-2">
        <button className={primary} disabled={checking || busy || url.trim().length < 9} onClick={() => void check()}>
          {checking ? 'Checking…' : 'Open'}
        </button>
        {result && !result.ok && <span className="text-[12px] text-red-200">{result.error}</span>}
      </div>
    </div>
  )
}
