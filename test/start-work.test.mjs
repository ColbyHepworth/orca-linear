import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LinearError } from '../src/errors.mjs'
import { createStartProjects } from '../src/start-projects.mjs'
import { createStartWork } from '../src/start-work.mjs'
import { fakeStorage } from './fakes.mjs'

const worktree = (id, extra = {}) => ({ id, identity: { key: `wt2:local:${id}` }, displayName: id, branch: `refs/heads/${id}`, isMainWorktree: false, linkedLinearIssue: null, linkedLinearIssueOrganizationUrlKey: null, ...extra })
const WORKTREES = [
  worktree('main', { isMainWorktree: true, branch: 'refs/heads/main' }),
  worktree('by-branch', { branch: 'refs/heads/pat/eng-5-made-up' }),
  worktree('by-link', { branch: 'refs/heads/feat/quiet-queue', linkedLinearIssue: 'ENG-6', linkedLinearIssueOrganizationUrlKey: 'acme' }),
  worktree('by-title', { displayName: 'Show a made-up banner', branch: 'refs/heads/feat/banner' })
]
const REPOS = [
  { id: 'r-app', kind: 'git', displayName: 'App' },
  { id: 'r-site', kind: 'git', displayName: 'Website' },
  { id: 'r-notes', kind: 'folder', displayName: 'Notes' }
]
const LAUNCHED = { worktree: { id: 'r-app::/w/new' }, launch: { prompt: { outcome: 'journaled' }, outcome: { sessionId: 'chat-1' } } }

const issue = (key, title = 'Keep the made-up queue', extra = {}) => ({ workspace: 'ws-acme', key, title, url: `https://linear.app/acme/issue/${key}/made-up`, branchName: null, ...extra })

function setup({ settings = {}, children = {}, create = async () => LAUNCHED, fail = [], clock = { now: 0 }, teams = [] } = {}) {
  const opened = []
  const runs = []
  const host = { call: async (method, params) => void opened.push([method, params]) }
  const run = async (args, options) => {
    const name = `${args[0]} ${args[1]}`
    runs.push({ name, args, options })
    if (fail.includes(name)) throw new LinearError('error', 'made-up failure')
    if (name === 'worktree list') return { worktrees: WORKTREES }
    if (name === 'repo list') return { repos: REPOS }
    if (name === 'worktree create') return create()
    return {}
  }
  const childrenOf = async (workspace, key) => {
    if (children[key] instanceof Error) throw children[key]
    return { more: false, ...(Array.isArray(children[key]) ? { keys: children[key] } : (children[key] ?? { keys: [] })) }
  }
  const now = () => clock.now
  const work = createStartWork({ host, run, now, setting: async (key) => settings[key], teams: async () => [{ key: 'ENG', name: 'Engineering', workspaceId: 'ws-acme' }, { key: 'OPS', name: 'Operations', workspaceId: 'ws-acme' }, ...teams], projects: createStartProjects({ storage: fakeStorage(), childrenOf, now }) })
  return { work, opened, runs, made: () => runs.filter((r) => r.name === 'worktree create') }
}

const flag = (args, name) => args[args.indexOf(name) + 1]

test('finds the workspace on an issue by its link, its name or its branch', async () => {
  const { work } = setup()
  const on = async (i) => (await work.find(i)).workspaces.map((w) => w.id)
  assert.deepEqual(await on(issue('ENG-6')), ['by-link'])
  assert.deepEqual(await on(issue('ENG-8', 'Show a made-up banner')), ['by-title'])
  assert.deepEqual(await on(issue('ENG-5')), ['by-branch'])
  assert.deepEqual(await on(issue('ENG-9', 'Other', { branchName: 'feat/banner' })), ['by-title'])
  assert.deepEqual(await on(issue('ENG-50')), [])
})

