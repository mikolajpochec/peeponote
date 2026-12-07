import { useEffect, useState, type ReactNode } from 'react'
import { kbd, MOD } from './keys'
import { revealFolder } from '../fs'
import { DEFAULT_CORS_PROXY } from '../git/repo'
import { useSettings } from '../store/settings'
import { selectBoards, useWorkspace } from '../store/workspace'
import { toast } from '../store/toast'
import { exportRepoZip } from '../git/exportZip'
import { Peepo } from './Peepo'
import { LOOK_LIST, LOOKS } from '../theme/themes'
import { Glyph, type GlyphRole } from '../theme/glyphs'
import { peepoSrc, type PeepoName } from '../theme/peepos'
import { confirm } from './confirm'
import { useReview } from '../store/review'
import { Avatar } from '../review/Avatar'
import { usePeople } from '../review/people'
import { openChangelog } from './ChangelogDialog'
import { APP_VERSION, latestRelease } from '../version'
import { PluginPicker } from './PluginPicker'
import { spaceTitle } from '../spaces/spaces'
import { openShare } from './dialogs'
import { whereShared } from './GitHubDialogs'
import { removeLabel, removeSpace } from './removeSpace'

const field = 'w-full rounded-md bg-swamp-700 px-2 py-1.5 text-[13px] outline-none focus:ring-1 focus:ring-frog-400 placeholder:text-frog-200/30'
const btn = 'rounded-md bg-swamp-600 px-3 py-1.5 text-[13px] font-semibold hover:bg-swamp-500 disabled:opacity-40'
const hint = 'text-[11px] leading-relaxed text-frog-200/50'

type Tab = 'board' | 'account' | 'look' | 'plugins' | 'about'
const TABS: { id: Tab; title: string; icon: string }[] = [
  { id: 'board', title: 'Workspace', icon: '🗂' },
  { id: 'account', title: 'Account', icon: '🙂' },
  { id: 'look', title: 'Look', icon: '🎨' },
  { id: 'plugins', title: 'Plugins', icon: '🧩' },
  { id: 'about', title: 'About', icon: 'ⓘ' },
]

