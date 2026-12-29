import assert from 'node:assert/strict'
import { test } from 'node:test'
import { branchFor, dueState, focusedKey, groupIssues, keyFromBranch, issueInLink, sortIssues, statusBarView, matchesText, isOpen } from '../src/model.mjs'
import { issue } from './fixtures.mjs'

const NOW = Date.parse('2026-03-10T12:00:00Z')
const DAY = 86_400_000

test('sorts urgent first and no priority last, then most recently updated', () => {
  const list = [
    issue({ key: 'A-1', priority: 0, updatedAt: '2026-03-09T00:00:00Z' }),
    issue({ key: 'A-2', priority: 3, updatedAt: '2026-03-01T00:00:00Z' }),
    issue({ key: 'A-3', priority: 1, updatedAt: '2026-02-01T00:00:00Z' }),
    issue({ key: 'A-4', priority: 3, updatedAt: '2026-03-05T00:00:00Z' })
  ]
  assert.deepEqual(sortIssues(list).map((i) => i.key), ['A-3', 'A-4', 'A-2', 'A-1'])
})

test('groups by the team states, in Linear order, with recent done work collapsed', () => {
  const list = [
    issue({ key: 'A-1', state: { name: 'Backlog', type: 'backlog' } }),
    issue({ key: 'A-2', state: { name: 'In Review', type: 'started' } }),
    issue({ key: 'A-3', state: { name: 'In Progress', type: 'started' } }),
    issue({ key: 'A-4', state: { name: 'Todo', type: 'unstarted' } }),
    issue({ key: 'A-5', state: { name: 'Done', type: 'completed' }, updatedAt: new Date(NOW - 2 * DAY).toISOString() }),
    issue({ key: 'A-6', state: { name: 'Done', type: 'completed' }, updatedAt: new Date(NOW - 40 * DAY).toISOString() }),
    issue({ key: 'A-7', state: { name: 'Triage', type: 'triage' } }),
    issue({ key: 'A-8', state: { name: 'Canceled', type: 'canceled' }, updatedAt: new Date(NOW - DAY).toISOString() })
  ]
  const groups = groupIssues(list, { now: NOW, completedDays: 14 })
  assert.deepEqual(
    groups.map((g) => [g.name, g.issues.map((i) => i.key), g.collapsed]),
    [
      ['Triage', ['A-7'], false],
      ['In Progress', ['A-3'], false],
      ['In Review', ['A-2'], false],
      ['Todo', ['A-4'], false],
      ['Backlog', ['A-1'], false],
      ['Done', ['A-5'], true],
      ['Canceled', ['A-8'], true]
    ]
  )
})

test('known state positions order groups of one type', () => {
  const list = [issue({ key: 'A-1', state: { name: 'QA', type: 'started' } }), issue({ key: 'A-2', state: { name: 'Doing', type: 'started' } })]
  const groups = groupIssues(list, { now: NOW, positions: { QA: 3, Doing: 1 } })
  assert.deepEqual(groups.map((g) => g.name), ['Doing', 'QA'])
  assert.equal(groups[0].progress < groups[1].progress, true)
})

test('states that always show get a group without issues, in their place', () => {
  const always = [
    { name: 'In Progress', type: 'started', color: '#f2c94c' },
    { name: 'Todo', type: 'unstarted', color: '#e2e2e2' }
  ]
  const list = [issue({ key: 'A-1', state: { name: 'Backlog', type: 'backlog' } }), issue({ key: 'A-2', state: { name: 'todo', type: 'unstarted' } })]
  const read = (issues) => groupIssues(issues, { now: NOW, always }).map((g) => [g.id, g.issues.map((i) => i.key), g.color])
  assert.deepEqual(read(list), [
    ['started:in progress', [], '#f2c94c'],
    ['unstarted:todo', ['A-2'], '#e2e2e2'],
    ['backlog:backlog', ['A-1'], groupIssues([list[0]])[0].color]
  ])
  assert.deepEqual(read([]).map(([id]) => id), ['started:in progress', 'unstarted:todo'])
})

test('reads the issue key from a branch name', () => {
  assert.equal(keyFromBranch('pat/eng-123-fix-login'), 'ENG-123')
  assert.equal(keyFromBranch('feature/ENG-7'), 'ENG-7')
  assert.equal(keyFromBranch('eng-42'), 'ENG-42')
  assert.equal(keyFromBranch('main'), null)
  assert.equal(keyFromBranch('release-2026'), 'RELEASE-2026')
  // Known team keys win over anything else that looks like a key.
  assert.equal(keyFromBranch('release-2026/eng-9-x', ['ENG']), 'ENG-9')
  assert.equal(keyFromBranch('release-2026', ['ENG']), null)
  assert.equal(keyFromBranch(null), null)
})

test('due dates: overdue, soon, or nothing', () => {
  assert.equal(dueState('2026-03-09', NOW), 'overdue')
  assert.equal(dueState('2026-03-10', NOW), 'soon')
  assert.equal(dueState('2026-03-12', NOW), 'soon')
  assert.equal(dueState('2026-04-01', NOW), null)
  assert.equal(dueState(null, NOW), null)
})

