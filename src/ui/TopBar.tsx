import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Board } from '../model/types'
import { selectBoards, selectDirty, useWorkspace } from '../store/workspace'
import { useSettings } from '../store/settings'
import { toggleViewOnly, useReadOnly } from '../store/viewOnly'
import { Peepo } from './Peepo'
import { ColorPicker } from './ColorPicker'
import { resolveTheme } from '../theme/themes'
import { useReview } from '../store/review'
import { useUnseenCount } from '../review/notifications'
import { Avatar } from '../review/Avatar'
import { ContextMenu, sep, type MenuItem } from './ContextMenu'
import { SaveDialog } from './SaveDialog'
import { kbd } from './keys'
import { saveStatus, type Status } from '../spaces/status'
import { spaceTitle } from '../spaces/spaces'
import { openShare } from './dialogs'

/**
 * Where you are, whether your work is safe, and one menu for everything else.
 *
 * A board on this device only just says it's saved. A board shared on GitHub adds the one thing that matters there:
 * Save (to share your changes), plus your notifications and your account. The rest (view only, review, history,
 * the board's background, settings) lives under ⋯ at every width, so the bar looks the same on a phone and a desktop.
 * What never leaves: the board name, the save line, and the chip that gets you out of view only or review mode.
 */
export function TopBar({
  onToggleHistory,
  historyOpen,
  onOpenSettings,
  onToggleSidebar,
}: {
  onToggleHistory: () => void
  historyOpen: boolean
  onOpenSettings: () => void
  /** present on phones: the sidebar is a drawer behind this button */
  onToggleSidebar?: () => void
}) {
  const boards = useWorkspace(selectBoards)
  const currentId = useWorkspace((s) => s.currentBoardId)
  const navigate = useWorkspace((s) => s.navigate)
  const renameBoard = useWorkspace((s) => s.renameBoard)
  const renameSpace = useWorkspace((s) => s.renameSpace)
  const meta = useWorkspace((s) => s.meta)
  const remoteUrl = useWorkspace((s) => s.remoteUrl)
  const spaceName = useSettings((s) => s.spaces.find((x) => x.id === s.activeSpace)?.name ?? '')
  const board = currentId ? boards[currentId] : undefined
  const reviewOn = useReview((s) => s.mode.on)
  const signedIn = useReview((s) => s.identity.kind === 'github')
  const readOnly = useReadOnly()
  const viewOnly = useSettings((s) => s.viewOnly)

  const crumbs: Board[] = []
  for (let b = board; b; b = b.parentId ? boards[b.parentId] : undefined) crumbs.unshift(b)
  /** the top-level board is called what the sidebar calls it */
  const nameOf = (b: Board) => (b.parentId ? b.name : spaceTitle(meta?.name, b.name, spaceName))

  return (
    <header className="@container flex h-12 shrink-0 items-center gap-2 border-b border-(--hair) bg-swamp-900 px-3 max-md:gap-1 max-md:px-2">
      {onToggleSidebar && (
        <button onClick={onToggleSidebar} title="Boards" aria-label="Boards" className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-lg hover:bg-(--hover-strong)">
          ☰
        </button>
      )}
      {crumbs.length > 1 && (
        <button
          onClick={() => navigate(crumbs[crumbs.length - 2].id)}
          title={`Up to ${nameOf(crumbs[crumbs.length - 2]) || 'Untitled'}`}
          className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md text-lg hover:bg-(--hover-strong) @[52rem]:hidden"
        >
          ‹
        </button>
      )}
      <nav className="flex min-w-0 flex-1 items-center gap-1 text-[13px]">
        {crumbs.map((b, i) => (
          // the whole path only when there's room; otherwise just the board you're on
          <span key={b.id} className={`flex min-w-0 items-center gap-1 ${i === crumbs.length - 1 ? '' : 'hidden @[52rem]:flex'}`}>
            {i > 0 && <span className="hidden text-frog-200/40 @[52rem]:inline">/</span>}
            {i === crumbs.length - 1 ? (
              <BoardName value={nameOf(b)} readOnly={readOnly} onChange={(v) => (b.parentId ? renameBoard(b.id, v) : renameSpace(v))} />
            ) : (
              <button onClick={() => navigate(b.id)} className="min-w-0 truncate rounded px-1 text-frog-200/80 hover:bg-(--hover) hover:text-white">
                {nameOf(b) || 'Untitled'}
              </button>
            )}
          </span>
        ))}
      </nav>
      <div className="flex shrink-0 items-center gap-1">
        {viewOnly && <ViewOnlyChip />}
        {reviewOn && <ReviewChip />}
        <SaveLine />
        {remoteUrl && signedIn && <Bell />}
        {(remoteUrl || signedIn) && <Identity />}
        <MoreMenu board={board} readOnly={readOnly} historyOpen={historyOpen} onToggleHistory={onToggleHistory} onOpenSettings={onOpenSettings} />
      </div>
    </header>
  )
}

