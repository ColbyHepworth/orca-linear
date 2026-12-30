import { MINE, expect, test } from './panel.mjs'

test('shows the whole issue', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await expect(panel.title).toHaveText('Retry queued writes')
  await expect(panel.main.locator('.crumbs .path')).toHaveText('acme›ENG-1')
  await expect(panel.main.locator('.props dt')).toHaveText(['Status', 'Priority', 'Assignee', 'Labels', 'Project', 'Cycle', 'Estimate', 'Due date'])
  await expect(panel.main.locator('.props dd')).toContainText(['In Progress', 'Urgent', 'Pat Example', 'Bug', 'Offline sync', 'Cycle 24 · ends Mar 19', '3 points', 'Tomorrow'])
  await expect(panel.footer).toContainText('esc')
})

test('leaves out what the issue does not have', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('LAB-6')
  await expect(panel.main.locator('.props dt')).toHaveText(['Status', 'Priority', 'Assignee'])
  await expect(panel.main).toContainText('No description.')
  await expect(panel.main.locator('h4')).toHaveText(['Activity'])
})

test('formats the description, and HTML in it stays text', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  const text = panel.main.locator('.part').first()
  await expect(text.getByRole('heading', { name: 'Expected' })).toBeVisible()
  await expect(text.locator('li')).toHaveText(['Order is kept', '☑Nothing is lost'])
  await expect(text.locator('code')).toHaveText('flush()')
  await expect(text).toContainText('<img src=x onerror=alert(1)>')
  await expect(text.locator('img')).toHaveCount(0)
})

test('shows sub-issues, relations, links and comments with their replies', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await expect(panel.main.locator('h4')).toHaveText(['Sub-issues1/2', 'Relations', 'Links1', 'Activity3 comments'])
  await expect(panel.main.locator('.mini')).toContainText(['Steady the flaky reconnect test', 'Keep the order of the queue', 'Sync in the background'])
  await expect(panel.main.locator('.mini .kind')).toHaveText(['Blocks'])
  await expect(panel.main.locator('.attach')).toContainText('Retry with backoff #12')
  await expect(panel.main.locator('.attach')).toContainText('code · Open')
  await expect(panel.main.locator('.comment .who')).toHaveText(['Sam Example2d ago', 'Pat Example3h ago', 'Pat Example30m ago'])
  await expect(panel.main.locator('.comment.reply')).toContainText('I will cap the wait.')
})

test('sub-issues open, and Back returns to the list', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.button('ENG-9').click()
  await expect(panel.title).toHaveText('Keep the order of the queue')
  await panel.back.click()
  await panel.shows(MINE)
})

test('the page of a part names the larger issue, which opens from there', async ({ panel }) => {
  panel.linear.find('ENG-2').parent = { key: 'ENG-9', title: 'Keep the order of the queue' }
  await panel.open()
  await panel.openIssue('ENG-2')
  const line = panel.main.locator('.props').getByRole('button', { name: 'ENG-9' })
  await expect(line).toHaveText('ENG-9Keep the order of the queue')
  await line.click()
  await expect(panel.title).toHaveText('Keep the order of the queue')
  await expect(panel.main.locator('.props dt').first()).toHaveText('Status')
})

test('a related issue opens', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.button('ENG-23').click()
  await expect(panel.title).toHaveText('Sync in the background')
  await expect(panel.main.locator('.props dd').first()).toHaveText('In Progress')
})

test('a related issue that cannot be read can be tried again', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  panel.fail('issue.get', 'The line is down.')
  await panel.button('ENG-23').click()
  await expect(panel.main).toContainText('The line is down.')
  panel.answers.delete('issue.get')
  await panel.button('Refresh').click()
  await expect(panel.title).toHaveText('Sync in the background')
})

test('links open outside the panel', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.main.getByRole('link', { name: 'notes' }).click()
  await panel.main.locator('.attach').click()
  await panel.button('Open in Linear').click()
  await expect.poll(() => panel.opened).toEqual(['https://example.com/notes', 'https://code.example/pull/12', 'https://linear.app/acme/issue/eng-1'])
  await expect(panel.title).toHaveText('Retry queued writes')
})

