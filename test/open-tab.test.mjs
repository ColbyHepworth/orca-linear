import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createOpenTab, dataFolder, isTabWorkspace, keyOfFolder } from '../src/open-tab.mjs'

test('opens its file with this plugin, and leaves the file as it is the next time', async (t) => {
  const folder = join(mkdtempSync(join(tmpdir(), 'open-tab-')), 'Linear issues')
  t.after(() => rmSync(join(folder, '..'), { recursive: true }))
  const commands = []
  const openTab = createOpenTab({ run: async (args) => void commands.push(args), ownKey: async () => 'pat.linear-issues', folder })
  await openTab()
  const file = join(folder, 'Linear Issues')
  assert.equal(readFileSync(file, 'utf8'), '')
  writeFileSync(file, 'kept')
  await openTab()
  assert.equal(readFileSync(file, 'utf8'), 'kept')
  assert.deepEqual(commands, Array(2).fill(['plugin', 'open', 'pat.linear-issues', '--editor', file]))
})

test('tells the installed plugin from the one loaded from a folder', () => {
  const plugins = [
    { pluginKey: 'pat.other', isDev: true },
    { pluginKey: 'pat.linear-issues', isDev: false, source: { kind: 'git', contentHash: 'abc123' } },
    { pluginKey: 'local.linear-issues', isDev: true }
  ]
  assert.equal(keyOfFolder({ plugins }, '/orca/plugins/pat.linear-issues/abc123/'), 'pat.linear-issues')
  assert.equal(keyOfFolder({ plugins }, '/home/pat/code/'), 'local.linear-issues')
  assert.equal(keyOfFolder({ plugins: plugins.slice(0, 2) }, '/home/pat/code/'), null)
})

test('keeps its file where each system keeps app data', () => {
  assert.equal(dataFolder({ platform: 'win32', env: { LOCALAPPDATA: 'L' }, home: 'H' }), 'L')
  assert.equal(dataFolder({ platform: 'darwin', env: {}, home: 'H' }), join('H', 'Library', 'Application Support'))
  assert.equal(dataFolder({ platform: 'linux', env: {}, home: 'H' }), join('H', '.local', 'share'))
})

test('knows the workspace of the tab by its folder', () => {
  assert.equal(isTabWorkspace('made-up-id::C:\\Data\\Linear issues', 'C:\\Data\\Linear Issues'), true)
  assert.equal(isTabWorkspace('made-up-id::/data/Linear Issues', '/data/Linear Issues'), true)
  assert.equal(isTabWorkspace('identity:made-up', '/data/Linear Issues'), false)
  assert.equal(isTabWorkspace(undefined), false)
})
