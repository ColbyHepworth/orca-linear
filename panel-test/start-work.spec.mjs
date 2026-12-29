import { expect, test } from './panel.mjs'

const made = (panel) => panel.orca.commands.filter((c) => c[1] === 'create')
const option = (command, name) => command[command.indexOf(name) + 1]

test('starts in the project named after the team', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.button('Start in Engineering').click()
  await expect(panel.toast).toHaveText('Started ENG-1 in Engineering')
  expect(made(panel)).toHaveLength(1)
  expect(option(made(panel)[0], '--repo')).toBe('id:repo-engineering')
  expect(option(made(panel)[0], '--branch')).toBe('fix/retry-queued-writes')
})

test('asks once where a team’s issues start, and remembers it', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('DES-5')
  await panel.button('Start in…').click()
  await expect(panel.menu).toContainText('Where do DES issues start?')
  await panel.item('Website').click()
  await expect(panel.toast).toHaveText('Started DES-5 in Website')
  expect(panel.inputs('work.pick')).toMatchObject([{ key: 'DES-5', projectId: 'repo-website', scope: 'team' }])
  await expect(panel.button('Start in Website')).toBeVisible()
})

test('another project can be picked for one issue, or for the whole team', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-2')
  await panel.button('Pick another project').click()
  await expect(panel.menu).toContainText('ENG-2 and its sub-issues start in')
  await panel.item('Tools').click()
  await expect(panel.button('Start in Tools')).toBeEnabled()
  await panel.button('Pick another project').click()
  await panel.item('Start them in Tools').click()
  await expect.poll(() => panel.inputs('work.pick').map((i) => [i.projectId, i.scope])).toEqual([['repo-tools', 'issue'], ['repo-tools', 'team']])
  await panel.back.click()
  await panel.openIssue('ENG-3')
  await expect(panel.button('Start in Tools')).toBeVisible()
})

test('a label names the project for its issue, and never moves the whole team there', async ({ panel }) => {
  panel.linear.find('ENG-2').labels = [{ id: 'label-website', name: 'Website', color: null }]
  await panel.open()
  await panel.openIssue('ENG-2')
  await expect(panel.button('Start in Website')).toBeVisible()
  await panel.button('Pick another project').click()
  await expect(panel.menu).toContainText('ENG-2 and its sub-issues start in')
  await expect(panel.menu).not.toContainText('Every ENG issue')
  await panel.item('Website').click()
  await expect.poll(() => panel.inputs('work.find').length).toBe(2)
  await expect(panel.button('Start in Website')).toBeEnabled()
  await panel.button('Pick another project').click()
  await expect(panel.menu).toContainText('ENG-2 and its sub-issues start in')
  await expect(panel.menu).not.toContainText('Every ENG issue')
})

test('follows a label that was added in Linear while the issue is open', async ({ panel }) => {
  await panel.open()
  await panel.openIssue('ENG-2')
  await expect(panel.button('Start in Engineering')).toBeVisible()
  panel.linear.find('ENG-2').labels = [{ id: 'label-website', name: 'Website', color: null }]
  await panel.comment.fill('It belongs to the website.')
  await panel.button('Comment').click()
  await expect(panel.button('Start in Website')).toBeEnabled()
})

test('asks where an issue starts when its labels name two projects', async ({ panel }) => {
  panel.linear.find('DES-5').labels = ['Website', 'Tools'].map((name) => ({ id: `label-${name}`, name, color: null }))
  await panel.open()
  await panel.openIssue('DES-5')
  await panel.button('Start in…').click()
  await expect(panel.menu).toContainText('Where does DES-5 start?')
  await panel.item('Tools').click()
  await expect(panel.toast).toHaveText('Started DES-5 in Tools')
  expect(panel.inputs('work.pick')).toMatchObject([{ key: 'DES-5', projectId: 'repo-tools', scope: 'issue' }])
})

test('nothing can start while another project is being picked', async ({ panel }) => {
  const release = panel.hold('work.pick')
  await panel.open()
  await panel.openIssue('ENG-2')
  await panel.button('Pick another project').click()
  await panel.item('Tools').click()
  await expect(panel.button('Start in Engineering')).toBeDisabled()
  release()
  await expect(panel.button('Start in Tools')).toBeEnabled()
})

