import assert from 'node:assert/strict'
import { test } from 'node:test'
import { color, priorityGlyph, readable, setLightTheme, statusGlyph } from '../panel/glyphs.mjs'

test('glyphs take only real colours', () => {
  assert.equal(color('#ff0000'), '#ff0000')
  assert.equal(color('red"/><script>', '#000'), '#000')
  assert.ok(!statusGlyph('started', '"><script>alert(1)</script>').includes('<script>'))
  for (const type of ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate', 'other']) assert.match(statusGlyph(type, '#123456', 0.4), /^<svg/)
  for (const p of [0, 1, 2, 3, 4, 9]) assert.match(priorityGlyph(p), /^<svg/)
})

test('state colours that vanish on the theme become grey', () => {
  setLightTheme(true)
  assert.equal(readable('#e2e2e2'), '#8a8f98')
  assert.equal(readable('#f2c94c'), '#f2c94c')
  assert.equal(readable('#bec2c8'), '#8a8f98')
  setLightTheme(false)
  assert.equal(readable('#e2e2e2'), '#e2e2e2')
  assert.equal(readable('#050505'), '#8a8f98')
})
