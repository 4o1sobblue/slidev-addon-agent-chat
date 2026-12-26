import type { Browser, Page } from 'playwright-chromium'
import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-chromium'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')

function freePort() {
  return new Promise<number>((done) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => done(port))
    })
  })
}

/** Runs the panel in a real Slidev, the one installed in `base`, against the mock agent. */
export function panelTests(name: string, base: string) {
  const cli = join(root, base, 'node_modules/@slidev/cli/bin/slidev.mjs')

  describe.skipIf(!existsSync(cli))(name, () => {
    const dir = join(root, base === '.' ? 'tests/.tmp' : `${base}/.tmp`)
    const deck = join(dir, 'deck.md')
    let original: string
    let url: string
    let slidev: ChildProcess
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      rmSync(dir, { recursive: true, force: true })
      cpSync(join(root, 'tests/deck'), dir, { recursive: true })
      original = readFileSync(deck, 'utf8').replace('ADDON', root)
      writeFileSync(deck, original)
      const port = await freePort()
      url = `http://localhost:${port}`
      let output = ''
      slidev = spawn(process.execPath, [cli, 'deck.md', '--port', String(port)], {
        cwd: dir,
        env: { ...process.env, SLIDEV_CHAT_AGENT: `node ${join(root, 'playground/mock-agent.mjs')}` },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      for (const stream of [slidev.stdout!, slidev.stderr!])
        stream.on('data', chunk => output += chunk)
      while (!await fetch(url).then(r => r.ok, () => false)) {
        if (slidev.exitCode != null)
          throw new Error(`Slidev exited:\n${output}`)
        await new Promise(r => setTimeout(r, 200))
      }
      browser = await chromium.launch()
    })
    afterAll(async () => {
      await browser?.close()
      slidev?.kill()
      rmSync(dir, { recursive: true, force: true })
    })

    beforeEach(async () => {
      page = await newPage()
      await open(1)
    })
    afterEach(async () => {
      // A new conversation for the next test, and the deck as it was.
      if (!await page.locator('.agent-chat__panel').isVisible())
        await agent()
      await page.locator('.agent-chat__icon', { hasText: 'New' }).click()
      await page.context().close()
      if (readFileSync(deck, 'utf8') !== original)
        writeFileSync(deck, original)
    })

    async function newPage(locale = 'en-US') {
      const context = await browser.newContext({ locale, viewport: { width: 1200, height: 700 } })
      context.setDefaultTimeout(10_000)
      return context.newPage()
    }
    async function open(slide: number, on = page, path = '') {
      await on.goto(`${url}/${path}${slide}`)
      await on.locator('.agent-chat').first().waitFor()
      await slideOf(slide, on).locator('h1').waitFor()
    }
    const slideOf = (no: number, on = page) => on.locator(`.slidev-page[data-slidev-no="${no}"]`)
    const agent = (on = page) => on.locator('.agent-chat__fab').last().click()
    const comment = () => page.locator('.agent-chat__fab', { hasText: 'Comment' }).click()
    const box = () => page.locator('.agent-pick__box textarea')
    const reply = () => page.locator('.agent-chat__msg--agent').last()
    const line = (text: string) => original.split('\n').findIndex(l => l.includes(text)) + 1

    async function say(text: string) {
      await page.locator('.agent-chat__input textarea').fill(text)
      await page.keyboard.press('Enter')
    }
    /** Clicks an element in comment mode. */
    async function pick(no: number, selector: string, nth = 0) {
      const el = slideOf(no).locator(selector).nth(nth)
      await el.waitFor()
      // Diagrams are drawn late and push down what is below them.
      await page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('.mermaid')].every(m => !m.offsetParent || m.shadowRoot?.querySelector('svg')))
      let r = (await el.boundingBox())!
      for (let last; JSON.stringify(r) !== JSON.stringify(last);) {
        last = r
        await page.waitForTimeout(100)
        r = (await el.boundingBox())!
      }
      await page.mouse.click(r.x + Math.min(r.width / 2, 20), r.y + r.height / 2)
      await box().waitFor()
    }

    it.each([
      [1, 'h1 .grad', 0, '<span class="grad">', 'line 7'],
      [1, 'li', 0, '<li>', 'line 9'],
      [2, 'img', 0, '<img>', '![写真]'],
      [2, 'pre', 0, 'the code block', '```ts'],
      [3, '.mermaid', 0, 'component Mermaid', '```mermaid'],
      [3, '.card', 0, '<div class="card">', 'class="card"'],
      [3, 'circle', 0, '<svg>', '<svg'],
      [3, '.cnt', 0, 'component Counter', '一つ目'],
      [3, '.cnt', 1, 'component Counter', '二つ目'],
      [4, 'td', 1, '<td>', '| 甲'],
      [4, '.katex-display .mord', 0, 'the formula', '$$'],
      [4, 'iframe', 0, '<iframe>', '<iframe'],
      [6, 'li', 0, '<li>', '項目Y'],
    ])('tells the agent about an element: slide %i, %s, %i', async (no, selector, nth, what, where) => {
      if (no !== 1)
        await open(no)
      await comment()
      await pick(no, selector, nth)
      await box().fill('echo')
      await page.keyboard.press('Enter')
      const at = where.startsWith('line ') ? where.slice(5) : String(line(where))
      await expect.poll(() => reply().textContent()).toMatch(new RegExp(`${what.replace(/[<>$]/g, '\\$&')}.*written around lines? ${at}\\b.*deck\\.md`))
    })

    it('finds the lines of a slide from another file', async () => {
      await open(5)
      await comment()
      await pick(5, 'li')
      await box().fill('echo')
      await page.keyboard.press('Enter')
      await expect.poll(() => reply().textContent()).toMatch(/line 3 of \S*sub\.md/)
    })

    it('does not pick what the layout draws', async () => {
      await comment()
      const r = (await slideOf(1).boundingBox())!
      await page.mouse.click(r.x + r.width - 5, r.y + r.height - 60)
      expect(await box().count()).toBe(0)
    })

    it('keeps comments and sends them together', async () => {
      await comment()
      await pick(1, 'li')
      // Nothing to send yet: both buttons look as faint as the panel's.
      expect(await page.locator('.agent-pick__actions button').evaluateAll(all => all.map(b => getComputedStyle(b).opacity))).toEqual(['0.5', '0.5'])
      await box().fill('echo first')
      await page.locator('.agent-pick__keep').click()
      expect(await page.locator('.agent-pick__pin').count()).toBe(1)
      // They stay in a reload and while going to other slides.
      await open(4)
      await comment()
      await pick(4, 'td', 1)
      await box().fill('second')
      await page.keyboard.press('ControlOrMeta+Enter')
      // Not Slidev 53's shortcut for full screen.
      await page.waitForTimeout(300)
      expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false)
      // A pin opens its comment again.
      await page.locator('.agent-pick__pin').click()
      expect(await box().inputValue()).toBe('second')
      await box().fill('second, changed')
      await page.locator('.agent-pick__keep').click()
      await page.locator('.agent-pick__send').click()
      await expect.poll(() => reply().textContent()).toMatch(/clicked 2 elements[\s\S]*1\. On slide 1[\s\S]*echo first[\s\S]*2\. On slide 4[\s\S]*second, changed/)
      expect(await page.locator('.agent-chat__unsent').count()).toBe(0)
      expect(await page.locator('.agent-chat__comment').count()).toBe(2)
    })

    it('never mixes up a kept comment with the next one', async () => {
      const kept = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('slidev-agent-chat:comments') || '[]')
        .map((c: any) => [c.no, c.start, c.element.tag, c.text]))
      const pin = (n: number) => page.locator('.agent-pick__pin', { hasText: String(n) }).click()
      const add = () => page.locator('.agent-pick__keep').click()
      await comment()
      await pick(1, 'li')
      await box().fill('A')
      await add()
      // Opened, left by a click outside, and then another element.
      await pin(1)
      await page.mouse.click(1100, 500)
      await expect.poll(() => box().count()).toBe(0)
      await pick(1, 'h1')
      expect(await box().inputValue()).toBe('')
      await box().fill('B')
      // Opening a kept one keeps the new one, too.
      await pin(1)
      expect(await box().inputValue()).toBe('A')
      await box().fill('A2')
      await page.mouse.click(1100, 500)
      // Left by going to another slide.
      await pin(2)
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await page.keyboard.press('ArrowRight')
      await slideOf(2).locator('h1').waitFor()
      await pick(2, 'h1')
      expect(await box().inputValue()).toBe('')
      await box().fill('C')
      await add()
      const start = line('layout: two-cols') - 2
      expect(await kept()).toEqual([[1, 0, 'li', 'A2'], [1, 0, 'h1', 'B'], [2, start, 'h1', 'C']])
    })

    it('forgets who asked when a new conversation starts', async () => {
      const other = await newPage()
      await open(1, other)
      await agent()
      await say('hang test')
      await page.locator('.agent-chat__header [data-status="busy"]').waitFor()
      await page.locator('.agent-chat__icon', { hasText: 'New' }).click()
      await expect.poll(() => page.locator('.agent-chat__msg').count()).toBe(0)
      await page.locator('.agent-chat__header button').last().click()
      await agent(other)
      await other.locator('.agent-chat__input textarea').fill('write test')
      await other.keyboard.press('Enter')
      await other.locator('.agent-chat__perm-actions button').waitFor()
      await page.locator('.agent-chat__fab', { hasText: 'Needs approval' }).waitFor()
      expect(await page.locator('.agent-chat__panel').count()).toBe(0)
      await other.context().close()
    })

    it('keeps a comment written while the agent works, and New gets out of a hang', async () => {
      await agent()
      await say('hang test')
      await page.locator('.agent-chat__header [data-status="busy"]').waitFor()
      await page.locator('.agent-chat__icon[aria-label="Comment"]').click()
      await pick(1, 'li')
      await box().fill('echo later')
      await page.keyboard.press('Enter')
      await agent()
      const send = page.locator('.agent-chat__unsent .agent-chat__send')
      expect(await send.isDisabled()).toBe(true)
      await page.locator('.agent-chat__icon', { hasText: 'New' }).click()
      await send.click()
      await expect.poll(() => reply().textContent()).toContain('echo later')
    })

    it('undoes and redoes an edit without touching others, and tells the agent', async () => {
      await agent()
      await say('replace りんご => メロン')
      const undo = page.locator('.agent-chat__undo')
      await undo.waitFor()
      await expect.poll(() => slideOf(1).locator('li').first().textContent()).toContain('メロン')
      writeFileSync(deck, readFileSync(deck, 'utf8').replace('| 甲 | 10 |', '| 甲 | 20 |'))
      await undo.click()
      await page.getByText('Redo').waitFor()
      // The pointer is still on the row.
      expect(await page.locator('.agent-chat__edit .agent-chat__tool-title').evaluate(el => getComputedStyle(el).textDecorationLine)).toBe('line-through')
      expect(readFileSync(deck, 'utf8')).toBe(original.replace('| 甲 | 10 |', '| 甲 | 20 |'))
      await say('echo')
      await expect.poll(() => reply().textContent()).toContain('the user undid your edit to deck.md')
      await undo.click()
      await page.locator('.agent-chat__undo', { hasText: 'Undo' }).waitFor()
      expect(readFileSync(deck, 'utf8')).toContain('メロン')
      // Changed by hand since: leave it.
      writeFileSync(deck, readFileSync(deck, 'utf8').replace('メロン', 'ぶどう'))
      await undo.click()
      await page.locator('pre.agent-chat__error', { hasText: 'Could not update deck.md' }).waitFor()
      expect(readFileSync(deck, 'utf8')).toContain('ぶどう')
      await page.locator('.agent-chat__icon', { hasText: 'JA' }).click()
      await page.locator('pre.agent-chat__error', { hasText: 'deck.md を更新できませんでした' }).waitFor()
      await page.locator('.agent-chat__icon', { hasText: 'EN' }).click()
    })

    it('shows and undoes an edit made with a shell command', async () => {
      await agent()
      await say('shell りんご => メロン')
      await page.locator('.agent-chat__tool-title', { hasText: 'Edited deck.md' }).click()
      expect(await page.locator('.agent-chat__edit [data-mark="+"]').allTextContents()).toContain('+- メロン')
      await page.locator('.agent-chat__undo').click()
      await page.getByText('Redo').waitFor()
      expect(readFileSync(deck, 'utf8')).toBe(original)
      // Nothing changed this time.
      await say('command test')
      await page.locator('.agent-chat__perm-actions button').click()
      expect(await page.locator('.agent-chat__edit').count()).toBe(1)
    })

    it('opens a permission request only where the agent was asked', async () => {
      const other = await newPage()
      await open(1, other)
      await agent()
      await say('write test')
      await page.locator('.agent-chat__perm-actions button').waitFor()
      // The header's buttons fit, also in the smallest panel and next to the longest status.
      await page.locator('.agent-chat__panel').evaluate((el) => { el.style.width = '280px' })
      expect(await page.locator('.agent-chat__header').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
      expect(await page.locator('.agent-diff__lines [data-mark="+"]').allTextContents()).toEqual(['+line five', '+line 5b'])
      await other.locator('.agent-chat__fab', { hasText: 'Needs approval' }).waitFor()
      expect(await other.locator('.agent-chat__panel').count()).toBe(0)
      await other.context().close()
    })

    it('shows nothing in full screen or after the A key', async () => {
      const buttons = page.locator('.agent-chat__fabs')
      await page.keyboard.press('f')
      await expect.poll(() => buttons.count()).toBe(0)
      await page.keyboard.press('f')
      await expect.poll(() => buttons.count()).toBe(1)
      await page.keyboard.press('a')
      await expect.poll(() => buttons.count()).toBe(0)
      await page.keyboard.press('a')
      await expect.poll(() => buttons.count()).toBe(1)
    })

    it('renders quotes in a reply, and never its HTML', async () => {
      await agent()
      await say('markdown test')
      const quote = reply().locator('blockquote')
      await quote.waitFor()
      expect(await quote.count()).toBe(1)
      expect(await quote.locator('strong').textContent()).toBe('quote')
      expect(await quote.locator('li').textContent()).toBe('with a list')
      const text = await quote.innerText()
      expect(text).toContain('<img src=x onerror=alert(2)>')
      expect(text).not.toMatch(/^>/m)
      expect(await reply().locator('> p').last().textContent()).toContain('2 > 1')
      expect(await reply().locator('img, script').count()).toBe(0)
    })

    it('leaves Esc to the input method while composing', async () => {
      await agent()
      const press = (isComposing: boolean) => page.locator('.agent-chat__input textarea').evaluate((el, isComposing) =>
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing, bubbles: true })), isComposing)
      await press(true)
      expect(await page.locator('.agent-chat__panel').count()).toBe(1)
      await press(false)
      await expect.poll(() => page.locator('.agent-chat__panel').count()).toBe(0)
    })

    it('keeps the conversation when Slidev restarts', async () => {
      await agent()
      await say('plan test')
      await page.locator('.agent-chat__plan li[data-status="completed"]').waitFor()
      // Slidev starts its dev server anew for this.
      const again = page.waitForEvent('load', { timeout: 15_000 })
      writeFileSync(deck, original.replace('theme: none', 'theme: none\nfonts:\n  sans: Arial'))
      await again
      await page.locator('.agent-chat__plan').waitFor()
      expect(await page.locator('.agent-chat__status').textContent()).toBe('Ready')
    })
  })
}
