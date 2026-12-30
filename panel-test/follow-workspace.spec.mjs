import { MINE, expect, test } from './panel.mjs'

// Orca workspaces: two on an issue, and one without.
const RETRY = { workspaceId: 'orca-retry', branch: 'refs/heads/pat/eng-1-retry', displayName: 'retry' }
const BANNER = { workspaceId: 'orca-banner', branch: 'refs/heads/pat/eng-2-banner', displayName: 'banner' }
const PLAIN = { workspaceId: 'orca-plain', branch: 'refs/heads/main', displayName: 'main' }

// The list of the team that those two issues are in.
const ENG = [['In Progress 2', 'ENG-1', 'ENG-2'], ['In Review 1', 'ENG-3'], ['Todo 1', 'ENG-4'], ['Done 1']]

const answers = (panel) => panel.done.filter((r) => r.name === 'focus.get').length
const goTo = async (panel, workspace) => {
  panel.focus = workspace
  await panel.emit('workspace.changed')
}
// Goes there and waits until the panel knows it, for a test that nothing came of it.
const arrive = async (panel, workspace) => {
  const before = answers(panel)
  await goTo(panel, workspace)
  await expect.poll(() => answers(panel)).toBeGreaterThan(before)
  await panel.answered('focus.get')
}

test('shows the issue of each workspace, and the list for one without', async ({ panel }) => {
  panel.focus = PLAIN
  await panel.open()
  await panel.shows(MINE)
  await goTo(panel, RETRY)
  await expect(panel.title).toHaveText('Retry queued writes')
  await goTo(panel, BANNER)
  await expect(panel.title).toHaveText('Show a conflict banner')
  await panel.back.click()
  await panel.shows(ENG)
  await goTo(panel, RETRY)
  await expect(panel.title).toHaveText('Retry queued writes')
  await goTo(panel, PLAIN)
  await panel.shows(ENG)
  await expect(panel.title).toHaveCount(0)
})

test('starts on the issue of the workspace in front', async ({ panel }) => {
  panel.focus = BANNER
  await panel.open()
  await expect(panel.title).toHaveText('Show a conflict banner')
  await panel.back.click()
  await panel.shows(ENG)
})

test('nothing moves while the workspace stays the same', async ({ panel }) => {
  panel.focus = RETRY
  await panel.open()
  await panel.back.click()
  await panel.openIssue('ENG-3')
  await arrive(panel, { ...RETRY, terminals: [{ id: 't1', title: 'renamed' }] })
  await expect(panel.title).toHaveText('Cut the start time')
  // Orca can't always tell which workspace is in front.
  await arrive(panel, null)
  await arrive(panel, RETRY)
  await expect(panel.title).toHaveText('Cut the start time')
  await panel.back.click()
  await arrive(panel, RETRY)
  await panel.shows(ENG)
})

test('settings make way for the issue of another workspace', async ({ panel }) => {
  panel.focus = PLAIN
  await panel.open()
  await panel.shows(MINE)
  await panel.button('Connection and API keys').click()
  await goTo(panel, RETRY)
  await expect(panel.title).toHaveText('Retry queued writes')
})

test('an unfinished comment is there again after a look at another workspace', async ({ panel }) => {
  panel.focus = RETRY
  await panel.open()
  await panel.comment.fill('Half a thought')
  await goTo(panel, BANNER)
  await expect(panel.title).toHaveText('Show a conflict banner')
  await expect(panel.comment).toHaveValue('')
  await goTo(panel, RETRY)
  await expect(panel.title).toHaveText('Retry queued writes')
  await expect(panel.comment).toHaveValue('Half a thought')
})

test('comes back to the same issue and comment after Orca unloaded it', async ({ panel }) => {
  panel.focus = RETRY
  await panel.open()
  await panel.back.click()
  await panel.openIssue('ENG-3')
  await panel.comment.pressSequentially('Half a thought')
  await expect.poll(() => panel.lastSaved('ui:place')?.drafts).toEqual({ 'ws-acme|ENG-3': 'Half a thought' })
  await panel.page.reload()
  await expect(panel.title).toHaveText('Cut the start time')
  await expect(panel.comment).toHaveValue('Half a thought')
})

