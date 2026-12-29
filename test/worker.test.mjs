import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DEFAULT_AGENT, DEFAULT_PROMPT } from '../src/start-work.mjs'
import activate, { deactivate } from '../worker.mjs'
import { fakeSecrets, fakeSettings, fakeStorage } from './fakes.mjs'
import { cliRow } from './fixtures.mjs'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))

function fakeOrca() {
  const handlers = new Map()
  const commands = new Map()
  const calls = []
  const orca = {
    panels: { handle: (name, fn) => (handlers.set(name, fn), { dispose() {} }), post: (event, payload) => calls.push(['post', event, payload]) },
    commands: { register: (id, fn) => (commands.set(id, fn), { dispose() {} }) },
    events: { on: () => ({ dispose() {} }) },
    settings: fakeSettings(),
    secrets: fakeSecrets(),
    storage: fakeStorage(),
    host: { call: async (method, params) => (calls.push([method, params]), method === 'workspace.readContext' ? null : { ok: true }) },
    log: () => {}
  }
  return { orca, handlers, commands, calls }
}

// The CLI answered with made-up data; no process runs.
const run = async (args) => {
  if (args[1] === 'team') return { teams: [{ id: 'team-eng', key: 'ENG', name: 'Engineering', workspace: { id: 'ws-acme', name: 'acme' } }] }
  if (args[1] === 'list-issues') return { issues: [cliRow(), cliRow({ identifier: 'ENG-2', priority: 1 })], meta: {} }
  return {}
}

test('answers every panel request', () => {
  const { orca, handlers } = fakeOrca()
  activate(orca, { run, poll: false, fixtures: null })
  deactivate()
  assert.deepEqual([...handlers.keys()].sort(), [
    'app.state', 'avatar', 'focus.get', 'issue.comment', 'issue.get', 'issue.update', 'issues.list', 'issues.search',
    'keys.add', 'keys.remove', 'projects.list', 'tab.here', 'tab.size', 'team.meta', 'teams.list', 'work.find', 'work.open', 'work.pick', 'work.start'
  ])
})

test('a fresh My issues list updates the status bar', async () => {
  const { orca, handlers, calls } = fakeOrca()
  activate(orca, { run, poll: false, fixtures: null })
  await handlers.get('issues.list')({ view: 'mine', workspace: 'all' })
  await new Promise((r) => setImmediate(r))
  deactivate()
  const update = calls.find((c) => c[0] === 'statusBar.update')
  assert.equal(update[1].text, '2 in progress · 1 urgent')
})

test('my issues say what blocks them once it was read', async () => {
  const { orca, handlers, calls } = fakeOrca()
  const todo = { state: { id: 's-todo', name: 'Todo', type: 'unstarted', color: null } }
  const mine = [cliRow(todo), cliRow({ identifier: 'ENG-2' })]
  const blocked = { relationship: 'blockedBy', relatedIssue: { identifier: 'ENG-2', title: 'Made-up issue' } }
  const linear = async (args) => (args[1] === 'list-issues' ? { issues: mine, meta: {} } : args[1] === 'issue' ? { issue: mine[0], children: [], relations: args[2] === 'ENG-1' ? [blocked] : [], meta: {} } : run(args))
  activate(orca, { run: linear, poll: false, fixtures: null })
  const list = async (view) => handlers.get('issues.list')({ view, workspace: 'all' })
  assert.equal((await list('mine')).issues[0].waiting.state, 'checking')
  for (let i = 0; i < 100 && !calls.some((c) => c[1] === 'issues.changed'); i++) await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual((await list('mine')).issues.map((i) => i.waiting), [{ state: 'blocked', by: [{ key: 'ENG-2', title: 'Made-up issue' }], parent: null }, { state: 'started', by: [], parent: null }])
  assert.deepEqual((await list('ready')).issues, [])
  deactivate()
})

test('the manifest: panel, status bar item, settings and access', () => {
  assert.equal(manifest.publisher, undefined)
  assert.equal(manifest.id.startsWith('orca-'), false)
  assert.match(manifest.description, /Not affiliated with Linear/)
  assert.deepEqual(manifest.contributes.panels.map((p) => p.entry), ['panel/index.html'])
  assert.deepEqual(manifest.contributes.customEditors.map((e) => [e.entry, e.filenames]), [['panel/tab.html', ['Linear Issues']]])
  assert.deepEqual(manifest.contributes.events, [{ on: 'workspace.changed' }])
  assert.deepEqual(manifest.contributes.commands.map((c) => c.id), ['open-tab'])
  assert.deepEqual(manifest.contributes.statusBarItems.map((i) => i.id), ['linear'])
  assert.deepEqual(manifest.capabilities.map((c) => c.kind).sort(), ['notifications:show', 'secrets:own', 'settings:own', 'storage:own', 'workspace:read', 'workspace:write'])
  const settings = Object.fromEntries(manifest.contributes.settings.map((s) => [s.key, s]))
  assert.deepEqual(settings.backend.enum, ['auto', 'cli', 'api'])
  assert.equal(settings.notifyAssigned.default, false)
  assert.equal(settings.startPrompt.default, DEFAULT_PROMPT)
  assert.equal(settings.startAgent.default, DEFAULT_AGENT)
  assert.equal(settings.refreshMinutes.default, 5)
  assert.equal(settings.onHoldStatuses.default, 'On hold')
  assert.equal(manifest.contributes.statusBarItems[0].command, 'open-tab')
  assert.deepEqual(manifest.contributes.keybindings, [{ command: 'open-tab', key: 'Mod+Alt+L' }])
})
