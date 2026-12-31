// The start button of an issue, or the way into the workspace the issue already has. An issue with open
// parts is worked on in those, so it has the way to them instead. It is drawn apart from the rest of the
// issue page, so that a comment being written stays.
import { glyph, h, toast } from './dom.mjs'
import { ICONS, statusGlyph } from './glyphs.mjs'
import { statusProgress } from './linear-data.mjs'
import { openMenu } from './menu.mjs'
import { request } from './orca-bridge.mjs'

// Issues whose start has not come back yet.
const starting = new Set()

// `onOpen` gets the part to show.
export function createStartButton({ onOpen }) {
  const el = h('div')
  let issue = null
  // The open parts of the issue, or null while they aren't known.
  let parts = null
  let workspace = null
  let work = null
  // The labels that `work` was asked with. They can decide the project.
  let asked = null

  // The issue as the page now knows it, or null when none is open.
  function show(next, workspaceId, openParts = null) {
    issue = next ?? null
    parts = openParts
    workspace = workspaceId
    if (issue && asked !== null && asked !== labelsOf(issue)) {
      work = null
      void find()
    }
    draw()
  }

  function reset() {
    work = null
    asked = null
    el.replaceChildren()
  }

  const labelsOf = ({ labels }) => labels.map((l) => l.name).join('\n')
  const workInput = () => ({ workspace, key: issue.key, title: issue.title, url: issue.url, branchName: issue.branchName ?? null, labels: issue.labels.map((l) => l.name) })

  // Asks where the issue is worked on, or could be.
  async function find() {
    if (!issue) return
    const { key } = issue
    const labels = (asked = labelsOf(issue))
    const outdated = () => issue?.key !== key || asked !== labels
    try {
      const found = await request('work.find', workInput())
      if (outdated()) return
      work = found
    } catch (error) {
      if (outdated()) return
      work = { error: error.message }
    }
    draw()
  }

  function draw() {
    if (!issue) return
    let workRow = null
    const busy = starting.has(issue.key)
    if (busy) {
      workRow = h('div', { class: 'work' }, h('button', { class: 'btn', disabled: true }, glyph(ICONS.branch), 'Starting…'))
    } else if (work?.workspaces?.length) {
      const open = work.workspaces.slice(0, 3)
      workRow = h('div', { class: 'work' }, open.map((w) => h('button', { class: 'btn', title: `${w.name} (${w.branch})`, onclick: () => openWork(w.id) }, glyph(ICONS.branch), h('span', { class: 'clip', text: open.length > 1 ? `Open ${w.name}` : 'Open workspace' }))))
    } else if (!parts || parts.length) {
      // Nothing to start here, or not known yet.
    } else if (work?.projects?.length) {
      const disabled = Boolean(work.picking)
      const { project, byLabel } = work
      const { team } = startTarget()
      const about = project
        ? `Make a workspace in ${project.name} and start a chat on ${issue.key}${byLabel ? '. Its label decides the project.' : ''}`
        : byLabel
          ? `The labels of ${issue.key} fit more than one project. Pick where it starts.`
          : `Pick the project that ${team} issues start in`
      const another = `Pick another project for every ${team} issue`
      workRow = h(
        'div',
        { class: 'work split' },
        h('button', { class: 'btn', id: 'start', disabled, title: about, onclick: (e) => (project ? startWork(startTarget(), project.id) : firstProjectMenu(e.currentTarget)) }, glyph(ICONS.branch), h('span', { class: 'clip', text: project ? `Start in ${project.name}` : 'Start in…' })),
        project && !byLabel ? h('button', { class: 'btn', id: 'p-project', disabled, title: another, 'aria-label': another, onclick: (e) => teamProjectMenu(e.currentTarget) }, glyph(ICONS.chevronDown)) : null
      )
    } else if (work?.error) {
      workRow = h('div', { class: 'work' }, h('span', { class: 'hint', text: `Can't start work: ${work.error}` }))
    }
    el.replaceChildren(...[partsRow(), workRow].filter(Boolean))
  }

  function partsRow() {
    if (!parts?.length) return null
    return h(
      'div',
      { class: 'work parts' },
      h('span', { class: 'hint', text: 'Work is in its parts. Start or continue it there:' }),
      parts.map((part) =>
        h(
          'button',
          { class: 'btn', title: `Open ${part.key} ${part.title}`, onclick: () => onOpen(part) },
          glyph(part.state ? statusGlyph(part.state.type, part.state.color, statusProgress(part)) : ICONS.parts),
          h('span', { class: 'num', text: part.key }),
          h('span', { class: 'clip', text: part.title })
        )
      )
    )
  }

  async function openWork(workspaceId) {
    try {
      await request('work.open', { workspaceId })
    } catch (error) {
      toast(error.message, true)
    }
  }

  // `target` is the issue as it was when its button was pressed: another one may be open by now.
  const startTarget = () => ({ ...workInput(), team: issue.team?.key ?? issue.key.split('-')[0] })

  async function startWork(target, projectId, { remember = false } = {}) {
    if (starting.has(target.key)) return
    starting.add(target.key)
    draw()
    try {
      if (remember) await request('work.pick', { ...target, projectId })
      const result = await request('work.start', { ...target, projectId })
      if (!result.created) toast('Opened the workspace that is already on it')
      else if (!result.started) toast(`Made the workspace in ${result.project}, but its chat did not start. Start one there.`, true)
      else toast(`Started ${target.key} in ${result.project}${result.named ? '' : ', but could not name it after the issue'}`, !result.named)
    } catch (error) {
      toast(error.code === 'timeout' ? `Orca is still starting ${target.key}. Its workspace will appear when it is ready.` : error.message, error.code !== 'timeout')
    } finally {
      starting.delete(target.key)
      if (issue) await find()
    }
  }

  const projectItems = () => work.projects.map((p) => ({ value: p.id, label: p.name, icon: ICONS.project, selected: p.id === work.project?.id }))

  // No project is known yet. The answer is the team's from then on, unless the issue's labels are what left it open.
  function firstProjectMenu(anchor) {
    const target = startTarget()
    const { byLabel } = work
    openMenu(anchor, [{ head: true, label: byLabel ? `Where does ${target.key} start?` : `Where do ${target.team} issues start?` }, ...projectItems()], (projectId) => startWork(target, projectId, { remember: !byLabel }))
  }

  function teamProjectMenu(anchor) {
    const target = startTarget()
    openMenu(anchor, [{ head: true, label: `Every ${target.team} issue starts in` }, ...projectItems()], async (projectId) => {
      // Until the new project shows, a press would still start in the old one.
      const before = work
      const picking = { ...before, picking: true }
      work = picking
      draw()
      try {
        const { project } = await request('work.pick', { ...target, projectId })
        toast(`${target.team} issues now start in ${project.name}`)
        if (issue) await find()
      } catch (error) {
        toast(error.message, true)
      }
      if (work !== picking) return
      work = before
      draw()
    })
  }

  return { el, show, reset, find }
}
