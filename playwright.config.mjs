import { defineConfig } from '@playwright/test'

// The panel's tests, in the Chrome that is already on the computer. To step through a failure, add
// --trace on.
export default defineConfig({
  testDir: './panel-test',
  globalSetup: './panel-test/browser.mjs',
  testIgnore: '**/pictures.spec.mjs',
  outputDir: './.scratch/panel-test',
  fullyParallel: true,
  workers: 3,
  reporter: 'line',
  timeout: 40_000,
  expect: { timeout: 10_000 },
  use: { connectOptions: { wsEndpoint: process.env.PANEL_TEST_BROWSER ?? '' }, viewport: { width: 380, height: 800 }, locale: 'en-US', timezoneId: 'UTC', screenshot: 'only-on-failure' }
})
