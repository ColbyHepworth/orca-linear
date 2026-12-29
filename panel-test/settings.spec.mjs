import { MINE, expect, test } from './panel.mjs'

const gear = (panel) => panel.button('Connection and API keys')
const key = (panel) => panel.page.getByRole('textbox', { name: 'Linear API key' })

test('shows how each Linear workspace is reached', async ({ panel }) => {
  await panel.open()
  await gear(panel).click()
  await expect(panel.main.locator('.wsrow')).toHaveText(['Aacme' + 'API key · cycles on' + 'Remove key', 'Hhome-lab' + 'Orca’s Linear connection' + 'Connected'])
  await expect(panel.main).toContainText('Mode: Auto')
  await expect(panel.footer).toContainText('Connection and API keys')
  await expect(panel.tab('My issues')).toBeHidden()
})

test('the gear and Back both return to the list', async ({ panel }) => {
  await panel.open()
  await gear(panel).click()
  await gear(panel).click()
  await panel.shows(MINE)
  await gear(panel).click()
  await panel.back.click()
  await panel.shows(MINE)
})

test('adds an API key', async ({ panel }) => {
  await panel.open()
  await gear(panel).click()
  await key(panel).fill('lin_api_made_up')
  await panel.button('Add key').click()
  await expect(panel.toast).toHaveText('API key added for home-lab')
  await expect(panel.button('Remove key')).toHaveCount(2)
  await expect(key(panel)).toHaveValue('')
})

test('a refused API key says why and stays to be corrected', async ({ panel }) => {
  await panel.open()
  await gear(panel).click()
  await key(panel).fill('lin_api_wrong')
  await key(panel).press('Enter')
  await expect(panel.main).toContainText('Linear refused the API key.')
  await expect(key(panel)).toHaveValue('lin_api_wrong')
  await expect(panel.button('Add key')).toBeEnabled()
})

test('removes an API key', async ({ panel }) => {
  await panel.open()
  await gear(panel).click()
  await panel.button('Remove key').click()
  await expect(panel.toast).toHaveText('Removed the API key for acme')
  await expect(panel.button('Remove key')).toHaveCount(0)
})

test('opens Linear’s page for API keys', async ({ panel }) => {
  await panel.open()
  await gear(panel).click()
  await panel.button('Open Linear’s API key settings').click()
  await expect.poll(() => panel.opened).toEqual(['https://linear.app/settings/account/security'])
})

test('says when no workspace is connected', async ({ panel }) => {
  panel.answer('app.state', { workspaces: [], errors: [], keys: [], mode: 'cli', focus: null })
  await panel.open()
  await gear(panel).click()
  await expect(panel.main).toContainText('No Linear workspace is connected yet.')
  await expect(panel.main).toContainText('Mode: Orca’s Linear connection only')
})
