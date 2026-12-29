// Reads the formatted text of issue descriptions and comments. It returns plain data, never HTML; the
// panel builds DOM nodes from it with textContent, so nothing in Linear text can run or style the
// panel. `marked` does the reading. Added here is what is Linear's own: folded sections and callouts.
//
//   blocks: { type: 'p' | 'text' (a line without a paragraph around it) | 'h' (level) | 'ul' | 'ol'
//             | 'quote' | 'callout' | 'fold' | 'table' | 'code' | 'hr', ... }
//   inline: { t: 'text' | 'code' | 'b' | 'i' | 's' | 'link' | 'br', text?, href?, children? }
import { Marked } from './vendor/marked.mjs'

const SAFE_URL = /^(https?:\/\/|mailto:)/i
// Deeper than anyone writes, and shallow enough to draw.
const MAX_DEPTH = 40

export function safeUrl(url) {
  const value = String(url ?? '').trim()
  return SAFE_URL.test(value) ? value : null
}

// ---------- what Linear adds ----------
// `+++ Title`, the text, and `+++` on its own line. Linear's own tools write `>>>` for `+++`.
const FOLD = /^(\+\+\+|>>>)[ \t]+(\S.*)(?:\n|$)/

// Where the text of a fold ends and where the fold itself does. Folds can hold folds, and code that
// looks like one. The limit also keeps a long row of openings from being searched again for each one.
function foldEnd(src, from, marker, cutShort) {
  let depth = 1
  let fence = null
  for (let at = from; at < src.length; ) {
    const newline = src.indexOf('\n', at)
    const next = newline < 0 ? src.length : newline + 1
    const line = src.slice(at, next).trimEnd()
    const ticks = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (ticks && !ticks[2] && ticks[1].startsWith(fence)) fence = null
    } else if (ticks) fence = ticks[1]
    else if (line === marker) depth--
    else if (line.startsWith(marker) && FOLD.test(line)) depth++
    if (!depth) return { text: at, all: next }
    if (depth > MAX_DEPTH) return null
    at = next
  }
  return cutShort ? { text: src.length, all: src.length } : null
}

