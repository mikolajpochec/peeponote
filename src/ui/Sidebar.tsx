import { useEffect, useRef, useState } from 'react'
import type { Board } from '../model/types'
import { selectBoards, selectDirty, useWorkspace } from '../store/workspace'
import { Peepo } from './Peepo'
import { BoardIconView } from './BoardIcon'
import { useArrivals } from '../canvas/arrivals'
import { revealFolder, supportsFolderAccess } from '../fs'
import { copyLink } from '../nav/links'
import { countItems } from '../store/removeCards'
import { useProperties } from './PropertiesDialog'
import { toast } from '../store/toast'
import { contrast } from '../canvas/styles'
import { useSettings } from '../store/settings'
import { mascotsOn } from '../theme/themes'
import { useReadOnly } from '../store/viewOnly'
import { boardMark } from '../theme/glyphs'
import { openChangelog } from './ChangelogDialog'
import { APP_VERSION } from '../version'
import { ContextMenu, sep, type MenuItem } from './ContextMenu'
import { spaceTitle, type Space } from '../spaces/spaces'
import { openFromGitHub, openShare } from './dialogs'
import { confirm } from './confirm'
import { shortRepo, whereShared } from './GitHubDialogs'

interface Menu {
  x: number
  y: number
  /** a board inside the open workspace */
  boardId: string | null
  /** the workspace switcher */
  switcher?: boolean
  confirmDelete?: boolean
}

/**
 * The switcher on top says which workspace is open and lists the others; the list below holds only the boards of the
 * open one. A workspace stands on its own (on this device, or shared on GitHub), and everything about where it is kept
 * lives in the switcher, out of the way.
 */