/**
 * The board's name, editable in place. A top-level board's name only changes when you're done (Enter or leaving
 * the field): it renames the board in the list too, and that shouldn't happen once per keystroke.
 */
function BoardName({ value, readOnly, onChange }: { value: string; readOnly: boolean; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  const editing = useRef(false)
  useEffect(() => {
    if (!editing.current) setDraft(value)
  }, [value])
  const done = () => {
    editing.current = false
    if (draft.trim() && draft !== value) onChange(draft.trim())
    else setDraft(value)
  }
  return (
    // sized by a hidden copy of the name: a width in `ch` cut short bold names like "Home"
    <span className="grid min-w-0 grid-cols-[minmax(0,auto)]">
      <span aria-hidden className="invisible col-start-1 row-start-1 min-w-[4ch] overflow-hidden whitespace-pre px-1 pr-2 font-extrabold">
        {draft}
      </span>
      <input
        readOnly={readOnly}
        value={draft}
        aria-label="Board name"
        onFocus={() => (editing.current = true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(value)
            editing.current = false
            ;(e.target as HTMLInputElement).blur()
          }
        }}
        className="col-start-1 row-start-1 w-full min-w-0 text-ellipsis rounded bg-transparent px-1 font-extrabold outline-none hover:bg-(--hover) focus:bg-(--hover-strong)"
      />
    </span>
  )
}

