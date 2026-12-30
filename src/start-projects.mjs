// The Orca project picked for each Linear team, kept in `orca.storage` as { "<workspace>|<team key>": repoId }.
// Earlier versions also kept picks for single issues there, under issue keys. Nothing reads those.
const STORED = 'startProjects'
// The team whose issues last had a label with a project's name, as { "<name>": "<workspace>|<team key>" }.
const LABELED = 'labelTeams'

export function createStartProjects({ storage }) {
  let writing = Promise.resolve()

  const read = async (stored) => {
    const value = await storage.get(stored)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  }
  const change = (stored, key, value) => {
    const next = writing.then(async () => {
      const all = await read(stored)
      if (all[key] !== value) await storage.set(stored, { ...all, [key]: value })
    })
    writing = next.catch(() => {})
    return next
  }
  const nameKey = (name) => name.toLowerCase()

  return {
    pickedFor: async (workspace, team) => (await read(STORED))[`${workspace}|${team}`] ?? null,
    pick: (workspace, team, projectId) => change(STORED, `${workspace}|${team}`, projectId),

    // As "<workspace>|<team key>".
    labelTeam: async (name) => (await read(LABELED))[nameKey(name)] ?? null,
    keepLabelTeam: (name, team) => change(LABELED, nameKey(name), team)
  }
}
