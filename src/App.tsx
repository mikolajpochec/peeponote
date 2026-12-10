import { useEffect, useState } from 'react'
import { Canvas } from './canvas/Canvas'
import { selectBoards, selectUnwritten, useWorkspace } from './store/workspace'
import { Sidebar } from './ui/Sidebar'
import { TopBar } from './ui/TopBar'
import { HistoryPanel } from './ui/HistoryPanel'
import { SettingsDialog } from './ui/SettingsDialog'
import { Toasts } from './ui/Toasts'
import { Peepo } from './ui/Peepo'
import { BootScreen } from './ui/BootScreen'
import { LockedScreen } from './ui/LockedScreen'
import { Onboarding } from './ui/Onboarding'
import { SignInDialog } from './review/SignInDialog'
import { NewKeyDialog } from './ui/NewKeyDialog'
import { useReview } from './store/review'
import { toast } from './store/toast'
import { NotificationsPanel } from './review/NotificationsPanel'
import { RequestReviewDialog } from './review/RequestReviewDialog'
import { ThreadDialog } from './review/ThreadDialog'
import { ReviewBar } from './review/ReviewBar'
import { SyncDialog } from './ui/SyncDialog'
import { ConfirmDialog } from './ui/ConfirmDialog'
import { BigFilesDialog } from './ui/BigFilesDialog'
import { PropertiesDialog } from './ui/PropertiesDialog'
import { ErrorDialog } from './ui/ErrorDialog'
import { ChangelogDialog, type ChangelogMode } from './ui/ChangelogDialog'
import { PluginsIntroDialog } from './ui/PluginPicker'
import { useSettings } from './store/settings'
import { checkToken } from './git/ghAccount'
import { identityOf } from './ui/KeyForm'
import { toggleViewOnly, useReadOnly } from './store/viewOnly'
import { applyTheme, resolveTheme } from './theme/themes'
import { useIsMobile } from './canvas/touch'
import { APP_VERSION } from './version'
import { openLink, parseLink, reflectBoardInHash } from './nav/links'
import { listenToOtherTabs, onHash, startApp } from './nav/openFlow'
import { OpenRequestDialog } from './ui/OpenRequestDialog'
import { openFolder } from './ui/openFolder'
import { OpenRemoteDialog, ShareDialog } from './ui/GitHubDialogs'

