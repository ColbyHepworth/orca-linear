// The list of issues: its views, filters and search, and the row that is selected. It keeps its own
// data and draws in `el`, wherever a page puts that. `controls` are the pieces that go around it.
import { DONE_TYPES, dueState, groupIssues, isOpen, matchesText } from '../src/model.mjs'
import { partsLine, waitingLine } from '../src/waiting.mjs'
import { glyph, h, toast } from './dom.mjs'
import { cycleLabel, dueLabel, hue } from './format.mjs'
import { ICONS, color, priorityGlyph, statusGlyph } from './glyphs.mjs'
import { isHidden, loadHidden, setHidden } from './hidden-parts.mjs'
import { allTeams, avatar, focus, focusKey, learnStatuses, loadTeams, onLinearChange, recallStatuses, statusProgress, statusesOf, teamById, teamMeta, teamOfKey, workspaceName, workspaces } from './linear-data.mjs'
import { openMenu } from './menu.mjs'
import { openExternal, request } from './orca-bridge.mjs'

const VIEWS = [
  { id: 'mine', label: 'My issues' },
  { id: 'ready', label: 'Ready' },
  { id: 'cycle', label: 'Cycle' },
  { id: 'backlog', label: 'Backlog' },
  { id: 'created', label: 'Created' },
  { id: 'triage', label: 'Triage' }
]
// Hiding a status leaves these alone: Backlog and Triage show one status each, and Ready has everything that can start.
const SHOWS_ALL = ['ready', 'backlog', 'triage']
const DEFAULT_UI = { workspace: 'all', view: 'mine', team: null, project: null, collapsed: {} }

// Two workspaces can have the same key.
const idOf = (issue) => `${issue.workspace?.id}|${issue.key}`

