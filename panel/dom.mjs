// Building blocks for every part of the panel. Text reaches the page through textContent only.
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'text') el.textContent = v
    else if (k === 'svg') el.innerHTML = v // only glyphs.mjs output
    else if (k === 'style') el.style.cssText = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    el.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return el
}
export const glyph = (svg, cls) => h('span', { class: cls, svg, 'aria-hidden': 'true' })

let toastTimer = null
export function toast(text, error = false) {
  document.querySelector('.toast')?.remove()
  const el = h('div', { class: `toast${error ? ' error' : ''}`, role: 'status' }, h('span', { text }))
  document.body.append(el)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.remove(), error ? 6000 : 3000)
}