const fold = {
  name: 'fold',
  level: 'block',
  // Where a paragraph has to stop for it. marked asks from the middle of a line.
  start(src) {
    const at = src.search(/\n(?:\+\+\+|>>>)[ \t]+\S/)
    return at < 0 ? undefined : at + 1
  },
  tokenizer(src) {
    const open = FOLD.exec(src)
    if (!open) return undefined
    // Without an empty line after it, `>>>` is a quote in a quote in a quote.
    if (open[1] === '>>>' && !/^[ \t]*\n/.test(src.slice(open[0].length))) return undefined
    const end = foldEnd(src, open[0].length, open[1], this.lexer.options.cutShort)
    if (!end) return undefined
    const heading = /^(#{1,6})[ \t]+(.*)$/.exec(open[2])
    const { state } = this.lexer
    const { top } = state
    state.top = true
    const tokens = this.lexer.blockTokens(src.slice(open[0].length, end.text), [])
    state.top = top
    return { type: 'fold', raw: src.slice(0, end.all), level: heading?.[1].length ?? null, title: this.lexer.inline((heading?.[2] ?? open[2]).trim(), []), tokens }
  }
}

// The line before a callout that has an icon or a colour of its own.
const calloutStyle = {
  name: 'calloutStyle',
  level: 'block',
  tokenizer(src) {
    const line = /^<!--[ \t]*linear:callout\b([^\n]*?)-->[ \t]*(?:\n|$)/.exec(src)
    return line ? { type: 'calloutStyle', raw: line[0], color: /\bcolor=(#[0-9a-f]{3,8})\b/i.exec(line[1])?.[1] ?? null } : undefined
  }
}

// Standard Markdown doesn't see the end of the bold text in `**Note:**this`.
const bold = {
  name: 'bold',
  level: 'inline',
  tokenizer(src) {
    const found = /^\*\*(?=[^\s*])((?:[^*`\n]|`[^`\n]*`)*?(?:[^\s*`\\]|`[^`\n]*`))\*\*(?!\*)/.exec(src)
    return found ? { type: 'strong', raw: found[0], text: found[1], tokens: this.lexer.inlineTokens(found[1]) } : undefined
  }
}

const CALLOUT = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i

// A tokenizer that finds nothing leaves its text to the next one, down to plain text.
const nothing = () => undefined
const marked = new Marked({
  // Linear never wraps a line itself, so every line break was typed.
  breaks: true,
  extensions: [fold, calloutStyle, bold],
  tokenizer: {
    // HTML is text like any other.
    html: nothing,
    tag: nothing,
    // `[name]: address` would disappear from the page.
    def: nothing,
    // One `~` means "about": ~200 jobs (~5%).
    del: (src) => (src.startsWith('~~') ? false : undefined)
  }
})

// ---------- from marked's tokens to blocks ----------
const plain = (text) => [{ t: 'text', text }]

function inlineOf(tokens = [], { inLink = false, depth = 0 } = {}) {
  if (depth > MAX_DEPTH) return plain(tokens.map((t) => t.raw).join(''))
  const inside = (token, linked = inLink) => inlineOf(token.tokens, { inLink: linked, depth: depth + 1 })
  const link = (children, href) => {
    const url = inLink ? null : safeUrl(href)
    return url ? [{ t: 'link', href: url, children }] : children
  }
  const out = []
  const add = (node) => {
    if (node.t === 'text' && out.at(-1)?.t === 'text') out.at(-1).text += node.text
    else out.push(node)
  }
  for (const token of tokens) {
    switch (token.type) {
      case 'strong':
        add({ t: 'b', children: inside(token) })
        break
      case 'em':
        add({ t: 'i', children: inside(token) })
        break
      case 'del':
        add({ t: 's', children: inside(token) })
        break
      case 'codespan':
        add({ t: 'code', text: token.text })
        break
      case 'br':
        add({ t: 'br' })
        break
      case 'checkbox':
        break
      case 'link':
        link(inside(token, true), token.href).forEach(add)
        break
      // The panel has no network to show images, so they become links.
      case 'image':
        link(plain(token.text ? `Image: ${token.text}` : 'Image'), token.href).forEach(add)
        break
      case 'escape':
        add({ t: 'text', text: token.text })
        break
      // `text` is prepared for HTML in some tokens, `raw` never is.
      default:
        add({ t: 'text', text: token.raw })
    }
  }
  return out
}

// marked doesn't count a checkbox without text.
const EMPTY_TASK = /^\[([ xX])\]\s*$/
function itemOf(item, inside) {
  const empty = item.task ? null : EMPTY_TASK.exec(item.text)
  if (empty) return { checked: empty[1] !== ' ', blocks: [] }
  return { checked: item.task ? Boolean(item.checked) : null, blocks: inside(item.tokens) }
}

function blocksOf(tokens, depth = 0) {
  if (depth > MAX_DEPTH) return [{ type: 'p', inline: plain(tokens.map((t) => t.raw).join('')) }]
  const inside = (list) => blocksOf(list, depth + 1)
  const cell = (c) => ({ align: c.align, inline: inlineOf(c.tokens) })
  const out = []
  let calloutColor = null
  for (const token of tokens) {
    switch (token.type) {
      case 'space':
      case 'checkbox':
        continue
      case 'calloutStyle':
        calloutColor = token.color
        continue
      case 'heading':
        out.push({ type: 'h', level: token.depth, inline: inlineOf(token.tokens) })
        break
      case 'paragraph':
        out.push({ type: 'p', inline: inlineOf(token.tokens) })
        break
      case 'list':
        out.push({
          type: token.ordered ? 'ol' : 'ul',
          start: token.ordered ? Number(token.start) : null,
          items: token.items.map((item) => itemOf(item, inside))
        })
        break
      case 'blockquote': {
        const callout = CALLOUT.exec(token.text)
        if (callout) out.push({ type: 'callout', kind: callout[1].toLowerCase(), color: calloutColor, blocks: inside(marked.lexer(token.text.slice(callout[0].length))) })
        else out.push({ type: 'quote', blocks: inside(token.tokens) })
        break
      }
      case 'fold':
        out.push({ type: 'fold', level: token.level, title: inlineOf(token.title), blocks: inside(token.tokens) })
        break
      case 'table':
        out.push({ type: 'table', head: token.header.map(cell), rows: token.rows.map((row) => row.map(cell)) })
        break
      case 'code':
        out.push({ type: 'code', lang: token.lang || null, text: token.text })
        break
      case 'hr':
        out.push({ type: 'hr' })
        break
      default:
        out.push({ type: 'text', inline: token.tokens ? inlineOf(token.tokens) : plain(token.text ?? token.raw) })
    }
    calloutColor = null
  }
  return out
}

// `cutShort` says that the end of the text is missing, so a folded section may have no end.
export function parseMarkdown(source, { cutShort = false } = {}) {
  const text = String(source ?? '')
  try {
    return blocksOf(marked.lexer(text, { ...marked.defaults, cutShort }))
  } catch {
    // Text that marked gives up on is still worth reading.
    return [{ type: 'p', inline: plain(text) }]
  }
}
