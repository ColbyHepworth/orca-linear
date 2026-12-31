import { MINE, expect, test as base } from './panel.mjs'

// The panel as a full tab, about as wide as Orca makes it on a laptop with its right side closed.
const test = base.extend({
  tab: async ({ panel }, use) => {
    await panel.page.setViewportSize({ width: 1020, height: 420 })
    panel.issue = panel.page.getByRole('region', { name: 'Issue', exact: true })
    panel.title = panel.issue.locator('.d-title')
    const open = panel.open.bind(panel)
    panel.open = (options) => open({ path: 'panel/tab.html', ...options })
    await use(panel)
  }
})
const kept = (tab) => tab.places.at(-1)

test('shows the list with the open issue beside it, and marks its row', async ({ tab }) => {
  await tab.open()
  await tab.shows(MINE)
  await expect(tab.issue).toContainText('Pick an issue')
  await tab.row('ENG-1').click()
  await expect(tab.title).toHaveText('Retry queued writes')
  await tab.shows(MINE)
  await expect(tab.page.locator('.row.open .id')).toHaveText('ENG-1')

  // A sub-issue opens in the same place, and its row is marked instead.
  await tab.issue.getByRole('button', { name: 'Steady the flaky reconnect test' }).click()
  await expect(tab.title).toHaveText('Steady the flaky reconnect test')
  await expect(tab.page.locator('.row.open')).toHaveCount(0)
  await tab.page.keyboard.press('Escape')
  await expect(tab.issue).toContainText('Pick an issue')
})

test('the list layout shows one part at a time, and is remembered', async ({ tab }) => {
  await tab.open()
  await tab.shows(MINE)
  await tab.row('ENG-1').click()
  await expect(tab.title).toBeVisible()
  await tab.button('List').click()
  await expect(tab.main).toBeHidden()
  await expect(tab.title).toBeVisible()
  await tab.page.keyboard.press('Escape')
  await expect(tab.main).toBeVisible()
  await expect(tab.issue).toBeHidden()
  expect(tab.saved.at(-1)).toEqual({ 'tab:layout': 'wide' })

  // Picking a view leaves the issue, also when it is the view that is under it.
  await tab.row('ENG-1').click()
  await expect(tab.main).toBeHidden()
  await tab.tab('My issues').click()
  await expect(tab.main).toBeVisible()
})

test('a narrow tab shows one part at a time, whatever the layout', async ({ tab }) => {
  await tab.open({ stored: { 'tab:layout': 'split' } })
  await tab.shows(MINE)
  await tab.page.setViewportSize({ width: 612, height: 420 })
  await expect(tab.issue).toBeHidden()
  await expect(tab.button('Side by side')).toBeDisabled()
  await tab.row('ENG-1').click()
  await expect(tab.title).toBeVisible()
  await expect(tab.main).toBeHidden()
  await tab.page.setViewportSize({ width: 1020, height: 420 })
  await expect(tab.main).toBeVisible()
  await expect(tab.title).toBeVisible()
})

test('beside an issue, keys reach the part they are for', async ({ tab }) => {
  await tab.open()
  await tab.shows(MINE)
  await tab.row('ENG-1').click()
  await expect(tab.title).toBeVisible()
  await tab.page.keyboard.press('j')
  await expect(tab.selected).toHaveText('ENG-2')
  await tab.page.keyboard.press('p')
  await expect(tab.menu).toBeVisible()
  await tab.page.keyboard.press('Escape')
  await tab.page.keyboard.press('Enter')
  await expect(tab.title).toHaveText('Show a conflict banner')
  await tab.page.keyboard.press('4')
  await expect(tab.tab('Backlog')).toHaveAttribute('aria-selected', 'true')
  await expect(tab.title).toHaveText('Show a conflict banner')
})

