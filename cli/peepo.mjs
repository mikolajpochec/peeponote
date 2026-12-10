#!/usr/bin/env node
/**
 * peepo: open and read peeponote workspaces from the terminal (for humans and for Claude). `peepo help` lists the
 * commands; the text is HELP below. Run from anywhere inside the repo, the workspace (folder holding
 * peeponote.json) is found automatically. One file, no dependencies: node 18+ or bun.
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join, resolve, dirname, sep } from 'node:path'
import { homedir } from 'node:os'
import { spawn, spawnSync } from 'node:child_process'

const APP = 'https://mikolajpochec.github.io/peeponote/'

const HELP = `peepo: peeponote boards from the terminal

  peepo open [target]               open a board in the browser (the workspace's home board when left out)
  peepo open <folder> [target]      the same for a workspace elsewhere on the disk, e.g. peepo open ~/games/vampire
  peepo workspaces [folder]         workspaces below a folder (default: here)

  peepo tree                        boards as a tree, with peepo:// paths
  peepo show <target>               one board as markdown: cards, story nodes, arrows, sub-boards (--full: whole notes)
  peepo card <target>               one card in full
  peepo search <words...>           full-text search over every board
  peepo todo [target]               what is left on the to-do lists (--all: what is done as well)
  peepo graph <target>              story / dialogue flow of a board (--mermaid: as a diagram)
  peepo comments [target]           comments on a board or card
  peepo reviews                     review requests and their verdicts
  peepo json <target>               raw JSON of a board or card

<target> is a peepo://Path/To/Board[/card], or a board's or card's name, slug or id.

  --root <folder>                   use the workspace in this folder
  --print                           open: print the address instead of opening the browser
  --browser <name>                  open: which browser (or PEEPO_BROWSER), e.g. "Google Chrome"
  --app <address>                   open: which peeponote (or PEEPO_APP), e.g. http://localhost:5199`

// ------------------------------------------------------------------------------------- workspace

function findWorkspace(start) {
  // walk up looking for peeponote.json here or in a shallow subfolder (monorepo: board/peeponote.json)
  let dir = resolve(start)
  for (let up = 0; up < 8; up++) {
    const hit = findBelow(dir, 3)
    if (hit) return hit
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}
function findBelow(dir, depth) {
  if (existsSync(join(dir, 'peeponote.json'))) return dir
  if (depth === 0) return null
  for (const d of subfolders(dir)) {
    const hit = findBelow(d, depth - 1)
    if (hit) return hit
  }
  return null
}

/** folders worth looking into */
function subfolders(dir) {
  let entries = []
  try {
    entries = readdirSync(dir)
  } catch {
    return []
  }
  return entries
    .filter((e) => !e.startsWith('.') && !['node_modules', 'dist', 'build', 'target', 'vendor'].includes(e))
    .map((e) => join(dir, e))
    .filter((p) => {
      try {
        return statSync(p).isDirectory()
      } catch {
        return false
      }
    })
}

/** every workspace at or below a folder; one doesn't nest another */
function findAllBelow(dir, depth) {
  if (existsSync(join(dir, 'peeponote.json'))) return [dir]
  return depth === 0 ? [] : subfolders(dir).flatMap((d) => findAllBelow(d, depth - 1))
}

function loadWorkspace(root) {
  const meta = JSON.parse(readFileSync(join(root, 'peeponote.json'), 'utf8'))
  const boards = {}
  const dir = join(root, 'boards')
  if (existsSync(dir))
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json')) continue
      try {
        const b = JSON.parse(readFileSync(join(dir, f), 'utf8'))
        if (b && b.id) boards[b.id] = b
      } catch (e) {
        console.error(`skipping ${f}: ${e.message}`)
      }
    }
  const review = loadReview(root)
  return { root, meta, boards, review }
}

/** review/ folder: comments, review requests, verdicts, accounts (all optional) */
function loadReview(root) {
  const dir = join(root, 'review')
  const readAll = (sub) => {
    const d = join(dir, sub)
    if (!existsSync(d)) return []
    return readdirSync(d)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        try {
          return JSON.parse(readFileSync(join(d, f), 'utf8'))
        } catch {
          return null
        }
      })
      .filter(Boolean)
  }
  return { comments: readAll('comments'), reviews: readAll('reviews'), verdicts: readAll('verdicts'), people: readAll('people') }
}

