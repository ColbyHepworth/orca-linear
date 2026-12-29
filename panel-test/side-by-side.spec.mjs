import { MINE, expect, test } from './panel.mjs'

test('the list and an issue work side by side on a page of their own', async ({ panel }) => {
  await panel.page.setViewportSize({ width: 900, height: 260 })
  await panel.open({ path: 'panel-test/side-by-side.html' })
  await panel.shows(MINE)
  const issue = panel.page.getByRole('region', { name: 'Issue' })
  const title = issue.locator('.d-title')
  const place = (part) => part.evaluate((el) => el.scrollTop)

  await panel.row('ENG-4').click()
  await expect(title).toHaveText('Fix the rounding of invoices')
  await expect(panel.back).toHaveCount(0)
  await panel.shows(MINE)

  // Each keeps its own place: another issue starts at its top, and the list stays where it was.
  await panel.row('ENG-1').click()
  await expect(issue).toContainText('Ready for review.')
  await issue.evaluate((el) => (el.scrollTop = 200))
  await panel.main.evaluate((el) => (el.scrollTop = 60))
  await panel.row('ENG-2').click()
  await expect(title).toHaveText('Show a conflict banner')
  expect(await place(issue)).toBe(0)
  expect(await place(panel.main)).toBe(60)

  // A change on the issue reaches the list, and drawing the list again leaves a comment alone.
  await panel.row('ENG-1').click()
  await expect(panel.button('Start in Engineering')).toBeVisible()
  await issue.getByTitle('Change status (S)').click()
  await panel.item('In Review').click()
  await expect(issue.getByTitle('Change status (S)')).toHaveText('In Review')
  await panel.shows([['In Progress 1', 'ENG-2'], ['In Review 2', 'ENG-1', 'ENG-3'], ...MINE.slice(2)])
  await panel.comment.fill('Half a thought')
  panel.linear.find('ENG-3').title = 'Changed elsewhere'
  panel.store.invalidate()
  await expect(panel.row('ENG-3')).toContainText('Changed elsewhere')
  await expect(panel.comment).toHaveValue('Half a thought')

  // What both need was asked once.
  expect(panel.inputs('app.state')).toHaveLength(1)
  expect(panel.inputs('teams.list')).toHaveLength(1)
  expect(panel.inputs('team.meta').filter((i) => i.team === 'ENG')).toHaveLength(1)
})
