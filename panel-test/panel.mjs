// The panel as Orca shows it: the real page in Chrome, talking to the plugin's own request handlers
// over made-up data. A test can answer a request itself, hold an answer back and post events.
import { test as base, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createAvatars } from '../src/avatars.mjs'
import { createPanelHandlers } from '../src/panel-protocol.mjs'
import { createStartProjects } from '../src/start-projects.mjs'
import { createStartWork } from '../src/start-work.mjs'
import { createIssueStore } from '../src/store.mjs'
import { fakeStorage } from '../test/fakes.mjs'
import { NOW, madeUpLinear, madeUpOrca } from './made-up-linear.mjs'

export { expect }

const ORIGIN = 'http://panel.test'
const ROOT = new URL('../', import.meta.url)
const TYPES = { css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', mjs: 'text/javascript; charset=utf-8' }
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const THEMES = {
  dark: { background: '#0a0a0a', foreground: '#f0f0f0', card: '#0a0a0a', popover: '#171717', 'popover-foreground': '#f0f0f0', 'muted-foreground': '#acacac', border: '#262626', ring: '#737373', destructive: '#ef4444', radius: '6px' },
  light: { background: '#ffffff', foreground: '#0a0a0a', card: '#ffffff', popover: '#ffffff', 'popover-foreground': '#0a0a0a', 'muted-foreground': '#696969', border: '#e5e5e5', ring: '#a1a1a1', destructive: '#dc2626', radius: '6px' }
}

// Runs in the page before the panel does. Orca rejects a request it cannot deliver; the panel's own
// handlers never reject.
function stubOrca({ place, theme, themes }) {
  const listeners = new Map()
  const on = (name, fn) => {
    listeners.set(name, [...(listeners.get(name) ?? []), fn])
    return { dispose() {} }
  }
  const record = (kind, value) => window.panelRecord(kind, value)
  const setTheme = (name) => {
    document.documentElement.className = name
    for (const [key, value] of Object.entries(themes[name])) document.documentElement.style.setProperty(`--orca-${key}`, value)
  }
  window.panelStub = {
    emit: (name, payload) => {
      if (name === 'theme') setTheme(payload)
      for (const fn of listeners.get(name) ?? []) fn(payload)
    }
  }
  window.orca = Object.freeze({
    plugin: {
      request: async (name, input) => {
        const { value, rejected } = await window.panelRequest(name, input)
        if (rejected) throw Object.assign(new Error(rejected.message), rejected)
        return value
      },
      on
    },
    on,
    storage: { get: (key) => window.panelStored(key), set: async (key, value) => void (await record('saved', { [key]: value })) },
    document: { get: async () => ({}), getViewState: () => place, setViewState: (value) => void record('places', value) },
    shell: { openExternal: async (url) => void (await record('opened', url)) }
  })
  new MutationObserver((_, observer) => {
    if (!document.documentElement) return
    observer.disconnect()
    setTheme(theme)
  }).observe(document, { childList: true })
}

export class Panel {
  constructor(page) {
    this.page = page
    this.linear = madeUpLinear()
    this.orca = madeUpOrca()
    this.focus = null
    this.asked = []
    this.done = []
    this.saved = []
    this.opened = []
    this.places = []
    this.workspacesOpened = []
    this.pictures = []
    this.answers = new Map()
    this.main = page.getByRole('main')
    this.menu = page.getByRole('menu')
    this.back = page.getByRole('button', { name: 'Back', exact: true })
    this.title = this.main.locator('.d-title')
    this.comment = page.getByRole('textbox', { name: 'Comment' })
    this.search = page.getByRole('textbox', { name: 'Filter issues' })
    this.toast = page.getByRole('status')
    this.footer = page.locator('footer')
    this.team = page.locator('.ws')
    this.choose = page.locator('.tabs').getByRole('button', { name: 'Choose tabs and statuses' })
    this.focusStrip = page.locator('.focus')

    const { selector, keys } = this.linear
    const post = (event, payload) => void this.emit(event, payload).catch(() => {})
    const storage = fakeStorage()
    const host = {
      call: async (method, params) => {
        if (method === 'workspace.open') this.workspacesOpened.push(params.workspaceId)
        return method === 'workspace.readContext' ? this.focus : { ok: true }
      }
    }
    this.store = createIssueStore({ storage, post, fetchList: (params) => selector.listIssues(params.workspace, params), now: () => Date.parse(NOW) })
    this.handlers = createPanelHandlers({
      selector,
      store: this.store,
      keys,
      host,
      avatars: createAvatars({
        fetchImpl: async (url) => {
          this.pictures.push(url)
          return new Response(PIXEL, { headers: { 'content-type': 'image/png' } })
        }
      }),
      startWork: createStartWork({
        host,
        run: this.orca.run,
        teams: () => selector.teams('all'),
        projects: createStartProjects({ storage, childrenOf: async (ws, key) => ({ keys: (await selector.issue(ws, key)).children.map((c) => c.key), more: false }) })
      })
    })
    // The full tab tells the worker that it is there, and how wide it is.
    Object.assign(this.handlers, { 'tab.here': () => new Promise(() => {}), 'tab.size': async () => null })
  }

  // `ui` is what the sidebar saved, `stored` what else is, and `place` what Orca kept for the tab.
  async open({ ui = null, stored = {}, place = null, theme = 'dark', path = 'panel/index.html' } = {}) {
    const { page } = this
    await page.route('**/*', async (route) => {
      const { origin, pathname } = new URL(route.request().url())
      const type = TYPES[pathname.split('.').pop()]
      if (origin !== ORIGIN || !type) return route.fulfill({ status: 404, body: '' })
      return route.fulfill({ contentType: type, body: await readFile(new URL(`.${pathname}`, ROOT)) })
    })
    await page.exposeFunction('panelRequest', (name, input) => this.#request(name, input))
    // What the panel saved is still there when Orca loads it again.
    const before = { ui, ...stored }
    await page.exposeFunction('panelStored', (key) => this.lastSaved(key) ?? before[key] ?? null)
    await page.exposeFunction('panelRecord', (kind, value) => void this[kind].push(value))
    await page.clock.install({ time: NOW })
    await page.addInitScript(stubOrca, { place, theme, themes: THEMES })
    await page.goto(`${ORIGIN}/${path}`)
  }

  // Opens an issue from the list, by its key.
  async openIssue(key) {
    await this.row(key).click()
    await expect(this.title).toBeVisible()
    await expect(this.main.locator('.skel')).toHaveCount(0)
  }

  async #request(name, input) {
    this.asked.push({ name, input })
    const next = () => this.handlers[name](input)
    try {
      const answer = this.answers.get(name)
      return { value: (await (answer ? answer(input, next) : next())) ?? null }
    } catch (error) {
      return { rejected: { message: error.message, code: error.code } }
    } finally {
      this.done.push({ name, input })
    }
  }

  // Waits until an answer has reached the page, for a test that nothing came of it.
  async answered(name, when = () => true) {
    await expect.poll(() => this.done.some((r) => r.name === name && when(r.input))).toBe(true)
    await this.page.evaluate(() => null)
    await this.page.evaluate(() => null)
  }

  // Answers one kind of request in place of the plugin. `answer(input, next)` may call `next()`.
  answer(name, answer) {
    this.answers.set(name, typeof answer === 'function' ? answer : () => answer)
  }

  fail(name, message, kind = 'error') {
    this.answer(name, { error: { kind, message } })
  }

  // Holds the answers of one kind of request back until the returned function is called.
  hold(name, when = () => true) {
    let release
    const held = new Promise((resolve) => (release = resolve))
    this.answer(name, async (input, next) => {
      if (when(input)) await held
      return next()
    })
    return release
  }

  // A request that Orca could not deliver, as opposed to one the plugin refused.
  lose(name, code, times = Infinity) {
    this.answer(name, async (input, next) => {
      if (times-- > 0) throw Object.assign(new Error('Made-up loss.'), { code })
      return next()
    })
  }

  inputs(name) {
    return this.asked.filter((r) => r.name === name).map((r) => r.input)
  }

  emit(name, payload) {
    return this.page.evaluate(([n, p]) => window.panelStub.emit(n, p), [name, payload])
  }

  row(key) {
    return this.page.locator('.row').filter({ has: this.page.locator('.id').getByText(key, { exact: true }) })
  }

  get selected() {
    return this.page.locator('.row.sel .id')
  }

  chip(name) {
    return this.page.locator('.chip').filter({ hasText: name })
  }

  item(name) {
    return this.menu.getByRole('menuitem').filter({ has: this.page.getByText(name, { exact: true }) })
  }

  box(name) {
    return this.menu.getByRole('menuitemcheckbox', { name, exact: true })
  }

  async pickTeam(name) {
    await this.team.click()
    await this.item(name).click()
  }

  // What was saved last under one name.
  lastSaved(key) {
    return this.saved.findLast((s) => key in s)?.[key]
  }

  tab(name) {
    return this.page.getByRole('tab', { name })
  }

  button(name) {
    return this.page.getByRole('button', { name })
  }

  // The list as it reads: [['In Progress 2', 'ENG-1', 'ENG-2'], …], a closed group without issues.
  list() {
    return this.main.evaluate((main) => {
      const groups = []
      for (const el of main.querySelectorAll('.group-head, .row')) {
        if (el.classList.contains('row')) groups.at(-1).push(el.querySelector('.id').textContent)
        else groups.push([[...el.querySelectorAll('span:not([aria-hidden])')].map((s) => s.textContent).join(' ')])
      }
      return groups
    })
  }

  async shows(groups) {
    await expect.poll(() => this.list()).toEqual(groups)
  }
}

export const test = base.extend({
  panel: async ({ page }, use) => {
    const broken = []
    page.on('pageerror', (error) => broken.push(error.message))
    await use(new Panel(page))
    expect(broken, 'errors in the page').toEqual([])
  }
})

export const MINE = [['In Progress 2', 'ENG-1', 'ENG-2'], ['In Review 1', 'ENG-3'], ['Todo 2', 'ENG-4', 'DES-5'], ['Backlog 1', 'LAB-6'], ['Done 1'], ['Canceled 1']]
