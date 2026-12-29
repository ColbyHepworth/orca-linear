// The line at the bottom of a page: how fresh the list is and what went wrong.
import { h } from './dom.mjs'
import { ago } from './format.mjs'
import { connection } from './linear-data.mjs'

// `status` is the list's. `say` replaces how fresh it is, for a page without a list.
export function drawFooter(footer, status, { say = null, keys }) {
  const { loading, refreshing, checking, at, partial } = status
  const errors = [...connection().errors.map((e) => e.message), ...status.errors]
  const warn = errors.length > 0 || partial
  let text
  if (say) text = say
  else if (loading) text = 'Loading from Linear…'
  else if (at) text = `${refreshing ? 'Refreshing · ' : ''}Updated ${ago(new Date(at).toISOString())}`
  else text = refreshing ? 'Refreshing…' : ''
  if (warn) text += errors.length ? ` · ${errors[0]}` : ' · Some issues not shown'
  else if (checking && !say) text += ' · Checking what blocks your issues…'
  footer.replaceChildren(h('i', { class: `dot${warn ? ' warn' : ''}` }), h('span', { text, title: errors.join('\n') }), h('span', { class: 'keys', text: keys }))
}
