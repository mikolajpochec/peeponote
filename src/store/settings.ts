/** Per-user settings: live in this browser's localStorage, never committed. Shared workspace settings live in peeponote.json. */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_CORS_PROXY } from '../git/repo'
import { lookFromLegacy, type LookName } from '../theme/themes'
import type { TransportPref } from '../git/sync'
import type { PluginId } from '../plugins'
import type { Space } from '../spaces/spaces'

/** the GitHub account this browser is signed in as (from the token, refreshed on boot) */
export interface GhIdentity {
  login: string
  id: number
  name: string
  avatarUrl: string
  /** the address git puts in commits: the public one, or GitHub's noreply address */
  email: string
}

/** a repo you've opened before 1.9 (now `spaces`; kept so the move to the board list can read it) */
export interface RepoEntry {
  url: string
  token: string
  /** browser-storage slot holding its clone */
  slot: string
  lastUsed: number
}

export interface Settings {
  /** before 1.9: remembered remotes. Read once to build `spaces`, never written again */
  repos: RepoEntry[]
  /** the top-level boards on this device, in the order the sidebar shows them */
  spaces: Space[]
  /** the one that's open ('' = the list hasn't been built yet) */
  activeSpace: string
  authorName: string
  authorEmail: string
  token: string
  username: string
  corsProxy: string
  /** how to talk to the remote: GitHub REST API (no proxy) or git-over-HTTP via CORS proxy */
  transport: TransportPref
  /** poll the remote every ~45s and fast-forward when others pushed and there's nothing local to lose */
  autoPull: boolean
  /** first-run wizard finished (or skipped) */
  onboarded: boolean
  /** colours and icons in one: peepos, colour badges or plain icons, each on the palette made for it */
  look: LookName
  /** who the token belongs to: comments, reviews and notifications are signed in as this person */
  github: GhIdentity | null
  /** History lists the commits peeponote makes on its own (review activity, merges) */
  showAutoCommits: boolean
  /** the app version whose changelog this browser has already seen ('' = never) */
  lastSeenVersion: string
  /** show "what's new" by itself the first time you open a new version */
  showChangelogOnUpdate: boolean
  /** view only: boards scroll and zoom but can't be changed, so a stray tap or drag edits nothing */
  viewOnly: boolean
  /** plugins switched on or off by hand; absent = the plugin's default */
  plugins: Partial<Record<PluginId, boolean>>
  /** the plugin question was answered (onboarding, or the one-time dialog for people from before plugins) */
  pluginsChosen: boolean
  set: (patch: Partial<Omit<Settings, 'set' | 'reset' | 'setSpaces'>>) => void
  /** change the board list from what it is now */
  setSpaces: (fn: (spaces: Space[]) => Space[]) => void
  /** back to factory defaults (token gone, wizard shows again); the board list stays, the boards are still here */
  reset: () => void
}

const DEFAULTS: Omit<Settings, 'set' | 'reset' | 'setSpaces'> = {
  repos: [],
  spaces: [],
  activeSpace: '',
  authorName: '',
  authorEmail: '',
  token: '',
  username: '',
  corsProxy: DEFAULT_CORS_PROXY,
  transport: 'auto',
  autoPull: true,
  onboarded: false,
  look: 'pond',
  github: null,
  showAutoCommits: false,
  lastSeenVersion: '',
  showChangelogOnUpdate: true,
  viewOnly: false,
  plugins: {},
  pluginsChosen: false,
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      set: (patch) => set(patch),
      setSpaces: (fn) => set((s) => ({ spaces: fn(s.spaces) })),
      reset: () => set((s) => ({ ...DEFAULTS, spaces: s.spaces, activeSpace: s.activeSpace })),
    }),
    {
      name: 'peeponote-settings',
      version: 1,
      // 0 → 1: `theme` + `mascots` + `iconStyle` became one `look`
      migrate: (old, version) => {
        const s = (old ?? {}) as Record<string, unknown>
        if (version < 1 && !s.look) {
          s.look = lookFromLegacy(s.theme as string | undefined, s.mascots !== false, s.iconStyle === 'line' ? 'line' : 'colour')
          delete s.theme
          delete s.mascots
          delete s.iconStyle
        }
        return s as unknown as Settings
      },
    },
  ),
)
