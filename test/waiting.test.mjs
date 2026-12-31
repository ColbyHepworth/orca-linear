import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LinearError } from '../src/errors.mjs'
import { createWaitingReader } from '../src/read-waiting.mjs'
import { readyList } from '../src/waiting.mjs'
import { fakeStorage } from './fakes.mjs'

const TYPES = { Todo: 'unstarted', Backlog: 'backlog', 'On hold': 'backlog', 'In Progress': 'started', Triage: 'triage', Done: 'completed', Canceled: 'canceled', Duplicate: 'duplicate' }
const issue = (n, status = 'Todo', more = {}) => ({ key: `ENG-${n}`, title: `Issue ${n}`, workspace: { id: 'ws', name: 'acme' }, team: { id: 'eng' }, state: { name: status, type: TYPES[status] }, updatedAt: '1', ...more })
const link = (n) => ({ key: `ENG-${n}`, title: `Issue ${n}` })
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

// Linear through Orca's connection: `blockers` and `parents` by number, `others` the status of issues
// that aren't mine.
function linear({ mine, blockers = {}, parents = {}, others = {} }) {
  const asked = []
  const failing = new Map()
  const answer = async (what, key, value) => {
    asked.push(`${what} ${key}`)
    if (failing.has(key)) throw failing.get(key)
    return value()
  }
  const number = (key) => Number(key.split('-')[1])
  return {
    mine,
    blockers,
    asked,
    failing,
    waitsAtOnce: async () => null,
    topLevel: (ws) => answer('top', ws, () => mine.filter((i) => !parents[number(i.key)]).map((i) => i.key)),
    waitsOf: (ws, key) =>
      answer('waits', key, () => ({
        blockedBy: (blockers[number(key)] ?? []).map(link),
        children: mine.filter((i) => `ENG-${parents[number(i.key)]}` === key).map((i) => ({ key: i.key, title: i.title, type: i.state.type })),
        more: {}
      })),
    typeOf: (ws, key) => answer('type', key, () => TYPES[others[number(key)]])
  }
}

async function reader(selector, options = {}) {
  const clock = { now: 1_000_000 }
  const told = []
  const storage = options.storage ?? fakeStorage()
  const waiting = createWaitingReader({ selector, storage, now: () => clock.now, changed: () => told.push(clock.now), ...options })
  const states = async () => Object.fromEntries((await waiting.add({ issues: selector.mine }, { own: true })).issues.map((i) => [i.key, i.waiting]))
  const parts = async () => Object.fromEntries((await waiting.add({ issues: selector.mine }, { own: true })).issues.map((i) => [i.key, i.parts]))
  const read = () => waiting.onMine(selector.mine, { whole: true })
  return { waiting, clock, told, storage, states, parts, read }
}
const plain = (state) => ({ state, by: [], parent: null })

test('what each issue waits for, by its status and its blockers', async () => {
  const selector = linear({
    mine: [issue(1), issue(2, 'Backlog'), issue(3), issue(4), issue(5), issue(6, 'On hold'), issue(7, 'In Progress'), issue(8, 'Triage'), issue(9, 'In Progress'), issue(10), issue(11, 'On hold'), issue(20, 'Done'), issue(21, 'Canceled')],
    blockers: { 2: [20, 30], 3: [7, 20, 1], 4: [21], 5: [31], 6: [20], 11: [7], 9: [1], 10: [21, 1] },
    others: { 30: 'Duplicate', 31: 'Backlog' }
  })
  const { read, states } = await reader(selector)
  await read()
  assert.deepEqual(await states(), {
    'ENG-1': plain('ready'),
    'ENG-2': plain('ready'),
    'ENG-3': { state: 'blocked', by: [link(7), link(1)], parent: null },
    'ENG-4': { state: 'canceled', by: [link(21)], parent: null },
    'ENG-5': { state: 'blocked', by: [link(31)], parent: null },
    'ENG-6': plain('hold'),
    'ENG-7': plain('started'),
    'ENG-8': plain('started'),
    'ENG-9': { state: 'blocked', by: [link(1)], parent: null },
    'ENG-10': { state: 'blocked', by: [link(1)], parent: null },
    'ENG-11': { state: 'blocked', by: [link(7)], parent: null },
    'ENG-20': undefined,
    'ENG-21': undefined
  })
})