test('a link to another issue, another Linear workspace or the main copy does not count', async () => {
  const { work } = setup()
  const on = async (i) => (await work.find(i)).workspaces.map((w) => w.id)
  assert.deepEqual(await on(issue('ENG-7', 'by-link')), [])
  assert.deepEqual(await on({ ...issue('ENG-6'), url: 'https://linear.app/other/issue/ENG-6/made-up' }), [])
  assert.deepEqual(await on(issue('ENG-7', 'main')), [])
})

test('starting an issue that has a workspace opens it and makes nothing', async () => {
  const { work, opened, made } = setup()
  assert.equal((await work.start({ ...issue('ENG-6'), projectId: 'r-app' })).created, false)
  assert.deepEqual(opened, [['workspace.open', { workspaceId: 'by-link' }]])
  assert.equal(made().length, 0)
})

test('starts a named chat on the issue in the picked project', async () => {
  const { work, runs, made } = setup()
  const result = await work.start({ ...issue('ENG-9'), labels: ['Bug'], projectId: 'r-site' })
  assert.deepEqual(result, { created: true, started: true, named: true, workspace: 'Keep the made-up queue', project: 'Website' })
  const { args } = made()[0]
  assert.equal(flag(args, '--repo'), 'id:r-site')
  assert.equal(flag(args, '--name'), 'keep-the-made-up-queue')
  assert.equal(flag(args, '--branch'), 'fix/keep-the-made-up-queue')
  assert.equal(flag(args, '--linear-issue'), 'https://linear.app/acme/issue/ENG-9/made-up')
  assert.equal(flag(args, '--agent'), 'claude')
  assert.ok(args.includes('--no-parent') && args.includes('--activate'))
  assert.ok(args.some((a) => a.startsWith('--prompt=Start "Keep the made-up queue" (https://linear.app/acme/issue/ENG-9/made-up).')))
  assert.deepEqual(runs.find((r) => r.name === 'worktree set').args.slice(2), ['--worktree', 'id:r-app::/w/new', '--display-name=Keep the made-up queue'])
  assert.deepEqual(runs.find((r) => r.name === 'chat rename').args.slice(2), ['--session', 'chat-1', '--name=Keep the made-up queue'])
})

test('the settings choose the message and the agent', async () => {
  const { work, made } = setup({ settings: { startPrompt: 'Do {key}: {title}\n{url} {other}', startAgent: 'codex' } })
  await work.start({ ...issue('ENG-9', 'Cost of $& and {url}'), projectId: 'r-app' })
  const { args } = made()[0]
  assert.equal(flag(args, '--agent'), 'codex')
  assert.ok(args.includes('--prompt=Do ENG-9: Cost of $& and {url}\nhttps://linear.app/acme/issue/ENG-9/made-up {other}'))
})

test('a second press during a start makes nothing more', async () => {
  let finish
  const { work, made } = setup({ create: () => new Promise((r) => (finish = () => r(LAUNCHED))) })
  const both = [1, 2].map(() => work.start({ ...issue('ENG-9'), projectId: 'r-app' }))
  while (!finish) await new Promise((r) => setImmediate(r))
  finish()
  const [first, second] = await Promise.all(both)
  assert.deepEqual(first, second)
  assert.equal(made().length, 1)
})

test('says when the chat did not start or could not be named', async () => {
  const noChat = setup({ create: async () => ({ worktree: { id: 'w' }, launch: { prompt: { outcome: 'failed' } } }) })
  assert.equal((await noChat.work.start({ ...issue('ENG-9'), projectId: 'r-app' })).started, false)
  const noName = setup({ fail: ['chat rename'] })
  const result = await noName.work.start({ ...issue('ENG-9'), projectId: 'r-app' })
  assert.deepEqual([result.started, result.named], [true, false])
})

