import { MINE, expect, test } from './panel.mjs'

const list = async (panel, options) => {
  await panel.open(options)
  await panel.shows(MINE)
}
const issue = async (panel, options) => {
  await list(panel, options)
  await panel.openIssue('ENG-1')
  await expect(panel.button('Start in Engineering')).toBeVisible()
  await expect(panel.main.locator('.avatar img').first()).toBeVisible()
}

const SCENES = {
  list: async (panel, options) => {
    panel.focus = { branch: 'pat/eng-3-start-time', displayName: 'start-time' }
    await list(panel, options)
    await expect(panel.focusStrip).toBeVisible()
    await panel.page.keyboard.press('j')
  },
  cycle: async (panel, options) => {
    await panel.open({ ...options, ui: { view: 'cycle' } })
    await expect(panel.main).toContainText('20% done')
    await expect(panel.main.locator('.avatar img')).toBeVisible()
  },
  filters: async (panel, options) => {
    await panel.open({ ...options, ui: { view: 'backlog', workspace: 'ws-acme', team: 'team-eng', project: 'proj-billing' } })
    await panel.shows([['Backlog 1', 'ENG-20']])
    await expect(panel.tab('Triage')).toBeVisible()
  },
  search: async (panel, options) => {
    await list(panel, options)
    await panel.search.fill('sync')
    await panel.search.press('Enter')
    await panel.shows([['Results for “sync” 1', 'ENG-23']])
    await expect(panel.main.locator('.avatar img')).toBeVisible()
  },
  'nothing-found': async (panel, options) => {
    await list(panel, options)
    await panel.search.fill('nothing like it')
    await expect(panel.main).toContainText('No issues match')
  },
  failed: async (panel, options) => {
    panel.fail('issues.list', 'The line is down.')
    await panel.open(options)
    await expect(panel.main).toContainText('Linear did not answer')
  },
  loading: async (panel, options) => {
    panel.hold('issues.list')
    await panel.open(options)
    await expect(panel.main.locator('.skel')).toHaveCount(9)
    await expect(panel.button('All workspaces')).toBeVisible()
  },
  issue,
  formatted: async (panel, options) => {
    await list(panel, options)
    await panel.openIssue('ENG-3')
    await expect(panel.button('Start in Engineering')).toBeVisible()
    await panel.main.getByText('Notes for later').click()
    await expect(panel.main.getByText('The index could be read')).toBeVisible()
  },
  'status-menu': async (panel, options) => {
    await issue(panel, options)
    await panel.main.getByTitle('Change status (S)').click()
    await expect(panel.menu).toBeVisible()
  },
  'assignee-menu': async (panel, options) => {
    await issue(panel, options)
    await panel.main.getByTitle('Change assignee (A)').click()
    await expect(panel.menu).toBeVisible()
  },
  settings: async (panel, options) => {
    await list(panel, options)
    await panel.button('Connection and API keys').click()
    await expect(panel.button('Remove key')).toBeVisible()
  }
}

// Tall enough for a whole issue. The wide size is about what a full tab gives.
for (const [size, viewport] of [['narrow', { width: 380, height: 1300 }], ['wide', { width: 1000, height: 1300 }]]) {
  for (const theme of ['dark', 'light']) {
    for (const [name, scene] of Object.entries(SCENES)) {
      test(`${name}, ${size}, ${theme}`, async ({ panel }) => {
        await panel.page.setViewportSize(viewport)
        await scene(panel, { theme })
        await expect(panel.page).toHaveScreenshot(`${name}-${size}-${theme}.png`)
      })
    }
  }
}