test('a parent holds its sub-issues back, and is not ready itself while they are open', async () => {
  const selector = linear({
    mine: [issue(1), issue(2), issue(3), issue(4), issue(5), issue(6, 'Done'), issue(7), issue(8, 'Canceled'), issue(9, 'In Progress')],
    parents: { 2: 1, 4: 3, 6: 5, 7: 8 },
    blockers: { 1: [9], 8: [9] }
  })
  const { read, states } = await reader(selector)
  await read()
  const all = await states()
  assert.deepEqual(all['ENG-2'], { state: 'blocked', by: [link(9)], parent: link(1) })
  assert.deepEqual([all['ENG-3'].state, all['ENG-4'].state], ['parent', 'ready'])
  assert.equal(all['ENG-5'].state, 'ready', 'its only sub-issue is done')
  assert.equal(all['ENG-7'].state, 'ready', 'its parent is finished, so what blocked that no longer counts')
})

test('an issue names its open parts, one in progress first, also when it is started or blocked itself', async () => {
  const selector = linear({
    mine: [issue(1, 'In Progress'), issue(2, 'Backlog'), issue(3), issue(4, 'In Progress'), issue(5, 'Done'), issue(6), issue(7, 'Canceled'), issue(8), issue(9), issue(10)],
    parents: { 2: 1, 3: 1, 4: 1, 5: 1, 7: 6, 9: 8 },
    blockers: { 8: [10] }
  })
  const { read, states, parts } = await reader(selector)
  assert.equal((await parts())['ENG-1'], undefined, 'not known before it was read')
  await read()
  const all = await parts()
  assert.deepEqual(all['ENG-1'], [link(4), link(3), link(2)])
  assert.deepEqual(all['ENG-6'], [], 'its only part was canceled')
  assert.deepEqual(all['ENG-10'], [], 'it has no parts')
  assert.deepEqual([all['ENG-8'], (await states())['ENG-8']], [[link(9)], { state: 'blocked', by: [link(10)], parent: null }])
})

test('a part that is done leaves its larger issue without another read, and the panels hear of it', async () => {
  const selector = linear({ mine: [issue(1, 'In Progress'), issue(2)], parents: { 2: 1 } })
  const { read, parts, told } = await reader(selector)
  await read()
  assert.deepEqual((await parts())['ENG-1'], [link(2)])
  selector.asked.length = 0
  told.length = 0
  selector.mine[1] = issue(2, 'Done')
  await read()
  assert.deepEqual((await parts())['ENG-1'], [])
  assert.deepEqual([selector.asked, told.length], [[], 1])
})

test('what an older version stored without the titles of parts is read again, and the rest is kept', async () => {
  const selector = linear({ mine: [issue(1), issue(2), issue(3), issue(4)], parents: { 2: 1 } })
  const at = { at: 1_000_000, changed: '1', blockedBy: [], more: {} }
  const facts = {
    'ws|ENG-1': { ...at, ...link(1), children: [{ key: 'ENG-2', type: 'unstarted' }] },
    'ws|ENG-2': { ...at, ...link(2), children: [] },
    'ws|ENG-3': { ...at, ...link(3), children: null, openChildren: true, parent: null },
    'ws|ENG-4': { ...at, ...link(4), children: null, openChildren: false, parent: null }
  }
  const { read, parts } = await reader(selector, { storage: fakeStorage({ waiting: { facts, others: {}, top: {} } }) })
  assert.deepEqual(await parts(), { 'ENG-1': undefined, 'ENG-2': [], 'ENG-3': undefined, 'ENG-4': [] })
  await read()
  assert.deepEqual(selector.asked.filter((a) => a.startsWith('waits')).sort(), ['waits ENG-1', 'waits ENG-3'])
  assert.deepEqual((await parts())['ENG-1'], [link(2)])
})

test('what could not be read is never ready', async () => {
  const selector = linear({ mine: [issue(1), issue(2), issue(3), issue(4), issue(5)], parents: { 3: 90, 5: 4 }, blockers: { 2: [40] } })
  selector.failing.set('ENG-1', new Error('No answer.'))
  selector.failing.set('ENG-40', new Error('No answer.'))
  selector.failing.set('ENG-4', new Error('No answer.'))
  const { read, states } = await reader(selector)
  assert.equal((await states())['ENG-1'].state, 'checking')
  await read()
  // 1 itself, 2's blocker, 3's parent, which is somebody else's, and 5's parent.
  assert.deepEqual(Object.values(await states()).map((w) => w.state), ['unknown', 'unknown', 'unknown', 'unknown', 'unknown'])
  selector.failing.clear()
  await read()
  assert.equal((await states())['ENG-1'].state, 'ready', 'a failed read is tried again')
})