export function Sidebar({ onOpenSettings, onNavigate, onClose }: { onOpenSettings: () => void; onNavigate?: () => void; onClose?: () => void }) {
  const boards = useWorkspace(selectBoards)
  const meta = useWorkspace((s) => s.meta)
  const status = useWorkspace((s) => s.status)
  const current = useWorkspace((s) => s.currentBoardId)
  const activeId = useWorkspace((s) => s.spaceId)
  const busy = useWorkspace((s) => s.busy)
  const spaces = useSettings((s) => s.spaces)
  const navigateRaw = useWorkspace((s) => s.navigate)
  const navigate = (id: string) => {
    navigateRaw(id)
    onNavigate?.()
  }
  const openSpace = useWorkspace((s) => s.openSpace)
  const createSpace = useWorkspace((s) => s.createSpace)
  const addFolderSpace = useWorkspace((s) => s.addFolderSpace)
  const forgetSpace = useWorkspace((s) => s.forgetSpace)
  const createBoard = useWorkspace((s) => s.createBoard)
  const removeCards = useWorkspace((s) => s.removeCards)
  const readOnly = useReadOnly()
  const mascots = useSettings((s) => mascotsOn(s.look))
  const [collapsed, setCollapsed] = useState(false)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renamingSpace, setRenamingSpace] = useState(false)
  const [renameNewSpace, setRenameNewSpace] = useState(false)
  const renameSpace = useWorkspace((s) => s.renameSpace)

  const ready = status === 'ready' && !!meta
  const root = ready ? boards[meta.rootBoardId] : undefined
  const activeSpace = spaces.find((s) => s.id === activeId)
  const activeTitle = root ? spaceTitle(meta?.name, root.name, activeSpace?.name ?? '') : (activeSpace?.name ?? '')

  // a workspace you just made gets its name typed straight away
  useEffect(() => {
    if (renameNewSpace && root) {
      setRenamingSpace(true)
      setRenameNewSpace(false)
    }
  }, [renameNewSpace, root])

  /** new sub-board under `parentId`, placed below whatever is there; opens it */
  const addSubBoard = (parentId: string) => {
    const parent = boards[parentId]
    if (!parent) return
    const y = parent.cards.length ? Math.max(...parent.cards.map((c) => c.y + c.h)) + 40 : 100
    const x = parent.cards.length ? Math.min(...parent.cards.map((c) => c.x)) : 100
    const id = createBoard(parentId, 'New board', { x, y })
    navigate(id)
    setRenaming(id)
  }

  const newWorkspace = async () => {
    if (await createSpace('New workspace')) setRenameNewSpace(true)
  }
  const goToSpace = async (id: string) => {
    if (await openSpace(id)) onNavigate?.()
  }

  /** deleting a board = removing its card from the parent (cascades to nested boards) */
  const deleteBoard = (boardId: string) => {
    const b = boards[boardId]
    if (!b?.parentId) return
    const parent = boards[b.parentId]
    const card = parent?.cards.find((c) => c.type === 'board' && c.boardId === boardId)
    if (!parent || !card) return
    if (current === boardId || isInside(current, boardId, boards)) navigate(parent.id)
    removeCards(parent.id, [card.id])
  }

  /** take a top-level board off this device, after saying exactly what that means for it */
  const removeSpace = async (space: Space) => {
    const isOpen = space.id === activeId
    const unsent = isOpen && (selectDirty(useWorkspace.getState()) || useWorkspace.getState().pendingSync)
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
    if (ok) await forgetSpace(space.id)
  }

  /** the open workspace, every other one, and what you can do with them */
  const switcherItems = (): MenuItem[] => [
    ...spaces.map(
      (space): MenuItem => ({
        kind: 'custom',
        render: () => (
          <button
            role="menuitem"
            disabled={!!busy && busy !== 'syncing'}
            onClick={() => {
              setMenu(null)
              if (space.id !== activeId || status !== 'ready') void goToSpace(space.id)
            }}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-frog-50 hover:bg-frog-700 disabled:opacity-40 ${space.id === activeId ? 'font-bold' : ''}`}
          >
            <span aria-hidden className="w-4 text-center text-[12px] opacity-80">{space.id === activeId ? '✓' : ''}</span>
            <span className="min-w-0 flex-1 truncate">{space.id === activeId && activeTitle ? activeTitle : space.name}</span>
            <SpaceBadge remote={space.remote} folder={space.store.kind === 'folder'} />
          </button>
        ),
      }),
    ),
    sep,
    { kind: 'item', label: 'New workspace', icon: '+', disabled: !!busy, onClick: () => void newWorkspace() },
    { kind: 'item', label: 'Open from GitHub…', icon: '☁', disabled: !!busy, onClick: openFromGitHub },
    ...(supportsFolderAccess ? [{ kind: 'item', label: 'Open a folder…', icon: '📁', disabled: !!busy, onClick: () => void addFolderSpace() } as MenuItem] : []),
    ...(activeSpace && ready
      ? [sep, { kind: 'item', label: `Rename ${activeTitle || 'this workspace'}`, icon: '✎', disabled: readOnly, onClick: () => setRenamingSpace(true) } as MenuItem, ...spaceItems(activeSpace)]
      : []),
  ]

  const spaceItems = (space: Space): MenuItem[] => [
    ...(space.remote
      ? [{ kind: 'item', label: 'On GitHub…', icon: '☁', onClick: openShare } as MenuItem]
      : [{ kind: 'item', label: 'Share on GitHub…', icon: '☁', disabled: space.id !== activeId, onClick: openShare } as MenuItem]),
    ...(space.store.kind === 'folder'
      ? [{ kind: 'item', label: 'Show the folder', icon: '📁', onClick: () => void revealFolder(space).then((ok) => !ok && toast.err('The folder is gone. Remove it and add it again.')) } as MenuItem]
      : []),
    sep,
    { kind: 'item', label: space.store.kind === 'folder' || space.remote ? 'Remove from this device…' : 'Delete…', icon: '✕', danger: true, disabled: !!busy, onClick: () => void removeSpace(space) },
  ]

  const menuItems = (): MenuItem[] => {
    if (!menu) return []
    if (menu.switcher) return switcherItems()
    if (!menu.boardId) return root && !readOnly ? [{ kind: 'item', label: 'New board', icon: boardMark(mascots), onClick: () => addSubBoard(root.id) }] : []
    const b = menu.boardId ? boards[menu.boardId] : undefined
    if (!b) return []
    const isRoot = !b.parentId
    const count = countItems(b, boards)
    if (menu.confirmDelete) {
      return [
        {
          kind: 'item',
          label: `Delete "${b.name || 'Untitled'}"${count ? ` and ${count} item${count === 1 ? '' : 's'}` : ''}`,
          icon: '✕',
          danger: true,
          onClick: () => deleteBoard(b.id),
        },
        { kind: 'item', label: 'Cancel', icon: '←', onClick: () => {} },
      ]
    }
    return [
      { kind: 'item', label: 'Open', icon: '→', disabled: b.id === current, onClick: () => navigate(b.id) },
      {
        kind: 'item',
        label: 'Copy link',
        icon: '🔗',
        onClick: async () => {
          await copyLink({ kind: 'board', boardId: b.id })
          toast.ok('Link copied — paste it on a board to make a link card.', 'peepoHey')
        },
      },
      { kind: 'item', label: 'Rename', icon: '✎', shortcut: isRoot ? undefined : 'dbl-click', disabled: readOnly, onClick: () => (isRoot ? setRenamingSpace(true) : setRenaming(b.id)) },
      { kind: 'item', label: 'Properties…', icon: 'ⓘ', onClick: () => useProperties.getState().open({ kind: 'board', boardId: b.id }) },
      sep,
      { kind: 'item', label: 'Add sub-board', icon: boardMark(mascots), disabled: readOnly, onClick: () => addSubBoard(b.id) },
      ...(isRoot && activeSpace
        ? [sep, ...spaceItems(activeSpace)]
        : [
            sep,
            {
              kind: 'item',
              label: 'Delete board',
              icon: '✕',
              danger: true,
              disabled: readOnly,
              onClick: () => {
                // ask once inside the menu instead of a blocking dialog
                if (count === 0) deleteBoard(b.id)
                else setTimeout(() => setMenu({ ...menu, confirmDelete: true }), 0)
              },
            } as MenuItem,
          ]),
    ]
  }

  if (collapsed && !onClose) {
    return (
      <div className="flex w-12 flex-col items-center gap-3 border-r border-(--hair) bg-swamp-900 py-3">
        <button onClick={() => setCollapsed(false)} title={`${activeTitle}: show the boards`}>
          <Peepo name="peepoHappy" plain="logo" size={30} />
        </button>
      </div>
    )
  }

  return (
    <aside
      className="flex h-full w-60 shrink-0 flex-col compact:w-[min(20rem,85vw)] border-r border-(--hair) bg-swamp-900"
      onContextMenu={(e) => {
        const t = e.target as HTMLElement
        if (t.closest('input')) return
        e.preventDefault()
        const sw = t.closest('[data-switcher]') as HTMLElement | null
        if (sw) {
          const r = sw.getBoundingClientRect()
          setMenu({ x: r.left, y: r.bottom + 4, boardId: null, switcher: true })
          return
        }
        const boardId = t.closest('[data-board]')?.getAttribute('data-board') ?? null
        setMenu({ x: e.clientX, y: e.clientY, boardId })
      }}
    >
      <div className="flex items-center gap-1 px-2 pt-2 pb-3">
        {renamingSpace ? (
          <SpaceNameInput
            value={activeTitle}
            onDone={(name) => {
              setRenamingSpace(false)
              if (name && name !== activeTitle) renameSpace(name)
            }}
          />
        ) : (
          <button
            data-switcher
            aria-label={`Switch workspace (${activeTitle})`}
            title="Switch workspace, make a new one, or share this one"
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
              setMenu(menu?.switcher ? null : { x: r.left, y: r.bottom + 4, boardId: null, switcher: true })
            }}
            className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-swamp-700 ${menu?.switcher ? 'bg-swamp-700' : ''}`}
          >
            <Peepo name="peepoHappy" plain="logo" size={28} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="text-[10px] font-bold uppercase tracking-wider text-frog-200/50">Workspace</span>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-[15px] font-black tracking-tight">{activeTitle || 'peeponote'}</span>
                <SpaceBadge remote={activeSpace?.remote} folder={activeSpace?.store.kind === 'folder'} />
              </span>
            </span>
            <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" className="shrink-0 text-frog-200/60"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        )}
        <button onClick={() => (onClose ? onClose() : setCollapsed(true))} className="shrink-0 px-2 py-1 text-frog-200/50 hover:text-frog-100" title={onClose ? 'Close' : 'Hide'}>
          {onClose ? '✕' : '«'}
        </button>
      </div>
      <div className="flex items-center px-3 pb-1">
        <span className="flex-1 text-[11px] font-bold uppercase tracking-wider text-frog-200/50">Boards</span>
        <button
          disabled={!root || readOnly}
          onClick={() => root && addSubBoard(root.id)}
          title={`New board in ${activeTitle || 'this workspace'}`}
          aria-label="Add a board"
          className="flex h-6 w-6 items-center justify-center rounded text-[15px] leading-none text-frog-200/70 hover:bg-(--hover-strong) hover:text-frog-50 disabled:opacity-30"
        >
          +
        </button>
      </div>
      <nav className="min-h-0 flex-1 overflow-auto px-1 pb-2 scrollbar-thin">
        {root && (
          <BoardNode
            board={root}
            boards={boards}
            depth={0}
            current={current}
            navigate={navigate}
            renaming={renaming}
            setRenaming={setRenaming}
            readOnly={readOnly}
            label="Home"
            onRenameRoot={() => setRenamingSpace(true)}
          />
        )}
      </nav>
      <div className="flex gap-1 border-t border-(--hair) p-2">
        <button onClick={onOpenSettings} className="flex-1 rounded-md bg-swamp-700 px-2 py-1 text-left text-[12px] font-semibold text-frog-100 hover:bg-swamp-600">
          ⚙ Settings
        </button>
        <button
          onClick={openChangelog}
          title={`peeponote ${APP_VERSION}: what's new`}
          className="rounded-md bg-swamp-700 px-2 py-1 font-mono text-[11px] font-semibold text-frog-200/70 hover:bg-swamp-600 hover:text-frog-100"
        >
          v{APP_VERSION}
        </button>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} />}
    </aside>
  )
}

