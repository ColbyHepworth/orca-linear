import { MINE, expect, test } from './panel.mjs'

test('groups my issues by status, urgent first, with finished work closed', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await expect(panel.footer).toContainText('Updated just now')
})

test('a row names the larger issue that an issue is part of, and other rows have no such line', async ({ panel }) => {
  for (const key of ['ENG-2', 'ENG-7']) panel.linear.find(key).parent = { key: 'ENG-9', title: 'Keep the order of the queue' }
  panel.linear.find('ENG-1').parent = null
  await panel.open({ ui: { collapsed: { 'completed:done': false } } })
  for (const key of ['ENG-2', 'ENG-7']) await expect(panel.row(key).locator('.part-of')).toHaveText('Part ofENG-9Keep the order of the queue')
  await expect(panel.main.locator('.part-of')).toHaveCount(2)
})

test('a group opens and closes, and stays that way', async ({ panel }) => {
  await panel.open()
  await panel.button('Todo').click()
  await panel.button('Done').click()
  await panel.shows([['In Progress 2', 'ENG-1', 'ENG-2'], ['In Review 1', 'ENG-3'], ['Todo 2'], ['Backlog 1', 'LAB-6'], ['Done 1', 'ENG-7'], ['Canceled 1']])
  await expect.poll(() => panel.lastSaved('ui')?.collapsed).toEqual({ 'unstarted:todo': true, 'completed:done': false })
})

test('opens on the saved view, filters and closed groups', async ({ panel }) => {
  await panel.open({ ui: { view: 'backlog', workspace: 'ws-acme', team: 'team-eng', project: 'proj-sync', collapsed: { 'backlog:backlog': true } } })
  await panel.shows([['Backlog 1']])
  await expect(panel.tab('Backlog')).toHaveAttribute('aria-selected', 'true')
  await expect(panel.team).toContainText('Engineering')
  await expect(panel.chip('Offline sync')).toBeVisible()
})

test('a saved workspace that is gone falls back to all of them', async ({ panel }) => {
  await panel.open({ ui: { workspace: 'ws-gone' } })
  await panel.shows(MINE)
  await expect(panel.team).toContainText('All teams')
  await panel.team.click()
  await expect(panel.item('All workspaces').locator('.check')).toBeVisible()
})

test('a saved team that is gone falls back to all of them', async ({ panel }) => {
  await panel.open({ ui: { team: 'team-gone', project: 'proj-sync' } })
  await panel.shows(MINE)
  await expect(panel.team).toContainText('All teams')
  await expect.poll(() => panel.lastSaved('ui')).toMatchObject({ team: null, project: null })
})

test('a row shows labels, project, cycle, estimate and when it is due', async ({ panel }) => {
  await panel.open()
  await expect(panel.row('ENG-1')).toContainText('Retry queued writes')
  await expect(panel.row('ENG-1').locator('.meta > *')).toHaveText(['Bug', 'Offline sync', 'Cycle 24', '3', 'Tomorrow'])
  await expect(panel.row('ENG-2').locator('.meta > *')).toHaveText(['Bug', 'UX', 'Infra', '+2'])
  await expect(panel.row('ENG-4').locator('.tag.overdue')).toHaveText('Yesterday')
  await expect(panel.row('ENG-1').locator('.tag.soon')).toHaveText('Tomorrow')
})

test('each view shows its own issues', async ({ panel }) => {
  await panel.open()
  await panel.tab('Backlog').click()
  await panel.shows([['Backlog 3', 'ENG-20', 'ENG-21', 'LAB-6']])
  await panel.tab('Created').click()
  await panel.shows([['In Progress 1', 'ENG-2'], ['Backlog 1', 'ENG-20']])
  await panel.tab('My issues').click()
  await panel.shows(MINE)
  await expect.poll(() => panel.lastSaved('ui')?.view).toBe('mine')
})

test('triage is offered only for a team that has it', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await expect(panel.tab('Triage')).toHaveCount(0)
  await panel.pickTeam('Engineering')
  await panel.tab('Triage').click()
  await panel.shows([['Triage 1', 'ENG-22']])
  await panel.pickTeam('All teams')
  await expect(panel.tab('Triage')).toHaveAttribute('aria-selected', 'true')
})

test('the cycle shows its dates and progress', async ({ panel }) => {
  await panel.open()
  await panel.tab('Cycle').click()
  const card = panel.main.locator('.cycle-card')
  await expect(card).toContainText('Cycle 24')
  await expect(card).toContainText('Mar 5 → Mar 19 · 9 days left')
  await expect(card).toContainText('20% done')
  await expect(card.locator('.legend > span')).toHaveText(['1 done', '3 started', '1 to do'])
  await panel.shows([['In Progress 2', 'ENG-1', 'ENG-23'], ['In Review 1', 'ENG-3'], ['Todo 1', 'ENG-4'], ['Done 1']])
})

test('the cycle without an API key leads to the settings', async ({ panel }) => {
  panel.answer('issues.list', (input, next) => (input.view === 'cycle' ? { error: { kind: 'unsupported', message: 'Needs a key.' } } : next()))
  await panel.open()
  await panel.tab('Cycle').click()
  await expect(panel.main).toContainText('The cycle needs a Linear API key')
  await panel.button('Add an API key').click()
  await expect(panel.page.getByRole('textbox', { name: 'Linear API key' })).toBeVisible()
})