/** Everything that isn't needed all the time, one click away at every width. */
function MoreMenu({
  board,
  readOnly,
  historyOpen,
  onToggleHistory,
  onOpenSettings,
}: {
  board?: Board
  readOnly: boolean
  historyOpen: boolean
  onToggleHistory: () => void
  onOpenSettings: () => void
}) {
  const btn = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const [writing, setWriting] = useState(false)
  const reviewOn = useReview((s) => s.mode.on)
  const setMode = useReview((s) => s.setMode)
  const setBoardStyle = useWorkspace((s) => s.setBoardStyle)
  const dirty = useWorkspace(selectDirty)
  const viewingRef = useWorkspace((s) => s.viewingRef)
  const busy = useWorkspace((s) => s.busy)
  const remoteUrl = useWorkspace((s) => s.remoteUrl)
  const canWrite = useWorkspace((s) => s.canWrite)
  const discardChanges = useWorkspace((s) => s.discardChanges)
  const viewOnly = useSettings((s) => s.viewOnly)
  const themeCanvas = useSettings((s) => resolveTheme(s.look).canvas)
  const shared = !!remoteUrl

  const items: MenuItem[] = [
    { kind: 'item', icon: '🕰', label: historyOpen ? 'Hide history' : 'History', onClick: onToggleHistory },
    { kind: 'item', icon: viewOnly ? '✎' : '🔒', label: viewOnly ? 'Back to editing' : 'View only', shortcut: kbd('⇧⌘E'), onClick: toggleViewOnly },
    ...(shared ? [{ kind: 'item', icon: '🔍', label: reviewOn ? 'Leave review mode' : 'Review mode', onClick: () => setMode({ on: !reviewOn }) } as MenuItem] : []),
    ...(board && !readOnly
      ? [
          sep,
          {
            kind: 'custom',
            render: () => (
              <div className="flex items-center gap-2 px-2.5 py-1 text-frog-50">
                <span className="flex-1">Background</span>
                <ColorPicker title="Board background" icon="◼" value={board.style?.bg} fallback={themeCanvas} onChange={(bg) => setBoardStyle(board.id, { bg })} />
                <button
                  title={board.style?.dots === false ? 'Show the dot grid' : 'Hide the dot grid'}
                  aria-pressed={board.style?.dots !== false}
                  onClick={() => setBoardStyle(board.id, { dots: board.style?.dots === false ? undefined : false })}
                  className={`h-7 w-7 rounded-md text-[13px] ${board.style?.dots === false ? 'text-frog-200/40' : 'text-frog-100'} hover:bg-(--hover-strong)`}
                >
                  ⁘
                </button>
              </div>
            ),
          } as MenuItem,
        ]
      : []),
    sep,
    shared
      ? { kind: 'item', icon: '☁', label: 'On GitHub…', onClick: openShare }
      : { kind: 'item', icon: '☁', label: 'Share on GitHub…', onClick: openShare },
    ...(shared && canWrite && dirty && !viewingRef
      ? [
          { kind: 'item', icon: '✎', label: 'Save with a note…', disabled: !!busy, onClick: () => setWriting(true) } as MenuItem,
          { kind: 'item', icon: '↺', label: 'Discard my changes…', danger: true, disabled: !!busy, onClick: () => void discardChanges() } as MenuItem,
        ]
      : []),
    sep,
    { kind: 'item', icon: '⚙', label: 'Settings', shortcut: kbd('⌘,'), onClick: onOpenSettings },
  ]

  const open = () => {
    const r = btn.current?.getBoundingClientRect()
    setAt(r ? { x: r.right - 224, y: r.bottom + 6 } : { x: 0, y: 48 })
  }

  return (
    <>
      <button
        ref={btn}
        onClick={() => (at ? setAt(null) : open())}
        title="More"
        aria-label="More"
        className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[15px] font-bold hover:bg-(--hover-strong) ${at ? 'bg-(--hover-strong)' : ''}`}
      >
        ⋯
      </button>
      {/* the header is a container (`@container`), which would anchor a fixed menu to it — so it goes to the body */}
      {at && createPortal(<ContextMenu x={at.x} y={at.y} items={items} onClose={() => setAt(null)} />, document.body)}
      {writing && <SaveDialog onClose={() => setWriting(false)} />}
    </>
  )
}

/** View only is on: the way out stays in sight */
function ViewOnlyChip() {
  return (
    <button
      onClick={toggleViewOnly}
      title={`View only is on: click to edit again (${kbd('⇧⌘E')})`}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-sky-500 px-2 text-[13px] font-bold text-black hover:bg-sky-400 max-md:h-9"
    >
      🔒<span className="hidden @[34rem]:inline">View only</span>
    </button>
  )
}

/** Review mode is on: the board is read-only, you comment; the way out stays in sight */
function ReviewChip() {
  const setMode = useReview((s) => s.setMode)
  return (
    <button
      onClick={() => setMode({ on: false })}
      title="Leave review mode (back to editing)"
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-amber-500 px-2 text-[13px] font-bold text-black hover:bg-amber-400 max-md:h-9"
    >
      🔍<span className="hidden @[34rem]:inline">Reviewing: exit</span>
    </button>
  )
}

function Bell() {
  const n = useUnseenCount()
  const open = useReview((s) => s.panelOpen)
  const setOpen = useReview((s) => s.setPanelOpen)
  return (
    <button
      onClick={() => setOpen(!open)}
      title="Notifications: review requests, comments, mentions"
      aria-label="Notifications"
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[13px] font-semibold hover:bg-(--hover-strong) ${open ? 'bg-(--hover-strong)' : ''}`}
    >
      🔔
      {n > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-amber-500 px-1 text-center text-[10px] font-black leading-4 text-black">{n > 99 ? '99+' : n}</span>}
    </button>
  )
}

/** who you are here: your GitHub picture when signed in, "Sign in" on a shared board otherwise */
function Identity() {
  const identity = useReview((s) => s.identity)
  const open = () => window.dispatchEvent(new CustomEvent('peeponote:identify'))
  if (identity.kind === 'github')
    return (
      <button onClick={open} title={`@${identity.account.login} on GitHub`} aria-label="Your account" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-(--hover-strong)">
        <Avatar person={identity.account} size={24} />
      </button>
    )
  return null
}

