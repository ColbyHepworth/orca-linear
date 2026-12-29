// The list of issues: its views, filters and search, and the row that is selected. It keeps its own
// data and draws in `el`, wherever a page puts that. `controls` are the pieces that go around it.
import { DONE_TYPES, dueState, groupIssues, isOpen, matchesText } from '../src/model.mjs'
import { glyph, h, toast } from './dom.mjs'
import { cycleLabel, dueLabel, hue } from './format.mjs'
import { ICONS, color, priorityGlyph, statusGlyph } from './glyphs.mjs'
import { allTeams, avatar, focus, focusKey, loadTeams, onLinearChange, statusProgress, teamById, teamMeta, teamOfKey, workspaceName, workspaces } from './linear-data.mjs'
import { openMenu } from './menu.mjs'
import { openExternal, request } from './orca-bridge.mjs'

const VIEWS = [
  { id: 'mine', label: 'My issues' },
  { id: 'cycle', label: 'Cycle' },
  { id: 'backlog', label: 'Backlog' },
  { id: 'created', label: 'Created' },
  { id: 'triage', label: 'Triage' }
]
const DEFAULT_UI = { workspace: 'all', view: 'mine', team: null, project: null, collapsed: {} }

const EMPTY_ART = `<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="7" y="9" width="30" height="26" rx="5"/><path d="M7 17 H37"/><circle cx="13" cy="25" r="2.5"/><path d="M19 25 H31"/><circle cx="13" cy="30.5" r="1" fill="currentColor"/></svg>`

// The cycle's number, dates and progress, as Linear shows it above a cycle.
function cycleCard(issues) {
  const cycles = new Map()
  for (const i of issues) if (i.cycle?.id) cycles.set(i.cycle.id, i.cycle)
  const cycle = cycles.size === 1 ? [...cycles.values()][0] : null
  const scope = issues.filter((i) => !['canceled', 'duplicate'].includes(i.state?.type))
  const total = scope.length
  const done = scope.filter((i) => i.state?.type === 'completed').length
  const started = scope.filter((i) => i.state?.type === 'started').length
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0)
  const day = (iso) => (iso ? dueLabel(iso.slice(0, 10)) : '')
  const left = cycle?.endsAt ? Math.ceil((Date.parse(cycle.endsAt) - Date.now()) / 86_400_000) : null
  return h(
    'div',
    { class: 'cycle-card' },
    h(
      'div',
      { class: 'top' },
      glyph(ICONS.cycle),
      h('b', { text: cycles.size > 1 ? `${cycles.size} active cycles` : cycleLabel(cycle) }),
      cycle?.startsAt ? h('span', { class: 'dates', text: `${day(cycle.startsAt)} → ${day(cycle.endsAt)}${left !== null && left >= 0 ? ` · ${left} day${left === 1 ? '' : 's'} left` : ''}` }) : null,
      h('span', { class: 'pct', text: `${pct(done)}% done` })
    ),
    h('div', { class: 'track', role: 'img', 'aria-label': `${pct(done)}% done, ${pct(started)}% started` }, h('i', { style: `width:${pct(done)}%;background:var(--accent)` }), h('i', { style: `width:${pct(started)}%;background:#f2c94c` })),
    h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--accent)' }), `${done} done`), h('span', {}, h('i', { style: 'background:#f2c94c' }), `${started} started`), h('span', {}, h('i', { style: 'background:var(--faint);outline:1px solid var(--line)' }), `${total - done - started} to do`))
  )
}

