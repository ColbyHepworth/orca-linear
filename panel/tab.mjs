// Linear Issues as a full tab: the list with the open issue beside it, or one of them at a time over
// the full width. Orca reloads this page at times, so the place is kept in the tab's view state.
import { h } from './dom.mjs'
import { drawFooter } from './footer.mjs'
import { ICONS, setLightTheme } from './glyphs.mjs'
import { createIssueList } from './issue-list.mjs'
import { createIssuePage } from './issue-page.mjs'
import { loadWorkspaces } from './linear-data.mjs'
import { closeMenu, menuIsOpen } from './menu.mjs'
import { createSettings } from './settings.mjs'

const $ = (id) => document.getElementById(id)
const main = $('main')
const side = $('side')

const LAYOUTS = [
  { id: 'wide', label: 'List', title: 'The list over the full width', icon: ICONS.rows },
  { id: 'split', label: 'Side by side', title: 'The list with the open issue beside it', icon: ICONS.columns },
  { id: 'cards', label: 'Cards', title: 'A column of cards for each status', icon: ICONS.cards }
]
// Below this, two parts don't fit.
const narrow = matchMedia('(max-width: 759px)')
const ISSUE_KEYS = ['o', 's', 'p', 'a', 'c', 'Backspace']

const toList = () => go('list')
const list = createIssueList({ onOpen: openIssue, onSettings: () => go('settings'), onChange: drawFrame, onScroll: keepPlace, onTop: () => (listTop = 0), storageKey: 'ui:tab' })
const issuePage = createIssuePage({ onBack: toList, onChange: issueChanged })
const settings = createSettings({ onBack: toList })
const nothing = { el: h('div', {}, h('div', { class: 'empty pick' }, h('p', { text: 'Pick an issue to read it here.' }))), draw() {} }
const beside = { list: nothing, issue: issuePage, settings }

let route = 'list'
let layout = 'split'
let listTop = 0
const split = () => layout === 'split' && !narrow.matches
const tooNarrow = (l) => l.id === 'split' && narrow.matches
const listShows = () => split() || route === 'list'

function go(next) {
  if (next !== 'issue') issuePage.close()
  route = next
  closeMenu()
  beside[route].draw()
  side.replaceChildren(beside[route].el)
  side.scrollTop = 0
  arrange()
}

async function openIssue(issue) {
  if (!issue.workspace?.id) return
  if (route !== 'issue') go('issue')
  await issuePage.open(issue)
}

// Shows the parts that the layout and the width allow.
function arrange() {
  document.body.classList.toggle('split', split())
  document.body.classList.toggle('away', route !== 'list')
  list.setCards(layout === 'cards')
  if (listShows()) {
    main.scrollTop = listTop
    list.scrollCards()
  }
  $('layout').replaceChildren(
    ...LAYOUTS.map((l) =>
      h('button', { 'aria-pressed': String(l.id === layout), 'aria-label': l.label, disabled: tooNarrow(l), title: tooNarrow(l) ? 'The tab is too narrow for two parts' : l.title, onclick: () => setLayout(l.id) }, h('span', { svg: l.icon, 'aria-hidden': 'true' }), h('span', { text: l.label }))
    )
  )
  drawFrame()
  keepPlace()
}

function setLayout(next) {
  layout = next
  orca.storage.set('tab:layout', next).catch(() => {})
  arrange()
}

function issueChanged() {
  list.showOpen(issuePage.place())
  keepPlace()
}

function drawFrame() {
  $('refresh').classList.toggle('spin', list.status().refreshing)
  drawFooter($('footer'), list.status(), { keys: !listShows() ? 'esc' : layout === 'cards' ? '← ↑ ↓ → ↵ / r' : 'j/k ↵ / r' })
}

