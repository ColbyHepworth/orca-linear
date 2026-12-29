import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSidePanel } from '../src/side-panel.mjs'
import { fakeStorage } from './fakes.mjs'

const wait = (ms = 200) => new Promise((done) => setTimeout(done, ms))

// Orca's window with a side panel of 408 beside a tab. The page tells its width as the real one does. While
// another workspace is in front, it keeps its old width and draws nothing.
function setup(t, { open, storage = fakeStorage(), left = 300, times = {}, ...how } = {}) {
  // `busy` keeps the page from telling anything until then, `wide` is the width of the side panel, and
  // `window` what the page says about Orca's own window.
  const orca = { open, left, flips: 0, busy: 0, wide: 408, window: 1366, onFlip: () => {}, ...how }
  let inFront = true
  let width
  let side = null
  let page = null
  const ended = []
  let run = 0
  const free = () => new Promise((done) => setTimeout(done, orca.busy - Date.now()))
  const tell = async (more) => {
    if (orca.busy > Date.now()) await free()
    void side['tab.size']({ width, window: orca.window, ...more })
  }
  const lay = () => {
    const now = 1320 - orca.left - (orca.open ? orca.wide : 0)
    if (!inFront || now === width) return
    width = now
    if (page) tell()
  }
  const start = () => {
    // The worker before a restart does nothing any more.
    const mine = ++run
    const own = { ...storage, delete: async (key) => mine === run && storage.delete(key) }
    const host = {
      call: async (method, { action }) => {
        if (mine !== run) return
        assert.deepEqual([method, action], ['commands.run', 'sidebar.right.toggle'])
        orca.flips++
        orca.open = !orca.open
        orca.onFlip(orca)
        setTimeout(lay, 2)
      }
    }
    const post = (event) => {
      assert.equal(event, 'tab.measure')
      const drawn = () => inFront && page?.drawn && tell({ measured: true })
      setTimeout(drawn, 12)
    }
    side = createSidePanel({ host, storage: own, post, holdMs: 10, againMs: 25, startMs: 40, settleMs: 60, quietMs: 4, reloadMs: 15, ...times })
  }
  lay()
  start()
  t.after(() => [...ended, page].forEach((p) => p?.abort()))
  return {
    orca,
    storage,
    start,
    front(isTab) {
      inFront = isTab
      // Later than the page can be asked for its width.
      setTimeout(lay, 30)
      return side.moved(isTab)
    },
    // `after` is how long the page has no width yet.
    load({ after = 0 } = {}) {
      const mine = (page = new AbortController())
      lay()
      setTimeout(() => (mine.drawn = true), after)
      void (async () => {
        while (!mine.signal.aborted && page === mine) {
          if (orca.busy > Date.now()) await free()
          await side['tab.here']({ width: mine.drawn ? width : 0, window: orca.window }, { signal: mine.signal })
        }
      })()
    },
    // Another tab of the row comes to the front. Orca ends the request of a page only when its tab is closed.
    unload({ closed = false } = {}) {
      if (closed) page.abort()
      ended.push(page)
      page = null
    },
    byHand(change) {
      Object.assign(orca, change)
      lay()
    }
  }
}

async function visit(t, options) {
  const it = setup(t, options)
  void it.front(true)
  it.load()
  await wait()
  return it
}

test('closes the side panel for the tab, and opens it again however the tab is left', async (t) => {
  const it = await visit(t, { open: true })
  assert.equal(it.orca.open, false)
  // Longer than one request stays open.
  await wait(100)
  assert.deepEqual([it.orca.open, it.orca.flips], [false, 1])

  // Another workspace: the page stays loaded.
  await it.front(false)
  assert.equal(it.orca.open, true)
  await it.front(true)
  assert.equal(it.orca.open, false)

  for (const closed of [false, true]) {
    it.unload({ closed })
    await wait()
    assert.equal(it.orca.open, true)
    it.load()
    await wait()
    assert.equal(it.orca.open, false)
  }
})

test('leaves a side panel that was closed alone, and flips it only once to find out', async (t) => {
  const it = await visit(t, { open: false })
  assert.deepEqual([it.orca.open, it.orca.flips], [false, 2])
  await it.front(false)
  await it.front(true)
  assert.deepEqual([it.orca.open, it.orca.flips], [false, 2])
})

test('a side panel opened by hand while the tab is in front stays open', async (t) => {
  const it = await visit(t, { open: true })
  it.byHand({ open: true })
  await wait()
  await it.front(false)
  assert.deepEqual([it.orca.open, it.orca.flips], [true, 1])
})

test('waits for a page that has no width yet', async (t) => {
  const it = setup(t, { open: true })
  void it.front(true)
  it.load({ after: 100 })
  await wait(60)
  assert.deepEqual([it.orca.open, it.orca.flips], [true, 0])
  await wait(140)
  assert.deepEqual([it.orca.open, it.orca.flips], [false, 1])
})

test('another change of width does not look like the side panel', async (t) => {
  const it = await visit(t, { open: true })
  it.byHand({ left: 0 })
  await wait()
  it.byHand({ left: 300 })
  await wait()
  await it.front(false)
  assert.equal(it.orca.open, true)
})

test('a page that loads again does not flip the side panel', async (t) => {
  const it = await visit(t, { open: true })
  it.unload()
  it.load()
  await wait()
  assert.deepEqual([it.orca.open, it.orca.flips], [false, 1])
})

test('leaving right after coming ends with the side panel open', async (t) => {
  const it = setup(t, { open: true })
  void it.front(true)
  it.load()
  await wait(3)
  await it.front(false)
  await wait()
  assert.equal(it.orca.open, true)
})

test('after a restart, the side panel stays closed for the tab and comes back without it', async (t) => {
  const it = await visit(t, { open: true })
  it.unload()
  it.start()
  void it.front(true)
  it.load()
  await wait()
  assert.equal(it.orca.open, false)

  it.unload()
  it.start()
  await it.front(false)
  assert.equal(it.orca.open, true)
  assert.deepEqual(it.storage.values, {})
})

test('after a restart without the tab, the side panel comes back', async (t) => {
  const it = setup(t, { open: false, storage: fakeStorage({ sidePanel: { width: 408 } }) })
  await it.front(true)
  assert.equal(it.orca.open, false)
  await wait()
  assert.equal(it.orca.open, true)
})

test('a page that is too busy to answer is asked again, and the next visits work too', async (t) => {
  const it = await visit(t, { open: true, times: { settleMs: 45, againMs: 200 }, onFlip: (orca) => orca.flips === 1 && (orca.busy = Date.now() + 80) })
  await wait(300)
  assert.equal(it.orca.open, false)
  for (let i = 0; i < 2; i++) {
    await it.front(false)
    assert.equal(it.orca.open, true)
    await it.front(true)
    await wait()
    assert.equal(it.orca.open, false)
  }
})

test('a side panel that never changes the page is left as it was', async (t) => {
  const it = await visit(t, { open: true, wide: 0 })
  await wait(600)
  assert.deepEqual([it.orca.open, it.orca.flips], [true, 4])
  await it.front(false)
  assert.equal(it.orca.open, true)
})

test('a side panel opened by hand is noticed, also when the window told 0 as its width', async (t) => {
  const it = await visit(t, { open: true, window: 0 })
  it.byHand({ open: true, window: 1366 })
  await wait()
  await it.front(false)
  assert.deepEqual([it.orca.open, it.orca.flips], [true, 1])
})