test('loaded again in another workspace, it opens on that issue and still has the comment', async ({ panel }) => {
  panel.focus = RETRY
  await panel.open()
  await panel.comment.fill('Half a thought')
  await expect.poll(() => panel.lastSaved('ui:place')?.drafts).toEqual({ 'ws-acme|ENG-1': 'Half a thought' })
  panel.focus = BANNER
  await panel.page.reload()
  await expect(panel.title).toHaveText('Show a conflict banner')
  await goTo(panel, RETRY)
  await expect(panel.title).toHaveText('Retry queued writes')
  await expect(panel.comment).toHaveValue('Half a thought')
})

test('a comment that was sent is not kept', async ({ panel }) => {
  panel.focus = RETRY
  await panel.open()
  await panel.comment.fill('All of it')
  await expect.poll(() => panel.lastSaved('ui:place')?.drafts).toEqual({ 'ws-acme|ENG-1': 'All of it' })
  await panel.comment.press('Control+Enter')
  await expect(panel.toast).toHaveText('Comment added')
  await expect.poll(() => panel.lastSaved('ui:place')?.drafts).toEqual({})
})

test('a workspace named after one of my issues shows it, also when the list shows others', async ({ panel }) => {
  panel.focus = PLAIN
  await panel.open()
  await panel.shows(MINE)
  await panel.pickTeam('Engineering')
  await expect(panel.row('LAB-6')).toHaveCount(0)
  await goTo(panel, { workspaceId: 'orca-named', branch: 'feat/anything', displayName: 'Plot the growth curves' })
  await expect(panel.title).toHaveText('Plot the growth curves')
  expect(panel.inputs('issue.get').at(-1)).toMatchObject({ workspace: 'ws-home', key: 'LAB-6' })
})

test('the newest workspace wins, whichever answer comes first', async ({ panel }) => {
  panel.focus = PLAIN
  await panel.open()
  await panel.shows(MINE)
  let release
  const held = new Promise((resolve) => (release = resolve))
  let asked = 0
  panel.answer('focus.get', async (input, next) => {
    const first = ++asked === 1
    const answer = await next()
    if (first) await held
    return answer
  })
  await goTo(panel, RETRY)
  await expect.poll(() => asked).toBe(1)
  await goTo(panel, BANNER)
  await expect(panel.title).toHaveText('Show a conflict banner')
  const before = answers(panel)
  release()
  await expect.poll(() => answers(panel)).toBe(before + 1)
  await panel.answered('focus.get')
  await expect(panel.title).toHaveText('Show a conflict banner')
})

// The main copies of the made-up Orca projects. Engineering has a team's name, Website is picked for Design,
// a label leads to Tools, and Attic has no team.
const main = (project) => ({ workspaceId: `identity:main-${project}`, branch: 'refs/heads/main', displayName: 'main' })
const DES = [['In Progress 0'], ['Todo 1', 'DES-5'], ['Canceled 1']]
const LAB = [['In Progress 0'], ['Todo 0'], ['Backlog 1', 'LAB-6']]
const withProjects = test.extend({
  panel: async ({ panel }, use) => {
    for (const project of ['engineering', 'website', 'tools', 'attic']) panel.orca.worktrees.push({ id: `wt-${project}`, identity: { key: `main-${project}` }, repoId: `repo-${project}`, isMainWorktree: true, branch: 'refs/heads/main', displayName: 'main', linkedLinearIssue: null })
    panel.linear.find('LAB-6').labels.push({ id: 'label-tools', name: 'Tools', color: '#4ea7fc' })
    await panel.handlers['work.pick']({ workspace: 'ws-acme', key: 'DES-5', projectId: 'repo-website' })
    // The worker reads my issues by itself, for the status bar.
    await panel.handlers['issues.list']({ view: 'mine', workspace: 'all' })
    await use(panel)
  }
})