// ----------------------------------------------------------------------------------- addressing

const slugify = (s) =>
  String(s ?? '')
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
const norm = (s) =>
  slugify(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
const boardSlug = (b) => b.slug || slugify(b.name) || b.id
const cardSlug = (c) => c.slug || c.id
const boardMatches = (b, seg) => b.id === seg || (b.slug && norm(b.slug) === norm(seg)) || norm(b.name) === norm(seg)
const cardMatches = (c, seg) => c.id === seg || (c.slug && norm(c.slug) === norm(seg)) || norm(cardTitle(c)) === norm(seg)

function chain(ws, b) {
  const out = []
  for (let cur = b; cur; cur = cur.parentId ? ws.boards[cur.parentId] : null) out.unshift(cur)
  return out
}
const boardPath = (ws, b) => 'peepo://' + chain(ws, b).map(boardSlug).join('/')
const cardPath = (ws, b, c) => `${boardPath(ws, b)}/${cardSlug(c)}`
const root = (ws) => ws.boards[ws.meta.rootBoardId] ?? Object.values(ws.boards).find((b) => !b.parentId)

/** peepo://…, a name, a slug or an id → { board } | { board, card } | null */
function resolveTarget(ws, target) {
  if (!target) return { board: root(ws) }
  let t = String(target).trim()
  const all = Object.values(ws.boards)
  if (/^peepo:\/\//i.test(t)) {
    const segs = t
      .slice('peepo://'.length)
      .replace(/\/+$/, '')
      .split('/')
      .filter(Boolean)
      .filter((s) => !s.startsWith('@'))
      .map(decodeURIComponent)
    let cur = root(ws)
    let i = 0
    if (cur && segs[0] && boardMatches(cur, segs[0])) i = 1
    for (; cur && i < segs.length; i++) {
      const seg = segs[i]
      const child = all.find((b) => b.parentId === cur.id && boardMatches(b, seg))
      if (child) {
        cur = child
        continue
      }
      if (i === segs.length - 1) {
        const card = cur.cards.find((c) => cardMatches(c, seg))
        if (card) return { board: cur, card }
      }
      cur = null
    }
    if (cur) return { board: cur }
    t = segs[segs.length - 1] ?? ''
  }
  // loose: unique board or card anywhere
  const boards = all.filter((b) => boardMatches(b, t))
  if (boards.length === 1) return { board: boards[0] }
  const cards = all.flatMap((b) => b.cards.filter((c) => cardMatches(c, t)).map((c) => ({ board: b, card: c })))
  if (cards.length === 1) return cards[0]
  if (boards.length > 1) return { ambiguous: boards.map((b) => boardPath(ws, b)) }
  if (cards.length > 1) return { ambiguous: cards.map((x) => cardPath(ws, x.board, x.card)) }
  return null
}

// -------------------------------------------------------------------------------------- content

const stripMd = (s) =>
  String(s ?? '')
    .replace(/@\[([^\]]+)\]/g, '@$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 <$2>')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|\W)_(.+?)_(?=\W|$)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`(.+?)`/g, '$1')

