// How names, dates and cycles read, wherever they show.
const PALETTE = ['#5e6ad2', '#26b5ce', '#4cb782', '#f2994a', '#d36ec4', '#eb5757', '#bb87fc', '#4ea7fc', '#0f9d58', '#e5732e']
export function hue(text) {
  let x = 0
  for (const ch of String(text ?? '')) x = (x * 31 + ch.codePointAt(0)) >>> 0
  return PALETTE[x % PALETTE.length]
}
export const initials = (name) =>
  String(name ?? '?')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function ago(iso) {
  const t = Date.parse(iso ?? '')
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`
  const d = new Date(t)
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}
export function dueLabel(due) {
  const day = Date.parse(`${due}T00:00:00Z`)
  const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')
  const diff = Math.round((day - today) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  const d = new Date(day)
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}
export const cycleLabel = (c) => (c?.number ? `Cycle ${c.number}` : c?.name || 'Cycle')
