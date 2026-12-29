// The pickers. One menu is open at a time; it belongs to the button that opened it.
import { glyph, h } from './dom.mjs'
import { ICONS } from './glyphs.mjs'

let menu = null
export const menuIsOpen = () => menu !== null

export function closeMenu() {
  if (!menu) return
  menu.el.remove()
  const anchor = menu.anchor
  menu = null
  anchor?.setAttribute?.('aria-expanded', 'false')
  anchor?.focus?.({ preventScroll: true })
}

// items: [{ value, label, icon?, hint?, selected?, head? }]
export function openMenu(anchor, items, onPick, { filter = items.length > 7, placeholder = 'Filter…' } = {}) {
  closeMenu()
  const el = h('div', { class: 'menu', role: 'menu' })
  const list = h('div', { class: 'items' })
  const input = filter ? h('input', { placeholder, 'aria-label': placeholder }) : null
  if (input) el.append(h('div', { class: 'filter' }, glyph(ICONS.search), input))
  el.append(list)
  let shown = []
  let active = 0
  const draw = () => {
    const q = (input?.value ?? '').trim().toLowerCase()
    shown = items.filter((it) => !it.head && (!q || it.label.toLowerCase().includes(q)))
    active = Math.max(0, Math.min(active, shown.length - 1))
    const nodes = []
    for (const it of items) {
      if (it.head) {
        if (!q) nodes.push(h('div', { class: 'head', text: it.label }))
        continue
      }
      const i = shown.indexOf(it)
      if (i < 0) continue
      nodes.push(
        h(
          'button',
          { class: `item${i === active ? ' active' : ''}`, role: 'menuitem', onmousemove: () => i !== active && ((active = i), draw()), onclick: () => pick(it) },
          it.icon instanceof Node ? it.icon : it.icon ? glyph(it.icon) : h('span'),
          h('span', { text: it.label }),
          it.selected ? glyph(ICONS.check, 'check') : it.hint ? h('small', { text: it.hint }) : h('span')
        )
      )
    }
    if (!shown.length) nodes.push(h('div', { class: 'none', text: 'No match' }))
    list.replaceChildren(...nodes)
    list.querySelector('.item.active')?.scrollIntoView({ block: 'nearest' })
  }
  const pick = (it) => {
    closeMenu()
    onPick(it.value)
  }
  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || (e.key === 'j' && !input)) active = Math.min(shown.length - 1, active + 1)
    else if (e.key === 'ArrowUp' || (e.key === 'k' && !input)) active = Math.max(0, active - 1)
    else if (e.key === 'Enter') return e.preventDefault(), shown[active] && pick(shown[active])
    else if (e.key === 'Escape') return e.preventDefault(), e.stopPropagation(), closeMenu()
    else return
    e.preventDefault()
    draw()
  })
  input?.addEventListener('input', () => ((active = 0), draw()))
  document.body.append(el)
  active = Math.max(0, items.filter((it) => !it.head).findIndex((it) => it.selected))
  draw()
  const r = anchor.getBoundingClientRect()
  const w = el.offsetWidth
  const hgt = el.offsetHeight
  el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`
  el.style.top = `${r.bottom + 4 + hgt > window.innerHeight - 8 ? Math.max(8, r.top - hgt - 4) : r.bottom + 4}px`
  anchor.setAttribute('aria-expanded', 'true')
  menu = { el, anchor }
  if (input) input.focus()
  else {
    el.tabIndex = -1
    el.focus()
  }
}

document.addEventListener('mousedown', (e) => {
  if (menu && !menu.el.contains(e.target) && !menu.anchor.contains(e.target)) closeMenu()
})