test('changes the status', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.main.getByTitle('Change status (S)').click()
  await expect(panel.menu.getByRole('menuitem')).toHaveText(['Triage1', 'Backlog2', 'Todo3', 'In Progress', 'In Review5', 'Done6', 'Canceled7'])
  await panel.item('In Review').click()
  await expect(panel.toast).toHaveText('ENG-1: Status set to In Review')
  await expect(panel.main.getByTitle('Change status (S)')).toHaveText('In Review')
  expect(panel.inputs('issue.update')).toEqual([{ workspace: 'ws-acme', key: 'ENG-1', team: 'ENG', change: { state: 'In Review' } }])
  await panel.back.click()
  await panel.shows([['In Progress 1', 'ENG-2'], ['In Review 2', 'ENG-1', 'ENG-3'], ...MINE.slice(2)])
})

test('changes the priority', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.main.getByTitle('Change priority (P)').click()
  await expect(panel.menu.getByRole('menuitem')).toHaveText(['No priority0', 'Urgent', 'High2', 'Medium3', 'Low4'])
  await panel.item('Low').click()
  await expect(panel.toast).toHaveText('ENG-1: Priority set to Low')
  await expect(panel.main.getByTitle('Change priority (P)')).toHaveText('Low')
})

test('changes the assignee', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  const assignee = panel.main.getByTitle('Change assignee (A)')
  for (const [pick, says, shown] of [['Sam Example', 'Assigned to Sam Example', 'Sam Example'], ['No assignee', 'Unassigned', 'Unassigned'], ['Assign to me', 'Assigned to Pat Example', 'Pat Example']]) {
    await assignee.click()
    await panel.item(pick).click()
    await expect(panel.toast).toHaveText(`ENG-1: ${says}`)
    await expect(assignee).toContainText(shown)
  }
  expect(panel.inputs('issue.update').map((i) => i.change)).toEqual([{ assignee: 'user-sam' }, { assignee: null }, { assignee: 'me' }])
})

test('picking what is already set sends nothing', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.main.getByTitle('Change status (S)').click()
  await panel.item('In Progress').click()
  await panel.main.getByTitle('Change priority (P)').click()
  await panel.item('Urgent').click()
  await expect(panel.menu).toBeHidden()
  expect(panel.inputs('issue.update')).toEqual([])
})

test('a change that is refused says why and changes nothing', async ({ panel }) => {
  panel.fail('issue.update', 'Linear is read-only today.')
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.main.getByTitle('Change priority (P)').click()
  await panel.item('Low').click()
  await expect(panel.toast).toHaveText('Linear is read-only today.')
  await expect(panel.main.getByTitle('Change priority (P)')).toHaveText('Urgent')
})

test('adds a comment', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  const send = panel.main.getByRole('button', { name: 'Comment', exact: true })
  await expect(send).toBeDisabled()
  await panel.comment.fill('  Made-up comment  ')
  await send.click()
  await expect(panel.toast).toHaveText('Comment added')
  await expect(panel.main.locator('.comment').last()).toContainText('Made-up comment')
  await expect(panel.comment).toHaveValue('')
  expect(panel.inputs('issue.comment')).toEqual([{ workspace: 'ws-acme', key: 'ENG-1', body: 'Made-up comment' }])
})

