import { fork } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

// One Chrome for the whole run, in a process of its own that ends it once the run is gone, however the
// run ended. Windows can take half a minute to clear a closed Chrome away, and a run would wait for it.
// It works from the temporary folder, so that this one can be moved or deleted meanwhile.
const HERE = fileURLToPath(import.meta.url)

export default async function startBrowser() {
  const keeper = fork(HERE, { cwd: tmpdir(), detached: true, stdio: 'ignore' })
  process.env.PANEL_TEST_BROWSER = await new Promise((resolve, reject) => {
    keeper.once('message', ({ endpoint, error }) => (endpoint ? resolve(endpoint) : reject(new Error(error))))
    keeper.once('exit', () => reject(new Error('Chrome did not start.')))
  })
  keeper.unref()
  return () => keeper.disconnect()
}

if (process.argv[1] === HERE && process.send) {
  try {
    const server = await chromium.launchServer({ channel: 'chrome', args: ['--disable-gpu'] })
    process.once('disconnect', () => server.kill().finally(() => process.exit()))
    process.send({ endpoint: server.wsEndpoint() })
  } catch (error) {
    process.send({ error: error.message }, () => process.exit(1))
  }
}
