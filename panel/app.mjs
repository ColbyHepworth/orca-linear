// Linear Issues in Orca's sidebar: one part at a time, the list, an issue or the settings, under one
// header. The parts talk only to the plugin's own worker. Everything from Linear is untrusted text
// and reaches the page through textContent. Glyph SVG strings come from glyphs.mjs, built from
// numbers and checked colours only.
import { h } from './dom.mjs'
import { ago } from './format.mjs'
import { ICONS, setLightTheme } from './glyphs.mjs'
import { createIssueList } from './issue-list.mjs'
import { createIssuePage } from './issue-page.mjs'
import { connection, loadWorkspaces, teamOfKey } from './linear-data.mjs'
import { closeMenu, menuIsOpen } from './menu.mjs'
import { createSettings } from './settings.mjs'

const $ = (id) => document.getElementById(id)
const main = $('main')

const toList = () => go('list')
const parts = {
  list: createIssueList({ onOpen: openIssue, onSettings: () => go('settings'), onChange: drawFrame }),
  issue: createIssuePage({ onBack: toList }),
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

// ---------- header and footer ----------
function drawFrame() {
  $('refresh').classList.toggle('spin', list.status().refreshing)
  drawFooter()
}

function drawFooter() {
  const { loading, refreshing, at, partial, errors: listErrors } = list.status()
  const errors = [...connection().errors.map((e) => e.message), ...listErrors]
  const warn = errors.length > 0 || partial
  let text
  if (route === 'settings') text = 'Connection and API keys'
  else if (loading) text = 'Loading from Linear…'
  else if (at) text = `${refreshing ? 'Refreshing · ' : ''}Updated ${ago(new Date(at).toISOString())}`
  else text = refreshing ? 'Refreshing…' : ''
  if (warn) text += errors.length ? ` · ${errors[0]}` : ' · Some issues not shown'
  $('footer').replaceChildren(h('i', { class: `dot${warn ? ' warn' : ''}` }), h('span', { text, title: errors.join('\n') }), h('span', { class: 'keys', text: route === 'list' ? 'j/k ↵ / r' : 'esc' }))
}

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
setInterval(() => route === 'list' && drawFooter(), 30_000)

const applyTheme = () => setLightTheme(document.documentElement.classList.contains('light'))
orca.on?.('theme', () => {
  applyTheme()
  parts[route].draw()
})

async function start() {
  applyTheme()
  $('refresh').innerHTML = ICONS.refresh
  $('gear').innerHTML = ICONS.gear
  $('bar').prepend(list.controls.workspace)
  $('header').append(list.controls.tabs, list.controls.filters)
  main.before(list.controls.focus)
  main.replaceChildren(list.el)
  await list.restore()
  await loadWorkspaces()
  if (route === 'settings') settings.draw()
  // What a made-up panel starts on, for the pictures of the store page.
  const { dev } = connection()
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