function cardTitle(c) {
  switch (c.type) {
    case 'text':
      return firstLine(c.text)
    case 'note':
      return firstLine(c.md).replace(/^#+\s*/, '')
    case 'todo':
      return c.title || 'To-do'
    case 'link':
      return c.title || c.url
    case 'shape':
      return c.label || c.shape
    case 'story':
      return c.title || `(${c.kind})`
    case 'asset':
      return c.name
    case 'board':
      return `↳ board ${c.boardId}`
    default:
      return c.id
  }
}
const firstLine = (s) => stripMd(String(s ?? '').split('\n').find((l) => l.trim()) ?? '')
const oneLine = (s) => stripMd(String(s ?? '')).replace(/\s+/g, ' ').trim()

const anchorCard = (a) => (a && 'cardId' in a ? a : null)

/** arrows leaving a card: from one row/choice (`itemId`), or from the card itself (`null`) → [{ to, toItem, label }] */
function arrowsFrom(ws, b, cardId, itemId) {
  const out = []
  for (const k of b.connectors ?? []) {
    const ends = [
      [k.from, k.to, k.arrows === 'start' ? 'in' : 'out'],
      [k.to, k.from, k.arrows === 'start' ? 'out' : 'in'],
    ]
    for (const [a, z, dir] of ends) {
      const fa = anchorCard(a)
      if (!fa || fa.cardId !== cardId) continue
      if ((itemId ?? undefined) !== fa.itemId) continue
      if (dir !== 'out' && k.arrows !== 'both' && k.arrows !== 'none') continue
      const tz = anchorCard(z)
      out.push({ to: tz ? b.cards.find((c) => c.id === tz.cardId) : null, toItem: tz?.itemId, label: k.label, free: tz ? null : z })
    }
  }
  return out
}

function describeTarget(ws, b, hit) {
  if (!hit.to) return hit.free ? `a point (${Math.round(hit.free.x)}, ${Math.round(hit.free.y)})` : '?'
  let s = `${cardTitle(hit.to)}`
  if (hit.toItem && hit.to.type === 'story') {
    const opt = hit.to.options?.find((o) => o.id === hit.toItem)
    const field = hit.toItem
    s += opt ? ` › choice "${oneLine(opt.text)}"` : ` › ${field}`
  } else if (hit.toItem && hit.to.type === 'todo') {
    const it = hit.to.items?.find((i) => i.id === hit.toItem)
    if (it) s += ` › "${oneLine(it.text)}"`
  }
  return `${s}  <${cardPath(ws, b, hit.to)}>`
}

function renderCard(ws, b, c, { full = false } = {}) {
  const lines = []
  const head = `${icon(c)} **${cardTitle(c)}**  \`${c.type}${c.type === 'story' ? '/' + c.kind : ''}\`  <${cardPath(ws, b, c)}>`
  lines.push(head)
  switch (c.type) {
    case 'text': {
      const rest = String(c.text ?? '').split('\n').slice(1).join('\n').trim()
      if (rest) lines.push(indent(stripMd(rest)))
      break
    }
    case 'note': {
      const body = String(c.md ?? '')
      lines.push(indent(full ? body : body.split('\n').slice(0, 12).join('\n') + (body.split('\n').length > 12 ? '\n…' : '')))
      break
    }
    case 'todo':
      for (const it of c.items ?? []) {
        const arrows = arrowsFrom(ws, b, c.id, it.id)
        lines.push(indent(`- [${it.done ? 'x' : ' '}] ${oneLine(it.text)}${arrows.map((a) => `  → ${describeTarget(ws, b, a)}`).join('')}`))
      }
      break
    case 'link':
      lines.push(indent(c.url))
      break
    case 'board': {
      const sub = ws.boards[c.boardId]
      if (sub) lines.push(indent(`sub-board: ${sub.name}  <${boardPath(ws, sub)}>  (${sub.cards.length} cards)`))
      break
    }
    case 'asset':
      lines.push(indent(`file: ${c.path} (${c.mime || c.kind}, ${c.size ?? '?'} bytes)`))
      break
    case 'story': {
      for (const [k, v] of Object.entries(c.fields ?? {})) {
        if (!String(v ?? '').trim()) continue
        const arrows = arrowsFrom(ws, b, c.id, k)
        const val = String(v)
        lines.push(indent(`${k}: ${val.includes('\n') ? '\n' + indent(stripMd(val), '    ') : stripMd(val)}${arrows.map((a) => `  → ${describeTarget(ws, b, a)}`).join('')}`))
      }
      if (c.options?.length) {
        lines.push(indent('choices:'))
        for (const o of c.options) {
          const arrows = arrowsFrom(ws, b, c.id, o.id)
          lines.push(indent(`- ${oneLine(o.text)}${o.note ? `  _(${oneLine(o.note)})_` : ''}${arrows.length ? arrows.map((a) => `  → ${describeTarget(ws, b, a)}`).join('') : '  → (open end)'}`))
        }
      }
      if (c.lines?.length) for (const l of c.lines) lines.push(indent(`- ${l.speaker ? l.speaker + ': ' : ''}${oneLine(l.text)}`))
      break
    }
  }
  // arrows from the card itself (not from a row)
  for (const a of arrowsFrom(ws, b, c.id, null)) lines.push(indent(`→ ${describeTarget(ws, b, a)}${a.label ? `  "${a.label}"` : ''}`))
  return lines.join('\n')
}

const icon = (c) => ({ text: '¶', note: '📝', todo: '☑', link: '🔗', board: '🐸', asset: '📎', shape: '◇', story: { dialogue: '💬', event: '⚡', quest: '📜', scene: '🎬' }[c.kind] ?? '📖' })[c.type] ?? '•'
const indent = (s, pad = '  ') =>
  String(s)
    .split('\n')
    .map((l) => pad + l)
    .join('\n')

/** reading order: top-to-bottom, then left-to-right, in rows of ~200 board px */
const byPosition = (cards) => [...cards].sort((a, b) => Math.round(a.y / 200) - Math.round(b.y / 200) || a.x - b.x)

// -------------------------------------------------------------------------------------- commands

function cmdTree(ws) {
  const r = root(ws)
  if (!r) return console.log('no boards')
  const walk = (b, depth) => {
    const kids = Object.values(ws.boards)
      .filter((x) => x.parentId === b.id)
      .sort((a, z) => a.name.localeCompare(z.name))
    const story = b.cards.filter((c) => c.type === 'story').length
    console.log(`${'  '.repeat(depth)}${depth ? '└ ' : ''}${b.name}  <${boardPath(ws, b)}>  ${b.cards.length} cards${story ? `, ${story} story` : ''}`)
    for (const k of kids) walk(k, depth + 1)
  }
  walk(r, 0)
}

function cmdShow(ws, target, opts) {
  const hit = need(ws, target)
  if (hit.card) return console.log(renderCard(ws, hit.board, hit.card, { full: true }))
  const b = hit.board
  console.log(`# ${b.name}  <${boardPath(ws, b)}>\n`)
  const subs = Object.values(ws.boards).filter((x) => x.parentId === b.id)
  if (subs.length) {
    console.log('Sub-boards: ' + subs.map((s) => `${s.name} <${boardPath(ws, s)}>`).join(', ') + '\n')
  }
  const groups = [
    ['Story', (c) => c.type === 'story'],
    ['Notes & text', (c) => c.type === 'note' || c.type === 'text'],
    ['To-do', (c) => c.type === 'todo'],
    ['Links & files', (c) => c.type === 'link' || c.type === 'asset'],
    ['Shapes', (c) => c.type === 'shape' && c.label],
  ]
  for (const [title, pred] of groups) {
    const cards = byPosition(b.cards.filter((c) => c.type !== 'board' && pred(c)))
    if (!cards.length) continue
    console.log(`## ${title}\n`)
    for (const c of cards) console.log(renderCard(ws, b, c, { full: opts.full }) + '\n')
  }
  const free = (b.connectors ?? []).filter((k) => !anchorCard(k.from) || !anchorCard(k.to))
  if (free.length) console.log(`(${free.length} arrow${free.length === 1 ? '' : 's'} end on free points)`)
}

function cmdSearch(ws, words) {
  const q = words.join(' ').toLowerCase()
  if (!q) return console.error('search: give some words')
  const terms = q.split(/\s+/).filter(Boolean)
  let n = 0
  for (const b of Object.values(ws.boards)) {
    for (const c of b.cards) {
      const hay = textOf(c).toLowerCase()
      if (!terms.every((t) => hay.includes(t))) continue
      n++
      const i = hay.indexOf(terms[0])
      const snippet = textOf(c).replace(/\s+/g, ' ').slice(Math.max(0, i - 40), i + 80)
      console.log(`${icon(c)} ${cardTitle(c)}  <${cardPath(ws, b, c)}>\n  …${snippet}…`)
    }
    if (b.name.toLowerCase().includes(q)) console.log(`🐸 board ${b.name}  <${boardPath(ws, b)}>`)
  }
  if (!n) console.log('nothing found')
}
function textOf(c) {
  const parts = [cardTitle(c)]
  if (c.type === 'text') parts.push(c.text)
  if (c.type === 'note') parts.push(c.md)
  if (c.type === 'todo') parts.push(...(c.items ?? []).map((i) => i.text))
  if (c.type === 'link') parts.push(c.url)
  if (c.type === 'story') parts.push(...Object.values(c.fields ?? {}), ...(c.options ?? []).flatMap((o) => [o.text, o.note]), ...(c.lines ?? []).flatMap((l) => [l.speaker, l.text]))
  return parts.filter(Boolean).join('\n')
}

function cmdGraph(ws, target, opts) {
  const hit = need(ws, target)
  const b = hit.board
  const nodes = b.cards.filter((c) => c.type === 'story' || c.type === 'note' || c.type === 'text' || c.type === 'todo')
  const edges = []
  for (const c of nodes) {
    const rows = c.type === 'story' ? [...(c.options ?? []).map((o) => ({ id: o.id, label: oneLine(o.text) })), ...Object.keys(c.fields ?? {}).map((k) => ({ id: k, label: k }))] : c.type === 'todo' ? (c.items ?? []).map((i) => ({ id: i.id, label: oneLine(i.text) })) : []
    for (const r of rows) for (const a of arrowsFrom(ws, b, c.id, r.id)) if (a.to) edges.push({ from: c, to: a.to, label: r.label })
    for (const a of arrowsFrom(ws, b, c.id, null)) if (a.to) edges.push({ from: c, to: a.to, label: a.label ?? '' })
  }
  if (opts.mermaid) {
    const id = (c) => 'n' + c.id.replace(/[^a-z0-9]/gi, '')
    console.log('flowchart TD')
    for (const c of nodes) console.log(`  ${id(c)}["${escapeM(cardTitle(c))}"]`)
    for (const e of edges) console.log(`  ${id(e.from)} -->${e.label ? `|${escapeM(e.label)}|` : ''} ${id(e.to)}`)
    return
  }
  console.log(`# Flow of ${b.name}\n`)
  const incoming = new Set(edges.map((e) => e.to.id))
  const starts = nodes.filter((c) => c.type === 'story' && !incoming.has(c.id))
  if (starts.length) console.log('Entry points (nothing leads here): ' + starts.map((c) => cardTitle(c)).join(', ') + '\n')
  for (const c of byPosition(nodes)) {
    const out = edges.filter((e) => e.from.id === c.id)
    if (!out.length && c.type !== 'story') continue
    console.log(`${icon(c)} ${cardTitle(c)}  <${cardPath(ws, b, c)}>`)
    for (const e of out) console.log(`    ${e.label ? `[${e.label}] ` : ''}→ ${cardTitle(e.to)}`)
  }
}
const escapeM = (s) => String(s).replace(/"/g, "'")

function cmdComments(ws, target) {
  const hit = target ? need(ws, target) : null
  const all = ws.review.comments
  const roots = all.filter((c) => !c.parentId && (!hit || (c.boardId === hit.board.id && (!hit.card || (c.anchor && c.anchor.cardId === hit.card.id)))))
  if (!roots.length) return console.log('no comments' + (target ? ` on ${target}` : ''))
  roots.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  for (const r of roots) {
    const b = ws.boards[r.boardId]
    const card = b && r.anchor && r.anchor.cardId ? b.cards.find((c) => c.id === r.anchor.cardId) : null
    const where = card ? `${cardTitle(card)}  <${cardPath(ws, b, card)}>${r.anchor.itemId ? ` › row ${r.anchor.itemId}` : ''}` : b ? `spot (${Math.round(r.anchor.x)}, ${Math.round(r.anchor.y)}) on ${b.name}  <${boardPath(ws, b)}>` : r.boardId
    console.log(`${r.resolved ? '✓' : '•'} ${r.author.name} (${r.createdAt.slice(0, 10)}) on ${where}${r.resolved ? `  [resolved by ${r.resolved.by.name}]` : ''}`)
    console.log(indent(oneLine(r.text)))
    for (const rep of all.filter((c) => c.parentId === r.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) console.log(indent(`↳ ${rep.author.name}: ${oneLine(rep.text)}`, '    '))
  }
}

function cmdReviews(ws) {
  const rs = ws.review.reviews
  if (!rs.length) return console.log('no review requests')
  for (const r of rs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const b = ws.boards[r.boardId]
    const vs = ws.review.verdicts.filter((v) => v.reviewId === r.id)
    console.log(`${r.status === 'open' ? '○' : '●'} ${r.requester.name} → ${r.reviewers.map((p) => p.name).join(', ')}: ${r.targets.length ? `${r.targets.length} cards on ` : ''}${b ? b.name : r.boardId}  <${b ? boardPath(ws, b) : ''}>  (${r.createdAt.slice(0, 10)}, ${r.status})`)
    if (r.message) console.log(indent(`"${oneLine(r.message)}"`))
    for (const v of vs) console.log(indent(`${v.verdict === 'approved' ? '✓' : '✎'} ${v.reviewer.name}: ${v.verdict}${v.note ? ` — ${oneLine(v.note)}` : ''}`))
    if (b) for (const id of r.targets) {
      const c = b.cards.find((x) => x.id === id)
      if (c) console.log(indent(`- ${cardTitle(c)}  <${cardPath(ws, b, c)}>`))
    }
  }
}

function cmdJson(ws, target) {
  const hit = need(ws, target)
  console.log(JSON.stringify(hit.card ?? hit.board, null, 2))
}

// ------------------------------------------------------------------------------------------ open

/** the git project a folder is in (the closest folder up with a .git), or null */
function gitTop(start) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir
    if (dirname(dir) === dir) return null
  }
}

/** the remote as a plain https address: never the key someone put in it, and the same for ssh and https clones */
function remoteOf(dir) {
  const r = spawnSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8' })
  const url = r.status === 0 ? r.stdout.trim() : ''
  const ssh = /^(?:ssh:\/\/)?[\w.-]+@([\w.-]+)(?::\d+)?[:/](.+)$/.exec(url)
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.host}${u.pathname}` : null
  } catch {
    return null
  }
}

/** a path for people: the home folder as ~ */
const tilde = (p) => {
  const home = homedir()
  return p === home ? '~' : p.startsWith(home + sep) ? '~' + p.slice(home.length) : p
}

function appUrl(opt) {
  const raw = opt || process.env.PEEPO_APP || APP
  let u
  try {
    u = new URL(raw)
  } catch {
    /* refused below */
  }
  if (!u || !/^https?:$/.test(u.protocol)) die(`not a web address (--app or PEEPO_APP): ${raw}`)
  u.hash = ''
  return u.href
}

/**
 * The address that makes the app open this board. The app only ever sees the folder someone picks in the browser,
 * so this says which workspace it is (its root board's id) and which folder to pick the first time.
 */
function openUrl(ws, hit, app) {
  const top = gitTop(ws.root)
  const home = top ?? ws.root
  const q = [
    ['ws', ws.meta.rootBoardId],
    ['b', hit.board?.id],
    ['c', hit.card?.id],
    // only its own repo's remote
    ['remote', top ? remoteOf(top) : null],
    ['dir', tilde(home)],
  ]
  return `${app}#/open?${q.filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`
}

