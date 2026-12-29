// What the panel asks of the plugin's worker and of Orca.
import { toast } from './dom.mjs'
import { safeUrl } from './markdown.mjs'

// A read sent while the worker restarts (an update, a re-enable) can be lost; it times out and
// is sent once more. Writes are never sent twice.
const RETRY_CODES = ['timeout', 'unavailable']
const WRITES = ['issue.update', 'issue.comment', 'keys.add', 'keys.remove', 'work.open', 'work.pick', 'work.start']
async function send(name, input, timeoutMs) {
  try {
    return await orca.plugin.request(name, input ?? {}, { timeoutMs })
  } catch (error) {
    if (WRITES.includes(name) || !RETRY_CODES.includes(error?.code)) throw error
    return orca.plugin.request(name, input ?? {}, { timeoutMs })
  }
}

export async function request(name, input) {
  // Writes and the first CLI call can take a while; reads answer from the cache. Making a workspace
  // takes longest.
  const out = await send(name, input, name === 'work.start' ? 120_000 : /^(issue\.|keys\.|work\.|issues\.search)/.test(name) ? 60_000 : 25_000)
  if (out && typeof out === 'object' && out.error && !Array.isArray(out)) {
    throw Object.assign(new Error(out.error.message), { kind: out.error.kind, retryAfterMs: out.error.retryAfterMs })
  }
  return out
}

export function openExternal(url) {
  if (!safeUrl(url)) return
  Promise.resolve(orca.shell?.openExternal?.(url)).catch(() => toast('Orca could not open the link.', true))
}
