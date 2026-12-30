// Linear Issues in Orca's sidebar: one part at a time, the list, an issue or the settings, under one
// header. It goes along when another Orca workspace comes to the front. The parts talk only to
// the plugin's own worker. Everything from Linear is untrusted text
// and reaches the page through textContent. Glyph SVG strings come from glyphs.mjs, built from
// numbers and checked colours only.
import { drawFooter } from './footer.mjs'
import { ICONS, setLightTheme } from './glyphs.mjs'
import { createIssueList } from './issue-list.mjs'
import { createIssuePage } from './issue-page.mjs'
import { connection, focus, loadWorkspaces, onWorkspaceSwitch, teamOfKey } from './linear-data.mjs'
import { closeMenu, menuIsOpen } from './menu.mjs'
import { createSettings } from './settings.mjs'

const $ = (id) => document.getElementById(id)
const main = $('main')

const toList = () => go('list')
const parts = {
  list: createIssueList({ onOpen: openIssue, onSettings: () => go('settings'), onChange: drawFrame, onTop: () => (listScroll = 0) }),
  issue: createIssuePage({ onBack: toList, onChange: keepPlace }),
  settings: createSettings({ onBack: toList })
}
const { list, issue: issuePage, settings } = parts
let route = 'list'
let listScroll = 0

function go(next) {
  if (route === 'list') listScroll = main.scrollTop
  if (next !== 'issue') issuePage.close()
  route = next
  document.body.classList.toggle('sub', route !== 'list')
  closeMenu()
  drawFrame()
  parts[route].draw()
  main.replaceChildren(parts[route].el)
  main.scrollTop = route === 'list' ? listScroll : 0
}

async function openIssue(issue) {
  if (!issue.workspace?.id) return
  go('issue')
  await issuePage.open(issue)
}

// ---------- the Orca workspace ----------
// Orca unloads this page while another sidebar tab shows or the sidebar is closed. So the open issue, the
// Orca workspace it was opened in and the comments that aren't sent yet are kept.
const PLACE = 'ui:place'
let place = { orcaWorkspace: null, issue: null }
let following = false

// Shows the issue of the workspace in front, or the list when it has none. The list goes to the team of
// that issue or project. In the workspace of last time, what was open there.
function follow() {
  const here = focus()
  if (!following || !here?.orcaWorkspace) return
  const back = place.orcaWorkspace === here.orcaWorkspace
  const issue = back ? place.issue : here.key && here.workspace ? { workspace: here.workspace, key: here.key } : null
  place = { ...place, orcaWorkspace: here.orcaWorkspace }
  if (!back) list.startOver(here.team)
  const open = issuePage.place()
  if (!issue && route !== 'list') toList()
  else if (issue && (open?.workspace !== issue.workspace || open.key !== issue.key)) openIssue({ key: issue.key, workspace: { id: issue.workspace } })
  keepPlace()
}
onWorkspaceSwitch(follow)

let kept = null
let keeping = false
// The page can be gone at any moment, so this never waits for a pause in the typing.
async function keepPlace() {
  if (!following) return
  const open = issuePage.place()
  place = { orcaWorkspace: place.orcaWorkspace, issue: open && { workspace: open.workspace, key: open.key }, drafts: issuePage.drafts() }
  if (keeping) return
  keeping = true
  while (JSON.stringify(place) !== kept) {
    kept = JSON.stringify(place)
    await orca.storage.set(PLACE, place).catch(() => {})
  }
  keeping = false
}

// ---------- header and footer ----------
function drawFrame() {
  $('refresh').classList.toggle('spin', list.status().refreshing)
  drawFoot()
}

const drawFoot = () => drawFooter($('footer'), list.status(), { say: route === 'settings' ? 'Connection and API keys' : null, keys: route === 'list' ? 'j/k ↵ / r' : 'esc' })

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if (menuIsOpen()) return
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')
  if (e.key === 'Escape') {
    if (typing) return document.activeElement.blur()
    return route === 'list' ? list.key(e) : toList()
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return
  parts[route].key?.(e)
})

// ---------- wiring ----------
$('refresh').addEventListener('click', () => (route === 'issue' ? issuePage.refresh() : list.refresh()))
$('gear').addEventListener('click', () => go(route === 'settings' ? 'list' : 'settings'))
// The relative times in the footer.
setInterval(() => route === 'list' && drawFoot(), 30_000)

const applyTheme = () => setLightTheme(document.documentElement.classList.contains('light'))
orca.on?.('theme', () => {
  applyTheme()
  parts[route].draw()
})

async function start() {
  applyTheme()
  $('refresh').innerHTML = ICONS.refresh
  $('gear').innerHTML = ICONS.gear
  $('bar').prepend(list.controls.team)
  $('header').append(list.controls.tabs, list.controls.filters)
  main.before(list.controls.focus)
  main.replaceChildren(list.el)
  const [saved] = await Promise.all([orca.storage.get(PLACE).catch(() => null), list.restore()])
  if (saved) place = saved
  issuePage.restoreDrafts(place.drafts)
  await loadWorkspaces()
  if (route === 'settings') settings.draw()
  // What a made-up panel starts on, for the pictures of the store page.
  const { dev } = connection()
  following = !dev
  follow()
  await list.start(dev)
  if (dev?.settings) go('settings')
  if (dev?.issue) {
    const team = teamOfKey(dev.issue)
    if (team) await openIssue({ key: dev.issue, workspace: { id: team.workspaceId } })
  }
  if (dev?.scroll) main.scrollTop = dev.scroll
  if (dev?.menu) $(`p-${dev.menu}`)?.click()
  if (dev?.selected !== undefined) list.select(dev.selected)
}

start()