test('team, project and workspace filters narrow the list', async ({ panel }) => {
  await panel.open()
  await panel.pickTeam('Engineering')
  await panel.shows([['In Progress 2', 'ENG-1', 'ENG-2'], ['In Review 1', 'ENG-3'], ['Todo 1', 'ENG-4'], ['Done 1']])
  await panel.chip('Project').click()
  await panel.item('Billing').click()
  await panel.shows([['In Progress 0'], ['Todo 1', 'ENG-4']])

  await panel.pickTeam('home-lab')
  await panel.shows([['In Progress 0'], ['Todo 0'], ['Backlog 1', 'LAB-6']])
  await expect(panel.team).toContainText('All teams')
  await expect(panel.team).toContainText('home-lab')
  await expect(panel.chip('Project')).toBeVisible()
  await expect.poll(() => panel.lastSaved('ui')).toMatchObject({ workspace: 'ws-home', team: null, project: null })
})

test('a team offers only its own projects', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.pickTeam('Design')
  await panel.shows([['In Progress 0'], ['Todo 1', 'DES-5'], ['Canceled 1']])
  await panel.chip('Project').click()
  await expect(panel.menu.getByRole('menuitem')).toHaveText(['All projects', 'Billing'])
})

test('typing filters by title, label, project and key', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.search.fill('bug sync')
  await panel.shows([['In Progress 1', 'ENG-1']])
  await panel.search.fill('des-5')
  await panel.shows([['Todo 1', 'DES-5']])
  await panel.search.fill('nothing like it')
  await expect(panel.main).toContainText('No issues match')
})

test('Enter searches all of Linear, and closing the results brings the list back', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.search.fill('sync')
  await panel.search.press('Enter')
  await panel.shows([['Results for “sync” 1', 'ENG-23']])
  await panel.button('Results for').click()
  await panel.shows(MINE)
  await expect(panel.search).toHaveValue('')
})

test('the row under the filtered list searches too', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.search.fill('the')
  await panel.button('Search all of Linear for “the”').click()
  await panel.shows([['Results for “the” 9', 'ENG-3', 'ENG-4', 'DES-5', 'LAB-6', 'ENG-7', 'DES-8', 'ENG-9', 'ENG-23', 'ENG-24']])
})

test('a search that fails keeps the list and says why', async ({ panel }) => {
  panel.fail('issues.search', 'Linear asked to slow down.')
  await panel.open()
  await panel.shows(MINE)
  await panel.search.fill('sync')
  await panel.search.press('Enter')
  await expect(panel.toast).toHaveText('Linear asked to slow down.')
  await panel.shows([['In Progress 1', 'ENG-1']])
})

for (const [view, words] of [['My issues', 'Nothing assigned to you'], ['Cycle', 'Nothing in the current cycle'], ['Backlog', 'The backlog is empty'], ['Created', 'You have not created issues']]) {
  test(`an empty view says so: ${view}`, async ({ panel }) => {
    panel.linear.issues.length = 0
    await panel.open({ ui: { view: 'triage' } })
    await expect(panel.main).toContainText('Triage is clear')
    await panel.tab(view).click()
    await expect(panel.main).toContainText(words)
  })
}

test('a list that fails says why and can be tried again', async ({ panel }) => {
  panel.fail('issues.list', 'The line is down.')
  await panel.open()
  await expect(panel.main).toContainText('Linear did not answer')
  await expect(panel.main).toContainText('The line is down.')
  panel.answers.clear()
  await panel.button('Try again').click()
  await panel.shows(MINE)
})

for (const [kind, words] of [['no-cli', 'Orca’s command line tool was not found'], ['not-connected', 'Linear is not connected']]) {
  test(`a missing connection leads to the settings: ${kind}`, async ({ panel }) => {
    panel.fail('issues.list', 'Made-up reason.', kind)
    await panel.open()
    await expect(panel.main).toContainText(words)
    await panel.main.getByRole('button', { name: 'Connection' }).click()
    await expect(panel.main).toContainText('Linear workspaces')
  })
}

test('says that it is loading until the first list is there', async ({ panel }) => {
  const release = panel.hold('issues.list')
  await panel.open()
  await expect(panel.footer).toContainText('Loading from Linear…')
  await expect(panel.main.locator('.skel')).toHaveCount(9)
  release()
  await panel.shows(MINE)
})

test('says when Linear sent only part of the list', async ({ panel }) => {
  panel.answer('issues.list', async (_, next) => ({ ...(await next()), partial: true }))
  await panel.open()
  await expect(panel.main).toContainText('Linear sent part of this list.')
  await expect(panel.footer).toContainText('Some issues not shown')
})

