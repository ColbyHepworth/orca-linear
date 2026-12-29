// Opens the plugin as a full tab. Orca gives a plugin a tab only for a file, so there is one small
// file for it, outside every project. The tab has the file's name, by which the manifest gives it to this
// plugin, and Orca's left sidebar shows the name of its folder.
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { LinearError } from './errors.mjs'

const NAME = 'Linear Issues'

export function dataFolder({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (platform === 'win32') return env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
  if (platform === 'darwin') return join(home, 'Library', 'Application Support')
  return env.XDG_DATA_HOME || join(home, '.local', 'share')
}

// This plugin's name in Orca, from Orca's list of plugins. An installed copy runs from a folder named
// after its content. Any other folder is one that was loaded for development.
export function keyOfFolder({ plugins }, folder) {
  const installed = plugins.find((p) => p.source?.contentHash && folder.includes(p.source.contentHash))
  return (installed ?? plugins.find((p) => p.isDev && p.pluginKey.endsWith('.linear-issues')))?.pluginKey ?? null
}

const tabFolder = () => join(dataFolder(), 'orca-linear-issues', NAME)

// Whether a workspace is the tab's own. Orca names the workspace of a folder by the folder's path.
export function isTabWorkspace(id, folder = tabFolder()) {
  const plain = (path) => path.replaceAll('\\', '/').toLowerCase()
  return typeof id === 'string' && plain(id).endsWith(`::${plain(folder)}`)
}

export function createOpenTab({ run, ownKey, folder = tabFolder() }) {
  const file = join(folder, NAME)
  return async () => {
    const key = await ownKey()
    if (!key) throw new LinearError('error', 'Orca does not list this plugin.')
    mkdirSync(folder, { recursive: true })
    try {
      writeFileSync(file, '', { flag: 'wx' })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    await run(['plugin', 'open', key, '--editor', file])
  }
}