test('names a chat that Orca opened in a terminal', async () => {
  const { work, runs } = setup({ create: async () => ({ worktree: { id: 'w' }, launch: { prompt: { outcome: 'handed-to-terminal' }, outcome: { kind: 'terminal', handle: 'term_1' } } }) })
  const result = await work.start({ ...issue('ENG-9'), projectId: 'r-app' })
  assert.deepEqual([result.started, result.named], [true, true])
  assert.deepEqual(runs.find((r) => r.name === 'terminal rename').args.slice(2), ['--terminal', 'term_1', '--title=Keep the made-up queue'])
})

test('after an unclear answer, a second press makes nothing until Orca must have finished', async () => {
  const unclear = [new LinearError('timeout', 'slow'), new LinearError('error', 'no reply'), new LinearError('error', 'lost', { orcaCode: 'agent_session_operation_unknown' })]
  for (const error of unclear) {
    const clock = { now: 0 }
    const { work, made } = setup({ clock, create: async () => { throw error } })
    const press = () => work.start({ ...issue('ENG-9'), projectId: 'r-app' })
    await assert.rejects(press(), /may still appear/)
    await assert.rejects(press(), /may still be making/)
    assert.equal(made().length, 1)
    clock.now = 12 * 60_000
    await assert.rejects(press(), /may still appear/)
    assert.equal(made().length, 2)
  }
})

test('after a clear refusal from Orca, the next press tries again', async () => {
  const { work, made } = setup({ create: async () => { throw new LinearError('error', 'disk full', { orcaCode: 'create_failed' }) } })
  for (let i = 0; i < 2; i++) await assert.rejects(work.start({ ...issue('ENG-9'), projectId: 'r-app' }), /disk full/)
  assert.equal(made().length, 2)
})

test('the branch carries no issue key from the title', async () => {
  const { work, made } = setup()
  await work.start({ ...issue('ENG-9', 'Follow up on OPS-30: read UTF-8 files (eng-4)'), projectId: 'r-app' })
  assert.equal(flag(made()[0].args, '--branch'), 'feat/follow-up-on-read-utf-8-files')
})

test('refuses a start it cannot do safely', async () => {
  const refused = async (input, settings) => {
    const { work, made } = setup({ settings })
    await assert.rejects(work.start(input), (e) => e.kind === 'invalid')
    assert.equal(made().length, 0)
  }
  await refused({ ...issue('ENG-9'), projectId: 'gone' })
  await refused({ ...issue('ENG-9'), projectId: 'r-notes' })
  await refused({ ...issue('ENG-9'), url: 'https://example.com/ENG-9', projectId: 'r-app' })
  await refused({ ...issue('ENG-9', ' \n '), projectId: 'r-app' })
  await refused({ ...issue('--force'), projectId: 'r-app' })
  await refused({ ...issue('ENG-9'), projectId: 'r-app' }, { startAgent: '--prompt' })
})

test('remembers a project per team, and another for one issue and its sub-issues', async () => {
  const { work } = setup({ children: { 'ENG-20': ['ENG-21'] } })
  const project = async (key) => (await work.find(issue(key))).project?.name ?? null
  assert.equal(await project('ENG-9'), null)
  await work.pick({ ...issue('ENG-9'), projectId: 'r-app', scope: 'team' })
  await work.pick({ ...issue('ENG-20'), projectId: 'r-site', scope: 'issue' })
  assert.deepEqual([await project('ENG-9'), await project('ENG-20'), await project('ENG-21'), await project('ENG-2')], ['App', 'Website', 'Website', 'App'])
  assert.equal(await project('OPS-9'), null)
  assert.equal((await work.find({ ...issue('ENG-9'), workspace: 'ws-side' })).project, null)
  await work.pick({ ...issue('ENG-21'), projectId: 'r-app', scope: 'issue' })
  assert.equal(await project('ENG-21'), 'App')
})