test('comes back to the same issue, place and unsent comment', async ({ tab }) => {
  await tab.open()
  await tab.shows(MINE)
  await tab.row('ENG-1').click()
  await expect(tab.issue).toContainText('Ready for review.')
  await tab.comment.fill('Half a thought')
  await tab.main.evaluate((el) => (el.scrollTop = 60))
  await tab.issue.evaluate((el) => (el.scrollTop = 200))
  await expect.poll(() => kept(tab)).toEqual({ route: 'issue', issue: { workspace: 'ws-acme', key: 'ENG-1', draft: 'Half a thought' }, text: '', listTop: 60, cards: { left: 0, tops: {} }, sideTop: 200 })
})

test('opens where Orca last kept it', async ({ tab }) => {
  await tab.open({ place: { route: 'issue', issue: { workspace: 'ws-acme', key: 'ENG-1', draft: 'Half a thought' }, text: '', listTop: 60, sideTop: 200 } })
  await tab.shows(MINE)
  await expect(tab.comment).toHaveValue('Half a thought')
  await expect(tab.button('Comment')).toBeEnabled()
  await expect.poll(() => tab.issue.evaluate((el) => el.scrollTop)).toBe(200)
  await expect.poll(() => tab.main.evaluate((el) => el.scrollTop)).toBe(60)
  await expect(tab.page.locator('.row.open .id')).toHaveText('ENG-1')
})

test('an unsent comment stays when the issue is drawn again, and goes once it is sent', async ({ tab }) => {
  await tab.open()
  await tab.shows(MINE)
  await tab.row('ENG-1').click()
  await expect(tab.issue).toContainText('Ready for review.')
  await tab.comment.fill('Half a thought')
  await tab.button('Refresh').click()
  await expect.poll(() => tab.inputs('issue.get').length).toBeGreaterThan(2)
  await expect(tab.comment).toHaveValue('Half a thought')
  await tab.comment.press('Control+Enter')
  await expect(tab.toast).toHaveText('Comment added')
  await expect(tab.comment).toHaveValue('')
  expect(kept(tab).issue.draft).toBe('')
})

test('keeps its own view and filters, apart from the sidebar', async ({ tab }) => {
  await tab.open({ ui: { view: 'backlog' }, stored: { 'ui:tab': { view: 'created' } } })
  await tab.shows([['In Progress 1', 'ENG-2'], ['Backlog 1', 'ENG-20']])
  await tab.tab('My issues').click()
  await expect.poll(() => tab.saved.at(-1)?.['ui:tab']?.view).toBe('mine')
})

const waitsFor = (state) => ({ state, by: [{ key: 'ENG-183', title: 'Choose a new email provider' }], parent: null })
const PARTS = [{ key: 'ENG-190', title: 'List the folders with their sizes' }, { key: 'ENG-191', title: 'Remember the choice' }]
const LINES = { waits: { waiting: waitsFor('canceled') }, 'is split': { parts: PARTS }, 'is blocked and split': { waiting: waitsFor('blocked'), parts: PARTS } }
for (const [what, lines] of Object.entries(LINES)) test(`nothing in the row of an issue that ${what} overlaps or is cut off, at any width of the tab`, async ({ tab }) => {
  const issue = tab.linear.find('ENG-1')
  Object.assign(issue, {
    title: 'Let people choose which folders sync on a metered connection, and remember it for every network',
    ...lines,
    parent: { key: 'ENG-184', title: 'Show people what the sync queue is doing while they are offline' },
    labels: [{ name: 'Feature', color: '#888888' }, { name: 'Performance', color: '#888888' }],
    project: { ...issue.project, name: 'Onboarding refresh' }
  })
  await tab.open({ stored: { 'tab:layout': 'wide' } })
  await tab.shows(MINE)
  for (const width of [620, 700, 740, 860, 900, 930, 1020, 1300]) {
    await tab.page.setViewportSize({ width, height: 420 })
    const problems = await tab.row('ENG-1').evaluate((row) => {
      const edge = row.getBoundingClientRect()
      const boxes = ['.title', '.waits', '.meta', '.avatar', '.part-of']
        .flatMap((name) => [...row.querySelectorAll(name), ...(row.querySelector(name) ? [] : [null])].map((el) => ({ name, box: el?.getBoundingClientRect() })))
      const found = boxes.filter(({ box }) => !box || box.right > edge.right + 0.5).map(({ name }) => `${name} is missing or cut off`)
      for (const end of row.querySelectorAll('.waits .end')) if (end.getBoundingClientRect().right > end.parentElement.getBoundingClientRect().right + 0.5) found.push(`“${end.textContent}” is cut off`)
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1))
          if (a.box && b.box && a.box.left < b.box.right - 0.5 && b.box.left < a.box.right - 0.5 && a.box.top < b.box.bottom - 0.5 && b.box.top < a.box.bottom - 0.5)
            found.push(`${a.name} is over ${b.name}`)
      return found
    })
    expect(problems, `at ${width} pixels`).toEqual([])
  }
})

