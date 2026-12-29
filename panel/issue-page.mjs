// The page of one issue: its text, its properties, its comments and everything that changes it. It
// keeps its own data and draws in `el`, wherever a page puts that.
import { PRIORITIES, dueState, isOpen, stateProgress } from '../src/model.mjs'
import { glyph, h, toast } from './dom.mjs'
import { ago, cycleLabel, dueLabel } from './format.mjs'
import { ICONS, color, priorityGlyph, statusGlyph } from './glyphs.mjs'
import { avatar, statusProgress, teamMeta, workspaceName } from './linear-data.mjs'
import { parseMarkdown } from './markdown.mjs'
import { openMenu } from './menu.mjs'
import { openExternal, request } from './orca-bridge.mjs'
import { createStartButton } from './start-button.mjs'

const RELATION_NAMES = { blocks: 'Blocks', blockedBy: 'Blocked by', relatedTo: 'Related', duplicateOf: 'Duplicate of', duplicatedBy: 'Duplicated by', similarTo: 'Similar' }

const hostOf = (url) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

function renderInline(nodes) {
  return nodes.map((n) => {
    if (n.t === 'text') return n.text
    if (n.t === 'code') return h('code', { text: n.text })
    if (n.t === 'link') return h('a', { href: '#', title: n.href, onclick: (e) => (e.preventDefault(), openExternal(n.href)) }, n.text)
    return h({ b: 'strong', i: 'em', s: 's' }[n.t] ?? 'span', {}, renderInline(n.children ?? []))
  })
}

function renderMarkdown(text) {
  return parseMarkdown(text).map((b) => {
    switch (b.type) {
      case 'h':
        return h(`h${Math.min(6, b.level)}`, {}, renderInline(b.inline))
      case 'ul':
      case 'ol':
        return h(b.type, {}, b.items.map((it) => h('li', { class: it.checked === null ? null : 'task', style: it.depth ? `margin-left:${it.depth * 14}px` : null }, it.checked === null ? null : h('span', { text: it.checked ? '☑' : '☐' }), h('span', {}, renderInline(it.inline)))))
      case 'quote':
        return h('blockquote', {}, renderInline(b.inline))
      case 'code':
        return h('pre', {}, h('code', { text: b.text, style: 'background:none;border:0;padding:0' }))
      case 'hr':
        return h('hr')
      default:
        return h('p', {}, renderInline(b.inline))
    }
  })
}

