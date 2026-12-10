/**
 * The app's version and its changelog — one list, used by the "What's new" dialog, Settings → About and
 * `scripts/changelog.ts` (which writes CHANGELOG.md from it). Newest release first.
 *
 * Numbering (see CLAUDE.md): MAJOR.MINOR.PATCH — major = the repo format or the way you work changes,
 * minor = a new feature, patch = fixes and polish. Every release that reaches `main` bumps this and adds
 * an entry here, in plain words, written for the person using peeponote rather than for git.
 */
export const APP_VERSION = '1.10.2'

export interface Release {
  version: string
  /** YYYY-MM-DD */
  date: string
  /** what this release is about, one short line */
  title: string
  /** what changed, in the user's words */
  notes: string[]
}

export const CHANGELOG: Release[] = [
  {
    version: '1.10.2',
    date: '2026-12-10',
    title: 'Saving twice in a row shares once',
    notes: ['Pressing Save again while a big save is still going out no longer makes an empty version or ends with "Sync failed".'],
  },
  {
    version: '1.10.1',
    date: '2026-12-10',
    title: 'Rounded pictures are round again',
    notes: ['Pictures follow the corner setting again instead of always having sharp corners, also when the card is wider or taller than the picture.'],
  },
  {
    version: '1.10.0',
    date: '2026-12-10',
    title: 'Open your boards from the disk or the terminal',
    notes: [
      'Open a folder has its own button at the bottom of the list, a shortcut (⌘O, or Ctrl+O) and a place on the welcome screen.',
      'Picking a folder you already have opens that workspace instead of listing it twice, and peeponote asks before it puts anything into a folder without boards.',
      'New for the terminal: peepo open shows a board in your browser, by its name, its peepo:// link or the folder it lives in. You pick the folder once, and after that it opens by itself. If the workspace is already open in another tab, that tab goes to the board.',
      'Also for the terminal: peepo todo lists what is left to do, peepo workspaces finds your workspaces, and peepo help explains the rest.',
    ],
  },
  {
    version: '1.9.2',
    date: '2026-12-09',
    title: 'Big files share again',
    notes: [
      'Files bigger than about 40 MB, like a screen recording dropped onto a board, now reach GitHub. Before, GitHub turned them away and the whole sync stopped with "your input was too large".',
      'A big file you already added is fixed by itself the next time you save.',
      'Other big files waiting to be shared, for example ones committed from a terminal into a folder workspace, are listed before anything is sent. Pick Split into parts or Compress and the sync carries on; the whole files stay on your computer.',
    ],
  },
  {
    version: '1.9.1',
    date: '2026-12-07',
    title: 'Notifications listen again',
    notes: [
      'Seen, Unseen, Mark all seen and Remove in the notifications panel work again, and stay that way after a reload.',
      'The new-comment marks on comment bubbles, muted threads and your own verdict in the review bar find your account again too.',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-07',
    title: 'Workspaces, each kept your way',
    notes: [
      'Keep one workspace per project. The top of the list says which one is open; click it to switch, make a new one, open one from GitHub or open a folder on your disk. The list below holds the boards of the open workspace.',
      'Workspaces on this device save by themselves. There is no Save button to remember any more, and History still keeps earlier versions.',
      'GitHub is now a choice per workspace. Pick Share on GitHub under ⋯ in the top bar, and one click makes a private repo for it. Your other workspaces stay on this device.',
      'A shared workspace keeps its Save button, and the top bar says whether others can see your latest changes yet.',
      'A quieter top bar and simpler settings. History, view only, review mode and the board background are under ⋯, and the technical parts of a workspace (where it is stored, how it travels) sit in Settings under Workspace, then Advanced.',
      'Everything you had moves over by itself. The workspace you used, and every repo you opened before, are in the workspace menu.',
    ],
  },
  {
    version: '1.8.7',
    date: '2026-11-19',
    title: 'What you type is what you get',
    notes: [
      'Text in a card or a shape now breaks into lines the same way while you type as it does once you are done.',
      'A shape keeps its alignment while you write in it. Before, the editor always centred the text, even when the label was left-aligned or justified.',
      'Bold, code and links look the same in the editor as on the board.',
      'Text cards and labels show a line exactly as typed: a leading #, >, - or "1." stays on the board instead of vanishing or adding blank lines, and spaces at the start of a line are kept.',
    ],
  },
  {
    version: '1.8.6',
    date: '2026-11-19',
    title: 'Copies keep their layers, and you can see what you type',
    notes: [
      'Copying, pasting or duplicating several cards keeps them stacked the way they were: text you put on top of a rectangle stays on top in the copy, instead of sliding underneath.',
      'A text card now makes room for the line you are writing. Before, it was a little too short while you typed, so the last line was cut off.',
      'A shape grows with its label as you write, instead of hiding the lines that did not fit.',
    ],
  },
  {
    version: '1.8.5',
    date: '2026-11-19',
    title: 'Shapes without an outline',
    notes: ['Choosing "none" as the stroke colour of a shape now really removes its outline. Before, the shape quietly went back to the default line.'],
  },
  {
    version: '1.8.4',
    date: '2026-11-19',
    title: 'Opening a comment thread no longer breaks',
    notes: ['Clicking a mention or a comment in your notifications opens its thread again, instead of the "Something broke" screen.'],
  },
  {
    version: '1.8.3',
    date: '2026-11-19',
    title: 'An expired key no longer locks you out',
    notes: [
      'When your GitHub key expires, your boards stay open. peeponote asks for a new key right there, and one paste puts everything back.',
      'Until then nothing is lost: saves stay in this browser and go out by themselves the moment the new key works. The top bar shows "Key expired" as a reminder.',
      'You can swap your key whenever you like: click your picture in the top bar, then "Use a new key". No signing out first.',
    ],
  },
  {
    version: '1.8.2',
    date: '2026-10-19',
    title: 'Colours and icons that belong together',
    notes: [
      'Settings → Look is now one choice instead of two: each look is a colour scheme made for its icons, so a purple app no longer shows green frogs and the colour badges no longer clash with a tinted background.',
      'Seven looks: Pond and Swamp with the peepos, Pop and Candy with colour badges on quiet surfaces, and Slate, Mocha and Ink with plain icons. Your current setting is carried over to the closest look.',
    ],
  },
  {
    version: '1.8.1',
    date: '2026-10-19',
    title: 'Two nicer icon sets without the frogs',
    notes: [
      'Turning the mascots off (Settings → Look) now offers two new looks instead of the old thin outlines. Colour icons are small colourful badges (a green tick, a red cross, a blue arrow for an upload), so the colour tells you what happened before you read anything. Plain icons are redrawn in the text colour with soft filled shapes.',
      'Without the frogs, peeponote has a logo of its own (a note with two eyes peeking over the top), and boards show a board instead of a smiley.',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-10-14',
    title: 'Flowcharts for code, and plugins',
    notes: [
      'A new Code tool in the palette draws flowcharts: start and end, steps, decisions, input and output, loops, subroutine calls, documents and data. Blocks use a code font, so i = i + 1 reads like code.',
      'Lines can carry a short label in the middle. Select a line and type one, or press yes / no for the two ways out of a decision.',
      'Story and Code are now plugins: extra sets of tools you pick for the kind of work you do. peeponote asks once which ones you want (new here: during setup), and Settings → Plugins changes it any time. Cards a plugin made stay on your boards either way.',
    ],
  },
  {
    version: '1.7.2',
    date: '2026-10-14',
    title: 'Housekeeping',
    notes: ['Nothing changes on your boards. This one is about peeponote itself: every update now gets its own tag and release notes on GitHub, published the moment it ships.'],
  },
  {
    version: '1.7.1',
    date: '2026-10-14',
    title: 'Shortcuts speak Windows and Linux',
    notes: [
      'Every shortcut peeponote shows now matches the keyboard in front of you: Ctrl+S on Windows and Linux, ⌘S on a Mac. The keys always worked, only the labels were written for Macs.',
      'Menus, button tips, the guide board and the "deleted, press to undo" message all say the right thing now.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-10-14',
    title: 'Your GitHub account is your account',
    notes: [
      'Signing in is GitHub and nothing else: no more peeponote password to remember, and your name, picture and email come from there.',
      'GitHub decides what you may do with a workspace. A collaborator edits, comments and reviews; everyone else reads; a private repo you cannot reach stays locked.',
      'Without signing in you can still read a public board and keep your own boards in this browser, but comments, reviews and saving to a shared repo need an account.',
      'Old password accounts move over by themselves the first time you sign in: your comments, reviews and your picture come with you, and the password is gone for good.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-10-13',
    title: 'Catch up on every update at once',
    notes: [
      'Away for a while? peeponote jumps straight to the newest version and then shows the notes of every version you missed, newest first, with where you came from and where you are now.',
      'When an update is waiting for you to save, its message says which version it is and how many it brings, and "What\'s new" lists them before you switch.',
      'Versions are now compared properly, so 1.10 counts as newer than 1.9.',
    ],
  },
  {
    version: '1.5.1',
    date: '2026-10-13',
    title: 'Tidier on phones',
    notes: [
      'The bottom toolbar fits the screen with every tool in view, File included, so it no longer slides sideways.',
      'The style and formatting bars wrap onto two rows instead of running off both edges of the screen.',
      'Settings shows all its tabs at once, the boards drawer is wider so names fit, and short board names like "Home" are no longer clipped in the top bar.',
      'Card properties stack their labels above the values on small phones.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-10-13',
    title: 'Better on phones',
    notes: [
      'A board you open for the first time on a phone is zoomed so its cards fit the screen width, instead of running off the right edge.',
      'Shape and Story in the bottom toolbar open their list of variants again on phones.',
      'Turn your phone sideways and you keep the phone layout: toolbar at the bottom, boards in a drawer.',
      'While you type in a card, the toolbar steps aside so the keyboard has room.',
      'Settings fits a phone: the tabs scroll sideways and desktop keyboard shortcuts are no longer listed on touch screens.',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-10-13',
    title: 'View only, for looking without touching',
    notes: [
      'Tap 🔒 in the top bar (or ⋯ → View only, or ⇧⌘E / Ctrl+Shift+E) and your boards can be scrolled, zoomed and opened but not changed: a stray tap, drag or key press edits nothing.',
      'The blue View only button stays in the top bar while it is on; tap it again to go back to editing.',
      'It is kept in this browser, so a phone you only read on can stay locked.',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-10-12',
    title: 'Maths in your cards',
    notes: [
      'Write $E = mc^2$ in a note, a text card, a to-do row, a story field or a review comment and it is drawn as maths.',
      'For a centred formula of its own, put $$ on the line above and below it.',
      'Prices are still prices: "it costs $5 and $10" is left alone, and a backslash before a dollar sign always keeps it literal.',
      'The maths engine is only fetched by a board that actually holds a formula, so everything else opens as quickly as before.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-10-12',
    title: 'Themes, with or without frogs',
    notes: [
      'Three more themes in Settings → Look: Slate, Plum and Mocha, next to Dark and Peepo.',
      'The mascots can be turned off there as well. Every peepo becomes a quiet line icon that means the same thing, and the frog disappears from the palette and the menus.',
      'Both are personal and kept in this browser, so your boards look the same to everyone else.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-10-12',
    title: 'Setting up takes one paste',
    notes: [
      'Three screens instead of five: say hello, paste a GitHub key, pick the repo your boards live in.',
      'The key page opens with the right box already ticked, and the key is checked the moment you paste it; your name and email come from GitHub, so there is nothing to type.',
      'Your repos are listed for you, and a new private one can be made right there.',
      'peeponote asks for a classic GitHub key now. Unlike the fine-grained kind, it also works with a repo a teammate shared with you.',
      'You can still skip GitHub and keep the boards in this browser.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-09-28',
    title: 'First stable version',
    notes: ['Released the first stable version'],
  },
]

export const latestRelease = () => CHANGELOG[0]
/** -1, 0 or 1, comparing MAJOR.MINOR.PATCH numerically (so 1.10.0 is newer than 1.9.0) */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d < 0 ? -1 : 1
  }
  return 0
}

/**
 * Releases in `list` newer than `from` and no newer than `to`, newest first. Every version skipped in between
 * is included, so someone who jumps from 1.2.0 straight to 1.6.0 reads the notes of 1.3, 1.4, 1.5 and 1.6.
 */
export function releasesBetween(from: string, to: string, list: Release[] = CHANGELOG): Release[] {
  return list.filter((r) => compareVersions(r.version, from) > 0 && compareVersions(r.version, to) <= 0)
}

/** releases newer than the one this browser last saw ('' = never seen any: just the latest) */
export function releasesSince(seen: string): Release[] {
  if (!seen) return [latestRelease()]
  const fresh = releasesBetween(seen, APP_VERSION)
  return fresh.length ? fresh : [latestRelease()]
}
