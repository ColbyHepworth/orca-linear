import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseMarkdown, safeUrl } from '../panel/markdown.mjs'

const text = (value) => ({ t: 'text', text: value })
const p = (value) => ({ type: 'p', inline: [text(value)] })
const line = (value) => ({ type: 'text', inline: [text(value)] })
const inline = (source) => {
  const blocks = parseMarkdown(source)
  assert.deepEqual(blocks.map((b) => b.type), ['p'])
  return blocks[0].inline
}

test('headings, lists, quotes, code, rules and paragraphs', () => {
  const blocks = parseMarkdown('# Title\n\nSome *made-up* text.\n\n- one\n- [x] two\n\n1. first\n\n> quoted\n\n```js\nconst a = 1\n```\n\n---')
  assert.deepEqual(blocks.map((b) => b.type), ['h', 'p', 'ul', 'ol', 'quote', 'code', 'hr'])
  assert.deepEqual(blocks[2].items.map((i) => i.checked), [null, true])
  assert.equal(blocks[5].text, 'const a = 1')
  assert.equal(blocks[5].lang, 'js')
})

test('links only for http(s) and mailto', () => {
  assert.deepEqual(inline('see [docs](https://example.com/a) now'), [text('see '), { t: 'link', href: 'https://example.com/a', children: [text('docs')] }, text(' now')])
  assert.deepEqual(inline('[a `b`](<https://example.com/a b>)'), [{ t: 'link', href: 'https://example.com/a b', children: [text('a '), { t: 'code', text: 'b' }] }])
  assert.deepEqual(inline('go to https://example.com/x.'), [text('go to '), { t: 'link', href: 'https://example.com/x', children: [text('https://example.com/x')] }, text('.')])
  for (const address of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', '<java\tscript:alert(1)>', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', '//example.com', '/settings', '#top']) assert.deepEqual(inline(`[bad](${address})`), [text('bad')], address)
  assert.equal(safeUrl('  HTTPS://a.b '), 'HTTPS://a.b')
  assert.equal(safeUrl('file:///etc/passwd'), null)
})

test('images become links, and one inside a link belongs to that link', () => {
  assert.deepEqual(inline('![shot](https://uploads.linear.app/x.png)'), [{ t: 'link', href: 'https://uploads.linear.app/x.png', children: [text('Image: shot')] }])
  assert.deepEqual(inline('[![shot](https://a.example/x.png)](https://b.example)'), [{ t: 'link', href: 'https://b.example', children: [text('Image: shot')] }])
})

test('emphasis, code and line breaks', () => {
  assert.deepEqual(inline('**bold with *italics* inside**'), [{ t: 'b', children: [text('bold with '), { t: 'i', children: [text('italics')] }, text(' inside')] }])
  assert.deepEqual(inline('~~gone~~ and _it_'), [{ t: 's', children: [text('gone')] }, text(' and '), { t: 'i', children: [text('it')] }])
  assert.deepEqual(inline('`x<y>`'), [{ t: 'code', text: 'x<y>' }])
  for (const label of ['Note:', '"Note"', 'Done.', '重点：']) assert.deepEqual(inline(`a**${label}**text`), [text('a'), { t: 'b', children: [text(label)] }, text('text')], label)
  assert.deepEqual(inline('**`a*b`**text'), [{ t: 'b', children: [{ t: 'code', text: 'a*b' }] }, text('text')])
  assert.deepEqual(inline('one\ntwo'), [text('one'), { t: 'br' }, text('two')])
})

test('text that only looks like formatting stays as it is written', () => {
  for (const source of ['snake_case_name', '~200 jobs (~5%)', '[note]: something', 'a & b < c', 'Q & A, it&#39;s &amp; more', '2 ** 3 ** 4', 'see +++ there', '<img src=x onerror=alert(1)>', '<!-- a remark -->', '<b>x</b>']) assert.deepEqual(parseMarkdown(source), [p(source)], source)
  assert.deepEqual(inline('1\\. a \\+ b'), [text('1. a + b')])
})

test('a checkbox without text is still a checkbox', () => {
  assert.deepEqual(parseMarkdown('- [ ] \n- [x] x')[0].items, [{ checked: false, blocks: [] }, { checked: true, blocks: [line('x')] }])
})

test('a list inside a list belongs to its item, and the numbers go on', () => {
  assert.deepEqual(parseMarkdown('1. one\n   * a\n     * deep\n   * b\n2. two'), [
    {
      type: 'ol',
      start: 1,
      items: [
        { checked: null, blocks: [line('one'), { type: 'ul', start: null, items: [{ checked: null, blocks: [line('a'), { type: 'ul', start: null, items: [{ checked: null, blocks: [line('deep')] }] }] }, { checked: null, blocks: [line('b')] }] }] },
        { checked: null, blocks: [line('two')] }
      ]
    }
  ])
  assert.equal(parseMarkdown('3. three\n4. four')[0].start, 3)
})