// `onBack` leaves the page. Without it there is no way back, for a page beside the list.
export function createIssuePage({ onBack = null } = {}) {
  const el = h('div')
  const startButton = createStartButton()
  let current = null
  let detail = null
  let failure = null

  async function open(issue) {
    const ws = issue.workspace?.id
    if (!ws) return
    current = { workspace: ws, key: issue.key }
    // A related issue comes with little more than its title. Its page waits for the rest.
    detail = issue.labels ? { issue, comments: null, children: [], relations: [], attachments: [] } : null
    failure = null
    startButton.reset()
    draw()
    el.scrollIntoView({ block: 'start' })
    try {
      const cached = await request('issue.get', { workspace: ws, key: issue.key, cached: true })
      if (current?.key !== issue.key) return
      detail = cached
      draw()
      if (cached.cached) {
        const fresh = await request('issue.get', { workspace: ws, key: issue.key })
        if (current?.key !== issue.key) return
        detail = fresh
        draw()
      }
    } catch (error) {
      if (current?.key !== issue.key) return
      failure = error
      draw()
    }
    const teamKey = detail?.issue?.team?.key
    if (teamKey) teamMeta(ws, teamKey).catch(() => {})
    await startButton.find()
  }

  // Reads the open issue again.
  const refresh = () => open({ ...detail?.issue, key: current.key, workspace: { id: current.workspace } })

  // Answers that are still on their way are dropped.
  function close() {
    current = null
    startButton.show(null)
  }

  // Another issue may have been opened before the answer to a change came. It stays.
  function showIfOpen(answer, { workspace, key }) {
    if (current?.workspace !== workspace || current.key !== key) return false
    detail = answer
    draw()
    return true
  }

  async function change(kind, value) {
    const issue = detail?.issue
    if (!current || !issue) return
    const { workspace, key } = current
    try {
      const changed = await request('issue.update', { workspace, key, team: issue.team?.key, change: { [kind]: value } })
      showIfOpen(changed, { workspace, key })
      const what = kind === 'state' ? `Status set to ${changed.issue.state?.name}` : kind === 'priority' ? `Priority set to ${PRIORITIES[value].name}` : value ? `Assigned to ${changed.issue.assignee?.name ?? 'you'}` : 'Unassigned'
      toast(`${key}: ${what}`)
    } catch (error) {
      toast(error.message, true)
    }
  }

  // ---------- drawing ----------
  function draw() {
    if (!current) return
    const { workspace, key } = current
    const d = detail
    const issue = d?.issue
    startButton.show(issue, workspace)
    const crumbs = h(
      'div',
      { class: 'crumbs' },
      onBack ? h('button', { class: 'icon-btn', title: 'Back (Esc)', 'aria-label': 'Back', svg: ICONS.back, onclick: onBack }) : null,
      h('span', { class: 'path' }, h('span', { text: workspaceName(workspace) }), h('span', { text: '›' }), h('b', { text: key })),
      h('span', { class: 'spacer' }),
      issue?.url ? h('button', { class: 'btn', title: 'Open in Linear (O)', onclick: () => openExternal(issue.url) }, glyph(ICONS.external), 'Open in Linear') : null
    )
    if (failure) {
      el.replaceChildren(crumbs, h('div', { class: 'empty' }, h('h3', { text: 'Could not open the issue' }), h('p', { text: failure.message })))
      return
    }
    if (!issue) {
      el.replaceChildren(crumbs, ...Array.from({ length: 6 }, (_, i) => h('div', { class: 'skel' }, h('i'), h('i'), h('i'), h('i', { style: `width:${50 + i * 7}%` }))))
      return
    }
    const progress = statusProgress(issue)
    const due = issue.dueDate && isOpen(issue) ? dueState(issue.dueDate) : null
    const props = h(
      'dl',
      { class: 'props' },
      h('dt', { text: 'Status' }),
      h('dd', {}, h('button', { class: 'prop', id: 'p-status', title: 'Change status (S)', onclick: (e) => statusMenu(e.currentTarget) }, glyph(statusGlyph(issue.state?.type, issue.state?.color, progress)), h('span', { text: issue.state?.name ?? '—' }))),
      h('dt', { text: 'Priority' }),
      h('dd', {}, h('button', { class: 'prop', id: 'p-priority', title: 'Change priority (P)', onclick: (e) => priorityMenu(e.currentTarget) }, glyph(priorityGlyph(issue.priority)), h('span', { text: PRIORITIES[issue.priority]?.name ?? 'No priority' }))),
      h('dt', { text: 'Assignee' }),
      h('dd', {}, h('button', { class: `prop${issue.assignee ? '' : ' quiet'}`, id: 'p-assignee', title: 'Change assignee (A)', onclick: (e) => assigneeMenu(e.currentTarget) }, avatar(issue.assignee), h('span', { text: issue.assignee?.name ?? 'Unassigned' }))),
      issue.labels.length ? [h('dt', { text: 'Labels' }), h('dd', {}, issue.labels.map((l) => h('span', { class: 'label' }, h('i', { style: `background:${color(l.color, '#8a8f98')}` }), h('span', { text: l.name }))))] : null,
      issue.project ? [h('dt', { text: 'Project' }), h('dd', {}, h('span', { class: 'prop' }, h('i', { svg: ICONS.project, style: `color:${color(issue.project.color, 'var(--muted)')}` }), h('span', { text: issue.project.name })))] : null,
      issue.cycle ? [h('dt', { text: 'Cycle' }), h('dd', {}, h('span', { class: 'prop' }, glyph(ICONS.cycle), h('span', { text: cycleLabel(issue.cycle) + (issue.cycle.endsAt ? ` · ends ${dueLabel(issue.cycle.endsAt.slice(0, 10))}` : '') })))] : null,
      issue.estimate != null ? [h('dt', { text: 'Estimate' }), h('dd', {}, h('span', { class: 'prop num' }, glyph(ICONS.estimate), h('span', { text: `${issue.estimate} point${issue.estimate === 1 ? '' : 's'}` })))] : null,
      issue.dueDate ? [h('dt', { text: 'Due date' }), h('dd', {}, h('span', { class: `prop num tag${due ? ` ${due}` : ''}` }, glyph(ICONS.calendar), h('span', { text: dueLabel(issue.dueDate) + (due === 'overdue' ? ' · overdue' : '') })))] : null
    )

    const parts = []
    parts.push(h('section', { class: 'part' }, h('div', { class: 'md' }, issue.description?.trim() ? renderMarkdown(issue.description) : h('p', { class: 'placeholder', text: 'No description.' }))))

    if (d.children?.length) {
      const doneCount = d.children.filter((c) => c.state?.type === 'completed').length
      parts.push(h('section', { class: 'part' }, h('h4', {}, 'Sub-issues', h('span', { class: 'count num', text: `${doneCount}/${d.children.length}` })), d.children.map((c) => miniRow(c, null, workspace))))
    }
    if (d.relations?.length) {
      parts.push(h('section', { class: 'part' }, h('h4', {}, 'Relations'), d.relations.map((r) => miniRow(r.issue, RELATION_NAMES[r.kind] ?? r.kind, workspace))))
    }
    if (d.attachments?.length) {
      parts.push(
        h(
          'section',
          { class: 'part' },
          h('h4', {}, 'Links', h('span', { class: 'count num', text: String(d.attachments.length) })),
          d.attachments.map((a) => h('button', { class: 'attach', title: a.url, onclick: () => openExternal(a.url) }, h('span', { class: 'ico', svg: ICONS.link }), h('span', { style: 'display:grid;min-width:0' }, h('span', { class: 't', text: a.title }), h('span', { class: 's', text: [a.source, a.subtitle].filter(Boolean).join(' · ') || hostOf(a.url) }))))
        )
      )
    }
    parts.push(commentsPart(d))

    el.replaceChildren(h('div', { class: 'detail' }, crumbs, h('h2', { class: 'd-title', text: issue.title }), props, startButton.el, parts))
  }

  function miniRow(target, kind, workspace) {
    const full = target.state ? target : null
    return h(
      'button',
      { class: 'mini', onclick: () => open({ ...target, workspace: target.workspace ?? { id: workspace } }) },
      full ? glyph(statusGlyph(full.state.type, full.state.color, statusProgress(full))) : glyph(ICONS.link),
      h('span', { class: 'id', text: target.key }),
      h('span', { class: 'title', text: target.title }),
      kind ? h('span', { class: 'kind', text: kind }) : full ? avatar(full.assignee) : null
    )
  }

  function commentsPart(d) {
    const comments = d.comments ?? []
    const top = comments.filter((c) => !c.parentId || !comments.some((x) => x.id === c.parentId))
    const repliesOf = (id) => comments.filter((c) => c.parentId === id)
    const one = (c, reply) =>
      h(
        'div',
        { class: `comment${reply ? ' reply' : ''}` },
        avatar(c.user, { big: true }),
        h('div', { style: 'min-width:0' }, h('div', { class: 'who' }, h('b', { text: c.user?.name ?? 'Someone' }), h('time', { text: ago(c.createdAt), title: c.createdAt })), h('div', { class: 'md' }, renderMarkdown(c.body + (c.truncated ? '\n\n…' : ''))))
      )
    const textarea = h('textarea', { id: 'comment', placeholder: 'Leave a comment…', rows: '3', 'aria-label': 'Comment' })
    const send = h('button', { class: 'btn primary', disabled: true }, 'Comment')
    textarea.addEventListener('input', () => {
      send.disabled = !textarea.value.trim()
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(220, textarea.scrollHeight)}px`
    })
    const submit = async () => {
      const body = textarea.value.trim()
      if (!body || send.disabled) return
      send.disabled = true
      textarea.disabled = true
      try {
        const target = current
        const commented = await request('issue.comment', { ...target, body })
        toast('Comment added')
        if (showIfOpen(commented, target)) el.scrollIntoView({ block: 'end' })
      } catch (error) {
        toast(error.message, true)
        send.disabled = false
        textarea.disabled = false
      }
    }
    send.addEventListener('click', submit)
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        submit()
      }
    })
    return h(
      'section',
      { class: 'part' },
      h('h4', {}, 'Activity', d.comments ? h('span', { class: 'count num', text: comments.length ? `${comments.length} comment${comments.length === 1 ? '' : 's'}` : '' }) : null),
      d.comments === null ? h('div', { class: 'skel' }, h('i'), h('i'), h('i'), h('i')) : top.map((c) => [one(c, false), repliesOf(c.id).map((r) => one(r, true))]),
      h('div', { class: 'composer' }, textarea, h('div', { class: 'actions' }, h('small', { text: '⌘↵ to send' }), send))
    )
  }

  // ---------- menus ----------
  async function statusMenu(anchor) {
    const issue = detail?.issue
    if (!issue?.team) return
    try {
      const meta = await teamMeta(current.workspace, issue.team.key)
      const started = meta.states.filter((s) => s.type === 'started').map((s) => s.name)
      const items = meta.states.map((s, i) => ({ value: s.name, label: s.name, hint: String(i + 1), selected: s.name === issue.state?.name, icon: statusGlyph(s.type, s.color, stateProgress(s, started)) }))
      openMenu(anchor, items, (value) => value !== issue.state?.name && change('state', value), { filter: true, placeholder: 'Change status…' })
    } catch (error) {
      toast(error.message, true)
    }
  }

  function priorityMenu(anchor) {
    const issue = detail?.issue
    const order = [0, 1, 2, 3, 4]
    openMenu(anchor, order.map((p) => ({ value: p, label: PRIORITIES[p].name, hint: String(p), selected: issue?.priority === p, icon: priorityGlyph(p) })), (value) => value !== issue?.priority && change('priority', value), { filter: false })
  }

  async function assigneeMenu(anchor) {
    const issue = detail?.issue
    if (!issue?.team) return
    try {
      const meta = await teamMeta(current.workspace, issue.team.key)
      const items = [
        { value: null, label: 'No assignee', selected: !issue.assignee, icon: avatar(null) },
        { value: 'me', label: 'Assign to me', icon: ICONS.person },
        { head: true, label: 'Team members' },
        ...meta.members.map((m) => ({ value: m.id, label: m.name, selected: issue.assignee?.id === m.id, icon: avatar(m) }))
      ]
      openMenu(anchor, items, (value) => change('assignee', value), { filter: true, placeholder: 'Assign to…' })
    } catch (error) {
      toast(error.message, true)
    }
  }

  // ---------- keyboard ----------
  // Without preventDefault the key would also be typed into the filter of the menu it opens.
  const pick = (e, button) => (e.preventDefault(), el.querySelector(button)?.click())

  function key(e) {
    const issue = detail?.issue
    if (e.key === 'o' && issue?.url) openExternal(issue.url)
    else if (e.key === 's') pick(e, '#p-status')
    else if (e.key === 'p') pick(e, '#p-priority')
    else if (e.key === 'a') pick(e, '#p-assignee')
    else if (e.key === 'c') return e.preventDefault(), el.querySelector('#comment')?.focus()
    else if (e.key === 'Backspace') onBack?.()
  }

  return { el, open, refresh, close, draw, key }
}