export default function App() {
  const status = useWorkspace((s) => s.status)
  const save = useWorkspace((s) => s.save)
  const currentBoardId = useWorkspace((s) => s.currentBoardId)
  const board = useWorkspace((s) => (s.currentBoardId ? selectBoards(s)[s.currentBoardId] : undefined))
  const viewingRef = useWorkspace((s) => s.viewingRef)
  const busy = useWorkspace((s) => s.busy)
  const busyDetail = useWorkspace((s) => s.busyDetail)
  const [showHistory, setShowHistory] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showSidebar, setShowSidebar] = useState(false)
  const mobile = useIsMobile()
  // first run: no identity yet and the wizard was never finished/skipped — decided once, at startup
  const [showOnboarding, setShowOnboarding] = useState(() => {
    const s = useSettings.getState()
    return !s.onboarded && !s.authorName
  })

  useEffect(() => {
    void startApp()
    return listenToOtherTabs()
  }, [])

  // what's new: once per version, and from the sidebar / Settings → About whenever you like
  const [changelog, setChangelog] = useState<null | { mode: ChangelogMode }>(null)
  useEffect(() => {
    const open = (e: Event) => setChangelog({ mode: (e as CustomEvent<{ incoming?: boolean } | null>).detail?.incoming ? 'incoming' : 'browse' })
    window.addEventListener('peeponote:changelog', open)
    return () => window.removeEventListener('peeponote:changelog', open)
  }, [])
  useEffect(() => {
    if (status !== 'ready') return
    const s = useSettings.getState()
    if (s.lastSeenVersion === APP_VERSION) return
    // a brand-new install has nothing to catch up on: remember the version and stay out of the way
    if (showOnboarding || !s.onboarded || !s.showChangelogOnUpdate) return s.set({ lastSeenVersion: APP_VERSION })
    setChangelog({ mode: 'afterUpdate' })
  }, [status, showOnboarding])

  // people from before plugins: ask once which ones they want, after "what's new" has had its turn
  const pluginsChosen = useSettings((s) => s.pluginsChosen)
  const seenThisVersion = useSettings((s) => s.lastSeenVersion === APP_VERSION)
  const [pluginsClosed, setPluginsClosed] = useState(false)
  const askPlugins = status === 'ready' && !showOnboarding && !pluginsChosen && !pluginsClosed && seenThisVersion && !changelog

  const themeName = useSettings((s) => s.look)
  useEffect(() => applyTheme(resolveTheme(themeName)), [themeName])

  // "Sign in" anywhere opens the GitHub dialog; nothing nags by itself, the top bar says enough
  const [signIn, setSignIn] = useState(false)
  const reviewOn = useReview((s) => s.mode.on)
  const readOnly = useReadOnly()
  const access = useWorkspace((s) => s.access)
  const notifOpen = useReview((s) => s.panelOpen)
  const setNotifOpen = useReview((s) => s.setPanelOpen)
  useEffect(() => {
    if (notifOpen) setShowHistory(false)
  }, [notifOpen])
  // a token saved before 1.7 doesn't know whose it is: ask GitHub once, then everything else follows
  useEffect(() => {
    const s = useSettings.getState()
    if (!s.token || s.github) return
    void checkToken(s.token)
      .then(({ user }) => {
        useSettings.getState().set({ github: identityOf(user), username: user.login })
        void useReview.getState().refreshIdentity()
        void useWorkspace.getState().refreshAccess(true)
      })
      .catch(() => {
        /* offline, or the key died: stays a guest until it works */
      })
  }, [])

  useEffect(() => {
    const open = () => setSignIn(true)
    window.addEventListener('peeponote:identify', open)
    return () => window.removeEventListener('peeponote:identify', open)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        save()
      }
      // ⇧⌘E: view only on / off
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault()
        toggleViewOnly()
      }
      // ⌘O: a workspace from a folder on this computer
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        if (!useWorkspace.getState().busy) void openFolder()
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        setShowSettings(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save])

  // deep links: #/b/<board>[/c/<card>|/@x,y,s] opens that place once the workspace is loaded, and later on hashchange
  useEffect(() => {
    if (status !== 'ready') return
    const go = () => {
      const t = parseLink(location.hash)
      if (t && !openLink(t)) return
      onHash()
    }
    go()
    window.addEventListener('hashchange', go)
    return () => window.removeEventListener('hashchange', go)
  }, [status])
  useEffect(() => {
    if (status === 'ready') reflectBoardInHash(currentBoardId)
  }, [status, currentBoardId])

  // background check every 30s while visible (and when the tab comes back): pulls when safe, otherwise toasts
  const remoteUrl = useWorkspace((s) => s.remoteUrl)
  useEffect(() => {
    if (!remoteUrl || status !== 'ready') return
    const tick = () => void useWorkspace.getState().autoSync()
    const id = setInterval(tick, 15_000)
    const onVis = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVis)
    const first = setTimeout(tick, 4_000)
    return () => {
      clearInterval(id)
      clearTimeout(first)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [remoteUrl, status])

  // edits are written to the working tree continuously; make sure the last ones land before we go
  useEffect(() => {
    const onHide = () => void useWorkspace.getState().flush()
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])

  // back online: push what waited (and pull what others did meanwhile); going offline just says so
  useEffect(() => {
    const online = () => {
      const ws = useWorkspace.getState()
      if (ws.status !== 'ready' || !ws.remoteUrl || !useSettings.getState().token) return
      toast.info('Back online — syncing.', 'peepoRun')
      void ws.sync({ silent: true })
    }
    const offline = () => toast.info("You're offline. Keep working — saves stay here until the connection returns.", 'peepoSit')
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [])

  // Unsaved edits live in the working tree and come back after a close, crash or power cut — so closing with
  // them is fine. The browser only asks when the last edits haven't reached the disk yet (the write is
  // debounced and asynchronous); we kick it off right here so a cancelled close leaves nothing behind.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const ws = useWorkspace.getState()
      if (!selectUnwritten(ws)) return
      void ws.flush()
      e.preventDefault()
      e.returnValue = 'Your last edits are still being written.'
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  const sidebar = mobile ? (
    showSidebar && (
      <div className="fixed inset-0 z-40 flex" onClick={() => setShowSidebar(false)}>
        <div className="h-full shadow-2xl shadow-black/60" onClick={(e) => e.stopPropagation()}>
          <Sidebar onOpenSettings={() => setShowSettings(true)} onNavigate={() => setShowSidebar(false)} onClose={() => setShowSidebar(false)} />
        </div>
        <div className="flex-1 bg-black/50" />
      </div>
    )
  ) : (
    <Sidebar onOpenSettings={() => setShowSettings(true)} />
  )
  const shared = (
    <>
      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} />}
      <ShareDialog />
      <OpenRemoteDialog />
      <OpenRequestDialog />
      <ConfirmDialog />
      <BigFilesDialog />
      <ErrorDialog />
      <Toasts />
    </>
  )

  // the very first start: nothing to list yet
  if (status === 'booting' && !useSettings.getState().spaces.length) return <BootScreen onOpenSettings={() => setShowSettings(true)} />

  // a board that can't open (yet): the list stays, so another board is one click away
  if (status !== 'ready' || access === 'locked')
    return (
      <div className="flex h-full w-full">
        {sidebar}
        <div className="relative min-w-0 flex-1">
          {mobile && (
            <button onClick={() => setShowSidebar(true)} className="absolute left-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded-md text-lg hover:bg-(--hover-strong)" aria-label="Boards">
              ☰
            </button>
          )}
          {status !== 'ready' ? <BootScreen onOpenSettings={() => setShowSettings(true)} /> : <LockedScreen onOpenSettings={() => setShowSettings(true)} />}
        </div>
        {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
        <NewKeyDialog />
        {shared}
      </div>
    )

  return (
    <div className="flex h-full w-full">
      {sidebar}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleHistory={() => {
            // one right-hand panel at a time
            setNotifOpen(false)
            setShowHistory((v) => !v)
          }}
          historyOpen={showHistory}
          onOpenSettings={() => setShowSettings(true)}
          onToggleSidebar={mobile ? () => setShowSidebar((v) => !v) : undefined}
        />
        {reviewOn && board && <ReviewBar board={board} />}
        <div className="relative flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1">
            {board && currentBoardId ? (
              <Canvas key={`${board.id}:${viewingRef ?? 'live'}`} board={board} readOnly={readOnly} />
            ) : (
              <div className="flex h-full items-center justify-center text-frog-200/60">Board not found</div>
            )}
            {viewingRef && <HistoryBanner />}
            {busy && busy !== 'saving' && (
              <div className="pointer-events-none absolute bottom-14 right-3 flex justify-end max-md:bottom-24">
                <div className="flex items-center gap-2 rounded-full bg-swamp-600/90 px-3 py-1 text-sm shadow">
                  <Peepo name={busy === 'pushing' || busy === 'syncing' ? 'peepoRun' : busy === 'cloning' ? 'peepoLeave' : 'peepoThink'} size={22} className="peepo-bounce" />
                  {busyDetail ?? `${busy}…`}
                </div>
              </div>
            )}
          </div>
          {showHistory && <HistoryPanel onClose={() => setShowHistory(false)} mobile={mobile} />}
          {notifOpen && <NotificationsPanel onClose={() => setNotifOpen(false)} mobile={mobile} />}
        </div>
      </div>
      {showOnboarding && <Onboarding onFinish={() => setShowOnboarding(false)} />}
      <RequestReviewDialog />
      <ThreadDialog />
      {signIn && !showOnboarding && <SignInDialog onClose={() => setSignIn(false)} />}
      {!showOnboarding && <NewKeyDialog />}
      <SyncDialog />
      {changelog && <ChangelogDialog mode={changelog.mode} onClose={() => setChangelog(null)} />}
      {askPlugins && <PluginsIntroDialog onClose={() => setPluginsClosed(true)} />}
      <PropertiesDialog />
      {shared}
    </div>
  )
}