/** the workspace's name, typed in place of the switcher */
function SpaceNameInput({ value, onDone }: { value: string; onDone: (name: string) => void }) {
  const [draft, setDraft] = useState(value)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }, [])
  const finish = (name: string) => {
    if (done.current) return
    done.current = true
    onDone(name.trim())
  }
  return (
    <input
      ref={input}
      aria-label="Workspace name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(draft)
        if (e.key === 'Escape') finish(value)
        e.stopPropagation()
      }}
      className="min-w-0 flex-1 rounded-lg bg-black/20 px-2 py-1.5 text-[15px] font-black outline-none ring-1 ring-frog-400"
    />
  )
}

/** where a workspace is kept, in one small mark: a cloud for GitHub, a folder for a folder, nothing for this device */
function SpaceBadge({ remote, folder }: { remote?: string; folder?: boolean }) {
  if (remote)
    return (
      <span className="shrink-0 text-[11px] opacity-70" title={whereShared(remote)} aria-label="Shared on GitHub">
        ☁
      </span>
    )
  if (folder)
    return (
      <span className="shrink-0 text-[11px] opacity-60" title="Kept in a folder on your disk" aria-label="In a folder">
        📁
      </span>
    )
  return null
}

/** A board's identity color: the fill of its card in the parent board, else its own canvas background. */
function boardColor(board: Board, boards: Record<string, Board>): string | undefined {
  const parent = board.parentId ? boards[board.parentId] : undefined
  const card = parent?.cards.find((c) => c.type === 'board' && c.boardId === board.id)
  return card?.style?.bg ?? board.style?.bg
}