function openBrowser(url, browser) {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', browser ? ['-a', browser, url] : [url]]
      : browser
        ? [browser, [url]]
        : process.platform === 'win32'
          ? ['rundll32', ['url.dll,FileProtocolHandler', url]] // not `start`: cmd would cut the address at &
          : ['xdg-open', [url]]
  const failed = () => die(`could not open ${browser || 'the browser'}. The address:\n${url}`)
  // `open` says at once whether it worked; the others may be the browser itself, which keeps running
  if (process.platform === 'darwin') {
    if (spawnSync(cmd, args, { stdio: 'ignore' }).status !== 0) failed()
    return
  }
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true })
  child.on('error', failed)
  child.unref()
}

function cmdOpen(ws, target, opts) {
  const url = openUrl(ws, need(ws, target), appUrl(opts.app))
  if (opts.print) return console.log(url)
  console.log(`Opening ${workspaceName(ws)}  (${tilde(ws.root)})`)
  openBrowser(url, opts.browser || process.env.PEEPO_BROWSER)
}

const isPath = (s) => !!s && (/^(\.{1,2}|~)?[\\/]/.test(s) || /^(\.{1,2}|~)$/.test(s) || /^[a-z]:[\\/]/i.test(s))
const expand = (p) => resolve(p.replace(/^~(?=$|[\\/])/, () => homedir()))

