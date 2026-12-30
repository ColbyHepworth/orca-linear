import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LinearError } from '../src/errors.mjs'
import { createStartProjects } from '../src/start-projects.mjs'
import { createStartWork } from '../src/start-work.mjs'
import { fakeStorage } from './fakes.mjs'

const worktree = (id, extra = {}) => ({ id, repoId: 'r-app', identity: { key: `wt2:local:${id}` }, displayName: id, branch: `refs/heads/${id}`, isMainWorktree: false, linkedLinearIssue: null, linkedLinearIssueOrganizationUrlKey: null, ...extra })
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

function setup({ settings = {}, stored = {}, create = async () => LAUNCHED, fail = [], clock = { now: 0 }, teams = [] } = {}) {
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
  const now = () => clock.now
  const storage = fakeStorage(stored)
  const work = createStartWork({ host, run, now, setting: async (key) => settings[key], teams: async () => [{ key: 'ENG', name: 'Engineering', workspaceId: 'ws-acme' }, { key: 'OPS', name: 'Operations', workspaceId: 'ws-acme' }, ...teams], projects: createStartProjects({ storage }) })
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
  assert.ok(args.includes('--no-parent'))
  assert.ok(!args.includes('--activate'), 'the new chat opens in the background')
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

test('a pick counts for every issue of its team, and for no other team', async () => {
  const { work } = setup()
  const project = async (key, workspace = 'ws-acme') => (await work.find({ ...issue(key), workspace })).project?.name ?? null
  assert.equal(await project('ENG-9'), null)
  await work.pick({ ...issue('ENG-9'), projectId: 'r-app' })
  assert.deepEqual([await project('ENG-9'), await project('ENG-2')], ['App', 'App'])
  assert.deepEqual([await project('OPS-9'), await project('ENG-9', 'ws-side')], [null, null])
  await work.pick({ ...issue('ENG-2'), projectId: 'r-site' })
  assert.equal(await project('ENG-9'), 'Website')
})

test('a pick that an earlier version stored for one issue no longer counts', async () => {
  const { work } = setup({ stored: { startProjects: { 'ws-acme|ENG-20': 'r-site', 'ws-acme|OPS-20': 'r-site', 'ws-acme|ENG': 'r-app' } } })
  const project = async (key) => (await work.find(issue(key))).project?.name ?? null
  assert.deepEqual([await project('ENG-20'), await project('ENG-21'), await project('OPS-20')], ['App', 'App', null])
})

test('a team starts in the project that has its name, unless one was picked', async () => {
  const { work } = setup({ teams: [{ key: 'WEB', name: 'website ', workspaceId: 'ws-acme' }, { key: 'WEB', name: 'App', workspaceId: 'ws-side' }] })
  assert.equal((await work.find(issue('WEB-1'))).project.name, 'Website')
  assert.equal((await work.find({ ...issue('WEB-1'), workspace: 'ws-side' })).project.name, 'App')
  assert.equal((await work.find(issue('ENG-1'))).project, null)
  await work.pick({ ...issue('WEB-1'), projectId: 'r-app' })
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
    const { project, byLabel } = await work.find(issue(key, undefined, { labels }))
    return [project?.name ?? null, byLabel]
  }
  assert.deepEqual(await found('WEB-1', ['Bug', ' app']), ['App', true])
  assert.deepEqual(await found('WEB-1', ['Bug', 'Notes']), ['Website', false])
  assert.deepEqual(await found('ENG-1', ['App']), ['App', true])
  await work.pick({ ...issue('ENG-1'), projectId: 'r-site' })
  assert.deepEqual(await found('ENG-1', ['App']), ['App', true])
  assert.deepEqual(await found('ENG-1', []), ['Website', false])
})

test('names no project when labels fit two, whatever the team’s project is', async () => {
  const { work } = setup()
  const found = async (labels) => {
    const { project, byLabel } = await work.find(issue('ENG-9', undefined, { labels }))
    return [project?.name ?? null, byLabel]
  }
  assert.deepEqual(await found(['App', 'Website']), [null, true])
  assert.deepEqual(await found(['App', 'app']), ['App', true])
  REPOS.push({ id: 'r-app-2', kind: 'git', displayName: 'app' })
  try {
    assert.deepEqual(await found(['App']), [null, true])
  } finally {
    REPOS.pop()
  }
  await work.pick({ ...issue('ENG-9'), projectId: 'r-site' })
  assert.deepEqual(await found(['App', 'Website']), [null, true])
})

