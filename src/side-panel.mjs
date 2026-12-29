// Closes Orca's right side panel while the tab is in front, and opens it again when the tab is left.
//
// A plugin can flip that panel but can't see whether it is open. The tab's page tells its own width, which
// grows when the panel closes. The page also checks in every second: it stops when the tab is closed or
// another tab of its row comes to the front. When another workspace comes to the front the page stays
// loaded at its old width, so that is known from Orca's `workspace.changed`.
//
//   tab.here  { width, window }             → answers after HOLD_MS, and the page asks again
//   tab.size  { width, window, measured? }  → null, after each change of its width. `measured` answers the
//                                             `tab.measure` that this posts, once the page is drawn
//
// What it closed is kept in storage, so the panel also comes back after a restart.
const KEY = 'sidePanel'
const HOLD_MS = 1000
// A page that is still there asks again at once, but the computer can be busy.
const AGAIN_MS = 1500
// Less than the width of any side panel.
const MOVED = 60
const SAME = 12
// How often one visit flips the panel without seeing the page change, before it leaves the panel alone.
const TRIES = 2

// Orca's window tells 0 as its own width at times.
const sameWindow = (a, b) => !a.window || !b.window || a.window === b.window

const pause = (ms) => new Promise((done) => setTimeout(done, ms).unref?.())

export function createSidePanel({ host, storage, post, log = () => {}, holdMs = HOLD_MS, againMs = AGAIN_MS, startMs = 5000, settleMs = 700, quietMs = 150, reloadMs = 400 }) {
  // Whether the page is loaded and whether the tab's workspace is in front. Null while that isn't known yet.
  let loadedPage = null
  let front = null
  let request = null
  // The page's last width that stood still, and the newest.
  let still = null
  let size = null
  let quiet = null
  let measured = null
  // Whether this visit was dealt with, and the width of the panel that was closed for it.
  let visiting = false
  let closed = null
  // The page's size with the panel closed, so that a next visit doesn't have to flip it to find out.
  let without = null
  let tries = 0
  let working = null

  const kept = Promise.resolve(storage.get(KEY))
    .then((value) => {
      if (Number.isFinite(value?.width)) [closed, visiting] = [value.width, true]
    })
    .catch(() => {})
  const keep = (width) => {
    closed = width
    return Promise.resolve(width === null ? storage.delete(KEY) : storage.set(KEY, { width })).catch((error) => log(`side panel: ${error.message}`))
  }

  const flip = () => host.call('commands.run', { action: 'sidebar.right.toggle' })
  // Asks for the page's width as it is drawn now. There is none while the page loads or Orca's window is hidden.
  async function measure() {
    const answer = new Promise((done) => (measured = () => done(true)))
    post('tab.measure')
    if (!(await Promise.race([answer, pause(settleMs)]))) return false
    still = size
    return true
  }

  // Flips the panel and tells how much wider the page got.
  async function flipAndLook() {
    const from = size.width
    await flip()
    for (const until = Date.now() + settleMs; Date.now() < until && inFront(); ) {
      if (!(await measure())) break
      if (Math.abs(size.width - from) > MOVED) break
    }
    return size.width - from
  }

  // Answers false when it has to be tried again.
  async function arrive() {
    // It stayed closed over a restart.
    if (closed !== null) return true
    // Orca can tell that the tab is in front before the page has its new width. So a page that looks as if the
    // panel is closed is looked at until that is sure.
    const until = Date.now() + settleMs
    do {
      // The user may have left meanwhile.
      if (!(await measure()) || !inFront()) return false
      if (without?.width !== size.width || !sameWindow(without, size)) break
      if (Date.now() >= until) return true
      await pause(quietMs / 3)
    } while (true)
    const wider = await flipAndLook()
    if (wider > MOVED) {
      without = size
      await keep(wider)
      return true
    }
    // It was closed already, or the page is too busy to tell. Either way it goes back.
    const back = await flipAndLook()
    if (wider < -MOVED) {
      if (back > MOVED) without = size
      return true
    }
    return ++tries >= TRIES
  }

  async function leave() {
    if (closed === null) return
    await keep(null)
    await flip()
  }

  const inFront = () => (front === false || loadedPage === false ? false : front && loadedPage)
  // One step at a time, until what was done fits where the user is.
  function follow() {
    working ??= (async () => {
      await kept
      for (let here = inFront(); here !== null && here !== visiting; here = inFront()) {
        if (!here) {
          tries = 0
          await leave()
        } else if (!(await arrive())) break
        visiting = here
      }
    })()
      .catch((error) => log(`side panel: ${error.code ?? error.message}`))
      .finally(() => (working = null))
    return working
  }

  // A page that loads again, or asks again, is back in time.
  let gone = null
  function goneAfter(ms) {
    clearTimeout(gone)
    gone = setTimeout(() => {
      loadedPage = false
      void follow()
    }, ms)
    gone.unref?.()
  }
  // After a restart the page needs longer.
  goneAfter(startMs)

  function resized(next) {
    if (!Number.isFinite(next?.width) || next.width <= 0) return
    size = { width: next.width, window: next.window }
    still ??= size
    clearTimeout(quiet)
    quiet = setTimeout(() => {
      if (working) return
      const narrower = sameWindow(still, size) ? still.width - size.width : 0
      still = size
      // Opened by hand while the tab is in front, so it stays.
      if (closed !== null && Math.abs(narrower - closed) <= SAME) void keep(null)
    }, quietMs)
  }

  return {
    'tab.here': async (input, { signal } = {}) => {
      resized(input)
      clearTimeout(gone)
      loadedPage = true
      const mine = (request = {})
      void follow()
      await new Promise((done) => {
        const end = (ms) => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', left)
          if (request === mine) goneAfter(ms)
          done()
        }
        const left = () => end(reloadMs)
        const timer = setTimeout(() => end(againMs), holdMs)
        signal?.addEventListener('abort', left)
      })
      return null
    },
    'tab.size': async (input) => {
      resized(input)
      if (input?.measured && input.width > 0) measured?.()
      return null
    },

    // Another workspace came to the front. `isTab` says whether it is the tab's.
    moved(isTab) {
      front = isTab
      return follow()
    }
  }
}