/** navigator.onLine, live */
function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const up = () => setOn(navigator.onLine)
    window.addEventListener('online', up)
    window.addEventListener('offline', up)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', up)
    }
  }, [])
  return on
}

const TONE: Record<Status['tone'], string> = {
  quiet: 'text-frog-200/60',
  attention: 'text-amber-200',
  warn: 'text-amber-200',
}

/** the save line: what the state is, in a few words, and the one button that goes with it */
function SaveLine() {
  const remoteUrl = useWorkspace((s) => s.remoteUrl)
  const dirty = useWorkspace(selectDirty)
  const pendingSync = useWorkspace((s) => s.pendingSync)
  const keyExpired = useWorkspace((s) => s.keyExpired)
  const canWrite = useWorkspace((s) => s.canWrite)
  const busy = useWorkspace((s) => s.busy)
  const viewingRef = useWorkspace((s) => s.viewingRef)
  const save = useWorkspace((s) => s.save)
  const sync = useWorkspace((s) => s.sync)
  const askForKey = useWorkspace((s) => s.askForKey)
  const signedIn = useReview((s) => s.identity.kind === 'github')
  const online = useOnline()
  const st = saveStatus({ remote: !!remoteUrl, dirty, pendingSync, online, keyExpired, canWrite, signedIn, busy, viewing: !!viewingRef })

  if (st.kind === 'sign-in')
    return (
      <button
        onClick={() => window.dispatchEvent(new CustomEvent('peeponote:identify'))}
        title={st.detail}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-frog-500 px-2.5 text-[13px] font-bold text-white hover:bg-frog-400"
      >
        {st.label}
      </button>
    )
  if (st.kind === 'key-expired' && !st.action)
    return (
      <button onClick={() => askForKey(true)} title={st.detail} className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-amber-500 px-2.5 text-[13px] font-bold text-black hover:bg-amber-400">
        🔑<span className="hidden @[34rem]:inline">{st.label}</span>
      </button>
    )

  const loud = st.tone !== 'quiet'
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span
        role="status"
        title={st.detail}
        onClick={st.kind === 'key-expired' ? () => askForKey(true) : undefined}
        className={`flex items-center gap-1.5 text-[12px] font-semibold ${TONE[st.tone]} ${st.kind === 'key-expired' ? 'cursor-pointer' : ''}`}
      >
        <StatusDot st={st} />
        {/* the quiet ones step aside when the bar narrows; the ones asking for something stay */}
        <span className={loud ? 'hidden @[30rem]:inline' : 'hidden @[40rem]:inline'}>{st.label}</span>
      </span>
      {st.action && (
        <button
          onClick={() => void (st.action === 'send' ? sync() : save())}
          disabled={!!busy || !!viewingRef}
          title={st.action === 'send' ? 'Send what was saved here to GitHub' : `Save and share your changes (${kbd('⌘S')})`}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-frog-500 px-3 text-[13px] font-bold text-white hover:bg-frog-400 disabled:cursor-not-allowed disabled:opacity-50 max-md:px-2"
        >
          <Peepo name="peepoRun" size={20} />
          {st.kind === 'sending' ? 'Saving…' : st.action === 'send' ? 'Send' : 'Save'}
        </button>
      )}
    </div>
  )
}

function StatusDot({ st }: { st: Status }) {
  if (st.kind === 'saved-here' || st.kind === 'up-to-date') return <span className="text-[13px] text-frog-300">✓</span>
  if (st.kind === 'saving' || st.kind === 'sending') return <span className="h-2 w-2 animate-pulse rounded-full bg-sky-400" />
  if (st.kind === 'offline') return <span className="text-[12px]">⚡</span>
  if (st.kind === 'key-expired') return <span className="text-[12px]">🔑</span>
  if (st.kind === 'read-only' || st.kind === 'history') return <span className="text-[12px]">🔒</span>
  return <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_2px_rgba(251,191,36,0.5)]" />
}