test('the status bar counts work in progress and open urgent issues', () => {
  assert.equal(statusBarView([]).text, 'Linear')
  assert.equal(statusBarView([issue({ state: { type: 'backlog', name: 'Backlog' }, priority: 2 })]).text, 'Linear')
  const view = statusBarView([
    issue({ state: { type: 'started', name: 'In Progress' } }),
    issue({ state: { type: 'started', name: 'In Review' }, priority: 1 }),
    issue({ state: { type: 'unstarted', name: 'Todo' }, priority: 1 }),
    issue({ state: { type: 'completed', name: 'Done' }, priority: 1 })
  ])
  assert.deepEqual(view, { text: '2 in progress · 2 urgent', icon: 'activity', tone: 'warning', tooltip: 'Linear: 2 issues in progress, 2 urgent issues open' })
  assert.equal(statusBarView([issue({ state: { type: 'started', name: 'In Progress' } })]).text, '1 in progress')
  assert.equal(statusBarView([issue({ state: { type: 'started', name: 'In Progress' } })]).tone, 'neutral')
  assert.equal(statusBarView([issue({ state: { type: 'unstarted', name: 'Todo' }, priority: 1 })]).text, '1 urgent')
})

test('text search matches key, title, labels and project', () => {
  const a = issue({ key: 'ENG-5', title: 'Fix the login page', labels: [{ id: 'l', name: 'Bug', color: '#f00' }], project: { id: 'p', name: 'Auth revamp', color: '#0f0' } })
  assert.equal(matchesText(a, 'eng-5'), true)
  assert.equal(matchesText(a, 'LOGIN'), true)
  assert.equal(matchesText(a, 'bug'), true)
  assert.equal(matchesText(a, 'revamp'), true)
  assert.equal(matchesText(a, 'nothing'), false)
  assert.equal(matchesText(a, ''), true)
})

test('open means not completed, canceled or duplicate', () => {
  assert.equal(isOpen(issue({ state: { type: 'started' } })), true)
  assert.equal(isOpen(issue({ state: { type: 'duplicate' } })), false)
})

test('names a folder and a branch after the title, without the key', () => {
  assert.deepEqual(branchFor('Start a chat on an issue with one press'), { name: 'start-a-chat-on-an-issue-with-one-press', branch: 'feat/start-a-chat-on-an-issue-with-one-press' })
  assert.deepEqual(branchFor("Pat's café: don't lose “edits”", ['Bug']), { name: 'pats-cafe-dont-lose-edits', branch: 'fix/pats-cafe-dont-lose-edits' })
  assert.equal(branchFor('Update everything', ['chore']).branch, 'chore/update-everything')
  assert.equal(branchFor('A title that goes on for much longer than a folder name should').name, 'a-title-that-goes-on-for-much-longer')
  assert.equal(branchFor('同期を直す').name, 'issue')
})

test('a branch name never reads as an issue of a known team', () => {
  const teams = ['STAT', 'DS']
  const names = {
    'Show stat 3 times faster': 'show-stat-times-faster',
    'Follow up on DS 30': 'follow-up-on-ds',
    'Follow up on DS_30 now': 'follow-up-on-ds-now',
    'Follow up on DS\u201130': 'follow-up-on-ds',
    'Follow up on DS-30': 'follow-up-on',
    'Stat 3 4 5th': 'stat',
    'Read UTF-8 in 3 steps': 'read-utf-8-in-3-steps'
  }
  for (const [title, name] of Object.entries(names)) {
    const made = branchFor(title, [], teams)
    assert.equal(made.name, name)
    assert.equal(keyFromBranch(made.branch, teams), null)
  }
})

test('the issue that a link leads to', () => {
  for (const end of ['', '/', '/sync-in-the-background', '?a=1', '#comment-1', '/sync#comment-1']) assert.deepEqual(issueInLink(`https://linear.app/acme/issue/ENG-23${end}`), { org: 'acme', key: 'ENG-23' }, end)
  assert.deepEqual(issueInLink('https://linear.app/Acme/issue/eng-23'), { org: 'acme', key: 'ENG-23' })
  for (const url of ['https://linear.app/acme/project/sync', 'https://linear.app/acme/issue/ENG-23x', 'https://example.com/acme/issue/ENG-23', 'https://linear.app.example.com/acme/issue/ENG-23', 'mailto:a@example.com', null]) assert.equal(issueInLink(url), null, String(url))
})

test('the focused workspace’s issue: its key first, then the listed issue it is named after', () => {
  const issues = [{ key: 'ENG-1', title: 'Made up' }]
  assert.equal(focusedKey({ key: 'ENG-9', name: 'Made up' }, issues), 'ENG-9')
  assert.equal(focusedKey({ key: null, name: 'Made up' }, issues), 'ENG-1')
  assert.equal(focusedKey({ key: null, name: 'main' }, issues), null)
  assert.equal(focusedKey(null, issues), null)
})