withProjects('the list goes to the team of each project, and stays in one without a team', async ({ panel }) => {
  panel.focus = main('engineering')
  await panel.open({ ui: { team: 'team-des', view: 'backlog' } })
  await panel.shows(ENG)
  await expect(panel.team).toContainText('Engineering')
  await expect(panel.tab('My issues')).toHaveAttribute('aria-selected', 'true')
  await goTo(panel, main('website'))
  await panel.shows(DES)
  await goTo(panel, main('tools'))
  await panel.shows(LAB)
  await arrive(panel, main('attic'))
  await panel.shows(LAB)
  await expect(panel.team).toContainText('Lab')
})

withProjects('an issue opens with the list of its team behind it', async ({ panel }) => {
  panel.focus = main('website')
  await panel.open()
  await panel.shows(DES)
  await goTo(panel, RETRY)
  await expect(panel.title).toHaveText('Retry queued writes')
  await panel.back.click()
  await panel.shows(ENG)
  await expect(panel.team).toContainText('Engineering')
})

withProjects('a team and a tab picked by hand stay until another workspace comes', async ({ panel }) => {
  panel.focus = main('engineering')
  await panel.open()
  await panel.shows(ENG)
  await panel.pickTeam('All teams')
  await panel.shows(MINE)
  await panel.tab('Backlog').click()
  await panel.shows([['Backlog 3', 'ENG-20', 'ENG-21', 'LAB-6']])
  await arrive(panel, { ...main('engineering'), terminals: [{ id: 't1', title: 'renamed' }] })
  await panel.shows([['Backlog 3', 'ENG-20', 'ENG-21', 'LAB-6']])
  await expect.poll(() => panel.lastSaved('ui')).toMatchObject({ team: null, view: 'backlog' })
  // Orca loads the sidebar again when it was hidden.
  await panel.page.reload()
  await panel.shows([['Backlog 3', 'ENG-20', 'ENG-21', 'LAB-6']])
  await expect(panel.team).toContainText('All teams')
  await goTo(panel, main('website'))
  await panel.shows(DES)
})

withProjects('a search and a project of another workspace are cleared', async ({ panel }) => {
  panel.focus = main('engineering')
  await panel.open()
  await panel.shows(ENG)
  await panel.chip('Project').click()
  await panel.item('Billing').click()
  await panel.shows([['In Progress 0'], ['Todo 1', 'ENG-4']])
  await panel.search.fill('invoices')
  const release = panel.hold('issues.search')
  await panel.search.press('Enter')
  await goTo(panel, main('website'))
  await panel.shows(DES)
  await expect(panel.search).toHaveValue('')
  await expect(panel.chip('Project')).toHaveText('Project')
  // Its answer comes late, and is for a search that is gone.
  release()
  await panel.answered('issues.search')
  await panel.shows(DES)
})

withProjects('a filter on one Linear workspace moves along with the team', async ({ panel }) => {
  panel.focus = main('engineering')
  await panel.open({ ui: { workspace: 'ws-acme' } })
  await panel.shows(ENG)
  await goTo(panel, main('tools'))
  await panel.shows(LAB)
  expect(panel.inputs('issues.list').at(-1)).toMatchObject({ workspace: 'ws-home', team: 'team-lab' })
})

withProjects('the switched list is still there when Orca unloads the sidebar at once', async ({ panel }) => {
  panel.focus = main('engineering')
  await panel.open()
  await panel.shows(ENG)
  await goTo(panel, main('website'))
  await expect.poll(() => panel.lastSaved('ui:place')?.orcaWorkspace).toBe('identity:main-website')
  expect(panel.lastSaved('ui')).toMatchObject({ team: 'team-des' })
  await panel.page.reload()
  await panel.shows(DES)
})

withProjects('the full tab keeps its team', async ({ panel }) => {
  panel.focus = main('engineering')
  await panel.open({ path: 'panel/tab.html', stored: { 'ui:tab': { team: 'team-lab', view: 'backlog' } } })
  await panel.shows([['Backlog 1', 'LAB-6']])
  await arrive(panel, main('website'))
  await panel.shows([['Backlog 1', 'LAB-6']])
  await expect(panel.team).toContainText('Lab')
})
