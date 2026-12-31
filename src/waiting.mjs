// What an issue waits for. The worker adds it to my issues as `issue.waiting`; other people's issues
// come without it.
//
//   Waiting { state, by: [{ key, title }], parent: { key, title } | null }
//     ready     nothing holds it back
//     blocked   `by` is still open; `parent` is set when it blocks the parent instead of the issue
//     canceled  `by` was canceled, so somebody has to decide
//     hold      on hold, and nothing blocks it as far as is known
//     started   in progress, or in triage
//     parent    its open sub-issues are the work
//     checking  not read yet
//     unknown   could not be read

import { DONE_TYPES, isOpen } from './model.mjs'

// The parts of a larger issue that are still open, the one to look at first in front. `typeOf` tells the
// kind of status a part has. The worker adds them to my issues as `issue.parts`: [{ key, title }].
export function openParts(parts, typeOf) {
  const rank = (type) => (type === 'started' ? 0 : type === 'unstarted' ? 1 : 2)
  return parts
    .map((part) => ({ part, type: typeOf(part) }))
    .filter(({ type }) => !DONE_TYPES.includes(type))
    .sort((a, b) => rank(a.type) - rank(b.type))
    .map(({ part }) => part)
}

const notStarted = (issue) => ['backlog', 'unstarted'].includes(issue.state?.type)

// What an issue waits for, from what was read about it. `parent` is null without one and undefined when it
// isn't known. `typeOf` tells the kind of status a blocker has, or null. `reading` says that more may come.
export function waitingOf(issue, { fact, parent, openChildren, typeOf, onHold = [], reading = false }) {
  const plain = (state) => ({ state, by: [], parent: null })
  const held = notStarted(issue) && onHold.includes(issue.state.name?.toLowerCase())
  if (!fact || fact.failed) return plain(held ? 'hold' : fact ? 'unknown' : 'checking')

  const above = parent ? { key: parent.key, title: parent.title } : null
  const links = [...fact.blockedBy.map((b) => ({ ...b, parent: null })), ...(parent?.blockedBy ?? []).map((b) => ({ ...b, parent: above }))].map((b) => ({ ...b, type: typeOf(b) }))
  // The issue's own blockers come before its parent's.
  const waitsFor = (state, wanted) => {
    const found = links.filter((b) => b.type && wanted(b.type))
    if (!found.length) return null
    const from = found[0].parent
    return { state, by: found.filter((b) => b.parent === from).map(({ key, title }) => ({ key, title })), parent: from }
  }
  const blocked = waitsFor('blocked', (type) => !DONE_TYPES.includes(type))
  if (blocked) return blocked
  if (held) return plain('hold')
  if (!notStarted(issue)) return plain('started')
  if (openChildren) return plain('parent')
  const unsure = parent === undefined || links.some((b) => !b.type) || fact.more?.relations || fact.more?.children || parent?.more?.relations
  if (unsure) return plain(reading ? 'checking' : 'unknown')
  return waitsFor('canceled', (type) => type === 'canceled') ?? plain('ready')
}

// The issues of a list that can start now, and how many it can't tell about yet.
export function readyList(list) {
  const count = (state) => list.issues.filter((i) => notStarted(i) && (i.waiting?.state ?? 'checking') === state).length
  return { ...list, issues: list.issues.filter((i) => isOpen(i) && i.waiting?.state === 'ready'), checking: count('checking'), unknown: count('unknown') }
}

const andMore = (others) => (others.length ? `and ${others.length} more` : '')

// What a row says about an issue that is worked on in its parts, or null.
export function partsLine(parts) {
  const [first, ...others] = parts ?? []
  return first ? { kind: 'parts', lead: 'Work is in its parts:', first, end: andMore(others) } : null
}

// What a row says about it: a lead, the first issue it waits for, and an end that is never cut off.
export function waitingLine(waiting) {
  const [first, ...others] = waiting?.by ?? []
  if (waiting?.state === 'unknown') return { kind: 'unknown', lead: 'Couldn’t check what blocks it', first: null, end: '' }
  if (!first) return null
  if (waiting.state === 'canceled') return { kind: 'canceled', lead: 'Waited for', first, end: ', which was canceled' }
  if (waiting.state !== 'blocked') return null
  return { kind: 'blocked', lead: waiting.parent ? 'Parent blocked by' : 'Blocked by', first, end: andMore(others) }
}