/**
 * Settings, one tab per question: "what about this board?" (Board), "who am I?" (Account), "how does it look?"
 * (Look). How and where things are stored, and how they travel, is folded away under Advanced: it works by itself.
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const ready = useWorkspace((s) => s.status === 'ready')
  const [tab, setTab] = useState<Tab>(() => (ready ? 'board' : 'account'))

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-(--hair) bg-swamp-800 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-5 pt-4">
          <Peepo name="peepoShy" size={36} />
          <div className="flex-1 text-xl font-black">Settings</div>
          <button onClick={onClose} className="text-frog-200/60 hover:text-white max-md:-mr-2 max-md:h-9 max-md:w-9" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto px-3 pt-3 max-md:grid max-md:grid-cols-3 max-md:pb-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-t-lg px-3 py-1.5 max-md:justify-center max-md:rounded-lg max-md:px-1 text-[13px] font-bold ${tab === t.id ? 'bg-swamp-700 text-white' : 'text-frog-200/70 hover:bg-swamp-700/50 hover:text-white'}`}
            >
              <span className="text-[13px]">{t.icon}</span>
              {t.title}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-swamp-700/60 p-5 scrollbar-thin">
          {tab === 'board' && (ready ? <BoardTab /> : <p className={hint}>No workspace is open right now.</p>)}
          {tab === 'account' && <AccountTab />}
          {tab === 'look' && <LookTab />}
          {tab === 'plugins' && <PluginsTab />}
          {tab === 'about' && <AboutTab onDone={onClose} />}
        </div>
      </div>
    </div>
  )
}

function Row({ title, children, sub }: { title: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-frog-200/60">{title}</div>
      {children}
      {sub && <div className={`mt-1 ${hint}`}>{sub}</div>}
    </div>
  )
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2 border-t border-(--hair) pt-2">
      <button onClick={() => setOpen((o) => !o)} className="text-[12px] font-semibold text-frog-200/70 hover:text-white">
        {open ? '▾' : '▸'} {title}
      </button>
      {open && <div className="mt-3">{children}</div>}
    </div>
  )
}

// --------------------------------------------------------------------------------------------- Board

/** the open workspace: its name, where it lives, how it behaves; everything technical under Advanced */
function BoardTab() {
  const meta = useWorkspace((s) => s.meta)
  const boards = useWorkspace(selectBoards)
  const remoteUrl = useWorkspace((s) => s.remoteUrl)
  const viewingRef = useWorkspace((s) => s.viewingRef)
  const updateMeta = useWorkspace((s) => s.updateMeta)
  const renameSpace = useWorkspace((s) => s.renameSpace)
  const busy = useWorkspace((s) => s.busy)
  const space = useSettings((s) => s.spaces.find((x) => x.id === s.activeSpace))
  const title = spaceTitle(meta?.name, meta ? boards[meta.rootBoardId]?.name : undefined, space?.name ?? '')
  const [name, setName] = useState(title)
  useEffect(() => setName(title), [title])
  const locked = !meta || !!viewingRef

  return (
    <>
      <p className={`mb-4 ${hint}`}>For {title || 'this workspace'} and every board inside it.{remoteUrl ? ' Shared with everyone who opens it on GitHub.' : ''}</p>
      <Row title="Name">
        <input
          className={field}
          value={name}
          disabled={locked}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== title && renameSpace(name)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </Row>
      <Row title="Kept">
        <div className="flex items-center gap-3 rounded-lg bg-swamp-800/60 p-2">
          <span className="text-lg">{remoteUrl ? '☁️' : space?.store.kind === 'folder' ? '📁' : '💾'}</span>
          <div className="min-w-0 flex-1 text-[13px]">
            <div className="truncate font-semibold">{remoteUrl ? whereShared(remoteUrl) : space?.store.kind === 'folder' ? `In the folder ${space.name}` : 'On this device only'}</div>
            <div className={hint}>{remoteUrl ? 'Save shares your changes.' : 'Saved by itself. History keeps earlier versions.'}</div>
          </div>
          <button className={`${btn} shrink-0`} onClick={openShare}>
            {remoteUrl ? 'On GitHub…' : 'Share on GitHub…'}
          </button>
        </div>
      </Row>
      <label className="mb-4 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={!!meta?.settings?.snapToGrid}
          disabled={locked}
          onChange={(e) => updateMeta({ settings: { snapToGrid: e.target.checked } })}
          className="accent-frog-500"
        />
        Snap cards to the dot grid (move and resize)
      </label>
      {remoteUrl && (
        <>
          <label className="mb-4 flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={!!meta?.settings?.review?.authorOnlyClose}
              disabled={locked}
              onChange={(e) => updateMeta({ settings: { ...meta?.settings, review: { authorOnlyClose: e.target.checked } } })}
              className="mt-0.5 accent-frog-500"
            />
            <span>
              Only authors may resolve threads and close reviews
              <div className={hint}>When off, anyone can resolve a thread or close a review. When on, only the comment's author resolves it and only the person who asked closes the review.</div>
            </span>
          </label>
          <PeopleRow locked={locked} />
        </>
      )}
      <Fold title="Advanced">
        <AdvancedBoard />
      </Fold>
      {space && (
        <div className="mt-6 border-t border-(--hair) pt-4">
          <button className="rounded-lg px-3 py-1.5 text-[13px] font-semibold text-red-300 ring-1 ring-red-400/40 hover:bg-red-900/40 disabled:opacity-40" disabled={!!busy} onClick={() => void removeSpace(space)}>
            {removeLabel(space)}
          </button>
          <p className={`mt-1 ${hint}`}>
            {space.store.kind === 'folder' ? 'The folder stays on your disk.' : space.remote ? 'The copy on GitHub stays.' : 'It lives only on this device, so this cannot be undone.'}
          </p>
        </div>
      )}
    </>
  )
}