test('asks again when the picked project is gone from Orca, also when another has the team’s name', async () => {
  const site = REPOS[1]
  const { work } = setup({ teams: [{ key: 'WEB', name: 'App', workspaceId: 'ws-acme' }] })
  const project = async () => (await work.find(issue('WEB-1'))).project?.name ?? null
  await work.pick({ ...issue('WEB-1'), projectId: 'r-site' })
  assert.equal(await project(), 'Website')
  REPOS.splice(1, 1)
  try {
    assert.equal(await project(), null)
    assert.equal((await work.find(issue('WEB-1'))).byLabel, false)
    await work.pick({ ...issue('WEB-1'), projectId: 'r-app' })
    assert.equal(await project(), 'App')
  } finally {
    REPOS.splice(1, 0, site)
  }
})

test('opens only workspaces that exist', async () => {
  const { work, opened } = setup()
  await assert.rejects(work.open({ workspaceId: 'gone' }), (e) => e.kind === 'invalid')
  await work.open({ workspaceId: 'main' })
  assert.deepEqual(opened, [['workspace.open', { workspaceId: 'main' }]])
})

test('knows the issue linked to a workspace, and its project', async () => {
  const { work } = setup()
  assert.deepEqual(await work.workspace('by-link'), { issue: 'ENG-6', projectId: 'r-app' })
  assert.deepEqual(await work.workspace('identity:wt2:local:by-link'), { issue: 'ENG-6', projectId: 'r-app' })
  assert.deepEqual(await work.workspace('main'), { issue: null, projectId: 'r-app' })
  assert.equal(await work.workspace('gone'), null)
  assert.equal(await work.workspace(undefined), null)
})

// WEB has the name of a project, and nothing says yet where ENG and OPS start.
const WEB = { key: 'WEB', name: 'website', workspaceId: 'ws-acme' }
const listed = (team, labels, workspace = 'ws-acme') => ({ workspace: { id: workspace }, team: { key: team }, labels: labels.map((name) => ({ name })) })
const teamIn = async (work, project, issues) => (await work.teamOfProject(project, issues))?.key ?? null

test('a project has the team with its name, unless that team starts elsewhere', async () => {
  const { work } = setup({ teams: [WEB] })
  assert.deepEqual([await teamIn(work, 'r-site'), await teamIn(work, 'r-app'), await teamIn(work, 'r-notes'), await teamIn(work, 'gone')], ['WEB', null, null, null])
  await work.pick({ ...issue('WEB-1'), projectId: 'r-app' })
  assert.deepEqual([await teamIn(work, 'r-site'), await teamIn(work, 'r-app')], [null, 'WEB'])
})

test('a project has the team it was picked for, and none when that is more than one', async () => {
  const { work } = setup({ stored: { startProjects: { 'ws-acme|ENG-20': 'r-site' } } })
  assert.equal(await teamIn(work, 'r-site'), null)
  await work.pick({ ...issue('OPS-1'), projectId: 'r-app' })
  assert.equal(await teamIn(work, 'r-app', [listed('ENG', ['App'])]), 'OPS')
  await work.pick({ ...issue('ENG-1'), projectId: 'r-app' })
  assert.equal(await teamIn(work, 'r-app', [listed('ENG', ['App'])]), null)
})

test('otherwise a project has the team of the issues that a label sends there', async () => {
  const { work } = setup()
  assert.equal(await teamIn(work, 'r-app', [listed('ENG', ['Bug']), listed('OPS', ['Bug', ' app']), listed('OPS', ['App'])]), 'OPS')
  assert.equal(await teamIn(work, 'r-site', [listed('ENG', ['Website']), listed('OPS', ['Website'])]), null)
  assert.equal(await teamIn(work, 'r-site', [listed('ENG', ['Website'], 'ws-gone')]), null)
})

test('remembers the team that a label gave, until the label gives another', async () => {
  const { work } = setup()
  assert.equal(await teamIn(work, 'r-app', [listed('OPS', ['App'])]), 'OPS')
  assert.equal(await teamIn(work, 'r-app', []), 'OPS')
  assert.equal(await teamIn(work, 'r-site', []), null)
  assert.equal(await teamIn(work, 'r-app', [listed('ENG', ['App'])]), 'ENG')
  assert.equal(await teamIn(work, 'r-app', []), 'ENG')
})

test('asks Orca for its projects only when it meets a new one', async () => {
  const { work, runs } = setup({ teams: [WEB] })
  for (const project of ['r-site', 'r-app', 'r-notes', 'r-site']) await teamIn(work, project)
  assert.equal(runs.filter((r) => r.name === 'repo list').length, 1)
})
