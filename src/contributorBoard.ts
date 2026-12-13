type IssueState = 'open' | 'claimed' | 'closed' | 'check'
type Status = {
  states?: Record<string, IssueState>
  stats?: { contributors?: number; stars?: number; forks?: number }
}

const tools = new Map([
  ['keyframe-it', 'the 2D editor'], ['sprite-puppeteer', 'Sprite Puppeteer'],
  ['pixelforge', 'PixelForge'], ['meshforge', 'MeshForge'],
])

function showTasks(section: HTMLElement, states: Status['states'] = {}) {
  const tool = new URLSearchParams(location.search).get('tool') || ''
  const cards = Array.from(section.querySelectorAll<HTMLElement>('[data-issue]'))
  let known = 0
  for (const card of cards) {
    const state = states[card.dataset.issue!]
    if (!state) continue // Keep the static hints if GitHub is unavailable.
    known++
    card.hidden = state === 'closed'
    const badge = card.querySelector<HTMLElement>('[data-issue-status]')!
    badge.hidden = state === 'open' || card.hidden
    badge.textContent = state === 'claimed' ? 'In progress' : 'Check on GitHub'
  }
  const visible = cards.filter(card => !card.hidden)
  section.querySelector<HTMLElement>('[data-no-tasks]')!.hidden = visible.length !== 0
  if (known === cards.length) {
    section.querySelector<HTMLElement>('[data-task-source]')!.textContent =
      'Assignments sync from GitHub every few minutes. Recent comments may be newer.'
  }
  // Keep other tasks in reach even if a tool has no openings of its own.
  const name = tools.get(tool)
  if (name && visible.length) {
    const matches = visible.filter(card => card.dataset.tool === tool && card.querySelector<HTMLElement>('[data-issue-status]')!.hidden)
    const note = section.querySelector<HTMLElement>('.tool-task-note')!
    note.hidden = false
    note.querySelector('span')!.textContent = matches.length
      ? `Showing tasks for ${name} first.`
      : `No unclaimed tasks listed for ${name} yet. Explore the other tools or suggest an idea below.`
    for (const card of matches.reverse()) card.parentElement!.prepend(card)
  }
}

function showStats(stats: Status['stats']) {
  if (!stats) return
  const { contributors, stars, forks } = stats
  if (![contributors, stars, forks].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)) return
  document.querySelectorAll<HTMLElement>('[data-stat]').forEach(el => {
    const key = el.dataset.stat as keyof typeof stats
    el.textContent = String(stats[key]) + (key === 'contributors' && contributors === 100 ? '+' : '')
  })
  const progress = document.querySelector<HTMLProgressElement>('.community-goal progress')!
  progress.value = Math.min(contributors!, progress.max)
  if (contributors! >= progress.max) {
    progress.nextElementSibling!.textContent = 'Ten contributors reached! Thank you to everyone who helped us get here.'
  }
  document.querySelector('[data-stats-source]')!.textContent = 'Keyframe.it Studio on GitHub · Refreshed periodically'
}

function spotlight(root: HTMLElement, states: Status['states'] = {}) {
  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-starter]'))
    .filter(link => states[link.dataset.starter!] === 'open')
  if (!links.length) return
  // A new issue each UTC day, without moving a link under someone's pointer.
  let index = Math.floor(Date.now() / 86400000) % links.length
  root.querySelector<HTMLElement>('[data-starter-fallback]')!.hidden = true
  links[index].hidden = false
  const next = root.querySelector('button')!
  next.hidden = links.length < 2
  next.onclick = () => {
    links[index].hidden = true
    index = (index + 1) % links.length
    links[index].hidden = false
  }
}

export async function initializeContributorBoard(signal: AbortSignal) {
  const home = document.querySelector<HTMLElement>('[data-starter-spotlight]')
  const board = document.querySelector<HTMLElement>('.contribute-page #first-tasks')
  if (!home && !board) return
  let data: Status = {}
  try {
    const response = await fetch('/api/community', { signal })
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      data = await response.json() ?? {}
    }
  } catch { /* Keep the static links and dated stats on offline builds. */ }
  if (signal.aborted) return
  if (home) spotlight(home, data.states)
  if (board) {
    showTasks(board, data.states)
    showStats(data.stats)
  }
}
