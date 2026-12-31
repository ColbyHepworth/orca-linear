// Reads what blocks each of my open issues, and keeps it apart from the lists. A list gets it added
// as `issue.waiting` when a panel asks for it, with its open sub-issues as `issue.parts`, and
// `issue.parent` where the list doesn't have it.
//
// Orca's connection tells the blockers and the sub-issues of one issue at a time. It names neither an
// issue's parent nor a blocker's status, so a parent is known from its own sub-issues and a status from
// my list, or from one more read. With an API key a workspace is read at once, with all of it included.
//
//   fact   { at, changed, key, title, blockedBy: [{ key, title, type? }], children: [{ key, title, type }] | null,
//            openChildren?: [{ key, title, type }], parent?: { key, title, type, blockedBy, more } | null, more, failed? }
//
// One round runs at a time. It reads issues that are new, changed or read more than MAX_AGE_MS ago, and
// stops when Linear's limit is reached. `changed` in a round posts at most once a second.
import { DONE_TYPES, isOpen } from './model.mjs'
import { openParts, waitingOf } from './waiting.mjs'

const KEY = 'waiting'
const MAX_AGE_MS = 15 * 60_000
const DAY = 86_400_000
const AT_ONCE = 4
const TELL_MS = 1000
const STOPS = ['rate-limited', 'not-connected', 'unauthenticated', 'no-cli']

const idOf = (workspace, key) => `${workspace}|${key}`
const idOfIssue = (issue) => idOf(issue.workspace?.id, issue.key)
export const onHoldNames = (text) =>
  String(text ?? 'On hold')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)

// What was stored before sub-issues had their titles. It is read again.
const isOld = (fact) => fact.openChildren === true || (fact.children ?? []).some((c) => c.title === undefined)

