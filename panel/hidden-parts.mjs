// The tabs and statuses that someone hid from their lists, kept on this computer. What is hidden is
// stored, not what shows, so a tab that a later version adds shows by itself.
const KEY = 'hidden'
const hidden = { tabs: new Set(), statuses: new Set() }

export async function loadHidden() {
  const saved = await orca.storage.get(KEY).catch(() => null)
  for (const kind of Object.keys(hidden)) hidden[kind] = new Set(Array.isArray(saved?.[kind]) ? saved[kind] : [])
}

export const isHidden = (kind, id) => hidden[kind].has(id)

export function setHidden(kind, id, hide) {
  if (hide) hidden[kind].add(id)
  else hidden[kind].delete(id)
  orca.storage.set(KEY, { tabs: [...hidden.tabs], statuses: [...hidden.statuses] }).catch(() => {})
}