test('a new comment is scrolled into view', async ({ panel }) => {
  await panel.page.setViewportSize({ width: 380, height: 400 })
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.comment.fill('Made-up comment')
  await panel.main.evaluate((el) => (el.scrollTop = 0))
  await panel.page.keyboard.press('Control+Enter')
  await expect(panel.toast).toHaveText('Comment added')
  await expect.poll(() => panel.main.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(1)
})

test('a comment on its way cannot be sent again, also when the issue is drawn again', async ({ panel }) => {
  const release = panel.hold('issue.comment')
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.comment.fill('Made-up comment')
  await panel.comment.press('Control+Enter')
  const asked = panel.inputs('issue.get').length
  await panel.button('Refresh').click()
  await expect.poll(() => panel.inputs('issue.get').length).toBeGreaterThan(asked)
  await panel.answered('issue.get')
  await expect(panel.comment).toBeDisabled()
  await expect(panel.main.getByRole('button', { name: 'Comment', exact: true })).toBeDisabled()
  release()
  await expect(panel.comment).toHaveValue('')
  await expect(panel.comment).toBeEnabled()
  expect(panel.inputs('issue.comment')).toHaveLength(1)
})

test('a comment that fails is kept to try again', async ({ panel }) => {
  panel.fail('issue.comment', 'The line is down.')
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.comment.fill('Made-up comment')
  await panel.comment.press('Control+Enter')
  await expect(panel.toast).toHaveText('The line is down.')
  await expect(panel.comment).toHaveValue('Made-up comment')
  await expect(panel.comment).toBeEnabled()
})

test('a comment being written survives the start button appearing', async ({ panel }) => {
  const release = panel.hold('work.find')
  await panel.open()
  await panel.openIssue('ENG-1')
  await expect(panel.main).toContainText('Ready for review.')
  await expect.poll(() => panel.inputs('work.find').length).toBe(1)
  await panel.comment.fill('Half a thought')
  release()
  await expect(panel.button('Start in Engineering')).toBeVisible()
  await expect(panel.comment).toHaveValue('Half a thought')
})

test('shows what the list knows, then what was read before, then the newest', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.back.click()
  panel.linear.details['ENG-1'].description = 'Rewritten.'
  const releaseStored = panel.hold('issue.get', (input) => input.cached)
  await panel.row('ENG-1').click()
  await expect(panel.title).toHaveText('Retry queued writes')
  await expect(panel.main).toContainText('No description.')
  const releaseNewest = panel.hold('issue.get', (input) => !input.cached)
  releaseStored()
  await expect(panel.main).toContainText('Writes wait in a queue.')
  releaseNewest()
  await expect(panel.main).toContainText('Rewritten.')
})

test('an answer for an issue that was left does not replace the open one', async ({ panel }) => {
  const release = panel.hold('issue.get', (input) => input.key === 'ENG-1')
  await panel.open()
  await panel.row('ENG-1').click()
  await panel.back.click()
  await panel.openIssue('ENG-2')
  release()
  await panel.answered('issue.get', (input) => input.key === 'ENG-1')
  await expect(panel.title).toHaveText('Show a conflict banner')
})

for (const [what, write, says] of [
  ['issue.update', async (panel) => (await panel.main.getByTitle('Change priority (P)').click(), await panel.item('Low').click()), 'ENG-1: Priority set to Low'],
  ['issue.comment', async (panel) => (await panel.comment.fill('Made-up comment'), await panel.comment.press('Control+Enter')), 'Comment added']
]) {
  test(`a late answer to ${what} leaves the issue opened since then alone`, async ({ panel }) => {
    const release = panel.hold(what)
    await panel.open()
    await panel.openIssue('ENG-1')
    await write(panel)
    await panel.back.click()
    await panel.openIssue('ENG-2')
    release()
    await expect(panel.toast).toHaveText(says)
    await expect(panel.title).toHaveText('Show a conflict banner')
    await expect(panel.main.locator('.crumbs .path')).toHaveText('acme›ENG-2')
  })
}

test('an issue that cannot be read says why', async ({ panel }) => {
  panel.fail('issue.get', 'That issue was not found.', 'not-found')
  await panel.open()
  await panel.row('ENG-1').click()
  await expect(panel.main).toContainText('Could not open the issue')
  await expect(panel.main).toContainText('That issue was not found.')
  await panel.back.click()
  await panel.shows(MINE)
})

test('the refresh button reads the open issue again', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-2')
  panel.linear.details['ENG-2'] = { description: 'Newly written.' }
  await panel.button('Refresh').click()
  await expect(panel.main).toContainText('Newly written.')
})

test('a changed list leaves the open issue alone', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.comment.fill('Half a thought')
  panel.linear.find('ENG-3').title = 'Changed elsewhere'
  const before = panel.done.length
  panel.store.invalidate()
  await expect.poll(() => panel.done.slice(before).filter((r) => r.name === 'issues.list').length).toBeGreaterThan(0)
  await expect(panel.comment).toHaveValue('Half a thought')
  await panel.back.click()
  await expect(panel.row('ENG-3')).toContainText('Changed elsewhere')
})