// ---------- the place in the tab ----------
let restored = false
let kept = null
function keepPlace() {
  if (!restored) return
  const place = { route, issue: issuePage.place(), text: list.status().text, listTop, cards: list.cardsPlace(), sideTop: side.scrollTop }
  const now = JSON.stringify(place)
  if (now === kept) return
  kept = now
  try {
    orca.document?.setViewState?.(place)
  } catch {
    // Orca keeps no more than 16,384 characters. A very long comment is the only thing that big.
    orca.document?.setViewState?.({ ...place, issue: place.issue && { ...place.issue, draft: '' } })
  }
}
main.addEventListener('scroll', () => {
  // As cards, the columns scroll instead.
  if (!listShows() || layout === 'cards') return
  listTop = main.scrollTop
  keepPlace()
})
side.addEventListener('scroll', keepPlace)

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if (menuIsOpen()) return
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')
  if (e.key === 'Escape') {
    if (typing) return document.activeElement.blur()
    return route === 'list' ? list.key(e) : toList()
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'r') return refresh()
  if (route === 'issue' && (!split() || ISSUE_KEYS.includes(e.key))) return issuePage.key(e)
  if (listShows()) list.key(e)
})

// ---------- wiring ----------
function refresh() {
  if (listShows()) list.refresh()
  if (route === 'issue') issuePage.refresh()
}
$('refresh').addEventListener('click', refresh)
$('gear').addEventListener('click', () => go(route === 'settings' ? 'list' : 'settings'))
// A view is picked to see its list, also while an issue covers it.
list.controls.tabs.addEventListener('click', (e) => e.target.closest('.tab') && !listShows() && toList())
list.controls.filters.addEventListener('input', keepPlace)
narrow.addEventListener('change', arrange)
setInterval(drawFrame, 30_000)

const applyTheme = () => setLightTheme(document.documentElement.classList.contains('light'))
orca.on?.('theme', () => {
  applyTheme()
  list.draw()
  beside[route].draw()
})

// ---------- Orca's right side panel ----------
// The worker closes it while this tab is in front. It needs the page's width, and to know that the page is there.
const size = () => ({ width: innerWidth, window: outerWidth })
async function stayConnected() {
  for (;;) await orca.plugin.request('tab.here', size(), { timeoutMs: 60_000 }).catch(() => new Promise((done) => setTimeout(done, 1000)))
}
const tellSize = (more) => void orca.plugin.request('tab.size', { ...size(), ...more }).catch(() => {})
addEventListener('resize', () => tellSize())
// The second frame has the width of now. A hidden window keeps its old layout, so it doesn't answer.
orca.plugin.on('tab.measure', () => {
  if (!document.hidden) requestAnimationFrame(() => requestAnimationFrame(() => tellSize({ measured: true })))
})

async function start() {
  applyTheme()
  $('refresh').innerHTML = ICONS.refresh
  $('gear').innerHTML = ICONS.gear
  $('bar').prepend(list.controls.team, list.controls.tabs)
  main.before(list.controls.filters, list.controls.focus)
  main.replaceChildren(list.el)
  // The view state is there once the document is.
  await orca.document?.get?.()
  const place = orca.document?.getViewState?.() ?? {}
  const [saved] = await Promise.all([orca.storage.get('tab:layout').catch(() => null), list.restore()])
  if (LAYOUTS.some((l) => l.id === saved)) layout = saved
  go(['issue', 'settings'].includes(place.route) && (place.route !== 'issue' || place.issue) ? place.route : 'list')
  const { workspace, key, draft } = place.issue ?? {}
  const opening = route === 'issue' ? issuePage.open({ key, workspace: { id: workspace } }, { draft }) : null
  await loadWorkspaces()
  if (route !== 'list') beside[route].draw()
  await list.start({ text: place.text })
  if (listShows()) main.scrollTop = place.listTop ?? 0
  if (place.cards) list.scrollCards(place.cards)
  listTop = place.listTop ?? 0
  await opening
  if (opening && issuePage.place()?.key === key) side.scrollTop = place.sideTop ?? 0
  restored = true
  keepPlace()
}

void stayConnected()
start()