test('a team starts in the project that has its name, unless one was picked', async () => {
  const { work } = setup({ teams: [{ key: 'WEB', name: 'website ', workspaceId: 'ws-acme' }, { key: 'WEB', name: 'App', workspaceId: 'ws-side' }] })
  const found = await work.find(issue('WEB-1'))
  assert.deepEqual([found.project.name, found.teamProjectId], ['Website', 'r-site'])
  assert.equal((await work.find({ ...issue('WEB-1'), workspace: 'ws-side' })).project.name, 'App')
  assert.equal((await work.find(issue('ENG-1'))).project, null)
  await work.pick({ ...issue('WEB-1'), projectId: 'r-app', scope: 'team' })
  assert.equal((await work.find(issue('WEB-2'))).project.name, 'App')
})

test('names no project when two have the team’s name', async () => {
  REPOS.push({ id: 'r-app-2', kind: 'git', displayName: 'app' })
  try {
    const { work } = setup({ teams: [{ key: 'APP', name: 'App', workspaceId: 'ws-acme' }] })
    assert.equal((await work.find(issue('APP-1'))).project, null)
  } finally {
    REPOS.pop()
  }
})

test('a label with the name of a project decides before the team', async () => {
  const { work } = setup({ teams: [{ key: 'WEB', name: 'Website', workspaceId: 'ws-acme' }] })
  const found = async (key, labels) => {
    const { project, teamProjectId, byLabel, pickFor } = await work.find(issue(key, undefined, { labels }))
    return [project?.name ?? null, teamProjectId, byLabel, pickFor]
  }
  assert.deepEqual(await found('WEB-1', ['Bug', ' app']), ['App', 'r-site', true, 'issue'])
  assert.deepEqual(await found('WEB-1', ['Bug', 'Notes']), ['Website', 'r-site', false, 'issue'])
  assert.deepEqual(await found('ENG-1', ['App']), ['App', null, true, 'issue'])
  await work.pick({ ...issue('ENG-1'), projectId: 'r-site', scope: 'team' })
  assert.deepEqual(await found('ENG-1', ['App']), ['App', 'r-site', true, 'issue'])
  assert.deepEqual(await found('ENG-1', []), ['Website', 'r-site', false, 'issue'])
})

test('a pick for the issue decides before its label, and the label before a pick for its parent', async () => {
  const { work } = setup({ children: { 'ENG-20': ['ENG-21'], 'ENG-30': new LinearError('error', 'offline') } })
  const project = async (key, labels) => (await work.find(issue(key, undefined, { labels }))).project?.name ?? null
  await work.pick({ ...issue('ENG-20'), projectId: 'r-site', scope: 'issue' })
  assert.deepEqual([await project('ENG-20', ['App']), await project('ENG-21', ['App']), await project('ENG-21', [])], ['Website', 'App', 'Website'])
  await work.pick({ ...issue('ENG-30'), projectId: 'r-site', scope: 'issue' })
  assert.deepEqual([await project('ENG-31', ['App']), await project('ENG-31', [])], ['App', null])
})

test('names no project when labels name two, and asks for this issue only', async () => {
  const { work } = setup()
  const found = async (labels) => {
    const { project, byLabel, pickFor } = await work.find(issue('ENG-9', undefined, { labels }))
    return [project?.name ?? null, byLabel, pickFor]
  }
  assert.deepEqual(await found(['App', 'Website']), [null, false, 'issue'])
  assert.deepEqual(await found(['App', 'app']), ['App', true, 'issue'])
  REPOS.push({ id: 'r-app-2', kind: 'git', displayName: 'app' })
  try {
    assert.deepEqual(await found(['App']), [null, false, 'issue'])
  } finally {
    REPOS.pop()
  }
  await work.pick({ ...issue('ENG-9'), projectId: 'r-site', scope: 'issue' })
  assert.deepEqual(await found(['App', 'Website']), ['Website', true, 'issue'])
  assert.deepEqual(await found(['App']), ['Website', false, 'issue'])
})

