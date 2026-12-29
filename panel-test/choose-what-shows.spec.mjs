import { STATES } from './made-up-linear.mjs'
import { MINE, expect, test } from './panel.mjs'

const press = async (panel, ...keys) => {
  for (const key of keys) await panel.page.keyboard.press(key)
}
const drop = ({ linear: { issues } }, ...keys) => issues.splice(0, issues.length, ...issues.filter((i) => !keys.includes(i.key)))

test('In Progress and Todo stay at 0 in My issues, and only there', async ({ panel }) => {
  drop(panel, 'ENG-1', 'ENG-2', 'ENG-4', 'DES-5')
  await panel.open()
  await panel.shows([['In Progress 0'], ['In Review 1', 'ENG-3'], ['Todo 0'], ['Backlog 1', 'LAB-6'], ['Done 1'], ['Canceled 1']])
  await panel.search.fill('growth')
  await panel.shows([['Backlog 1', 'LAB-6']])
  await panel.search.fill('')
  await panel.tab('Created').click()
  await panel.shows([['Backlog 1', 'ENG-20']])
})

test('without any issues both show, above the reason', async ({ panel }) => {
  panel.linear.issues.length = 0
  await panel.open()
  await panel.shows([['In Progress 0'], ['Todo 0']])
  await expect(panel.main).toContainText('Nothing assigned to you')
})

test('a team with its own names for them shows those', async ({ panel }) => {
  panel.linear.issues.length = 0
  panel.linear.selector.teamMeta = async () => ({
    states: [
      { id: 'a', name: 'Next', type: 'unstarted', color: '#e2e2e2', position: 1 },
      { id: 'b', name: 'Later', type: 'unstarted', color: '#e2e2e2', position: 2 },
      { id: 'c', name: 'Doing', type: 'started', color: '#f2c94c', position: 3 }
    ],
    members: [],
    labels: []
  })
  await panel.open({ ui: { team: 'team-des' } })
  await panel.shows([['Doing 0'], ['Next 0']])
})

test('an empty Todo shows at once from last time, before the team answers', async ({ panel }) => {
  drop(panel, 'ENG-4', 'DES-5')
  const release = panel.hold('team.meta')
  await panel.open({ stored: { statuses: { 'team-eng': STATES } } })
  await panel.shows([MINE[0], MINE[1], ['Todo 0'], ...MINE.slice(3)])
  expect(panel.lastSaved('statuses')).toBeUndefined()
  release()
  await expect.poll(() => Object.keys(panel.lastSaved('statuses') ?? {}).sort()).toEqual(['team-des', 'team-eng', 'team-lab'])
})

test('when the statuses cannot be read, the list still shows its issues', async ({ panel }) => {
  panel.fail('team.meta', 'The line is down.')
  await panel.open()
  await panel.shows(MINE)
  await panel.choose.click()
  await expect(panel.menu.getByRole('menuitemcheckbox')).toHaveText(['My issues', 'Ready', 'Cycle', 'Backlog', 'Created', 'In Progress', 'In Review', 'Todo', 'Backlog', 'Done', 'Canceled'])
})

test('tabs are hidden and brought back in a menu that stays open', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.choose.click()
  await panel.box('Cycle').click()
  await panel.box('Created').click()
  await expect(panel.page.getByRole('tab')).toHaveText(['My issues', 'Ready', 'Backlog'])
  await expect.poll(() => panel.lastSaved('hidden')).toEqual({ tabs: ['cycle', 'created'], statuses: [] })
  await panel.box('Cycle').click()
  await expect(panel.box('Cycle')).toBeChecked()
  await expect(panel.page.getByRole('tab')).toHaveText(['My issues', 'Ready', 'Cycle', 'Backlog'])
  await press(panel, 'Escape')
  await expect(panel.menu).toBeHidden()
  await expect(panel.choose).toBeFocused()

  // The number keys count the tabs that show.
  await press(panel, '4')
  await expect(panel.tab('Backlog')).toHaveAttribute('aria-selected', 'true')
})