test('cards show a column for each status, and Done opens when it is pressed', async ({ tab }) => {
  await tab.open()
  await tab.shows(MINE)
  await tab.button('Cards').click()
  const columns = () => tab.page.locator('.column').evaluateAll((all) => all.map((c) => [c.getAttribute('aria-label'), ...[...c.querySelectorAll('.row .id')].map((id) => id.textContent)]))
  await expect.poll(columns).toEqual([['In Progress', 'ENG-1', 'ENG-2'], ['In Review', 'ENG-3'], ['Todo', 'ENG-4', 'DES-5'], ['Backlog', 'LAB-6'], ['Done'], ['Canceled']])
  expect(tab.saved.at(-1)).toEqual({ 'tab:layout': 'cards' })
  await tab.page.getByRole('button', { name: 'Done 1' }).click()
  await expect(tab.page.getByRole('region', { name: 'Done' }).locator('.row')).toHaveCount(1)

  // One part at a time, so the cards also work in a narrow tab.
  await tab.page.setViewportSize({ width: 612, height: 420 })
  await expect(tab.button('Cards')).toBeEnabled()
  await expect(tab.button('Side by side')).toBeDisabled()
})

test('arrow keys move among cards', async ({ tab }) => {
  await tab.open({ stored: { 'tab:layout': 'cards' } })
  await expect(tab.row('ENG-1')).toBeVisible()
  const chosen = tab.page.locator('.row.sel .id')
  for (const [key, issue] of [['ArrowDown', 'ENG-1'], ['ArrowDown', 'ENG-2'], ['ArrowDown', 'ENG-2'], ['ArrowRight', 'ENG-3'], ['ArrowRight', 'ENG-4'], ['j', 'DES-5'], ['l', 'LAB-6'], ['ArrowRight', 'LAB-6'], ['h', 'ENG-4'], ['k', 'ENG-4']]) {
    await tab.page.keyboard.press(key)
    await expect(chosen, `after ${key}`).toHaveText(issue)
  }
  await tab.page.keyboard.press('Enter')
  await expect(tab.issue).toBeVisible()
  await expect(tab.main).toBeHidden()
})

test('cards stay where they were scrolled, after an issue, a refresh and a reload', async ({ tab }) => {
  const at = () => tab.page.evaluate(() => [document.querySelector('.board').scrollLeft, document.querySelector('.stack[data-group="unstarted:todo"]').scrollTop])
  await tab.open({ stored: { 'tab:layout': 'cards' }, place: { route: 'list', issue: null, text: '', listTop: 0, cards: { left: 90, tops: { 'unstarted:todo': 0 } }, sideTop: 0 } })
  await tab.page.setViewportSize({ width: 800, height: 260 })
  await expect(tab.row('ENG-1')).toBeVisible()
  await expect.poll(at).toEqual([90, 0])
  await tab.page.evaluate(() => {
    document.querySelector('.board').scrollLeft = 120
    document.querySelector('.stack[data-group="unstarted:todo"]').scrollTop = 30
  })
  await expect.poll(() => kept(tab)?.cards).toMatchObject({ left: 120, tops: { 'unstarted:todo': 30 } })
  // Playwright's own click would first scroll the card, which is half out of view.
  await tab.row('ENG-4').dispatchEvent('click')
  await expect(tab.title).toBeVisible()
  await tab.page.keyboard.press('Escape')
  await expect.poll(at).toEqual([120, 30])
  const asked = tab.inputs('issues.list').length
  await tab.page.keyboard.press('r')
  await expect.poll(() => tab.inputs('issues.list').length).toBeGreaterThan(asked)
  await expect.poll(at).toEqual([120, 30])
})

