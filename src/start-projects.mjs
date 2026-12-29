// The Orca projects picked for issues. A label or a team with a project's name needs no pick
// (start-work.mjs). For other teams the person picks one per team, and can pick another for a single
// issue, which its direct sub-issues follow. The picks are kept in
// `orca.storage` as { "<workspace>|<team or issue key>": repoId }. Orca's CLI does not tell an
// issue's parent, so the picked issues are asked for their sub-issues.
const STORED = 'startProjects'
const FOUND_TTL_MS = 10 * 60_000
// Shorter for an issue that is not in the list: it may be a new sub-issue.
const MISSING_TTL_MS = 60_000
const AT_ONCE = 4
const ISSUE = /-\d+$/

export function createStartProjects({ storage, childrenOf, now = Date.now }) {
  const cache = new Map()
  let writing = Promise.resolve()

  const picks = async () => {
    const value = await storage.get(STORED)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  }

  // 'yes', 'no', or 'unknown' when the parent could not be read or its list was cut off.
  const isChild = async (workspace, parent, key) => {
    const id = `${workspace}|${parent}`
    let hit = cache.get(id)
    if (!hit || now() - hit.at >= (hit.keys.includes(key) ? FOUND_TTL_MS : MISSING_TTL_MS)) {
      try {
        hit = { at: now(), ...(await childrenOf(workspace, parent)) }
      } catch (error) {
        return error?.kind === 'not-found' ? 'no' : 'unknown'
      }
      cache.set(id, hit)
    }
    return hit.keys.includes(key) ? 'yes' : hit.more ? 'unknown' : 'no'
  }

  return {
    // The projects picked for the issue itself, for its parent and for its team, or null.
    // `uncertain` when a picked parent could not be read: the team's project may then be wrong.
    async resolve(workspace, key) {
      const all = await picks()
      const team = all[`${workspace}|${key.split('-')[0]}`] ?? null
      const own = all[`${workspace}|${key}`] ?? null
      if (own) return { own, parent: null, team, uncertain: false }
      const picked = Object.keys(all).filter((k) => k.startsWith(`${workspace}|`) && ISSUE.test(k))
      let uncertain = false
      for (let i = 0; i < picked.length; i += AT_ONCE) {
        const some = picked.slice(i, i + AT_ONCE)
        const answers = await Promise.all(some.map((id) => isChild(workspace, id.slice(workspace.length + 1), key)))
        const parent = some[answers.indexOf('yes')]
        if (parent) return { own, parent: all[parent], team, uncertain: false }
        uncertain ||= answers.includes('unknown')
      }
      return { own, parent: null, team, uncertain }
    },

    // `target` is a team key or an issue key.
    pick(workspace, target, projectId) {
      const next = writing.then(async () => storage.set(STORED, { ...(await picks()), [`${workspace}|${target}`]: projectId }))
      writing = next.catch(() => {})
      return next
    }
  }
}
