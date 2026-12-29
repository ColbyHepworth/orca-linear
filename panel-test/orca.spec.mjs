import { MINE, expect, test } from './panel.mjs'

test('a read that is lost is asked once more', async ({ panel }) => {
  panel.lose('issues.list', 'unavailable', 1)
  await panel.open()
  await panel.shows(MINE)
  expect(panel.inputs('issues.list')).toHaveLength(2)
})

test('a read that is lost twice says so', async ({ panel }) => {
  panel.lose('issues.list', 'timeout')
  await panel.open()
  await expect(panel.main).toContainText('Linear did not answer')
  expect(panel.inputs('issues.list')).toHaveLength(2)
})

test('a change that is lost is never sent twice', async ({ panel }) => {
  panel.lose('issue.update', 'timeout')
  panel.lose('issue.comment', 'timeout')
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.main.getByTitle('Change priority (P)').click()
  await panel.item('Low').click()
  await expect(panel.toast).toHaveText('Made-up loss.')
  await panel.comment.fill('Once')
  await panel.comment.press('Control+Enter')
  await expect.poll(() => panel.done.some((r) => r.name === 'issue.comment')).toBe(true)
  await expect(panel.comment).toBeEnabled()
  expect(panel.inputs('issue.update')).toHaveLength(1)
  expect(panel.inputs('issue.comment')).toHaveLength(1)
})

test('without an answer about the workspaces the list still shows', async ({ panel }) => {
  panel.lose('app.state', 'timeout')
  await panel.open()
  await panel.shows(MINE)
  await expect(panel.footer).toContainText('Made-up loss.')
})

test('a new theme redraws colours that would vanish on it', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  const todo = panel.row('DES-5').locator('circle')
  await expect(todo).toHaveAttribute('stroke', '#e2e2e2')
  await panel.emit('theme', 'light')
  await expect(todo).toHaveAttribute('stroke', '#8a8f98')
})

test('a message goes away by itself', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.main.getByTitle('Change priority (P)').click()
  await panel.item('Low').click()
  await expect(panel.toast).toBeVisible()
  await panel.page.clock.fastForward(3000)
  await expect(panel.toast).toHaveCount(0)
})