test('dragging a card to another column changes its status', async ({ tab }) => {
  // Wide enough for every column: Playwright scrolls to where it drops while it holds the card.
  await tab.page.setViewportSize({ width: 1400, height: 420 })
  await tab.open({ stored: { 'tab:layout': 'cards' } })
  const column = (name) => tab.page.getByRole('region', { name, exact: true })
  const keys = (name) => column(name).locator('.row .id')
  await expect(keys('Todo')).toHaveText(['ENG-4', 'DES-5'])

  // It moves at once, and stays while the older list is still shown.
  const release = tab.hold('issue.update')
  await tab.row('ENG-1').dragTo(column('In Review'))
  await expect(keys('In Review')).toHaveText(['ENG-1', 'ENG-3'])
  await expect(keys('In Progress')).toHaveText(['ENG-2'])
  await tab.emit('issues.changed', { key: '*' })
  await expect.poll(() => tab.inputs('issues.list').length).toBeGreaterThan(1)
  await tab.answered('issues.list')
  await expect(keys('In Review')).toHaveText(['ENG-1', 'ENG-3'])
  release()
  await expect(tab.toast).toHaveText('ENG-1: Status set to In Review')
  expect(tab.inputs('issue.update')).toEqual([{ workspace: 'ws-acme', key: 'ENG-1', team: 'ENG', change: { state: 'In Review' } }])
  expect(tab.linear.find('ENG-1').state.name).toBe('In Review')
  await expect(tab.issue).toBeHidden()

  // A closed status takes a card too.
  await tab.row('ENG-2').dragTo(column('Done'))
  await expect(column('Done').locator('.count')).toHaveText('2')
  await expect.poll(() => tab.linear.find('ENG-2').state.name).toBe('Done')
})

test('a card goes back when its status could not change', async ({ tab }) => {
  // Wide enough for every column: Playwright scrolls to where it drops while it holds the card.
  await tab.page.setViewportSize({ width: 1400, height: 420 })
  await tab.open({ stored: { 'tab:layout': 'cards' } })
  const keys = (name) => tab.page.getByRole('region', { name, exact: true }).locator('.row .id')
  tab.fail('issue.update', 'Linear could not be reached.')
  await tab.row('ENG-1').dragTo(tab.page.getByRole('region', { name: 'Todo', exact: true }))
  await expect(tab.toast).toHaveText('ENG-1 was not moved. Linear could not be reached.')
  await expect(keys('In Progress')).toHaveText(['ENG-1', 'ENG-2'])
  await expect(keys('Todo')).toHaveText(['ENG-4', 'DES-5'])

  // Dropped on its own column, nothing is asked of Linear.
  const asked = tab.inputs('issue.update').length
  await tab.row('ENG-1').dragTo(tab.page.getByRole('region', { name: 'In Progress', exact: true }))
  expect(tab.inputs('issue.update').length).toBe(asked)
})

test('a card goes back when its team has no such status', async ({ tab }) => {
  await tab.page.setViewportSize({ width: 1400, height: 420 })
  tab.answer('team.meta', async (input, next) => {
    const meta = await next()
    return { ...meta, states: meta.states.filter((s) => s.name !== 'In Review') }
  })
  await tab.open({ stored: { 'tab:layout': 'cards' } })
  await tab.row('ENG-1').dragTo(tab.page.getByRole('region', { name: 'In Review', exact: true }))
  await expect(tab.toast).toContainText('has no status called In Review.')
  await expect(tab.page.getByRole('region', { name: 'In Progress', exact: true }).locator('.row .id')).toHaveText(['ENG-1', 'ENG-2'])
  expect(tab.inputs('issue.update')).toEqual([])
})

