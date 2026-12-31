import { expect, test } from './panel.mjs'

const by = (...keys) => keys.map((key) => ({ key, title: `The work of ${key}` }))
const wait = (panel, key, state, rest = {}) => (panel.linear.find(key).waiting = { state, by: [], parent: null, ...rest })

test('a row says what blocks the issue', async ({ panel }) => {
  wait(panel, 'ENG-1', 'blocked', { by: by('ENG-23') })
  wait(panel, 'ENG-2', 'blocked', { by: by('ENG-3', 'ENG-4', 'DES-5') })
  wait(panel, 'ENG-3', 'blocked', { by: by('ENG-4'), parent: { key: 'ENG-9', title: 'Keep the order' } })
  wait(panel, 'ENG-4', 'canceled', { by: by('DES-8') })
  wait(panel, 'DES-5', 'unknown')
  wait(panel, 'LAB-6', 'ready')
  await panel.open()
  const line = (key) => panel.row(key).locator('.waits')
  await expect(line('ENG-1')).toHaveText('Blocked byENG-23The work of ENG-23')
  await expect(line('ENG-2')).toHaveText('Blocked byENG-3The work of ENG-3and 2 more')
  await expect(line('ENG-2')).toHaveAttribute('title', 'ENG-3 The work of ENG-3\nENG-4 The work of ENG-4\nDES-5 The work of DES-5')
  await expect(line('ENG-3')).toHaveText('Parent blocked byENG-4The work of ENG-4')
  await expect(line('ENG-4')).toHaveText('Waited forDES-8The work of DES-8, which was canceled')
  await expect(line('DES-5')).toHaveText('Couldn’t check what blocks it')
  await expect(line('LAB-6')).toHaveCount(0)
})

test('a row says that the work is in its parts, next to what blocks it', async ({ panel }) => {
  panel.linear.find('ENG-1').parts = by('ENG-23')
  panel.linear.find('ENG-4').parts = by('ENG-9', 'ENG-21', 'ENG-20')
  wait(panel, 'ENG-4', 'blocked', { by: by('ENG-23') })
  panel.linear.find('ENG-2').parts = []
  await panel.open()
  const lines = (key) => panel.row(key).locator('.waits')
  await expect(lines('ENG-1')).toHaveText(['Work is in its parts:ENG-23The work of ENG-23'])
  await expect(lines('ENG-4')).toHaveText(['Blocked byENG-23The work of ENG-23', 'Work is in its parts:ENG-9The work of ENG-9and 2 more'])
  await expect(lines('ENG-4').last()).toHaveAttribute('title', 'ENG-9 The work of ENG-9\nENG-21 The work of ENG-21\nENG-20 The work of ENG-20')
  await expect(lines('ENG-2')).toHaveCount(0)
})

test('Ready shows only what is known to be ready, and says what it can’t tell', async ({ panel }) => {
  wait(panel, 'ENG-1', 'started')
  wait(panel, 'ENG-2', 'blocked', { by: by('ENG-3') })
  wait(panel, 'ENG-3', 'checking')
  wait(panel, 'ENG-4', 'ready')
  wait(panel, 'DES-5', 'checking')
  wait(panel, 'LAB-6', 'unknown')
  await panel.open()
  await panel.tab('Ready').click()
  await panel.shows([['Todo 1', 'ENG-4']])
  // ENG-3 is in progress, so it could never be ready.
  await expect(panel.main).toContainText('Still checking what blocks 1 issue.')
  await expect(panel.main).toContainText('Couldn’t check what blocks 1 issue, so it isn’t listed here.')
  await expect(panel.footer).toContainText('Checking what blocks your issues…')

  // An older version of the plugin doesn't know Ready, so it finds a view that it does know.
  await expect.poll(() => panel.saved.at(-1)?.ui).toMatchObject({ view: 'mine', ready: true })
})

test('opens on Ready again, and says when nothing is', async ({ panel }) => {
  for (const issue of panel.linear.issues) wait(panel, issue.key, 'hold')
  await panel.open({ ui: { view: 'mine', ready: true } })
  await expect(panel.tab('Ready')).toHaveAttribute('aria-selected', 'true')
  await expect(panel.main).toContainText('Nothing is ready to start')
})

test('Ready shows what can start, also in a hidden status', async ({ panel }) => {
  for (const issue of panel.linear.issues) wait(panel, issue.key, 'started')
  wait(panel, 'ENG-4', 'ready')
  wait(panel, 'LAB-6', 'ready')
  await panel.open({ stored: { hidden: { statuses: ['backlog:backlog'] } } })
  await expect(panel.row('LAB-6')).toHaveCount(0)
  await panel.tab('Ready').click()
  await panel.shows([['Todo 1', 'ENG-4'], ['Backlog 1', 'LAB-6']])
})