function isInside(id: string | null, ancestorId: string, boards: Record<string, Board>): boolean {
  for (let b = id ? boards[id] : undefined; b; b = b.parentId ? boards[b.parentId] : undefined) if (b.id === ancestorId) return true
  return false
}

/** cards in this board and every nested board */
function BoardNode({
  board,
  boards,
  depth,
  current,
  navigate,
  renaming,
  setRenaming,
  readOnly,
  label,
  onRenameRoot,
}: {
  board: Board
  boards: Record<string, Board>
  depth: number
  current: string | null
  navigate: (id: string) => void
  renaming: string | null
  setRenaming: (id: string | null) => void
  readOnly: boolean
  /** the workspace's own board reads "Home" */
  label?: string
  /** renaming "Home" renames the workspace, in the switcher */
  onRenameRoot?: () => void
}) {
  const renameBoard = useWorkspace((s) => s.renameBoard)
  const [open, setOpen] = useState(true)
  const name = label ?? board.name
  const [draft, setDraft] = useState(name)
  const input = useRef<HTMLInputElement>(null)
  const isRenaming = renaming === board.id
  const children = board.cards.filter((c) => c.type === 'board').map((c) => (c.type === 'board' ? boards[c.boardId] : undefined)).filter(Boolean) as Board[]
  const active = board.id === current
  const flash = useArrivals((s) => !!s.boards[board.id])
  const bg = boardColor(board, boards)

  useEffect(() => {
    if (isRenaming) {
      setDraft(name)
      requestAnimationFrame(() => {
        input.current?.focus()
        input.current?.select()
      })
    }
  }, [isRenaming, name])

  const commit = () => {
    if (draft.trim() && draft !== name) renameBoard(board.id, draft.trim())
    setRenaming(null)
  }

  return (
    <div>
      <div
        data-board={board.id}
        className={`flex items-center gap-1 rounded-md px-2 py-1 text-[13px] ${flash ? 'row-flash' : ''} ${active ? 'font-bold' : 'text-frog-100 hover:bg-swamp-700'} ${active && !bg ? 'bg-frog-700 text-white' : ''} ${depth === 0 && !active ? 'font-semibold' : ''}`}
        style={{
          paddingLeft: 8 + depth * 12,
          // the active row wears the board's own color
          ...(active && bg ? { background: bg, color: contrast(bg), boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.15)' } : {}),
        }}
      >
        <button onClick={() => setOpen((o) => !o)} className={`w-4 text-[10px] opacity-60 ${children.length ? '' : 'invisible'}`} aria-label={open ? 'Fold' : 'Unfold'}>
          {open ? '▾' : '▸'}
        </button>
        {isRenaming ? (
          <input
            ref={input}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit()
              if (e.key === 'Escape') setRenaming(null)
              e.stopPropagation()
            }}
            className="min-w-0 flex-1 rounded bg-black/20 px-1 outline-none ring-1 ring-frog-400"
            style={{ color: 'inherit' }}
          />
        ) : (
          <button
            onClick={() => navigate(board.id)}
            onDoubleClick={() => !readOnly && (board.parentId ? setRenaming(board.id) : onRenameRoot?.())}
            className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left"
          >
            {/* always occupies its slot so the label doesn't jump when the row becomes active */}
            {bg && <span className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: bg, opacity: active ? 0 : 1 }} />}
            <BoardIconView icon={board.icon} size={16} className="shrink-0" />
            <span className="truncate">{name || 'Untitled'}</span>
          </button>
        )}
      </div>
      {open &&
        children.map((c) => (
          <BoardNode key={c.id} board={c} boards={boards} depth={depth + 1} current={current} navigate={navigate} renaming={renaming} setRenaming={setRenaming} readOnly={readOnly} />
        ))}
    </div>
  )
}