/** the workspace in a folder somebody named: below it, or in the project it is a part of */
function workspaceIn(path) {
  if (!existsSync(path)) return null
  const top = gitTop(path)
  return findBelow(path, 4) ?? (top && findBelow(top, 4))
}

// ------------------------------------------------------------------------------ workspaces, to-dos

const GENERIC = ['peeponote', 'Home']
function workspaceName(ws) {
  const named = [ws.meta.name, root(ws)?.name].find((n) => n?.trim() && !GENERIC.includes(n.trim()))
  return named ?? (gitTop(ws.root) ?? ws.root).split(sep).pop()
}

function cmdWorkspaces(dir) {
  const found = findAllBelow(dir, 4)
  if (!found.length) return console.log(`no workspaces in ${tilde(dir)}`)
  for (const r of found) {
    try {
      const ws = loadWorkspace(r)
      const n = Object.keys(ws.boards).length
      console.log(`${workspaceName(ws)}  ${n} board${n === 1 ? '' : 's'}  ${r}`)
    } catch (e) {
      console.error(`skipping ${r}: ${e.message}`)
    }
  }
}

function cmdTodo(ws, target, opts) {
  const hit = target ? need(ws, target) : null
  let n = 0
  for (const b of hit ? [hit.board] : Object.values(ws.boards)) {
    for (const c of byPosition(b.cards.filter((x) => x.type === 'todo' && (!hit?.card || x.id === hit.card.id)))) {
      const items = (c.items ?? []).filter((i) => opts.all || !i.done)
      if (!items.length) continue
      n += items.length
      console.log(`${cardTitle(c)} on ${b.name}  <${cardPath(ws, b, c)}>`)
      for (const it of items) console.log(indent(`- [${it.done ? 'x' : ' '}] ${oneLine(it.text)}`))
    }
  }
  if (!n) console.log('nothing to do')
}