test('shows the stored list at once and the newer one when it arrives', async ({ panel }) => {
  await panel.handlers['issues.list']({ view: 'mine' })
  panel.store.invalidate()
  panel.linear.issues.splice(1, 1)
  const list = panel.linear.selector.listIssues
  let release
  const held = new Promise((resolve) => (release = resolve))
  panel.linear.selector.listIssues = async (...args) => (await held, list(...args))
  await panel.open()
  await panel.shows(MINE)
  await expect(panel.footer).toContainText('Refreshing')
  release()
  await panel.shows([['In Progress 1', 'ENG-1'], ...MINE.slice(1)])
  await expect(panel.footer).not.toContainText('Refreshing')
})

test('an answer for a view that was left does not replace the new one', async ({ panel }) => {
  const release = panel.hold('issues.list', (input) => input.view === 'backlog')
  await panel.open()
  await panel.shows(MINE)
  await panel.tab('Backlog').click()
  await panel.tab('Created').click()
  const created = [['In Progress 1', 'ENG-2'], ['Backlog 1', 'ENG-20']]
  await panel.shows(created)
  release()
  await panel.answered('issues.list', (input) => input.view === 'backlog')
  await panel.shows(created)
})

test('a refresh that fails keeps the list and warns below it', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.emit('issues.failed', { key: 'mine|all||', message: 'Linear is slow.', kind: 'error' })
  await expect(panel.footer).toContainText('Linear is slow.')
  await panel.shows(MINE)
})

test('losing the connection replaces the list', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.emit('issues.failed', { key: 'mine|all||', message: 'Orca has no Linear connection.', kind: 'not-connected' })
  await expect(panel.main).toContainText('Linear is not connected')
})

test('the refresh button asks Linear again', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  panel.linear.find('ENG-3').title = 'Cut the start time by half'
  await panel.button('Refresh').click()
  await expect(panel.row('ENG-3')).toContainText('Cut the start time by half')
  expect(panel.inputs('issues.list').at(-1).force).toBe(true)
})

test('the issue of this workspace is on top and opens', async ({ panel }) => {
  panel.focus = { workspaceId: 'orca-1', branch: 'refs/heads/pat/eng-3-start-time', displayName: 'start-time' }
  await panel.open()
  await panel.back.click()
  await expect(panel.focusStrip).toContainText('ENG-3')
  await expect(panel.focusStrip).toContainText('Cut the start time')
  await expect(panel.row('ENG-3')).toHaveAttribute('title', 'ENG-3 · the issue of this workspace')
  await panel.focusStrip.click()
  await expect(panel.title).toHaveText('Cut the start time')
  await expect(panel.focusStrip).toBeHidden()
})

test('the issue of this workspace follows Orca', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await expect(panel.focusStrip).toBeHidden()
  panel.focus = { workspaceId: 'orca-2', branch: 'feat/anything', displayName: 'Show a conflict banner' }
  await panel.emit('workspace.changed')
  await panel.back.click()
  await expect(panel.focusStrip).toContainText('ENG-2')
  panel.focus = null
  await panel.emit('workspace.changed')
  await expect(panel.focusStrip).toBeHidden()
})

test('the list keeps its place while an issue is open', async ({ panel }) => {
  await panel.page.setViewportSize({ width: 380, height: 320 })
  await panel.open()
  await panel.shows(MINE)
  await panel.row('LAB-6').scrollIntoViewIfNeeded()
  const place = await panel.main.evaluate((el) => el.scrollTop)
  expect(place).toBeGreaterThan(0)
  await panel.openIssue('LAB-6')
  await panel.back.click()
  await panel.shows(MINE)
  expect(await panel.main.evaluate((el) => el.scrollTop)).toBe(place)
})

// The panel is lower here than the rows it shows while loading, so nothing else brings it back up.
test('another view and another filter start at the top', async ({ panel }) => {
  await panel.page.setViewportSize({ width: 380, height: 300 })
  panel.answer('issues.list', async (input, next) => {
    const result = await next()
    return { ...result, issues: Array.from({ length: 40 }, () => result.issues[0]) }
  })
  await panel.open()
  const rows = panel.page.locator('.row')
  const place = () => panel.main.evaluate((el) => el.scrollTop)
  for (const [change, first] of [
    [() => panel.pickTeam('Engineering'), 'ENG-1'],
    [() => panel.tab('Backlog').click(), 'ENG-20']
  ]) {
    await expect(rows).toHaveCount(40)
    await panel.main.evaluate((el) => (el.scrollTop = 900))
    const asked = panel.done.filter((r) => r.name === 'issues.list').length
    await change()
    await expect.poll(() => panel.done.filter((r) => r.name === 'issues.list').length).toBeGreaterThan(asked)
    await expect(rows).toHaveCount(40)
    await expect(rows.first()).toContainText(first)
    expect(await place()).toBeLessThan(100)
  }
})

test('people’s pictures arrive later, each asked for once', async ({ panel }) => {
  await panel.open({ ui: { view: 'cycle' } })
  await expect(panel.row('ENG-23').locator('.avatar img')).toBeVisible()
  await expect(panel.row('ENG-1').locator('.avatar')).toHaveText('PE')
  await panel.openIssue('ENG-23')
  await expect(panel.main.locator('.props .avatar img')).toBeVisible()
  expect(panel.inputs('avatar')).toHaveLength(1)
})
