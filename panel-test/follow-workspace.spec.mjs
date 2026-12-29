import { MINE, expect, test } from './panel.mjs'

// Orca workspaces: two on an issue, and one without.
const RETRY = { workspaceId: 'orca-retry', branch: 'refs/heads/pat/eng-1-retry', displayName: 'retry' }
const BANNER = { workspaceId: 'orca-banner', branch: 'refs/heads/pat/eng-2-banner', displayName: 'banner' }
const PLAIN = { workspaceId: 'orca-plain', branch: 'refs/heads/main', displayName: 'main' }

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
  await panel.shows(MINE)
  await goTo(panel, RETRY)
  await expect(panel.title).toHaveText('Retry queued writes')
  await goTo(panel, PLAIN)
  await panel.shows(MINE)
  await expect(panel.title).toHaveCount(0)
})

test('starts on the issue of the workspace in front', async ({ panel }) => {
  panel.focus = BANNER
  await panel.open()
  await expect(panel.title).toHaveText('Show a conflict banner')
  await panel.back.click()
  await panel.shows(MINE)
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
  await panel.shows(MINE)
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
