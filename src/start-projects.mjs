// The Orca project picked for each Linear team, kept in `orca.storage` as { "<workspace>|<team key>": repoId }.
// Earlier versions also kept picks for single issues there, under issue keys. Nothing reads those.
const STORED = 'startProjects'

export function createStartProjects({ storage }) {
  let writing = Promise.resolve()

  const picks = async () => {
    const value = await storage.get(STORED)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  }

  return {
    pickedFor: async (workspace, team) => (await picks())[`${workspace}|${team}`] ?? null,

    pick(workspace, team, projectId) {
      const next = writing.then(async () => storage.set(STORED, { ...(await picks()), [`${workspace}|${team}`]: projectId }))
      writing = next.catch(() => {})
      return next
    }
  }
}