function die(message, code = 1) {
  console.error(message)
  process.exit(code)
}

function need(ws, target) {
  const hit = resolveTarget(ws, target)
  if (!hit) {
    console.error(`not found: ${target}\nTry \`peepo tree\` or \`peepo search …\``)
    process.exit(2)
  }
  if (hit.ambiguous) {
    console.error(`ambiguous: ${target}\n` + hit.ambiguous.map((p) => '  ' + p).join('\n'))
    process.exit(2)
  }
  return hit
}

// ------------------------------------------------------------------------------------------ main

const COMMANDS = ['open', 'workspaces', 'tree', 'show', 'card', 'search', 'todo', 'graph', 'comments', 'reviews', 'json']
const opts = { full: false, mermaid: false, all: false, print: false, root: null, app: null, browser: null }
const args = []
{
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const name = a.replace(/^--/, '')
    if (a === '--') {
      args.push(...argv.slice(i + 1))
      break
    }
    if (a === '-h' || a === '--help') args.unshift('help')
    else if (!a.startsWith('-')) args.push(a)
    else if (a.startsWith('--') && typeof opts[name] === 'boolean') opts[name] = true
    else if (a.startsWith('--') && Object.hasOwn(opts, name)) opts[name] = argv[++i] ?? die(`${a} needs a value`)
    else die(`unknown option: ${a}\nTry \`peepo help\``)
  }
}
const [cmd = 'tree', ...rest] = args