function HistoryBanner() {
  const viewingRef = useWorkspace((s) => s.viewingRef)
  const viewCommit = useWorkspace((s) => s.viewCommit)
  const restoreCommit = useWorkspace((s) => s.restoreCommit)
  const when = useWorkspace((s) => s.commits.find((c) => c.oid === s.viewingRef)?.commit.author.timestamp)
  return (
    <div className="absolute inset-x-2 bottom-4 flex justify-center">
      <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-amber-400/40 bg-amber-900/80 px-4 py-2 text-sm text-amber-100 shadow-lg backdrop-blur">
        <Peepo name="monkaS" size={24} />
        <span>
          <span title={viewingRef ?? undefined}>The version from {when ? new Date(when * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'earlier'}</span>. Look, don't touch
        </span>
        <button onClick={() => viewCommit(null)} className="rounded-md bg-(--hover-strong) px-2 py-1 font-semibold hover:bg-(--hover-strong)">
          Back to now
        </button>
        <button
          onClick={() => {
            if (confirm('Go back to this version? Everything after it is dropped.')) restoreCommit(viewingRef!)
          }}
          className="rounded-md bg-amber-500 px-2 py-1 font-semibold text-black hover:bg-amber-400"
        >
          Go back to this version
        </button>
      </div>
    </div>
  )
}