/** how the board is stored and how it travels: useful to know, never needed to get going */
function AdvancedBoard() {
  const settings = useSettings()
  const fs = useWorkspace((s) => s.fs)
  const busy = useWorkspace((s) => s.busy)
  const meta = useWorkspace((s) => s.meta)
  const flush = useWorkspace((s) => s.flush)
  const wsRoot = useWorkspace((s) => s.wsRoot)
  const wsCandidates = useWorkspace((s) => s.wsCandidates)
  const setWsRoot = useWorkspace((s) => s.setWsRoot)
  const remoteUrl = useWorkspace((s) => s.remoteUrl)
  const space = useSettings((s) => s.spaces.find((x) => x.id === s.activeSpace))
  const [zipping, setZipping] = useState(false)
  return (
    <>
      <Row
        title="Storage"
        sub={
          <>
            Every workspace is a git repository. History is its log, and a shared workspace is a GitHub repo. {fs?.kind === 'folder' ? 'This one is a real folder with a .git you can use from a terminal.' : 'This one lives in the browser (IndexedDB).'}
          </>
        }
      >
        <div className="flex flex-wrap gap-2">
          <button
            className={btn}
            disabled={!fs || !!busy || zipping}
            onClick={async () => {
              if (!fs) return
              setZipping(true)
              try {
                await flush()
                await exportRepoZip(fs, meta?.name)
                toast.ok('Downloaded, with its whole history.', 'peepoPog')
              } catch (e) {
                toast.fail('Download failed', e)
              } finally {
                setZipping(false)
              }
            }}
          >
            {zipping ? '⏳ Packing…' : '🗜 Download a copy (.zip)'}
          </button>
          {space?.store.kind === 'folder' && (
            <button className={btn} onClick={() => revealFolder(space).then((ok) => !ok && toast.err('The folder is gone. Remove it and add it again.'))}>
              📁 Show the folder
            </button>
          )}
        </div>
      </Row>
      {(wsCandidates.length > 1 || wsRoot) && (
        <Row title="Folder in the repo" sub={<>Boards live where <code>peeponote.json</code> is, in the repo root or a subfolder of a bigger repo.</>}>
          {wsCandidates.length > 1 ? (
            <select value={wsRoot} onChange={(e) => void setWsRoot(e.target.value)} className={field}>
              {wsCandidates.map((c) => (
                <option key={c} value={c}>
                  {c ? `/${c}/` : '/ (repo root)'}
                </option>
              ))}
            </select>
          ) : (
            <div className="font-mono text-[13px] text-frog-100">{wsRoot ? `/${wsRoot}/` : '/ (repo root)'}</div>
          )}
        </Row>
      )}
      {remoteUrl && (
        <Row title="Repository address">
          <div className="break-all font-mono text-[12px] text-frog-100">{remoteUrl}</div>
        </Row>
      )}
      <Row title="Connection" sub="For every shared board. Non-GitHub hosts go through a proxy; GitLab wants the username 'oauth2'.">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {(
            [
              ['auto', 'Auto', 'GitHub → REST API, anything else → proxy'],
              ['api', 'GitHub API', 'api.github.com directly, no proxy. Objects are recreated 1:1 (same commit ids).'],
              ['proxy', 'git over HTTP', 'Standard git protocol through a CORS proxy. Works with any host.'],
            ] as const
          ).map(([v, title, tip]) => (
            <button
              key={v}
              title={tip}
              onClick={() => settings.set({ transport: v })}
              className={`rounded-md px-2.5 py-1 text-[12px] font-semibold ring-1 ${settings.transport === v ? 'bg-frog-700/50 ring-frog-400' : 'ring-(--hair) hover:bg-(--hover)'}`}
            >
              {title}
            </button>
          ))}
        </div>
        {settings.transport !== 'api' && <input className={`${field} mb-2`} placeholder={DEFAULT_CORS_PROXY} value={settings.corsProxy} onChange={(e) => settings.set({ corsProxy: e.target.value })} />}
        <input className={field} placeholder="Username (empty for GitHub)" value={settings.username} onChange={(e) => settings.set({ username: e.target.value })} />
      </Row>
    </>
  )
}

// ------------------------------------------------------------------------------------------- Account