test('a pick that fails leaves the project as it was', async ({ panel }) => {
  panel.fail('work.pick', 'Pick a project that is in Orca.')
  await panel.open()
  await panel.openIssue('ENG-2')
  await panel.button('Pick another project').click()
  await panel.item('Tools').click()
  await expect(panel.toast).toHaveText('Pick a project that is in Orca.')
  await expect(panel.button('Start in Engineering')).toBeEnabled()
})

test('an issue that has a workspace opens it', async ({ panel }) => {
  panel.orca.worktrees = [{ id: 'wt-1', displayName: 'Retry queued writes', branch: 'refs/heads/fix/retry' }]
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.button('Open workspace').click()
  await expect.poll(() => panel.workspacesOpened).toEqual(['wt-1'])
  await expect(panel.button('Start in')).toHaveCount(0)
})

test('where another issue is worked on never shows on the open one', async ({ panel }) => {
  panel.orca.worktrees = [{ id: 'wt-1', displayName: 'Retry queued writes', branch: 'refs/heads/fix/retry' }]
  const release = panel.hold('work.find', (input) => input.key === 'ENG-1')
  await panel.open()
  await panel.openIssue('ENG-1')
  await expect.poll(() => panel.inputs('work.find').length).toBe(1)
  await panel.back.click()
  await panel.openIssue('ENG-2')
  await expect(panel.button('Start in Engineering')).toBeVisible()
  release()
  await panel.answered('work.find', (input) => input.key === 'ENG-1')
  await expect(panel.button('Start in Engineering')).toBeVisible()
  await expect(panel.button('Open workspace')).toHaveCount(0)
})

test('several workspaces are told apart by name', async ({ panel }) => {
  panel.orca.worktrees = [{ id: 'wt-1', displayName: 'Retry queued writes', branch: 'a' }, { id: 'wt-2', displayName: 'Second try', branch: 'pat/eng-1-again' }]
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.button('Open Second try').click()
  await expect.poll(() => panel.workspacesOpened).toEqual(['wt-2'])
  await expect(panel.button('Open Retry queued writes')).toBeVisible()
})

test('says that it is starting, also after coming back to the issue', async ({ panel }) => {
  const release = panel.hold('work.start')
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.button('Start in Engineering').click()
  await expect(panel.button('Starting…')).toBeDisabled()
  await panel.back.click()
  await panel.openIssue('ENG-3')
  await expect(panel.button('Start in Engineering')).toBeEnabled()
  await panel.back.click()
  await panel.openIssue('ENG-1')
  await expect(panel.button('Starting…')).toBeDisabled()
  release()
  await expect(panel.toast).toHaveText('Started ENG-1 in Engineering')
  await expect(panel.button('Start in Engineering')).toBeEnabled()
})

for (const [answer, says] of [
  [{ created: false }, 'Opened the workspace that is already on it'],
  [{ created: true, started: false, project: 'Tools' }, 'Made the workspace in Tools, but its chat did not start. Start one there.'],
  [{ created: true, started: true, named: false, project: 'Tools' }, 'Started ENG-1 in Tools, but could not name it after the issue'],
  [{ error: { kind: 'error', message: 'Orca is busy.' } }, 'Orca is busy.']
]) {
  test(`says how the start went: ${says}`, async ({ panel }) => {
    panel.answer('work.start', answer)
    await panel.open()
    await panel.openIssue('ENG-1')
    await panel.button('Start in Engineering').click()
    await expect(panel.toast).toHaveText(says)
  })
}

test('a start that takes too long is not sent again', async ({ panel }) => {
  panel.lose('work.start', 'timeout')
  await panel.open()
  await panel.openIssue('ENG-1')
  await panel.button('Start in Engineering').click()
  await expect(panel.toast).toHaveText('Orca is still starting ENG-1. Its workspace will appear when it is ready.')
  expect(panel.inputs('work.start')).toHaveLength(1)
})

test('says why work cannot start', async ({ panel }) => {
  panel.fail('work.find', 'Orca is closed.')
  await panel.open()
  await panel.openIssue('ENG-1')
  await expect(panel.main).toContainText('Can\'t start work: Orca is closed.')
})