if (cmd === 'help') {
  console.log(HELP)
  process.exit(0)
}
if (!COMMANDS.includes(cmd)) die(`unknown command: ${cmd}\ncommands: ${COMMANDS.join(', ')}. Try \`peepo help\``)
if (cmd === 'workspaces') {
  cmdWorkspaces(expand(rest.join(' ') || opts.root || '.'))
  process.exit(0)
}

// `peepo open <folder> [board]`: the workspace is the one in that folder
const path = cmd === 'open' && !opts.root && isPath(rest[0]) ? expand(rest.shift()) : null
const wsRoot = path ? workspaceIn(path) : opts.root ? resolve(opts.root) : findWorkspace(process.cwd())
if (!wsRoot || !existsSync(join(wsRoot, 'peeponote.json')))
  die(path ? `No peeponote workspace in ${path}` : 'No peeponote workspace found (peeponote.json). Run inside the repo or pass --root <folder>.')
const ws = loadWorkspace(wsRoot)
const target = rest.join(' ')

switch (cmd) {
  case 'open':
    cmdOpen(ws, target, opts)
    break
  case 'tree':
    cmdTree(ws)
    break
  case 'show':
    cmdShow(ws, target, opts)
    break
  case 'card':
    cmdShow(ws, target, { ...opts, full: true })
    break
  case 'search':
    cmdSearch(ws, rest)
    break
  case 'todo':
    cmdTodo(ws, target, opts)
    break
  case 'graph':
    cmdGraph(ws, target, opts)
    break
  case 'json':
    cmdJson(ws, target)
    break
  case 'comments':
    cmdComments(ws, target)
    break
  case 'reviews':
    cmdReviews(ws)
    break
}