function AccountTab() {
  const settings = useSettings()
  const identity = useReview((s) => s.identity)
  const open = () => window.dispatchEvent(new CustomEvent('peeponote:identify'))
  return (
    <>
      {identity.kind === 'github' ? (
        <Row title="GitHub" sub="Your shared workspaces, comments and reviews carry this account. What you may change in a shared workspace, GitHub decides.">
          <div className="flex items-center gap-3 rounded-lg bg-swamp-800/60 p-2">
            <Avatar person={identity.account} size={36} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-bold">{identity.account.name}</div>
              <div className="truncate text-[11px] text-frog-200/60">@{identity.account.login}</div>
            </div>
            <button className={btn} onClick={open}>
              Manage…
            </button>
          </div>
        </Row>
      ) : (
        <Row title="GitHub" sub="Not needed for workspaces on this device. Sign in to share a workspace, open one someone shared, and comment.">
          <button className={`${btn} bg-frog-700/60 hover:bg-frog-600`} onClick={open}>
            Sign in with GitHub
          </button>
        </Row>
      )}
      <Fold title="Advanced">
        <Row title="Your name in History" sub="In workspaces that aren't shared, History shows this name next to each version. Shared ones use your GitHub account.">
          <div className="grid grid-cols-2 gap-2">
            <input className={field} placeholder="Name" value={settings.authorName} onChange={(e) => settings.set({ authorName: e.target.value })} />
            <input className={field} placeholder="email@example.com" value={settings.authorEmail} onChange={(e) => settings.set({ authorEmail: e.target.value })} />
          </div>
        </Row>
      </Fold>
    </>
  )
}

// ---------------------------------------------------------------------------------------------- people

const EMPTY: string[] = []

