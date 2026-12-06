/**
 * The one line the top bar says about saving, and which button goes with it.
 *
 * A board on this device only saves by itself, so it just says so. A board shared on GitHub has a Save button
 * (sharing is a deliberate act), and the line says whether others can see your work yet.
 */

export type Busy = 'saving' | 'pushing' | 'pulling' | 'syncing' | 'cloning' | 'loading' | null

export interface StatusInput {
  /** connected to a remote */
  remote: boolean
  /** edits not yet in a save */
  dirty: boolean
  /** saved here but not sent yet */
  pendingSync: boolean
  online: boolean
  keyExpired: boolean
  canWrite: boolean
  signedIn: boolean
  busy: Busy
  /** looking at an old version */
  viewing: boolean
}

export type StatusKind =
  | 'history'
  | 'saving'
  | 'saved-here'
  | 'key-expired'
  | 'read-only'
  | 'sign-in'
  | 'sending'
  | 'changes'
  | 'offline'
  | 'waiting'
  | 'up-to-date'

export interface Status {
  kind: StatusKind
  /** short, for the top bar */
  label: string
  /** a sentence for the tooltip */
  detail: string
  /** the button next to it: Save (commit + send), Send (only send what's waiting), or none */
  action: 'save' | 'send' | null
  tone: 'quiet' | 'attention' | 'warn'
}

const st = (kind: StatusKind, label: string, detail: string, action: Status['action'] = null, tone: Status['tone'] = 'quiet'): Status => ({ kind, label, detail, action, tone })

export function saveStatus(s: StatusInput): Status {
  if (s.viewing) return st('history', 'Old version', 'You are looking at an earlier version. Nothing can be changed here.')
  if (!s.remote) {
    if (s.busy === 'saving') return st('saving', 'Saving…', 'Keeping a version of your boards on this device.')
    return st('saved-here', 'Saved on this device', 'Everything you do is kept on this device by itself, and History keeps earlier versions.')
  }
  if (s.keyExpired)
    return st(
      'key-expired',
      'Key expired',
      'GitHub stopped accepting your key. Your work stays here and goes out once you paste a new one.',
      s.dirty && s.canWrite ? 'save' : null,
      'warn',
    )
  if (!s.canWrite)
    return s.signedIn
      ? st('read-only', 'Read only', 'GitHub lets this account look but not change. Ask the owner to add you as a collaborator.')
      : st('sign-in', 'Sign in to edit', 'Anyone can look. Sign in with GitHub to make changes.')
  if (s.busy && s.busy !== 'loading' && s.busy !== 'cloning') return st('sending', 'Sending…', 'Sharing your work and bringing in what others did.', 'save')
  if (s.dirty)
    return st('changes', s.online ? 'Not shared yet' : 'Offline', s.online ? 'Your latest changes are only on this device. Save shares them.' : 'No connection. Save keeps them here and sends them once you are back online.', 'save', 'attention')
  if (!s.online) return st('offline', 'Offline', s.pendingSync ? 'No connection. Your saved work goes out once you are back online.' : 'No connection right now. Keep working; nothing is lost.')
  if (s.pendingSync) return st('waiting', 'Not sent yet', 'Saved on this device, not yet shared. Send shares it.', 'send', 'attention')
  return st('up-to-date', 'Up to date', 'Everyone sees what you see.')
}