// `onOpen` gets the issue to show, `onSettings` is for a list that needs a connection first, and
// `onChange` says that `status()` may have changed.
export function createIssueList({ onOpen, onSettings, onChange = () => {} }) {
  const el = h('div')
  const search = h('input', { type: 'text', placeholder: 'Filter issues', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Filter issues' })
  const teamChip = h('button', { class: 'chip', 'aria-haspopup': 'menu', onclick: () => teamMenu(teamChip) })
  const projectChip = h('button', { class: 'chip', 'aria-haspopup': 'menu', onclick: () => projectMenu(projectChip) })
  const controls = {
    workspace: h('button', { class: 'ws', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Linear workspace', onclick: () => workspaceMenu(controls.workspace) }),
    tabs: h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Views' }),
    filters: h('div', { class: 'filters' }, h('label', { class: 'search' }, h('span', { svg: ICONS.search }), search, h('kbd', { text: '/' })), teamChip, projectChip),
    focus: h('button', { class: 'focus', hidden: true })
  }

  const state = {
    ui: { ...DEFAULT_UI },
    projects: [],
    list: null,
    listError: null,
    loading: true,
    refreshing: false,
    text: '',
    search: null,
    selected: -1
  }
  // Whether a team uses triage, and the order of its statuses, once its filter was used.
  const teamStates = new Map()

  let saveTimer = null
  function saveUi() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => orca.storage.set('ui', state.ui).catch(() => {}), 300)
  }

  const teamsHere = () => allTeams().filter((t) => state.ui.workspace === 'all' || t.workspaceId === state.ui.workspace)
  const triageShown = () => {
    if (state.ui.view === 'triage') return true
    if (allTeams().some((t) => t.triage)) return true
    return Boolean(teamStates.get(state.ui.team)?.triage)
  }
  const viewsShown = () => VIEWS.filter((v) => v.id !== 'triage' || triageShown())

  // ---------- loading ----------
  let listSeq = 0
  async function loadList({ quiet = false, force = false } = {}) {
    const seq = ++listSeq
    if (!quiet) {
      state.loading = !state.list
      state.listError = null
    }
    state.refreshing = true
    drawControls()
    if (!quiet && !state.list) drawRows()
    try {
      const result = await request('issues.list', { view: state.ui.view, workspace: state.ui.workspace, team: state.ui.team, project: state.ui.project, force })
      if (seq !== listSeq) return
      state.list = result
      state.listError = null
      state.refreshing = Boolean(result.stale)
    } catch (error) {
      if (seq !== listSeq) return
      state.listError = error
      state.list = null
      state.refreshing = false
    }
    state.loading = false
    drawControls()
    drawRows()
  }

  async function loadProjects() {
    try {
      state.projects = await request('projects.list', { workspace: state.ui.workspace })
    } catch {
      state.projects = []
    }
  }

  async function loadTeamMetaForFilter() {
    const team = teamById(state.ui.team)
    if (!team) return
    try {
      const meta = await teamMeta(team.workspaceId, team.key)
      teamStates.set(team.id, { triage: meta.states.some((s) => s.type === 'triage'), positions: Object.fromEntries(meta.states.map((s) => [s.name, s.position])) })
      drawControls()
      drawRows()
    } catch {
      // The list still works without positions.
    }
  }

  // ---------- controls ----------
  function drawControls() {
    const ws = state.ui.workspace
    const name = workspaceName(ws)
    controls.workspace.replaceChildren(
      h('span', { class: 'mark', style: `background:${ws === 'all' ? 'linear-gradient(135deg,#5e6ad2,#26b5ce)' : hue(name)}`, text: ws === 'all' ? '∗' : name[0]?.toUpperCase() ?? '?' }),
      h('span', { class: 'name', text: name }),
      glyph(ICONS.chevronDown)
    )

    controls.tabs.replaceChildren(
      ...viewsShown().map((v) =>
        h('button', { class: 'tab', role: 'tab', 'aria-selected': String(state.ui.view === v.id), text: v.label, onclick: () => setView(v.id) })
      )
    )

    const team = teamById(state.ui.team)
    teamChip.classList.toggle('on', Boolean(team))
    teamChip.replaceChildren(h('span', { text: team ? team.key : 'Team' }), glyph(ICONS.chevronDown))
    teamChip.title = team ? `Team: ${team.name}` : 'Filter by team'
    const project = state.projects.find((p) => p.id === state.ui.project)
    projectChip.classList.toggle('on', Boolean(project))
    projectChip.replaceChildren(h('span', { text: project ? project.name : 'Project' }), glyph(ICONS.chevronDown))
    projectChip.title = project ? `Project: ${project.name}` : 'Filter by project'

    drawFocus()
    onChange()
  }

  function focusIssue() {
    const key = focusKey(state.list?.issues)
    if (!key) return null
    return state.list?.issues?.find((i) => i.key === key) ?? null
  }

  function drawFocus() {
    const strip = controls.focus
    const key = focusKey(state.list?.issues)
    if (!key) return (strip.hidden = true)
    const issue = focusIssue()
    strip.hidden = false
    strip.replaceChildren(
      h(
        'span',
        { class: 'what' },
        h('span', { class: 'eyebrow' }, glyph(ICONS.branch), 'This workspace'),
        h(
          'span',
          { class: 'line' },
          issue ? glyph(statusGlyph(issue.state?.type, issue.state?.color, statusProgress(issue))) : null,
          h('b', { class: 'num', text: key }),
          h('span', { class: 'title', text: issue ? issue.title : focus().branch })
        )
      )
    )
    strip.onclick = () => {
      const team = teamOfKey(key)
      const workspace = issue?.workspace?.id ?? team?.workspaceId
      if (workspace) onOpen({ key, workspace: { id: workspace } })
      else toast(`No connected Linear workspace has the team ${key.split('-')[0]}.`, true)
    }
  }

  // ---------- rows ----------
  function visibleIssues() {
    if (state.search) return state.search.issues
    return (state.list?.issues ?? []).filter((i) => matchesText(i, state.text))
  }

  let rowIssues = []
  function drawRows() {
    rowIssues = []
    const nodes = []

    if (state.loading && !state.list) {
      for (let i = 0; i < 9; i++) nodes.push(h('div', { class: 'skel' }, h('i'), h('i'), h('i'), h('i', { style: `width:${55 + ((i * 37) % 40)}%` })))
      el.replaceChildren(...nodes)
      return
    }
    if (state.listError) {
      el.replaceChildren(errorState(state.listError))
      return
    }

    if (state.list?.partial) nodes.push(h('div', { class: 'notice', text: 'Linear sent part of this list. Narrow it with a team or project to see the rest.' }))

    const issues = visibleIssues()
    if (state.ui.view === 'cycle' && !state.search && state.list?.issues?.length) nodes.push(cycleCard(state.list.issues))
    if (state.search) {
      nodes.push(groupHead({ id: 'search', name: `Results for “${state.search.text}”`, type: 'unstarted', issues }, false, true))
      for (const issue of issues) nodes.push(issueRow(issue))
      if (!issues.length) nodes.push(h('div', { class: 'empty' }, h('p', { text: 'Nothing in Linear matches that.' })))
    } else if (!issues.length) {
      nodes.push(emptyState())
    } else {
      const groups = groupIssues(issues, { completedDays: 3650, positions: teamStates.get(state.ui.team)?.positions ?? {} })
      for (const group of groups) {
        const collapsed = state.ui.collapsed[group.id] ?? group.collapsed
        nodes.push(groupHead(group, collapsed))
        if (!collapsed) for (const issue of group.issues) nodes.push(issueRow(issue, group))
      }
      if (state.text.trim()) nodes.push(h('button', { class: 'more-row', onclick: runSearch }, glyph(ICONS.search), `Search all of Linear for “${state.text.trim()}”`, h('kbd', { class: 'num', text: '↵', style: 'margin-left:auto;color:var(--subtle)' })))
    }
    el.replaceChildren(...nodes)
    if (state.selected >= rowIssues.length) state.selected = rowIssues.length - 1
    markSelected(false)
  }

  function groupHead(group, collapsed, flat = false) {
    const progress = group.type === 'started' ? group.progress : group.type === 'completed' ? 1 : 0
    return h(
      'button',
      {
        class: 'group-head',
        'aria-expanded': String(!collapsed),
        onclick: flat
          ? () => clearSearch()
          : () => {
              state.ui.collapsed[group.id] = !collapsed
              saveUi()
              drawRows()
            }
      },
      flat ? glyph(ICONS.close) : glyph(ICONS.chevronDown, 'chev'),
      flat ? glyph(ICONS.search) : glyph(statusGlyph(group.type, group.color, progress)),
      h('span', { text: group.name }),
      h('span', { class: 'count num', text: String(group.issues.length) })
    )
  }

  function issueRow(issue, group) {
    const index = rowIssues.push(issue) - 1
    const due = issue.dueDate && isOpen(issue) ? dueState(issue.dueDate) : null
    const meta = [
      ...issue.labels.slice(0, 3).map((l) => h('span', { class: 'label' }, h('i', { style: `background:${color(l.color, '#8a8f98')}` }), h('span', { text: l.name }))),
      issue.labels.length > 3 ? h('span', { class: 'tag', text: `+${issue.labels.length - 3}` }) : null,
      issue.project ? h('span', { class: 'tag', title: `Project: ${issue.project.name}` }, glyph(ICONS.project), h('span', { text: issue.project.name })) : null,
      issue.cycle ? h('span', { class: 'tag', title: 'Cycle' }, glyph(ICONS.cycle), h('span', { text: cycleLabel(issue.cycle) })) : null,
      issue.estimate != null ? h('span', { class: 'tag num', title: `Estimate: ${issue.estimate}` }, glyph(ICONS.estimate), h('span', { text: String(issue.estimate) })) : null,
      issue.dueDate ? h('span', { class: `tag num${due ? ` ${due}` : ''}`, title: `Due ${issue.dueDate}` }, glyph(ICONS.calendar), h('span', { text: dueLabel(issue.dueDate) })) : null
    ].filter(Boolean)
    const here = focusKey(state.list?.issues) === issue.key
    const done = DONE_TYPES.includes(issue.state?.type)
    return h(
      'button',
      {
        class: `row${here ? ' here' : ''}${done ? ' done' : ''}`,
        'data-index': index,
        title: here ? `${issue.key} · the issue of this workspace` : issue.key,
        onclick: () => {
          state.selected = index
          onOpen(issue)
        }
      },
      glyph(priorityGlyph(issue.priority), 'prio'),
      h('span', { class: 'id', text: issue.key }),
      glyph(statusGlyph(issue.state?.type, issue.state?.color, statusProgress(issue) || group?.progress)),
      h('span', { class: 'title', text: issue.title }),
      here ? glyph(ICONS.branch, 'here-mark') : avatar(issue.assignee),
      meta.length ? h('span', { class: 'meta' }, meta) : null
    )
  }

  function markSelected(scroll = true) {
    for (const row of el.querySelectorAll('.row.sel')) row.classList.remove('sel')
    if (state.selected < 0) return
    const row = el.querySelector(`.row[data-index="${state.selected}"]`)
    if (!row) return
    row.classList.add('sel')
    if (scroll) row.scrollIntoView({ block: 'nearest' })
  }

  function emptyState() {
    if (state.text.trim()) return h('div', { class: 'empty' }, h('h3', { text: 'No issues match' }), h('p', { text: 'Press Enter to search all of Linear instead.' }))
    const words = {
      mine: ['Nothing assigned to you', 'Issues assigned to you in any connected workspace show up here.'],
      cycle: ['Nothing in the current cycle', 'The active cycle of the selected team has no issues.'],
      backlog: ['The backlog is empty', 'Issues in a Backlog state show up here.'],
      created: ['You have not created issues', 'Issues you open in Linear show up here.'],
      triage: ['Triage is clear', 'New issues that need a first look show up here.']
    }[state.ui.view]
    return h('div', { class: 'empty' }, h('span', { class: 'art', svg: EMPTY_ART }), h('h3', { text: words[0] }), h('p', { text: words[1] }))
  }

  function errorState(error) {
    if (error.kind === 'unsupported') {
      return h(
        'div',
        { class: 'empty' },
        h('span', { class: 'art', svg: EMPTY_ART }),
        h('h3', { text: 'The cycle needs a Linear API key' }),
        h('p', { text: 'Orca’s Linear connection doesn’t say which cycle is current. Add a personal API key for the workspace to see it here.' }),
        h('button', { class: 'btn primary', onclick: onSettings }, glyph(ICONS.key), 'Add an API key')
      )
    }
    return h(
      'div',
      { class: 'empty' },
      h('h3', { text: error.kind === 'no-cli' ? 'Orca’s command line tool was not found' : error.kind === 'not-connected' ? 'Linear is not connected' : 'Linear did not answer' }),
      h('p', { text: error.message }),
      h('div', { style: 'display:flex;gap:6px' }, h('button', { class: 'btn', onclick: () => loadList({ force: true }) }, 'Try again'), h('button', { class: 'btn', onclick: onSettings }, 'Connection'))
    )
  }

  // ---------- actions ----------
  // A different list starts at its top.
  function loadFromTop() {
    loadList()
    el.scrollIntoView({ block: 'start' })
  }

  function setView(view) {
    if (state.ui.view === view) return
    state.ui.view = view
    state.list = null
    state.search = null
    state.selected = -1
    saveUi()
    loadFromTop()
  }

  function setFilter(patch) {
    Object.assign(state.ui, patch)
    if ('team' in patch && patch.team) {
      const team = teamById(patch.team)
      if (team && state.ui.workspace !== 'all' && team.workspaceId !== state.ui.workspace) state.ui.workspace = team.workspaceId
    }
    if (state.ui.view === 'triage' && !triageShown()) state.ui.view = 'mine'
    state.list = null
    state.search = null
    state.selected = -1
    saveUi()
    drawControls()
    loadFromTop()
    if (patch.team) loadTeamMetaForFilter()
  }

  async function runSearch() {
    const text = state.text.trim()
    if (!text) return
    state.refreshing = true
    drawControls()
    try {
      const result = await request('issues.search', { workspace: state.ui.workspace, team: state.ui.team, text })
      state.search = { text, issues: result.issues }
      state.selected = result.issues.length ? 0 : -1
    } catch (error) {
      toast(error.message, true)
    }
    state.refreshing = false
    drawControls()
    drawRows()
  }

  function clearSearch() {
    state.search = null
    state.text = ''
    search.value = ''
    state.selected = -1
    drawRows()
  }

  // ---------- menus ----------
  function workspaceMenu(anchor) {
    const items = [{ value: 'all', label: 'All workspaces', selected: state.ui.workspace === 'all', icon: h('span', { class: 'avatar', style: 'background:linear-gradient(135deg,#5e6ad2,#26b5ce);border-radius:4px', text: '∗' }) }]
    for (const w of workspaces()) items.push({ value: w.id, label: w.name, hint: w.backend === 'api' ? 'API' : '', selected: state.ui.workspace === w.id, icon: h('span', { class: 'avatar', style: `background:${hue(w.name)};border-radius:4px`, text: w.name[0]?.toUpperCase() ?? '?' }) })
    openMenu(anchor, items, async (value) => {
      const team = teamById(state.ui.team)
      const patch = { workspace: value }
      if (team && value !== 'all' && team.workspaceId !== value) patch.team = null
      patch.project = null
      state.ui.workspace = value
      await loadProjects()
      setFilter(patch)
    })
  }

  function teamMenu(anchor) {
    const items = [{ value: null, label: 'All teams', selected: !state.ui.team, icon: ICONS.close }]
    const multi = workspaces().length > 1 && state.ui.workspace === 'all'
    for (const t of teamsHere()) items.push({ value: t.id, label: `${t.name}`, hint: multi ? `${t.key} · ${t.workspaceName ?? ''}` : t.key, selected: state.ui.team === t.id, icon: h('span', { class: 'avatar', style: `background:${color(t.color, hue(t.name))};border-radius:4px;width:14px;height:14px;font-size:8px`, text: t.key[0] }) })
    openMenu(anchor, items, (value) => setFilter({ team: value, project: null }))
  }

  function projectMenu(anchor) {
    const team = teamById(state.ui.team)
    const projects = state.projects.filter((p) => !team || !p.teamIds?.length || p.teamIds.includes(team.id))
    const items = [{ value: null, label: 'All projects', selected: !state.ui.project, icon: ICONS.close }]
    for (const p of projects) items.push({ value: p.id, label: p.name, selected: state.ui.project === p.id, icon: ICONS.project })
    openMenu(anchor, items, (value) => setFilter({ project: value }), { filter: true, placeholder: 'Find a project…' })
  }

  // ---------- keyboard ----------
  search.addEventListener('input', () => {
    state.text = search.value
    state.search = null
    state.selected = state.text ? 0 : -1
    drawRows()
  })
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      runSearch()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      search.blur()
      select(Math.max(0, state.selected))
    }
  })

  function select(index) {
    state.selected = index
    markSelected()
  }

  function key(e) {
    const issue = rowIssues[state.selected]
    if (e.key === 'j' || e.key === 'ArrowDown') state.selected = Math.min(rowIssues.length - 1, state.selected + 1)
    else if (e.key === 'k' || e.key === 'ArrowUp') state.selected = Math.max(0, state.selected - 1)
    else if (e.key === 'Enter' && issue) return onOpen(issue)
    else if (e.key === 'Escape' && (state.search || state.text)) return clearSearch()
    else if (e.key === 'o' && issue?.url) return openExternal(issue.url)
    else if (e.key === '/') return e.preventDefault(), search.focus()
    else if (e.key === 'r') return refresh()
    else if (/^[1-5]$/.test(e.key)) {
      const view = viewsShown()[Number(e.key) - 1]
      return view && setView(view.id)
    } else return
    e.preventDefault()
    markSelected()
  }

  // ---------- for the page ----------
  orca.plugin.on('issues.changed', ({ key } = {}) => {
    if (key === '*' || key === state.list?.key) loadList({ quiet: true })
  })
  orca.plugin.on('issues.failed', ({ key, message, kind } = {}) => {
    state.refreshing = false
    if (key !== state.list?.key) return drawControls()
    if (['unsupported', 'not-connected', 'unauthenticated', 'no-cli'].includes(kind)) {
      state.list = null
      state.listError = Object.assign(new Error(message), { kind })
    } else if (state.list) state.list.errors = [message]
    drawControls()
    drawRows()
  })
  onLinearChange(draw)

  function draw() {
    drawControls()
    drawRows()
  }

  const refresh = () => loadList({ quiet: true, force: true })

  const status = () => ({ loading: state.loading, refreshing: state.refreshing, at: state.list?.at, partial: state.list?.partial, errors: state.list?.errors ?? [] })

  // Shows the view and the filters of last time, before anything is loaded.
  async function restore() {
    const saved = await orca.storage.get('ui').catch(() => null)
    if (saved && typeof saved === 'object') state.ui = { ...DEFAULT_UI, ...saved, collapsed: { ...(saved.collapsed ?? {}) } }
    draw()
  }

  // Loads the list once the workspaces are known. `preset` picks what to show, for a made-up panel.
  async function start(preset) {
    const ids = new Set(workspaces().map((w) => w.id))
    if (state.ui.workspace !== 'all' && !ids.has(state.ui.workspace)) state.ui.workspace = 'all'
    if (preset?.view) state.ui.view = preset.view
    if (preset?.team !== undefined) state.ui.team = preset.team
    if (preset?.workspace) state.ui.workspace = preset.workspace
    const listing = loadList()
    await loadTeams()
    await loadProjects()
    drawControls()
    if (state.ui.team) loadTeamMetaForFilter()
    await listing
    if (preset?.text) {
      state.text = preset.text
      search.value = preset.text
      drawRows()
    }
  }

  return { el, controls, restore, start, draw, refresh, select, key, status }
}
