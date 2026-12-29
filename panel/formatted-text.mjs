// Draws the formatted text of a description or a comment. Text reaches the page through textContent
// only, and a link only opens outside the panel.
import { glyph, h } from './dom.mjs'
import { ICONS, readable } from './glyphs.mjs'
import { parseMarkdown } from './markdown.mjs'
import { openExternal } from './orca-bridge.mjs'

const INLINE_TAGS = { b: 'strong', i: 'em', s: 's' }

function drawInline(nodes) {
  return nodes.map((n) => {
    if (n.t === 'text') return n.text
    if (n.t === 'br') return h('br')
    if (n.t === 'code') return h('code', { text: n.text })
    if (n.t === 'link') return h('a', { href: '#', title: n.href, onclick: (e) => (e.preventDefault(), openExternal(n.href)) }, drawInline(n.children))
    return h(INLINE_TAGS[n.t], {}, drawInline(n.children))
  })
}

const plainText = (nodes) => nodes.map((n) => n.text ?? plainText(n.children ?? [])).join('')

// `openFolds` is a set that remembers which folded sections are open, so that drawing the same text
// again leaves them open. `place` tells this text apart from the others that share the set.
export function formattedText(source, { openFolds = new Set(), place = '', cutShort = false } = {}) {
  const seen = new Map()

  function drawFold(b) {
    const title = plainText(b.title)
    const nth = seen.get(title) ?? 0
    seen.set(title, nth + 1)
    const id = JSON.stringify([place, title, nth])
    return h(
      'details',
      { class: 'fold', open: openFolds.has(id), ontoggle: (e) => (e.currentTarget.open ? openFolds.add(id) : openFolds.delete(id)) },
      h('summary', {}, glyph(ICONS.chevronRight, 'chev'), h(b.level ? `h${b.level}` : 'span', {}, drawInline(b.title))),
      h('div', { class: 'fold-text' }, draw(b.blocks))
    )
  }

  function drawCallout(b) {
    const own = readable(b.color, '')
    return h(
      'div',
      { class: `callout ${b.kind}`, role: 'note', 'aria-label': b.kind, style: own ? `--callout:${own}` : null },
      glyph(b.kind === 'warning' || b.kind === 'caution' ? ICONS.warning : ICONS.info),
      h('div', { class: 'callout-text' }, draw(b.blocks))
    )
  }

  const drawItem = (item) =>
    item.checked === null ? h('li', {}, draw(item.blocks)) : h('li', { class: 'task' }, h('span', { text: item.checked ? '☑' : '☐' }), h('div', {}, draw(item.blocks)))

  const drawCell = (tag) => (cell) => h(tag, { style: cell.align ? `text-align:${cell.align}` : null }, drawInline(cell.inline))

  function draw(blocks) {
    return blocks.map((b) => {
      switch (b.type) {
        case 'h':
          return h(`h${b.level}`, {}, drawInline(b.inline))
        case 'ul':
          return h('ul', {}, b.items.map(drawItem))
        case 'ol':
          return h('ol', { start: b.start === 1 ? null : b.start }, b.items.map(drawItem))
        case 'quote':
          return h('blockquote', {}, draw(b.blocks))
        case 'callout':
          return drawCallout(b)
        case 'fold':
          return drawFold(b)
        case 'table':
          return h('div', { class: 'table' }, h('table', {}, h('thead', {}, h('tr', {}, b.head.map(drawCell('th')))), h('tbody', {}, b.rows.map((row) => h('tr', {}, row.map(drawCell('td')))))))
        case 'code':
          return h('pre', {}, h('code', { text: b.text, style: 'background:none;border:0;padding:0' }))
        case 'hr':
          return h('hr')
        case 'text':
          return drawInline(b.inline)
        default:
          return h('p', {}, drawInline(b.inline))
      }
    })
  }

  return [draw(parseMarkdown(source, { cutShort })), cutShort ? h('p', { text: '…' }) : null]
}