export function createWaitingReader({ storage, selector, setting = async () => undefined, changed = () => {}, log = () => {}, now = Date.now }) {
  // My issues by id, from the newest lists.
  const mine = new Map()
  // `others` has the status of issues outside my list, `top` the issues that have no parent.
  let kept = { facts: {}, others: {}, top: {} }
  let onHold = onHoldNames()
  let running = null
  let again = false
  // Whether a round has ended since the plugin started.
  let finished = false
  let resumeAt = 0
  let told = ''
  let toldAt = 0

  const loaded = Promise.resolve(storage.get(KEY))
    .then((value) => {
      if (!value?.facts || !value.others || !value.top) return
      kept = { ...value, facts: Object.fromEntries(Object.entries(value.facts).filter(([, fact]) => !isOld(fact))) }
    })
    .catch(() => {})

  const typeOf = (workspace, link) => mine.get(idOf(workspace, link.key))?.state?.type ?? link.type ?? kept.others[idOf(workspace, link.key)]?.type ?? null

  // The parent of an issue: null without one, undefined when it isn't known.
  function parentOf(issue, parents) {
    const parent = kept.facts[idOfIssue(issue)]?.parent ?? parents.get(idOfIssue(issue))
    if (parent) {
      // What blocked a finished parent no longer matters.
      if (DONE_TYPES.includes(typeOf(issue.workspace?.id, parent))) return { ...parent, blockedBy: [], more: {} }
      return parent.failed ? undefined : parent
    }
    if (kept.facts[idOfIssue(issue)]?.parent === null) return null
    return kept.top[idOfIssue(issue)] ? null : undefined
  }

  function parentsByChild() {
    const parents = new Map()
    for (const [id, fact] of Object.entries(kept.facts)) for (const child of fact.children ?? []) parents.set(idOf(id.split('|')[0], child.key), fact)
    return parents
  }

  // The open sub-issues of an issue, or undefined when they aren't known.
  function partsOf(issue) {
    const fact = kept.facts[idOfIssue(issue)]
    if (!fact || fact.failed) return undefined
    return openParts(fact.openChildren || fact.children || [], (c) => typeOf(issue.workspace?.id, c)).map(({ key, title }) => ({ key, title }))
  }

  function waiting(issue, parents) {
    const workspace = issue.workspace?.id
    const fact = kept.facts[idOfIssue(issue)]
    return waitingOf(issue, {
      fact,
      openChildren: Boolean(partsOf(issue)?.length),
      parent: parentOf(issue, parents),
      typeOf: (link) => typeOf(workspace, link),
      onHold,
      reading: !finished
    })
  }

  function withParent(issue, parents) {
    if (issue.parent !== undefined) return issue
    const parent = parentOf(issue, parents)
    return parent === undefined ? issue : { ...issue, parent: parent && { key: parent.key, title: parent.title } }
  }

  const openOnes = () => [...mine.values()].filter(isOpen)

  // Tells the panels when what they show about an issue is different now.
  function tell({ force = false } = {}) {
    if (!force && now() - toldAt < TELL_MS) return
    toldAt = now()
    const parents = parentsByChild()
    const all = JSON.stringify([...mine.values()].map((i) => [idOfIssue(i), isOpen(i) && [waiting(i, parents), partsOf(i)], withParent(i, parents).parent]))
    if (all === told) return
    told = all
    changed()
  }

  // Runs `read` on every item, a few at once. A reached limit or a lost connection ends it.
  async function each(items, read) {
    const left = [...items]
    let stop = null
    const worker = async () => {
      while (left.length && !stop) {
        try {
          await read(left.shift())
        } catch (error) {
          if (!STOPS.includes(error.kind)) throw error
          stop = error
        }
        tell()
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, worker))
    if (stop) throw stop
  }

  // Keeps what `read` answers for an issue. An issue that can't be read is marked, and read again next time.
  async function readFact(issue, at) {
    let fact
    try {
      fact = await selector.waitsOf(issue.workspace.id, issue.key)
    } catch (error) {
      if (STOPS.includes(error.kind)) throw error
      log(`what blocks ${issue.key}: ${error.message}`)
      fact = { blockedBy: [], children: [], more: {}, failed: true }
    }
    kept.facts[idOfIssue(issue)] = { ...fact, at, changed: issue.updatedAt, key: issue.key, title: issue.title }
  }

  const isDue = (issue, maxAge = MAX_AGE_MS) => {
    const fact = kept.facts[idOfIssue(issue)]
    return !fact || fact.failed || fact.changed !== issue.updatedAt || now() - fact.at >= maxAge
  }

  async function readAtOnce(workspace) {
    const at = now()
    let facts
    try {
      facts = await selector.waitsAtOnce(workspace)
    } catch (error) {
      if (STOPS.includes(error.kind)) throw error
      log(`what blocks my issues: ${error.message}`)
      facts = new Map()
    }
    if (!facts) return false
    for (const issue of openOnes()) {
      if (issue.workspace?.id !== workspace) continue
      const fact = facts.get(issue.key) ?? { blockedBy: [], children: null, more: {}, failed: true }
      kept.facts[idOfIssue(issue)] = { ...fact, at, changed: issue.updatedAt, key: issue.key, title: issue.title }
    }
    return true
  }

  async function readOneByOne(due) {
    const at = now()
    for (const workspace of new Set(due.map((i) => i.workspace.id))) {
      let keys
      try {
        keys = await selector.topLevel(workspace)
      } catch (error) {
        if (STOPS.includes(error.kind)) throw error
        log(`which issues have no parent: ${error.message}`)
        continue
      }
      for (const id of Object.keys(kept.top)) if (id.startsWith(`${workspace}|`)) delete kept.top[id]
      for (const key of keys) kept.top[idOf(workspace, key)] = true
    }
    await each(due, (issue) => readFact(issue, at))

    // A parent that isn't among the open issues may be a finished one of the same team.
    const parents = parentsByChild()
    const orphans = new Set(due.filter((i) => parentOf(i, parents) === undefined && !parents.has(idOfIssue(i))).map((i) => i.team?.id))
    await each(
      [...mine.values()].filter((i) => !isOpen(i) && orphans.has(i.team?.id) && isDue(i, DAY)),
      (issue) => readFact(issue, at)
    )

    // The status of a blocker that isn't in my list. A finished one rarely changes.
    const unknown = new Map()
    for (const [id, fact] of Object.entries(kept.facts)) {
      const workspace = id.split('|')[0]
      for (const link of fact.blockedBy) {
        const other = idOf(workspace, link.key)
        if (!link.key || mine.has(other) || link.type) continue
        const age = at - (kept.others[other]?.at ?? 0)
        if (age >= (DONE_TYPES.includes(kept.others[other]?.type) ? DAY : MAX_AGE_MS)) unknown.set(other, { workspace, key: link.key })
      }
    }
    await each(unknown.values(), async ({ workspace, key }) => {
      let type = null
      try {
        type = await selector.typeOf(workspace, key)
      } catch (error) {
        if (STOPS.includes(error.kind)) throw error
        log(`the status of ${key}: ${error.message}`)
      }
      kept.others[idOf(workspace, key)] = { type, at: type ? at : 0 }
    })
  }

  async function round() {
    const names = await setting('onHoldStatuses')
    onHold = onHoldNames(typeof names === 'string' ? names : undefined)
    const due = openOnes().filter((i) => i.workspace?.id && isDue(i))
    const single = []
    const failures = []
    for (const workspace of new Set(due.map((i) => i.workspace.id))) {
      try {
        if (!(await readAtOnce(workspace))) single.push(...due.filter((i) => i.workspace.id === workspace))
      } catch (error) {
        failures.push(error)
      }
    }
    try {
      if (single.length) await readOneByOne(single)
    } catch (error) {
      failures.push(error)
    }
    for (const error of failures) {
      log(`what blocks my issues: ${error.message}`)
      if (error.kind === 'rate-limited') resumeAt = Math.max(resumeAt, now() + (error.retryAfterMs ?? 60_000))
    }
    if (due.length) await storage.set(KEY, kept)
  }

  // Reads what is due. Asked for during a round, another one follows it.
  function read() {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      await loaded
      do {
        again = false
        if (now() < resumeAt) break
        await round()
      } while (again)
    })()
      .catch((error) => log(`what blocks my issues: ${error.message}`))
      .finally(() => {
        running = null
        finished = true
        tell({ force: true })
      })
    return running
  }

  return {
    read,

    // My issues as a fresh list has them. `whole` says that it has all of them.
    onMine(issues, { whole = false } = {}) {
      if (whole) mine.clear()
      for (const issue of issues) mine.set(idOfIssue(issue), issue)
      if (whole) for (const store of [kept.facts, kept.top]) for (const id of Object.keys(store)) if (!mine.has(id)) delete store[id]
      return read()
    },

    // Reads everything again in the next round.
    expire() {
      for (const fact of Object.values(kept.facts)) fact.at = 0
      for (const other of Object.values(kept.others)) other.at = 0
    },

    // The list with each issue's parent, and what each of my open issues waits for and its open parts. `own` says that all of its issues are mine.
    async add(list, { own = false } = {}) {
      await loaded
      const parents = parentsByChild()
      return { ...list, issues: list.issues.map((i) => withParent(i, parents)).map((i) => (isOpen(i) && (own || mine.has(idOfIssue(i))) ? { ...i, waiting: waiting(i, parents), parts: partsOf(i) } : i)) }
    }
  }
}