test('tables keep their columns, with formatting and | in a cell', () => {
  assert.deepEqual(parseMarkdown('| Name | Size |\n| -- | --: |\n| `a\\|b` | **2** |\n| c | |'), [
    {
      type: 'table',
      head: [{ align: null, inline: [text('Name')] }, { align: 'right', inline: [text('Size')] }],
      rows: [
        [{ align: null, inline: [{ t: 'code', text: 'a|b' }] }, { align: 'right', inline: [{ t: 'b', children: [text('2')] }] }],
        [{ align: null, inline: [text('c')] }, { align: 'right', inline: [] }]
      ]
    }
  ])
})

test('a quote keeps its paragraphs', () => {
  assert.deepEqual(parseMarkdown('> one\n>\n> two'), [{ type: 'quote', blocks: [p('one'), p('two')] }])
})

// The format that Linear's own tools document for `description`.
test('callouts, with a colour of their own or without', () => {
  for (const kind of ['note', 'tip', 'important', 'warning', 'caution']) assert.deepEqual(parseMarkdown(`> [!${kind.toUpperCase()}]\n> one\n>\n> two`), [{ type: 'callout', kind, color: null, blocks: [p('one'), p('two')] }])
  assert.deepEqual(parseMarkdown('<!-- linear:callout icon=Rocket color=#26b5ce -->\n> [!NOTE]\n> one'), [{ type: 'callout', kind: 'note', color: '#26b5ce', blocks: [p('one')] }])
  assert.equal(parseMarkdown('> [!OTHER]\n> one')[0].type, 'quote')
})

const fold = (title, ...blocks) => ({ type: 'fold', level: null, title: [text(title)], blocks })

test('folded sections, as Orca and as Linear write them', () => {
  for (const marker of ['+++', '>>>']) assert.deepEqual(parseMarkdown(`before\n\n${marker} Notes\n\none\n\n${marker}\n\nafter`), [p('before'), fold('Notes', p('one')), p('after')])
  assert.deepEqual(parseMarkdown('before\n+++ Notes\none\n+++\nafter'), [p('before'), fold('Notes', p('one')), p('after')])
  assert.deepEqual(parseMarkdown('+++ ## Notes\n\none\n\n+++'), [{ ...fold('Notes', p('one')), level: 2 }])
})

test('a folded section can hold another, sit in a list and show its own marker in code', () => {
  assert.deepEqual(parseMarkdown('+++ Outer\n\n+++ Inner\n\none\n\n+++\n\ntwo\n\n+++\n\nthree'), [fold('Outer', fold('Inner', p('one')), p('two')), p('three')])
  assert.deepEqual(parseMarkdown('* a\n\n  +++ Notes\n\n  one\n\n  +++\n* b')[0].items.map((i) => i.blocks), [[p('a'), fold('Notes', p('one'))], [p('b')]])
  assert.deepEqual(parseMarkdown('+++ Notes\n\n```\n+++\n```\n\none\n\n+++'), [fold('Notes', { type: 'code', lang: null, text: '+++' }, p('one'))])
})

test('a folded section needs its end, unless the text was cut short', () => {
  assert.deepEqual(parseMarkdown('+++ Notes\n\none', { cutShort: true }), [fold('Notes', p('one'))])
  assert.deepEqual(parseMarkdown('+++ Notes\n\none'), [p('+++ Notes'), p('one')])
  assert.deepEqual(parseMarkdown('--- a/x.js\n+++ b/x.js\n\nafter').at(-1), p('after'))
  for (const source of ['>>> one', '>>> one\n>>>\n>>> two']) assert.deepEqual(parseMarkdown(source).map((b) => b.type), ['quote'])
})

test('a long row of sections without an end is read quickly', () => {
  for (const marker of ['+++', '>>>']) {
    const start = performance.now()
    parseMarkdown(`${marker} x\n\n`.repeat(7000))
    assert.ok(performance.now() - start < 4000, marker)
  }
})

test('text nested deeper than anyone writes is still read, as plain text in the end', () => {
  const words = (blocks) => JSON.stringify(blocks).includes('the end')
  for (const source of [`${'>'.repeat(5000)} the end`, Array.from({ length: 200 }, (_, i) => `${'  '.repeat(i)}- ${i === 199 ? 'the end' : i}`).join('\n'), `${'+++ x\n\n'.repeat(200)}the end`]) assert.ok(words(parseMarkdown(source)))
})

test('nothing to read is no blocks', () => {
  for (const source of [null, undefined, '', '\n\n']) assert.deepEqual(parseMarkdown(source), [])
})
