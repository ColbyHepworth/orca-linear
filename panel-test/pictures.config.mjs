import { defineConfig } from '@playwright/test'
import base from '../playwright.config.mjs'

// Pictures before and after a change that should not show. They depend on the computer's fonts and
// Chrome version, so they stay out of Git: run once with --update-snapshots, change, run again.
export default defineConfig({
  ...base,
  testDir: '.',
  globalSetup: './browser.mjs',
  testIgnore: [],
  testMatch: 'pictures.spec.mjs',
  outputDir: '../.scratch/pictures-diff',
  snapshotPathTemplate: '../.scratch/pictures/{arg}{ext}',
  expect: { timeout: 10_000, toHaveScreenshot: { maxDiffPixels: 0, threshold: 0.04 } }
})
