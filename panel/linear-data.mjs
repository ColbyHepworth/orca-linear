// What every part needs to know about Linear, from the worker: the workspaces, their teams, the
// statuses of a team and people's pictures. Parts read it here and never keep a copy.
import { focusedKey, stateProgress } from '../src/model.mjs'
import { h } from './dom.mjs'
import { hue, initials } from './format.mjs'
import { ICONS } from './glyphs.mjs'
import { request } from './orca-bridge.mjs'

let app = null
let teams = []

const listeners = []
// Calls `listener` after the workspaces, the teams or the focused Orca workspace changed.
export const onLinearChange = (listener) => void listeners.push(listener)
const changed = () => listeners.forEach((listener) => listener())

// ---------- workspaces ----------
export const connection = () => ({ mode: app?.mode, keys: app?.keys ?? [], errors: app?.errors ?? [], dev: app?.dev })
export const workspaces = () => app?.workspaces ?? []
export const workspaceName = (id) => (id === 'all' ? 'All workspaces' : workspaces().find((w) => w.id === id)?.name ?? id)

export async function loadWorkspaces() {
  try {
    app = await request('app.state')
  } catch (error) {
    app = { workspaces: [], errors: [{ message: error.message }], keys: [], focus: null }
  }
  changed()
}

// The Orca workspace in front, and the issue it is on.
export const focus = () => app?.focus
export const focusKey = (issues) => focusedKey(app?.focus, issues)
orca.on?.('workspace.changed', async () => {
  try {
    const focus = await request('focus.get')
    if (app) app.focus = focus
    changed()
  } catch {
    // Keep the last one.
  }
})

// ---------- teams and their statuses ----------
export const allTeams = () => teams
export const teamById = (id) => teams.find((t) => t.id === id)
export const teamOfKey = (issueKey) => teams.find((t) => t.key === issueKey.split('-')[0])

export async function loadTeams() {
  try {
    teams = await request('teams.list', { workspace: 'all' })
  } catch {
    teams = []
  }
  changed()
}

const metas = new Map()
// Started states in workflow order, from what is known: for the status glyph's fill.
const startedOrder = new Map()

// A team's states and members.
export async function teamMeta(workspace, teamKey) {
  const id = `${workspace}|${teamKey}`
  if (!metas.has(id)) metas.set(id, request('team.meta', { workspace, team: teamKey }).catch((e) => (metas.delete(id), Promise.reject(e))))
  const meta = await metas.get(id)
  startedOrder.set(teamKey, meta.states.filter((s) => s.type === 'started').map((s) => s.name))
  return meta
}

// Each team's statuses as last seen, kept on this computer so that a status without issues can show at once.
const STATUSES = 'statuses'
let statuses = {}
const asked = new Set()
export const statusesOf = (teamId) => statuses[teamId]

export async function recallStatuses() {
  const saved = await orca.storage.get(STATUSES).catch(() => null)
  if (saved && typeof saved === 'object') statuses = Object.fromEntries(Object.entries(saved).filter(([, states]) => Array.isArray(states)))
}

// Asks once for the statuses of each of `teams`: { id, key, workspaceId }.
export async function learnStatuses(teams) {
  const news = teams.filter((t) => !asked.has(t.id))
  if (!news.length) return
  news.forEach((t) => asked.add(t.id))
  await Promise.all(news.map((t) => teamMeta(t.workspaceId, t.key).then((meta) => (statuses = { ...statuses, [t.id]: meta.states }), () => asked.delete(t.id))))
  orca.storage.set(STATUSES, statuses).catch(() => {})
  changed()
}

export const statusProgress = (issue) => stateProgress(issue.state, startedOrder.get(issue.team?.key))

// ---------- people's pictures ----------
const avatarCache = new Map()
const avatarWaiters = new Map()
let avatarActive = 0
const avatarQueue = []
function pumpAvatars() {
  while (avatarActive < 4 && avatarQueue.length) {
    const url = avatarQueue.shift()
    avatarActive++
    request('avatar', { url })
      .then((r) => avatarCache.set(url, r?.dataUrl ?? null))
      .catch(() => avatarCache.set(url, null))
      .finally(() => {
        avatarActive--
        for (const img of avatarWaiters.get(url) ?? []) if (avatarCache.get(url)) setImg(img, avatarCache.get(url))
        avatarWaiters.delete(url)
        pumpAvatars()
      })
  }
}
function setImg(box, src) {
  box.textContent = ''
  box.style.background = 'none'
  box.append(h('img', { src, alt: '' }))
}
export function avatar(person, { big = false } = {}) {
  if (!person) return h('span', { class: `avatar none${big ? ' big' : ''}`, svg: ICONS.person, title: 'No assignee' })
  const box = h('span', { class: `avatar${big ? ' big' : ''}`, style: `background:${hue(person.name)}`, title: person.name, text: initials(person.name) })
  const url = person.avatarUrl
  if (url) {
    if (avatarCache.get(url)) setImg(box, avatarCache.get(url))
    else if (!avatarCache.has(url)) {
      if (!avatarWaiters.has(url)) {
        avatarWaiters.set(url, [])
        avatarQueue.push(url)
      }
      avatarWaiters.get(url).push(box)
      pumpAvatars()
    }
  }
  return box
}
