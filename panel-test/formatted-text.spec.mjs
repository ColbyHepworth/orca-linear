import { expect, test } from './panel.mjs'

const description = (panel) => panel.main.locator('.part').first()
const width = (el) => ({ shown: el.clientWidth, whole: el.scrollWidth })

// Opens an issue with this text, 380 pixels wide.
async function read(panel, text, comments = []) {
  panel.linear.details['ENG-2'] = { description: text, comments: comments.map((c, i) => ({ id: `c${i}`, createdAt: '2026-03-10T09:00:00Z', parentId: null, user: null, ...c })) }
  await panel.open()
  await panel.openIssue('ENG-2')
}

test('a table has rows and columns with borders, and fits when it can', async ({ panel }) => {
  await read(panel, '| Board | Place |\n| -- | --: |\n| A long made-up name that has to wrap somewhere | `a\\|b` |\n| Lab | Oslo |')
  const table = description(panel).getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText(['Board', 'Place'])
  await expect(table.getByRole('row')).toHaveCount(3)
  await expect(table.getByRole('cell')).toHaveText(['A long made-up name that has to wrap somewhere', 'a|b', 'Lab', 'Oslo'])
  await expect(table.getByRole('cell').nth(3)).toHaveCSS('text-align', 'right')
  await expect(table.getByRole('cell').nth(3)).toHaveCSS('border-left-style', 'solid')
  await expect(table.getByRole('cell').nth(3)).toHaveCSS('border-top-style', 'solid')
  const { shown, whole } = await panel.main.locator('.table').evaluate(width)
  expect(whole).toBe(shown)
})

for (const [where, open] of [
  ['the description', (panel, text) => read(panel, text)],
  ['a comment', (panel, text) => read(panel, '', [{ body: text }])],
  ['a folded section', async (panel, text) => (await read(panel, `+++ Notes\n\n${text}\n\n+++`), await panel.main.getByText('Notes').click())]
]) {
  test(`a table too wide for ${where} scrolls sideways, and the page stays in place`, async ({ panel }) => {
    const row = (cell) => `| ${Array.from({ length: 8 }, (_, i) => `${cell} ${i}`).join(' | ')} |`
    await open(panel, `${row('Head')}\n|${' -- |'.repeat(8)}\n${row('Cell')}`)
    const table = panel.main.locator('.table')
    await expect(table).toBeVisible()
    const inside = await table.evaluate(width)
    expect(inside.whole).toBeGreaterThan(inside.shown)
    expect(inside.shown).toBeLessThan(380)
    const page = await panel.main.evaluate(width)
    expect(page.whole).toBe(page.shown)
    await table.hover()
    await panel.page.mouse.wheel(200, 0)
    await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    expect(await panel.main.evaluate((el) => el.scrollLeft)).toBe(0)
  })
}

test('a link to an issue opens it in the panel, from the description and from a comment', async ({ panel }) => {
  await read(panel, 'See [Sync in the **background**](<https://linear.app/acme/issue/ENG-23/sync-in-the-background>).', [{ body: 'Or https://linear.app/home-lab/issue/LAB-6#comment-1' }])
  await description(panel).getByRole('link', { name: 'Sync in the background' }).click()
  await expect(panel.title).toHaveText('Sync in the background')
  await panel.back.click()
  await panel.openIssue('ENG-2')
  await panel.main.locator('.comment').getByRole('link').click()
  await expect(panel.title).toHaveText('Plot the growth curves')
  expect(panel.inputs('issue.get').at(-1)).toMatchObject({ workspace: 'ws-home', key: 'LAB-6' })
  expect(panel.opened).toEqual([])
})

test('other links open outside the panel', async ({ panel }) => {
  const links = ['https://linear.app/elsewhere/issue/ENG-1/not-connected', 'https://linear.app/acme/project/offline-sync', 'https://example.com/acme/issue/ENG-1', 'mailto:sam@example.com']
  await read(panel, links.map((url, i) => `[Link ${i}](${url})`).join(' '))
  for (let i = 0; i < links.length; i++) await description(panel).getByRole('link', { name: `Link ${i}` }).click()
  await expect.poll(() => panel.opened).toEqual(links)
  await expect(panel.title).toHaveText('Show a conflict banner')
})

test('a linked issue that cannot be read can still be opened in Linear', async ({ panel }) => {
  await read(panel, '[Gone](https://linear.app/acme/issue/ENG-404/gone)')
  await description(panel).getByRole('link', { name: 'Gone' }).click()
  await expect(panel.main).toContainText('That issue was not found.')
  await panel.button('Open in Linear').click()
  await expect.poll(() => panel.opened).toEqual(['https://linear.app/acme/issue/ENG-404/gone'])
})