test('a finished parent that could not be read is tried again', async () => {
  const selector = linear({ mine: [issue(1), issue(2, 'Done')], parents: { 1: 2 } })
  selector.failing.set('ENG-2', new Error('No answer.'))
  const { waiting, read, states } = await reader(selector)
  await read()
  assert.equal((await states())['ENG-1'].state, 'unknown')
  selector.failing.clear()
  waiting.expire()
  await read()
  assert.equal((await states())['ENG-1'].state, 'ready')
})

test('no list of issues without a parent leaves the parent unknown', async () => {
  const selector = linear({ mine: [issue(1)] })
  selector.failing.set('ws', new Error('No answer.'))
  const { read, states } = await reader(selector)
  await read()
  assert.equal((await states())['ENG-1'].state, 'unknown')
})

test('an issue becomes ready when its blocker is done, without another read', async () => {
  const selector = linear({ mine: [issue(1), issue(2)], blockers: { 1: [2] } })
  const { read, states, told } = await reader(selector)
  await read()
  assert.equal((await states())['ENG-1'].state, 'blocked')
  selector.asked.length = 0
  selector.mine[1] = { ...selector.mine[1], state: { name: 'Done', type: 'completed' } }
  told.length = 0
  await read()
  assert.equal((await states())['ENG-1'].state, 'ready')
  assert.deepEqual(selector.asked, [])
  assert.equal(told.length, 1)
})

test('reads new, changed and old answers only, and everything after a refresh', async () => {
  const selector = linear({ mine: [issue(1), issue(2)] })
  const { waiting, read, clock, told } = await reader(selector)
  const asked = async () => {
    selector.asked.length = 0
    await read()
    return selector.asked.filter((a) => a.startsWith('waits')).sort()
  }
  assert.deepEqual(await asked(), ['waits ENG-1', 'waits ENG-2'])
  told.length = 0
  assert.deepEqual(await asked(), [])
  assert.deepEqual(told, [], 'nothing changed, so nothing is said')
  selector.mine[1] = { ...selector.mine[1], updatedAt: '2' }
  assert.deepEqual(await asked(), ['waits ENG-2'])
  clock.now += 15 * 60_000
  assert.deepEqual(await asked(), ['waits ENG-1', 'waits ENG-2'])
  waiting.expire()
  assert.deepEqual(await asked(), ['waits ENG-1', 'waits ENG-2'])
})

test('the status of somebody else’s blocker is read again together with the issue', async () => {
  const selector = linear({ mine: [issue(1)], blockers: { 1: [40] }, others: { 40: 'Todo' } })
  const { read, states, clock } = await reader(selector)
  const { waitsOf } = selector
  // Each read takes a second.
  selector.waitsOf = (...args) => ((clock.now += 1000), waitsOf(...args))
  await read()
  assert.equal((await states())['ENG-1'].state, 'blocked')
  selector.typeOf = async () => 'completed'
  selector.waitsOf = waitsOf
  clock.now += 15 * 60_000 - 1000
  await read()
  assert.equal((await states())['ENG-1'].state, 'ready')
})

test('reads four at once, one round at a time', async () => {
  const selector = linear({ mine: Array.from({ length: 12 }, (_, n) => issue(n + 1)) })
  let now = 0
  let most = 0
  const { waitsOf } = selector
  selector.waitsOf = async (...args) => {
    most = Math.max(most, ++now)
    await settled()
    now--
    return waitsOf(...args)
  }
  const { read } = await reader(selector)
  await Promise.all([read(), read(), read()])
  assert.equal(most, 4)
  assert.equal(selector.asked.filter((a) => a.startsWith('waits')).length, 12)
})

test('stops at Linear’s limit, and goes on after the time it gives', async () => {
  const selector = linear({ mine: Array.from({ length: 12 }, (_, n) => issue(n + 1)) })
  selector.failing.set('ENG-2', new LinearError('rate-limited', 'Too many.', { retryAfterMs: 90_000 }))
  const { read, clock, states } = await reader(selector)
  await read()
  const before = selector.asked.length
  assert.ok(before < 8, `asked ${before} times`)
  assert.equal((await states())['ENG-12'].state, 'checking')
  selector.failing.clear()
  await read()
  assert.equal(selector.asked.length, before)
  clock.now += 90_000
  await read()
  assert.equal((await states())['ENG-12'].state, 'ready')
})