test('hiding the open tab moves to another, and one tab always stays', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.choose.click()
  await panel.box('My issues').click()
  await expect(panel.tab('Ready')).toHaveAttribute('aria-selected', 'true')
  await panel.box('Ready').click()
  await expect(panel.tab('Cycle')).toHaveAttribute('aria-selected', 'true')
  await panel.box('Cycle').click()
  await panel.box('Created').click()
  await expect(panel.box('Backlog').first()).toHaveAttribute('aria-disabled', 'true')
  await panel.box('Backlog').first().click({ force: true })
  await expect(panel.page.getByRole('tab')).toHaveText(['Backlog'])
  await panel.shows([['Backlog 3', 'ENG-20', 'ENG-21', 'LAB-6']])
})

test('a hidden status leaves the list, and a line says how many issues it holds', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await expect(panel.button(/hidden/)).toHaveCount(0)
  await panel.choose.click()
  await panel.box('Done').click()
  await panel.box('Todo').click()
  await panel.shows([MINE[0], MINE[1], MINE[3], MINE[5]])
  await expect.poll(() => panel.lastSaved('hidden')).toEqual({ tabs: [], statuses: ['completed:done', 'unstarted:todo'] })
  await press(panel, 'Escape')

  await panel.button('3 issues hidden in Todo, Done').click()
  await panel.box('Todo').click()
  await panel.shows([...MINE.slice(0, 4), MINE[5]])
  await expect(panel.button('1 issue hidden in Done')).toBeVisible()
})

test('typing says when what it finds is hidden', async ({ panel }) => {
  await panel.open({ stored: { hidden: { tabs: [], statuses: ['completed:done'] } } })
  await panel.search.fill('flaky')
  await expect(panel.button('1 issue hidden in Done')).toBeVisible()
  await expect(panel.main).not.toContainText('No issues match')
})

test('a tab for one status shows it, also when that status is hidden', async ({ panel }) => {
  await panel.open({ stored: { hidden: { tabs: [], statuses: ['backlog:backlog'] } } })
  await expect(panel.button('1 issue hidden in Backlog')).toBeVisible()
  await panel.tab('Backlog').click()
  await panel.shows([['Backlog 3', 'ENG-20', 'ENG-21', 'LAB-6']])
  await expect(panel.button(/hidden/)).toHaveCount(0)
})

test('opens with what was hidden last time, on a tab that shows', async ({ panel }) => {
  await panel.open({ ui: { view: 'cycle' }, stored: { hidden: { tabs: ['cycle', 'created'], statuses: ['completed:done', 'canceled:canceled'] } } })
  await panel.shows(MINE.slice(0, 4))
  await expect(panel.page.getByRole('tab')).toHaveText(['My issues', 'Ready', 'Backlog'])
  await panel.choose.click()
  await expect(panel.box('Cycle')).not.toBeChecked()
  await expect(panel.box('Canceled')).not.toBeChecked()
})

test('the menu works from the keyboard', async ({ panel }) => {
  await panel.open()
  await panel.shows(MINE)
  await panel.choose.focus()
  await press(panel, 'Enter', 'ArrowDown', 'Space')
  await expect(panel.box('Ready')).not.toBeChecked()
  await press(panel, 'j', 'j', 'j', 'Enter')
  await expect(panel.box('Created')).not.toBeChecked()
  await expect(panel.tab('My issues')).toHaveAttribute('aria-selected', 'true')
})

test('workspaces are offered only when there are several', async ({ panel }) => {
  await panel.open()
  await panel.team.click()
  await expect(panel.menu.locator('.head')).toHaveText(['Team', 'Workspace'])
  await press(panel, 'Escape')

  const { workspaces, teams } = panel.linear.selector
  panel.linear.selector.workspaces = async () => ({ ...(await workspaces()), workspaces: (await workspaces()).workspaces.slice(0, 1) })
  panel.linear.selector.teams = () => teams('ws-acme')
  await panel.page.reload()
  await panel.shows(MINE)
  await panel.team.click()
  await expect(panel.menu.getByRole('menuitem')).toHaveText([/All teams/, /Engineering/, /Design/])
  await expect(panel.menu.locator('.head')).toHaveCount(0)
})
