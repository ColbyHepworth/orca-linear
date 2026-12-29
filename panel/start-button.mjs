// The start button of an issue, or the way into the workspace the issue already has. It is drawn
// apart from the rest of the issue page, so that a comment being written stays.
import { glyph, h, toast } from './dom.mjs'
import { ICONS } from './glyphs.mjs'
import { openMenu } from './menu.mjs'
import { request } from './orca-bridge.mjs'

// Issues whose start has not come back yet.
const starting = new Set()

export function createStartButton() {
  const el = h('div')
  let issue = null
  let workspace = null
  let work = null
  // The labels that `work` was asked with. They can decide the project.
  let asked = null

  // The issue as the page now knows it, or null when none is open.
  function show(next, workspaceId) {
    issue = next ?? null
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
    } else if (work?.projects?.length) {
      const disabled = Boolean(work.picking)
      workRow = h(
        'div',
        { class: 'work split' },
        h('button', { class: 'btn', id: 'start', disabled, title: work.project ? `Make a workspace in ${work.project.name} and start a chat on ${issue.key}` : `Pick the project ${issue.key} belongs to`, onclick: (e) => (work.project ? startWork(startTarget(), work.project.id) : firstProjectMenu(e.currentTarget)) }, glyph(ICONS.branch), h('span', { class: 'clip', text: work.project ? `Start in ${work.project.name}` : 'Start in…' })),
        work.project ? h('button', { class: 'btn', id: 'p-project', disabled, title: 'Pick another project', 'aria-label': 'Pick another project', onclick: (e) => projectForIssueMenu(e.currentTarget) }, glyph(ICONS.chevronDown)) : null
      )
    } else if (work?.error) {
      workRow = h('div', { class: 'work' }, h('span', { class: 'hint', text: `Can't start work: ${work.error}` }))
    }
    el.replaceChildren(...(workRow ? [workRow] : []))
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

  async function startWork(target, projectId, { pickFor = null } = {}) {
    if (starting.has(target.key)) return
    starting.add(target.key)
    draw()
    try {
      if (pickFor) await request('work.pick', { ...target, projectId, scope: pickFor })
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

  const projectItems = () => work.projects.map((p) => ({ value: { projectId: p.id, scope: 'issue' }, label: p.name, icon: ICONS.project, selected: p.id === work.project?.id }))

  // No project is known yet. The worker says whether the pick is for the team from then on, or only for this issue.
  function firstProjectMenu(anchor) {
    const target = startTarget()
    const { pickFor } = work
    openMenu(anchor, [{ head: true, label: pickFor === 'team' ? `Where do ${target.team} issues start?` : `Where does ${target.key} start?` }, ...projectItems()], ({ projectId }) => startWork(target, projectId, { pickFor }))
  }

  function projectForIssueMenu(anchor) {
    const target = startTarget()
    const before = work
    const items = [{ head: true, label: `${target.key} and its sub-issues start in` }, ...projectItems()]
    // A label says where this one issue belongs, which is no reason to move the whole team.
    if (!work.byLabel && work.project.id !== work.teamProjectId) items.push({ head: true, label: `Every ${target.team} issue` }, { value: { projectId: work.project.id, scope: 'team' }, label: `Start them in ${work.project.name}`, icon: ICONS.project })
    openMenu(anchor, items, async (pick) => {
      // Until the new project shows, a press would still start in the old one.
      const picking = { ...before, picking: true }
      work = picking
      draw()
      try {
        await request('work.pick', { ...target, ...pick })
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