test('a folded section starts closed, and opens and closes with a click', async ({ panel }) => {
  await read(panel, 'Before.\n\n+++ Notes for later\n\nHidden **text**.\n\n+++ Deeper\n\nMore of it.\n\n+++\n\n+++\n\nAfter.')
  const text = description(panel)
  await expect(text.getByText('After.')).toBeVisible()
  await expect(text).not.toContainText('+++')
  await expect(text.getByText('Hidden text.')).toBeHidden()
  await text.getByText('Notes for later').click()
  await expect(text.getByText('Hidden text.')).toBeVisible()
  await expect(text.getByText('More of it.')).toBeHidden()
  await text.getByText('Deeper').click()
  await expect(text.getByText('More of it.')).toBeVisible()
  await text.getByText('Notes for later').click()
  await expect(text.getByText('Hidden text.')).toBeHidden()
})

test('an opened section stays open while the issue changes, and is closed the next time', async ({ panel }) => {
  const notes = '+++ Notes\n\nHidden text.\n\n+++'
  await read(panel, `${notes}\n\n${notes}`, [{ body: notes }])
  const hidden = panel.main.getByText('Hidden text.')
  const shown = () => hidden.evaluateAll((all) => all.map((el) => el.checkVisibility()))
  await panel.main.getByText('Notes', { exact: true }).nth(1).click()
  await expect.poll(shown).toEqual([false, true, false])
  await panel.main.getByTitle('Change priority (P)').click()
  await panel.item('Low').click()
  await expect(panel.toast).toHaveText('ENG-2: Priority set to Low')
  await expect.poll(shown).toEqual([false, true, false])
  await panel.button('Refresh').click()
  await expect.poll(shown).toEqual([false, true, false])
  await panel.back.click()
  await panel.openIssue('ENG-2')
  await expect.poll(shown).toEqual([false, false, false])
})

test('lists inside lists keep their numbers and their indentation', async ({ panel }) => {
  await read(panel, '1. First\n   * Under it\n     * Deeper\n2. Second\n\n   A paragraph of its own.\n3. Third')
  const text = description(panel)
  await expect(text.locator('ol')).toHaveCount(1)
  await expect(text.locator('ol > li')).toHaveCount(3)
  const left = (words) => text.evaluate((el, words) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walk.nextNode().data !== words);
    const range = document.createRange()
    range.selectNode(walk.currentNode)
    return Math.round(range.getBoundingClientRect().left)
  }, words)
  const [first, under, deeper, second] = [await left('First'), await left('Under it'), await left('Deeper'), await left('A paragraph of its own.')]
  expect(under).toBeGreaterThan(first)
  expect(deeper).toBeGreaterThan(under)
  expect(second).toBe(first)
})

test('callouts, longer quotes and italics inside bold', async ({ panel }) => {
  await read(panel, '> [!WARNING]\n> Mind the *gap*.\n>\n> * Really\n\n> One.\n>\n> Two.\n\n**Bold with *italics* inside**')
  const text = description(panel)
  const callout = text.getByRole('note', { name: 'warning' })
  await expect(callout.locator('p')).toHaveText('Mind the gap.')
  await expect(callout.locator('li')).toHaveText('Really')
  await expect(text.locator('blockquote p')).toHaveText(['One.', 'Two.'])
  await expect(text.locator('strong')).toHaveText('Bold with italics inside')
  await expect(text.locator('strong em')).toHaveText('italics')
  await expect(text).not.toContainText(/[*>!]/)
})

test('comments show the same formatting, and one cut short says so', async ({ panel }) => {
  await read(panel, '', [{ body: '| A | B |\n| -- | -- |\n| 1 | 2 |\n\n> [!TIP]\n> Try it.\n\n+++ Notes\n\nHidden te', truncated: true }])
  const comment = panel.main.locator('.comment')
  await expect(comment.getByRole('cell')).toHaveText(['1', '2'])
  await expect(comment.getByRole('note')).toHaveText('Try it.')
  await expect(comment.getByText('Hidden te')).toBeHidden()
  await expect(comment.getByText('…')).toBeVisible()
})

test('nothing in the text runs or becomes a part of the page', async ({ panel }) => {
  const attack = '<img src=x onerror="window.ran=1"><script>window.ran=1</script>'
  const js = '[press](javascript:window.ran=1)'
  const everywhere = [attack, `# ${attack}`, `| ${attack} | ${js} |\n| -- | -- |\n| ${attack} | ${js} |`, `> ${attack}`, `> [!NOTE]\n> ${attack}`, `<!-- linear:callout color=#fff;background:url(//x) -->\n> [!TIP]\n> ${attack}`, `* ${attack}`, `\`\`\`${attack}\n${attack}\n\`\`\``, `\`${attack}\``, `[${attack}](https://a.example/"onclick="window.ran=1)`, `![${attack}](javascript:window.ran=1)`, js, `+++ ${attack} ${js}\n\n${attack}\n\n+++`].join('\n\n')
  await read(panel, everywhere, [{ body: everywhere }])
  for (const fold of await panel.main.locator('summary').all()) await fold.click({ position: { x: 5, y: 5 } })
  for (const word of await panel.main.locator('.md').getByText('press').all()) await word.click()
  await expect(panel.main.locator('.md').locator('img, script, iframe, [onclick], [onerror], [href]:not([href="#"])')).toHaveCount(0)
  expect(await panel.page.evaluate(() => window.ran)).toBeUndefined()
  await expect(panel.main).toContainText('<script>window.ran=1</script>')
})
