// The settings: which Linear workspaces are connected, and their API keys.
import { h, toast } from './dom.mjs'
import { hue } from './format.mjs'
import { ICONS } from './glyphs.mjs'
import { connection, loadWorkspaces, workspaces } from './linear-data.mjs'
import { openExternal, request } from './orca-bridge.mjs'

// `onBack` leaves the settings.
export function createSettings({ onBack }) {
  const el = h('div')

  function draw() {
    const app = connection()
    const keyed = new Set(app.keys.map((k) => k.id))
    const msg = h('div', { class: 'form-msg', text: '' })
    const input = h('input', { id: 'api-key', type: 'password', placeholder: 'lin_api_…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Linear API key' })
    const add = h('button', { class: 'btn primary' }, 'Add key')
    const submit = async () => {
      const key = input.value.trim()
      if (!key) return
      add.disabled = true
      msg.className = 'form-msg'
      msg.textContent = 'Checking the key with Linear…'
      try {
        const ws = await request('keys.add', { key })
        input.value = ''
        await loadWorkspaces()
        toast(`API key added for ${ws.name}`)
        draw()
      } catch (error) {
        msg.className = 'form-msg error'
        msg.textContent = error.message
        add.disabled = false
      }
    }
    add.addEventListener('click', submit)
    input.addEventListener('keydown', (e) => e.key === 'Enter' && submit())
    const mode = { auto: 'Auto', cli: 'Orca’s Linear connection only', api: 'Linear API keys only' }[app.mode] ?? 'Auto'

    el.replaceChildren(
      h('div', { class: 'crumbs' }, h('button', { class: 'icon-btn', title: 'Back (Esc)', 'aria-label': 'Back', svg: ICONS.back, onclick: onBack }), h('span', { class: 'path' }, h('b', { text: 'Connection' }))),
      h(
        'div',
        { class: 'settings' },
        h('div', { style: 'display:grid;gap:6px' }, h('h3', { text: 'Linear workspaces' }), h('p', { text: `Read through Orca’s own Linear connection, or a personal API key where you added one. Mode: ${mode} (Orca → Settings → Plugins → Linear Issues).` })),
        h(
          'div',
          { style: 'display:grid;gap:6px' },
          workspaces().length
            ? workspaces().map((w) =>
                h(
                  'div',
                  { class: 'wsrow' },
                  h('span', { class: 'mark', style: `background:${hue(w.name)}`, text: w.name[0]?.toUpperCase() ?? '?' }),
                  h('span', { style: 'display:grid;min-width:0' }, h('span', { class: 'n', text: w.name }), h('span', { class: 'via', text: w.backend === 'api' ? 'API key · cycles on' : 'Orca’s Linear connection' })),
                  keyed.has(w.id) ? h('button', { class: 'btn', title: 'Forget this API key', onclick: () => removeKey(w) }, 'Remove key') : h('span', { class: 'badge', text: 'Connected' })
                )
              )
            : h('p', { text: 'No Linear workspace is connected yet. Connect Linear in Orca’s settings, or add an API key below.' })
        ),
        h(
          'div',
          { style: 'display:grid;gap:8px' },
          h('h3', { text: 'Add an API key' }),
          h('p', { text: 'A personal API key adds the current cycle and reads a view in one request. Make one in Linear under Settings → Security & access, one per workspace. It stays in Orca’s encrypted secrets.' }),
          h('div', { class: 'keyform' }, input, add),
          msg,
          h('div', {}, h('button', { class: 'linkish', onclick: () => openExternal('https://linear.app/settings/account/security') }, 'Open Linear’s API key settings'))
        )
      )
    )
  }

  async function removeKey(w) {
    try {
      await request('keys.remove', { workspace: w.id })
      await loadWorkspaces()
      toast(`Removed the API key for ${w.name}`)
      draw()
    } catch (error) {
      toast(error.message, true)
    }
  }

  return { el, draw }
}