test('asks again when the picked project is gone from Orca', async () => {
  const site = REPOS[1]
  const { work } = setup({ children: { 'WEB-20': ['WEB-21'] }, teams: [{ key: 'WEB', name: 'App', workspaceId: 'ws-acme' }] })
  const found = async (key) => {
    const { project, pickFor } = await work.find(issue(key))
    return [project?.name ?? null, pickFor]
  }
  await work.pick({ ...issue('WEB-20'), projectId: 'r-site', scope: 'issue' })
  await work.pick({ ...issue('ENG-1'), projectId: 'r-site', scope: 'team' })
  assert.deepEqual([await found('WEB-21'), await found('ENG-1')], [['Website', 'issue'], ['Website', 'issue']])
  REPOS.splice(1, 1)
  try {
    assert.deepEqual([await found('WEB-20'), await found('WEB-21'), await found('WEB-1')], [[null, 'issue'], [null, 'issue'], ['App', 'issue']])
    assert.deepEqual(await found('ENG-1'), [null, 'team'])
    await work.pick({ ...issue('WEB-20'), projectId: 'r-app', scope: 'issue' })
    assert.deepEqual(await found('WEB-21'), ['App', 'issue'])
  } finally {
    REPOS.splice(1, 0, site)
  }
})

test('names no project when a parent that decides it cannot be read', async () => {
  const { work } = setup({ children: { 'ENG-20': new LinearError('error', 'offline'), 'ENG-30': new LinearError('not-found', 'deleted') } })
  await work.pick({ ...issue('ENG-9'), projectId: 'r-app', scope: 'team' })
  await work.pick({ ...issue('ENG-30'), projectId: 'r-site', scope: 'issue' })
  assert.equal((await work.find(issue('ENG-21'))).project.name, 'App')
  await work.pick({ ...issue('ENG-20'), projectId: 'r-site', scope: 'issue' })
  const found = await work.find(issue('ENG-21'))
  assert.deepEqual([found.project, found.teamProjectId], [null, 'r-app'])
})

test('names no project when the parent’s list of sub-issues was cut off', async () => {
  const { work } = setup({ children: { 'ENG-40': { keys: ['ENG-41'], more: true } } })
  await work.pick({ ...issue('ENG-9'), projectId: 'r-app', scope: 'team' })
  await work.pick({ ...issue('ENG-40'), projectId: 'r-site', scope: 'issue' })
  assert.equal((await work.find(issue('ENG-41'))).project.name, 'Website')
  assert.equal((await work.find(issue('ENG-99'))).project, null)
})

test('a sub-issue added later follows its parent', async () => {
  const clock = { now: 0 }
  const children = { 'ENG-20': ['ENG-21'] }
  const { work } = setup({ children, clock })
  await work.pick({ ...issue('ENG-9'), projectId: 'r-app', scope: 'team' })
  await work.pick({ ...issue('ENG-20'), projectId: 'r-site', scope: 'issue' })
  assert.equal((await work.find(issue('ENG-22'))).project.name, 'App')
  children['ENG-20'] = ['ENG-21', 'ENG-22']
  clock.now = 61_000
  assert.equal((await work.find(issue('ENG-22'))).project.name, 'Website')
})

test('opens only workspaces that exist', async () => {
  const { work, opened } = setup()
  await assert.rejects(work.open({ workspaceId: 'gone' }), (e) => e.kind === 'invalid')
  await work.open({ workspaceId: 'main' })
  assert.deepEqual(opened, [['workspace.open', { workspaceId: 'main' }]])
})

test('knows the issue linked to a workspace', async () => {
  const { work } = setup()
  assert.equal(await work.linkedIssue('by-link'), 'ENG-6')
  assert.equal(await work.linkedIssue('identity:wt2:local:by-link'), 'ENG-6')
  assert.equal(await work.linkedIssue('main'), null)
  assert.equal(await work.linkedIssue(undefined), null)
})