test('tells the worker that it is there, and how wide it is now', async ({ tab }) => {
  await tab.page.setViewportSize({ width: 900, height: 420 })
  const answers = []
  tab.answer('tab.here', () => new Promise((done) => answers.push(done)))
  await tab.open()
  await expect.poll(() => tab.inputs('tab.here').map((i) => i.width)).toEqual([900])
  await tab.page.setViewportSize({ width: 1200, height: 420 })
  await expect.poll(() => tab.inputs('tab.size').at(-1)?.width).toBe(1200)
  await tab.emit('tab.measure')
  await expect.poll(() => tab.inputs('tab.size').at(-1)).toMatchObject({ width: 1200, measured: true })
  // It asks again as soon as it is answered.
  answers[0](null)
  await expect.poll(() => tab.inputs('tab.here').map((i) => i.width)).toEqual([900, 1200])
})

test('hidden statuses have no column, and an empty Todo takes a card', async ({ tab }) => {
  await tab.page.setViewportSize({ width: 1400, height: 420 })
  for (const key of ['ENG-4', 'DES-5']) tab.linear.issues.splice(tab.linear.issues.indexOf(tab.linear.find(key)), 1)
  await tab.open({ stored: { 'tab:layout': 'cards', hidden: { statuses: ['backlog:backlog'] } } })
  const column = (name) => tab.page.getByRole('region', { name, exact: true })
  await expect(column('In Progress').locator('.row')).toHaveCount(2)
  await expect(column('Backlog')).toHaveCount(0)
  await expect(column('Todo')).toContainText('0')
  await tab.row('ENG-1').dragTo(column('Todo'))
  await expect(column('Todo').locator('.row .id')).toHaveText(['ENG-1'])
})

test('tabs and statuses can be chosen while an issue covers the list', async ({ tab }) => {
  await tab.open({ stored: { 'tab:layout': 'wide' } })
  await tab.row('ENG-1').click()
  await expect(tab.title).toBeVisible()
  await tab.choose.click()
  await tab.box('Cycle').click()
  await expect(tab.tab('Cycle')).toHaveCount(0)
  await expect(tab.title).toBeVisible()
})

test('a dragged card leaves the one with the same key in another workspace alone', async ({ tab }) => {
  await tab.page.setViewportSize({ width: 1400, height: 420 })
  tab.linear.issues.push({ ...tab.linear.find('ENG-4'), title: 'Another ENG-4', workspace: tab.linear.find('LAB-6').workspace })
  await tab.open({ stored: { 'tab:layout': 'cards' } })
  const titles = (name) => tab.page.getByRole('region', { name, exact: true }).locator('.row .title')
  await expect(titles('Todo')).toHaveCount(3)
  const release = tab.hold('issue.update')
  await tab.main.getByRole('button', { name: 'Fix the rounding of invoices' }).dragTo(tab.page.getByRole('region', { name: 'In Progress', exact: true }))
  await expect(titles('In Progress')).toContainText(['Fix the rounding of invoices'])
  await expect(titles('In Progress')).toHaveCount(3)
  await expect(titles('Todo')).toContainText(['Another ENG-4'])
  release()
})

test('the list is where it was after a look at the cards', async ({ tab }) => {
  await tab.page.setViewportSize({ width: 1020, height: 260 })
  await tab.open({ stored: { 'tab:layout': 'wide' } })
  await tab.shows(MINE)
  await tab.main.evaluate((el) => (el.scrollTop = 60))
  await expect.poll(() => kept(tab)?.listTop).toBe(60)
  await tab.button('Cards').click()
  await expect(tab.page.locator('.board')).toBeVisible()
  await tab.button('List').click()
  await expect.poll(() => tab.main.evaluate((el) => el.scrollTop)).toBe(60)
})