/** everyone git has seen in this repo; hide the ones that shouldn't be offered in @mentions / reviewer pickers */
function PeopleRow({ locked }: { locked: boolean }) {
  const people = usePeople(false, true)
  // selectors must return stored references: a fresh `[]` per render would re-render forever (React #185)
  const hidden = useWorkspace((s) => s.meta?.settings?.hiddenPeople) ?? EMPTY
  const updateMeta = useWorkspace((s) => s.updateMeta)
  const meta = useWorkspace((s) => s.meta)
  const set = (email: string, hide: boolean) => {
    const next = hide ? [...new Set([...hidden, email])] : hidden.filter((e) => e !== email)
    updateMeta({ settings: { ...meta?.settings, hiddenPeople: next } })
  }
  if (!people.length) return null
  return (
    <Row title="People" sub="Everyone who ever committed here. Hidden people don't show up in @mentions or when asking for a review — handy for a stray commit from another account. Shared with the whole team.">
      <div className="max-h-48 space-y-0.5 overflow-auto rounded-md bg-swamp-800/60 p-1 scrollbar-thin">
        {people.map((p) => {
          const isHidden = hidden.includes(p.email)
          return (
            <label key={p.email} className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-(--hover) ${isHidden ? 'opacity-50' : ''}`}>
              <Avatar person={p} size={22} />
              <span className="min-w-0 flex-1 truncate text-[13px]">
                <b>{p.name}</b> <span className="text-frog-200/50">{p.email}</span>
                {p.hasAccount && <span className="ml-1 text-[10px] text-frog-300">✓ account</span>}
              </span>
              <span className="text-[11px] text-frog-200/60">{isHidden ? 'hidden' : ''}</span>
              <input type="checkbox" className="accent-frog-500" checked={!isHidden} disabled={locked} onChange={(e) => set(p.email, !e.target.checked)} title={isHidden ? 'Show again' : 'Hide from mentions and reviewer lists'} />
            </label>
          )
        })}
      </div>
    </Row>
  )
}

// ---------------------------------------------------------------------------------------------- Look

/** the three faces each look card shows: a cheer, a thought and an upload, as peepos or as that look's icons */
const SAMPLE: [PeepoName, GlyphRole][] = [
  ['peepoHappy', 'smile'],
  ['peepoThink', 'think'],
  ['peepoClap', 'cheer'],
]

/**
 * Colours and icons are one choice: each look is a palette drawn for its icons (green with the frogs, quiet surfaces
 * under the bright badges, tinted surfaces for the plain icons), so nothing on screen fights anything else.
 */
function LookTab() {
  const settings = useSettings()
  return (
    <Row title="Look" sub="Personal, only this browser. The frogs are decoration: every look without them shows icons that mean the same thing.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {LOOK_LIST.map((name) => {
          const look = LOOKS[name]
          const t = look.theme
          const picked = settings.look === name
          return (
            <button
              key={name}
              onClick={() => settings.set({ look: name })}
              aria-pressed={picked}
              className={`flex flex-col overflow-hidden rounded-xl text-left ring-1 transition ${
                picked ? 'ring-2 ring-frog-400' : 'ring-(--hair) hover:ring-frog-400/60'
              }`}
              style={{ background: t.swamp[800], color: t.frog[100] }}
            >
              <span className="flex items-center gap-1.5 px-2.5 pt-2.5 pb-2" style={{ background: t.swamp[900] }}>
                {SAMPLE.map(([peepo, role]) =>
                  look.icons === 'peepo' ? (
                    <img key={role} src={peepoSrc(peepo)} alt="" width={24} height={24} className="h-6 w-6 object-contain" />
                  ) : (
                    <Glyph key={role} role={role} variant={look.icons} tint={look.badge} size={24} />
                  ),
                )}
                <span className="ml-auto h-3 w-3 rounded-full" style={{ background: t.frog[400] }} />
              </span>
              <span className="flex flex-col gap-0.5 px-2.5 py-2">
                <span className="text-[13px] font-bold" style={{ color: t.frog[50] }}>
                  {look.title}
                </span>
                <span className="text-[11px] leading-tight" style={{ color: t.frog[200] }}>
                  {look.sub}
                </span>
                <span className="mt-1.5 h-1 w-10 rounded-full" style={{ background: `linear-gradient(90deg, ${t.frog[500]}, ${t.frog[300]})` }} />
              </span>
            </button>
          )
        })}
      </div>
    </Row>
  )
}

// ---------------------------------------------------------------------------------------------- plugins

/** Extra sets of tools for the palette. Off only hides the tools: cards already on a board stay as they are. */
function PluginsTab() {
  return (
    <Row title="Plugins" sub="Personal, only this browser. Turning a plugin off takes its tools out of the palette; cards it made stay on your boards and keep working.">
      <PluginPicker />
    </Row>
  )
}

// ---------------------------------------------------------------------------------------------- about

/** Which version this is, what changed in it, and whether to be told next time. */
function AboutTab({ onDone }: { onDone: () => void }) {
  const settings = useSettings()
  const latest = latestRelease()
  return (
    <>
      <Row title="Version" sub={`Released ${latest.date}. peeponote updates itself from GitHub Pages; the version you see here is the one running.`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-frog-700/50 px-2 py-1 font-mono text-[13px] font-bold text-frog-100">{APP_VERSION}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-frog-100/90">{latest.title}</span>
          <button className={btn} onClick={openChangelog}>
            What&apos;s new
          </button>
        </div>
      </Row>
      <Row title="After an update" sub="Personal — only this browser.">
        <label className="flex cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={settings.showChangelogOnUpdate} onChange={(e) => settings.set({ showChangelogOnUpdate: e.target.checked })} className="accent-frog-500" />
          Show what&apos;s new when a new version arrives
        </label>
      </Row>
      <Row title="Keyboard" sub="On a touch screen: pinch to zoom, two fingers to pan, long-press for the menu.">
        <div className="text-[12px] leading-relaxed text-frog-100/90">
          {kbd('⌘S')} save · {kbd('⌘Z')} undo · {kbd('⌘0')} reset zoom · {MOD}+wheel zoom · Space+drag pans · Del deletes · {kbd('⇧⌘E')} view only · {kbd('⌘,')} settings
        </div>
      </Row>
      <Row title="Project" sub="Boards are plain files in a git repository. Nothing here needs a server.">
        <a href="https://github.com/mikolajpochec/peeponote" target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-frog-300 underline hover:text-frog-200">
          github.com/mikolajpochec/peeponote ↗
        </a>
      </Row>
      <div className="border-t border-(--hair) pt-3">
        <ClearSettingsButton onDone={onDone} />
      </div>
    </>
  )
}

// ------------------------------------------------------------------------------------ clear settings

/** Forget every personal setting in this browser (token, name, theme, remembered folders/paths). The repo stays. */
function ClearSettingsButton({ onDone }: { onDone: () => void }) {
  const reset = useSettings((s) => s.reset)
  return (
    <button
      className="rounded-md px-2 py-1 text-[12px] font-semibold text-frog-200/60 hover:bg-red-900/40 hover:text-red-100"
      onClick={async () => {
        const ok = await confirm({
          title: 'Clear all settings?',
          message: 'Your GitHub key, name, look and remembered choices in this browser are forgotten. Your workspaces and their boards stay.',
          confirmLabel: 'Clear settings',
          danger: true,
        })
        if (!ok) return
        reset()
        for (const k of Object.keys(localStorage)) if (k.startsWith('peeponote-') && k !== 'peeponote-settings') localStorage.removeItem(k)
        toast.ok('Settings cleared.', 'peepoSit')
        onDone()
      }}
    >
      Clear settings
    </button>
  )
}