test('keeps what it read, for the next start', async () => {
  const selector = linear({ mine: [issue(1), issue(2)], blockers: { 1: [2] } })
  const first = await reader(selector)
  await first.read()
  const second = await reader(selector, { storage: first.storage })
  assert.equal((await second.states())['ENG-1'].state, 'checking', 'the status of its blocker comes with the list')
  await second.waiting.onMine(selector.mine)
  assert.equal((await second.states())['ENG-1'].state, 'blocked')
})

test('a workspace with an API key is read at once', async () => {
  const selector = linear({ mine: [issue(1), issue(2), issue(3), issue(4)] })
  const none = { children: null, openChildren: [], parent: null, more: {} }
  selector.waitsAtOnce = async (ws) => (selector.asked.push(`all ${ws}`), new Map([
    ['ENG-1', { ...none, blockedBy: [{ ...link(50), type: 'started' }] }],
    ['ENG-2', { ...none, blockedBy: [], openChildren: [{ ...link(70), type: 'backlog' }, { ...link(4), type: 'started' }] }],
    ['ENG-3', { ...none, blockedBy: [], parent: { ...link(60), type: 'unstarted', blockedBy: [{ ...link(50), type: 'started' }], more: {} } }]
  ]))
  const { read, states, parts } = await reader(selector)
  await read()
  assert.deepEqual(selector.asked, ['all ws'])
  // 4 is mine, and the list says that it is in Todo by now. 4 itself wasn't in the answer.
  assert.deepEqual(await parts(), { 'ENG-1': [], 'ENG-2': [link(4), link(70)], 'ENG-3': [], 'ENG-4': undefined })
  assert.deepEqual(await states(), { 'ENG-1': { state: 'blocked', by: [link(50)], parent: null }, 'ENG-2': plain('parent'), 'ENG-3': { state: 'blocked', by: [link(50)], parent: link(60) }, 'ENG-4': plain('unknown') })
})

test('the names of statuses that mean on hold are a setting', async () => {
  const selector = linear({ mine: [issue(1, 'On hold'), issue(2, 'Backlog', { state: { name: 'Parked', type: 'backlog' } })] })
  const { read, states } = await reader(selector, { setting: async (key) => (key === 'onHoldStatuses' ? 'Waiting, parked' : undefined) })
  await read()
  assert.deepEqual(Object.values(await states()).map((w) => w.state), ['ready', 'hold'])
})

test('other people’s issues come without it', async () => {
  const selector = linear({ mine: [issue(1)] })
  const { read, waiting } = await reader(selector)
  await read()
  const { issues } = await waiting.add({ issues: [issue(1), issue(70)] })
  assert.deepEqual(issues.map((i) => i.waiting?.state), ['ready', undefined])
})

test('an issue names its parent as far as it is known, also when it is finished or not mine', async () => {
  const mine = [issue(1), issue(2, 'In Progress'), issue(3, 'Done'), issue(4), issue(5)]
  const selector = linear({ mine, parents: { 2: 1, 3: 1, 4: 90 } })
  const { read, waiting, told } = await reader(selector)
  const parents = async (issues) => (await waiting.add({ issues })).issues.map((i) => i.parent)
  assert.deepEqual(await parents(mine), [undefined, undefined, undefined, undefined, undefined])
  await read()
  // 4 is part of somebody else's issue, which Orca's connection doesn't name.
  assert.deepEqual(await parents(mine), [null, link(1), link(1), undefined, null])
  assert.ok(told.length, 'the panels hear of it')
  assert.deepEqual(await parents([issue(3, 'Done', { parent: link(8) }), issue(2, 'Todo', { parent: null })]), [link(8), null], 'what Linear said itself comes first')
})

test('the panels hear of a parent that is found later', async () => {
  const mine = [issue(1), issue(2, 'Done')]
  const parents = {}
  const { read, clock, told } = await reader(linear({ mine, parents }))
  await read()
  const before = told.length
  parents[2] = 1
  mine[0] = issue(1, 'Todo', { updatedAt: '2' })
  clock.now += 60_000
  await read()
  assert.equal(told.length, before + 1)
})

test('Ready counts only what could be ready', () => {
  const at = (n, status, state) => ({ ...issue(n, status), waiting: state && plain(state) })
  const list = readyList({ issues: [at(1, 'Todo', 'ready'), at(2, 'Todo', 'checking'), at(3, 'In Progress', 'unknown'), at(4, 'Backlog', 'unknown'), at(5, 'Done'), at(6, 'Todo')] })
  assert.deepEqual([list.issues.map((i) => i.key), list.checking, list.unknown], [['ENG-1'], 2, 1])
})