const ALL_COLORS = 'linear-gradient(135deg,#5e6ad2,#26b5ce)'
const teamColor = (team) => color(team.color, hue(team.name))
const square = (background, text) => h('span', { class: 'avatar', style: `background:${background};border-radius:4px`, text })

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
// `storageKey` is where the view and the filters stay. `onChange` says that `status()` may have changed,
// `onScroll` that `cardsPlace()` has, and `onTop` that another list starts at its top.
export function createIssueList({ onOpen, onSettings, onChange = () => {}, onScroll = () => {}, onTop = () => {}, storageKey = 'ui' }) {
  const el = h('div')
  const search = h('input', { type: 'text', placeholder: 'Filter issues', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Filter issues' })
  const projectChip = h('button', { class: 'chip', 'aria-haspopup': 'menu', onclick: () => projectMenu(projectChip) })
  const tabRow = h('div', { class: 'tab-row', role: 'tablist', 'aria-label': 'Views' })
  const hideButton = h('button', { class: 'icon-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Choose tabs and statuses', 'aria-label': 'Choose tabs and statuses', svg: ICONS.sliders, onclick: () => hideMenu() })
  const controls = {
    team: h('button', { class: 'ws', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Change the team', onclick: () => teamMenu(controls.team) }),
    tabs: h('div', { class: 'tabs' }, tabRow, hideButton),
    filters: h('div', { class: 'filters' }, h('label', { class: 'search' }, h('span', { svg: ICONS.search }), search, h('kbd', { text: '/' })), projectChip),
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

  // Ready is kept apart from the view: an older version of the plugin doesn't know it.
  const uiToSave = () => (state.ui.view === 'ready' ? { ...state.ui, view: 'mine', ready: true } : state.ui)
  let saveTimer = null
  function saveUiNow() {
    clearTimeout(saveTimer)
    orca.storage.set(storageKey, uiToSave()).catch(() => {})
  }
  function saveUi() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveUiNow, 300)
  }

  const teamsHere = () => allTeams().filter((t) => state.ui.workspace === 'all' || t.workspaceId === state.ui.workspace)
  const triageShown = () => {
    if (state.ui.view === 'triage') return true
    if (allTeams().some((t) => t.triage)) return true
    return Boolean(statusesOf(state.ui.team)?.some((s) => s.type === 'triage'))
  }
  const viewsOffered = () => VIEWS.filter((v) => v.id !== 'triage' || triageShown())
  const viewsShown = () => {
    const views = viewsOffered().filter((v) => !isHidden('tabs', v.id))
    return views.length ? views : VIEWS.slice(0, 1)
  }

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
      if (!result.stale) for (const [id, move] of moved) if (move.done) moved.delete(id)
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
    learnStatuses(teamsInList())
  }

  async function loadProjects() {
    try {
      state.projects = await request('projects.list', { workspace: state.ui.workspace })
    } catch {
      state.projects = []
    }
  }

  // The teams whose statuses the list can have: the selected one, else those of its issues.
  function teamsInList() {
    if (state.ui.team) return [teamById(state.ui.team)].filter(Boolean)
    const found = new Map((state.list?.issues ?? []).filter((i) => i.team?.id && i.workspace?.id).map((i) => [i.team.id, { id: i.team.id, key: i.team.key, workspaceId: i.workspace.id }]))
    return found.size ? [...found.values()] : teamsHere().slice(0, 1)
  }

  // An empty status is in no issue, so it has to come from the teams.
  const knownStatuses = () => teamsInList().flatMap((t) => statusesOf(t.id) ?? [])
  // Where work starts and where it goes next: each team's first status of both kinds.
  const alwaysShown = () => teamsInList().flatMap((t) => ['started', 'unstarted'].map((type) => statusesOf(t.id)?.find((s) => s.type === type)).filter(Boolean))

  // ---------- controls ----------
  function drawControls() {
    const team = teamById(state.ui.team)
    const where = !state.ui.team && state.ui.workspace !== 'all' && workspaces().length > 1 ? workspaceName(state.ui.workspace) : null
    controls.team.replaceChildren(...[
      h('span', { class: 'mark', style: `background:${team ? teamColor(team) : ALL_COLORS}`, text: team ? team.key[0] : '∗' }),
      h('span', { class: 'name', text: team ? team.name : state.ui.team ? 'Team' : 'All teams' }),
      where ? h('span', { class: 'where', text: where }) : null,
      glyph(ICONS.chevronDown)
    ].filter(Boolean))

    tabRow.replaceChildren(
      ...viewsShown().map((v) =>
        h('button', { class: 'tab', role: 'tab', 'aria-selected': String(state.ui.view === v.id), text: v.label, onclick: () => setView(v.id) })
      )
    )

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
          h('span', { class: 'title', text: issue ? issue.title : (focus().branch ?? focus().name) })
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
    return (state.list?.issues ?? []).filter((i) => matchesText(i, state.text)).map((i) => (moved.has(idOf(i)) ? { ...i, state: moved.get(idOf(i)).state } : i))
  }

  let rowIssues = []
  // As cards, each status is a column. `columns` has the indexes of the issues in each open one, and
  // `cardsAt` how far the board and its columns are scrolled, which a new drawing would lose.
  let cards = false
  let columns = []
  let cardsAt = { left: 0, tops: {} }

  function setCards(on) {
    if (cards === on) return
    cards = on
    drawRows()
  }

  // A card that is dragged to another column gets that column's status. It moves at once, and `moved`
  // keeps it there until a list that was read after the change arrives.
  const moved = new Map()
  let dragged = null
  let drawWaits = false

  function endDrag() {
    dragged = null
    if (drawWaits) drawRows()
  }

  async function moveTo(group, issue) {
    const move = { state: { name: group.name, type: group.type, color: group.color }, done: false }
    const show = () => {
      drawRows()
      select(rowIssues.findIndex((i) => idOf(i) === idOf(issue)))
    }
    moved.set(idOf(issue), move)
    show()
    try {
      const team = issue.team?.key
      const { states } = await teamMeta(issue.workspace.id, team)
      const status = states.find((s) => s.name.toLowerCase() === group.name.toLowerCase())
      if (!status) throw new Error(`${issue.team?.name ?? team} has no status called ${group.name}.`)
      await request('issue.update', { workspace: issue.workspace.id, key: issue.key, team, change: { state: status.name } })
      toast(`${issue.key}: Status set to ${status.name}`)
    } catch (error) {
      if (moved.get(idOf(issue)) === move) {
        moved.delete(idOf(issue))
        show()
      }
      toast(`${issue.key} was not moved. ${error.message}`, true)
    }
    move.done = true
  }

  // What makes a column take a card from another one.
  function dropZone(group) {
    const takes = () => dragged && dragged.group !== group.id
    return {
      ondragover: (e) => {
        if (!takes()) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        e.currentTarget.classList.add('over')
      },
      ondragleave: (e) => e.currentTarget.contains(e.relatedTarget) || e.currentTarget.classList.remove('over'),
      ondrop: (e) => {
        if (!takes()) return
        e.preventDefault()
        e.currentTarget.classList.remove('over')
        const { issue } = dragged
        endDrag()
        moveTo(group, issue)
      }
    }
  }

  function card(issue, group) {
    const el = issueRow(issue, group)
    el.draggable = true
    el.addEventListener('dragstart', (e) => {
      dragged = { issue, group: group.id }
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', issue.key)
      el.classList.add('dragged')
    })
    el.addEventListener('dragend', () => {
      el.classList.remove('dragged')
      endDrag()
    })
    return el
  }

  function column(group, collapsed) {
    const from = rowIssues.length
    const stack = collapsed ? null : h('div', { class: 'stack', 'data-group': group.id }, group.issues.map((issue) => card(issue, group)))
    if (group.issues.length && stack) columns.push(group.issues.map((_, i) => from + i))
    return h('section', { class: `column${collapsed ? ' shut' : ''}`, 'aria-label': group.name, ...dropZone(group) }, groupHead(group, collapsed), stack)
  }

  // Puts the cards back where they were, or at `place`.
  function scrollCards(place) {
    if (place) cardsAt = place
    const board = el.querySelector('.board')
    if (!board) return
    board.scrollLeft = cardsAt.left
    for (const stack of board.querySelectorAll('.stack')) stack.scrollTop = cardsAt.tops[stack.dataset.group] ?? 0
  }
  el.addEventListener(
    'scroll',
    ({ target }) => {
      if (!target.isConnected || !target.offsetParent) return
      if (target.matches('.board')) cardsAt.left = target.scrollLeft
      else if (target.matches('.stack')) cardsAt.tops[target.dataset.group] = target.scrollTop
      onScroll()
    },
    true
  )

  function drawRows() {
    // A drag ends when its card is replaced.
    drawWaits = Boolean(dragged)
    if (drawWaits) return
    rowIssues = []
    columns = []
    el.classList.remove('cards')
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
    if (state.ui.view === 'ready' && !state.search) nodes.push(...readyNotices())
    if (state.ui.view === 'cycle' && !state.search && state.list?.issues?.length) nodes.push(cycleCard(state.list.issues))
    if (state.search) {
      nodes.push(groupHead({ id: 'search', name: `Results for “${state.search.text}”`, type: 'unstarted', issues }, false, true))
      for (const issue of issues) nodes.push(issueRow(issue))
      if (!issues.length) nodes.push(h('div', { class: 'empty' }, h('p', { text: 'Nothing in Linear matches that.' })))
    } else {
      const groups = groupByStatus(issues, state.ui.view === 'mine' && !state.text.trim() ? alwaysShown() : [])
      const hides = (group) => !SHOWS_ALL.includes(state.ui.view) && isHidden('statuses', group.id)
      const shown = groups.filter((g) => !hides(g))
      const shut = (group) => state.ui.collapsed[group.id] ?? group.collapsed
      if (cards && shown.length) {
        el.classList.add('cards')
        nodes.push(h('div', { class: 'board' }, shown.map((group) => column(group, group.issues.length > 0 && shut(group)))))
      } else for (const group of shown) {
        const collapsed = shut(group)
        nodes.push(groupHead(group, collapsed))
        if (!collapsed) for (const issue of group.issues) nodes.push(issueRow(issue, group))
      }
      if (!issues.length) nodes.push(emptyState())
      nodes.push(hiddenLine(groups.filter((g) => hides(g) && g.issues.length)))
      if (issues.length && state.text.trim()) nodes.push(h('button', { class: 'more-row', onclick: runSearch }, glyph(ICONS.search), `Search all of Linear for “${state.text.trim()}”`, h('kbd', { class: 'num', text: '↵', style: 'margin-left:auto;color:var(--subtle)' })))
    }
    el.replaceChildren(...nodes.filter(Boolean))
    scrollCards()
    if (state.selected >= rowIssues.length) state.selected = rowIssues.length - 1
    markSelected(false)
  }

  const groupByStatus = (issues, always) => groupIssues(issues, { completedDays: 3650, positions: Object.fromEntries((statusesOf(state.ui.team) ?? []).map((s) => [s.name, s.position])), always })

  function hiddenLine(groups) {
    const count = groups.reduce((n, g) => n + g.issues.length, 0)
    if (!count) return null
    return h('button', { class: 'more-row', title: 'Choose tabs and statuses', onclick: () => hideMenu() }, glyph(ICONS.hidden), `${count} ${count === 1 ? 'issue' : 'issues'} hidden in ${groups.map((g) => g.name).join(', ')}`)
  }

  function groupHead(group, collapsed, flat = false) {
    const progress = group.type === 'started' ? group.progress : group.type === 'completed' ? 1 : 0
    if (!group.issues.length && !flat) return h('div', { class: 'group-head zero' }, glyph(ICONS.chevronDown, 'chev'), glyph(statusGlyph(group.type, group.color, progress)), h('span', { text: group.name }), h('span', { class: 'count num', text: '0' }))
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

  const issuesOf = (n) => (n === 1 ? '1 issue' : `${n} issues`)
  function readyNotices() {
    const { checking, unknown } = state.list ?? {}
    return [
      checking ? h('div', { class: 'notice quiet', text: `Still checking what blocks ${issuesOf(checking)}. Any that can start will show up here.` }) : null,
      unknown ? h('div', { class: 'notice' }, h('span', { text: `Couldn’t check what blocks ${issuesOf(unknown)}, so ${unknown === 1 ? 'it isn’t' : 'they aren’t'} listed here. ` }), h('button', { class: 'linkish', onclick: () => refresh() }, 'Try again')) : null
    ].filter(Boolean)
  }

  function partOfRow({ parent }) {
    if (!parent) return null
    return h('span', { class: 'part-of', title: `Part of ${parent.key} ${parent.title}` }, glyph(ICONS.partOf), h('span', { text: 'Part of' }), h('span', { class: 'num', text: parent.key }), h('span', { class: 'what', text: parent.title }))
  }

  // A line about other issues. Pointing at it names all of them.
  function aboutOthers(line, icon, others, before = '') {
    return h(
      'span',
      { class: `waits ${line.kind}`, title: before + others.map((o) => `${o.key} ${o.title}`).join('\n') },
      glyph(icon),
      h('span', { text: line.lead }),
      line.first ? [h('span', { class: 'num', text: line.first.key }), h('span', { class: 'what', text: line.first.title })] : null,
      line.end ? h('span', { class: 'end', text: line.end }) : null
    )
  }

  function waitsRow({ waiting }) {
    const line = waitingLine(waiting)
    return line && aboutOthers(line, ICONS.blocked, waiting.by, waiting.parent ? `Its parent, ${waiting.parent.key} ${waiting.parent.title}, waits for:\n` : '')
  }

  function partsRow({ parts }) {
    const line = partsLine(parts)
    return line && aboutOthers(line, ICONS.parts, parts)
  }

  // The issue that is open beside the list.
  let openId = null
  function showOpen(place) {
    openId = place && `${place.workspace}|${place.key}`
    for (const row of el.querySelectorAll('.row')) row.classList.toggle('open', idOf(rowIssues[row.dataset.index]) === openId)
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
        class: `row${here ? ' here' : ''}${done ? ' done' : ''}${idOf(issue) === openId ? ' open' : ''}`,
        'data-index': index,
        title: here ? `${issue.key} · the issue of this workspace` : issue.key,
        onclick: () => {
          select(index)
          onOpen(issue)
        }
      },
      glyph(priorityGlyph(issue.priority), 'prio'),
      h('span', { class: 'id', text: issue.key }),
      glyph(statusGlyph(issue.state?.type, issue.state?.color, statusProgress(issue) || group?.progress), 'state'),
      h('span', { class: 'title', text: issue.title }),
      here ? glyph(ICONS.branch, 'here-mark') : avatar(issue.assignee),
      partOfRow(issue),
      waitsRow(issue),
      partsRow(issue),
      meta.length ? h('span', { class: 'meta' }, meta) : null
    )
  }

  function markSelected(scroll = true) {
    for (const row of el.querySelectorAll('.row.sel')) row.classList.remove('sel')
    if (state.selected < 0) return
    const row = el.querySelector(`.row[data-index="${state.selected}"]`)
    if (!row) return
    row.classList.add('sel')
    if (scroll) row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function emptyState() {
    if (state.text.trim()) return h('div', { class: 'empty' }, h('h3', { text: 'No issues match' }), h('p', { text: 'Press Enter to search all of Linear instead.' }))
    if (state.ui.view === 'ready' && (state.list?.checking || state.list?.unknown)) return h('div', { class: 'empty' }, h('h3', { text: 'Nothing is known to be ready yet' }))
    const words = {
      ready: ['Nothing is ready to start', 'Your issues in Todo and Backlog all wait for something. My issues shows what for.'],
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
  // A different list starts at its top. Before `start`, which loads the list itself, only the choice changes.
  let started = false
  function loadFromTop() {
    onTop()
    cardsAt = { left: 0, tops: {} }
    if (!started) return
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
  }

  // Starts over on My issues without a search or a project, for another Orca workspace. `team` is
  // { id, workspaceId }. Without one, the team stays.
  function startOver(team) {
    const patch = { view: viewsShown()[0].id, project: null }
    if (team) {
      patch.team = team.id
      if (state.ui.workspace !== 'all') patch.workspace = team.workspaceId
    }
    if (!state.text && Object.entries(patch).every(([name, value]) => state.ui[name] === value)) return
    const elsewhere = (patch.workspace ?? state.ui.workspace) !== state.ui.workspace
    state.text = ''
    search.value = ''
    setFilter(patch)
    // Orca can unload the page right after a switch.
    saveUiNow()
    if (elsewhere && started) loadProjects().then(drawControls)
  }

  async function runSearch() {
    const text = state.text.trim()
    if (!text) return
    state.refreshing = true
    drawControls()
    try {
      const result = await request('issues.search', { workspace: state.ui.workspace, team: state.ui.team, text })
      // The search may have been cleared or changed meanwhile.
      if (state.text.trim() === text) {
        state.search = { text, issues: result.issues }
        state.selected = result.issues.length ? 0 : -1
      }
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
  function teamMenu(anchor) {
    const several = workspaces().length > 1
    const items = [{ value: { team: null }, label: 'All teams', selected: !state.ui.team, icon: square(ALL_COLORS, '∗') }]
    for (const t of teamsHere()) items.push({ value: { team: t.id }, label: t.name, hint: several && state.ui.workspace === 'all' ? `${t.key} · ${t.workspaceName ?? ''}` : t.key, selected: state.ui.team === t.id, icon: square(teamColor(t), t.key[0]) })
    if (several) {
      items.unshift({ head: true, label: 'Team' })
      items.push({ head: true, label: 'Workspace' }, { value: { workspace: 'all' }, label: 'All workspaces', selected: state.ui.workspace === 'all', icon: square(ALL_COLORS, '∗') })
      for (const w of workspaces()) items.push({ value: { workspace: w.id }, label: w.name, hint: w.backend === 'api' ? 'API' : '', selected: state.ui.workspace === w.id, icon: square(hue(w.name), w.name[0]?.toUpperCase() ?? '?') })
    }
    openMenu(anchor, items, ({ team, workspace }) => (workspace ? setWorkspace(workspace) : setFilter({ team, project: null })), { filter: teamsHere().length > 7, placeholder: 'Find a team…' })
  }

  async function setWorkspace(workspace) {
    const team = teamById(state.ui.team)
    const patch = { workspace, project: null }
    if (team && workspace !== 'all' && team.workspaceId !== workspace) patch.team = null
    state.ui.workspace = workspace
    await loadProjects()
    setFilter(patch)
  }

  function hideMenu() {
    const items = () => {
      const shown = viewsShown()
      return [
        { head: true, label: 'Tabs' },
        ...viewsOffered().map((v) => ({ value: ['tabs', v.id], label: v.label, checked: shown.includes(v), locked: shown.length === 1 && shown[0] === v ? 'One tab always stays' : null })),
        { head: true, label: 'Statuses' },
        ...groupByStatus(state.list?.issues ?? [], knownStatuses()).map((g) => ({ value: ['statuses', g.id], label: g.name, icon: statusGlyph(g.type, g.color, g.progress), checked: !isHidden('statuses', g.id) }))
      ]
    }
    openMenu(hideButton, items, ([kind, id], show) => {
      setHidden(kind, id, !show)
      const views = viewsShown()
      if (!views.some((v) => v.id === state.ui.view)) return setView(views[0].id)
      drawControls()
      drawRows()
    }, { filter: false })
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

  // Among cards, up and down stay in the column, and left and right go to the one beside it.
  function cardKey(e) {
    const [across, down] = { ArrowLeft: [-1, 0], h: [-1, 0], ArrowRight: [1, 0], l: [1, 0], ArrowUp: [0, -1], k: [0, -1], ArrowDown: [0, 1], j: [0, 1] }[e.key] ?? []
    if (across === undefined || !columns.length) return false
    e.preventDefault()
    const at = columns.findIndex((c) => c.includes(state.selected))
    if (at < 0) return select(columns[0][0]), true
    const next = columns[at + across] ?? columns[at]
    const place = columns[at].indexOf(state.selected) + down
    select(next[Math.max(0, Math.min(next.length - 1, place))])
    return true
  }

  function key(e) {
    const issue = rowIssues[state.selected]
    if (cardKey(e)) return
    if (e.key === 'j' || e.key === 'ArrowDown') state.selected = Math.min(rowIssues.length - 1, state.selected + 1)
    else if (e.key === 'k' || e.key === 'ArrowUp') state.selected = Math.max(0, state.selected - 1)
    else if (e.key === 'Enter' && issue) return onOpen(issue)
    else if (e.key === 'Escape' && (state.search || state.text)) return clearSearch()
    else if (e.key === 'o' && issue?.url) return openExternal(issue.url)
    else if (e.key === '/') return e.preventDefault(), search.focus()
    else if (e.key === 'r') return refresh()
    else if (/^[1-6]$/.test(e.key)) {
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

  const status = () => ({ loading: state.loading, refreshing: state.refreshing, at: state.list?.at, partial: state.list?.partial, errors: state.list?.errors ?? [], checking: Boolean(state.list?.checking || state.list?.issues.some((i) => i.waiting?.state === 'checking')), text: state.text })

  // Shows the view and the filters of last time, before anything is loaded.
  async function restore() {
    const saved = await orca.storage.get(storageKey).catch(() => null)
    if (saved && typeof saved === 'object') {
      const { ready, ...ui } = saved
      state.ui = { ...DEFAULT_UI, ...ui, collapsed: { ...(ui.collapsed ?? {}) } }
      if (ready) state.ui.view = 'ready'
    }
    await Promise.all([loadHidden(), recallStatuses()])
    if (!viewsShown().some((v) => v.id === state.ui.view)) state.ui.view = viewsShown()[0].id
    draw()
  }

  // Loads the list once the workspaces are known. `preset` picks what to show, for a made-up panel.
  async function start(preset) {
    const ids = new Set(workspaces().map((w) => w.id))
    if (state.ui.workspace !== 'all' && !ids.has(state.ui.workspace)) state.ui.workspace = 'all'
    if (preset?.view) state.ui.view = preset.view
    if (preset?.team !== undefined) state.ui.team = preset.team
    if (preset?.workspace) state.ui.workspace = preset.workspace
    started = true
    const listing = loadList()
    await loadTeams()
    await loadProjects()
    drawControls()
    await listing
    // A team that is gone would leave the list empty, under a title that can't name it.
    if (state.ui.team && allTeams().length && !teamById(state.ui.team)) setFilter({ team: null, project: null })
    learnStatuses(teamsInList())
    if (preset?.text) {
      state.text = preset.text
      search.value = preset.text
      drawRows()
    }
  }

  return { el, controls, restore, start, startOver, draw, refresh, select, showOpen, setCards, scrollCards, cardsPlace: () => cardsAt, key, status }
}
