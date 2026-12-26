import { describe, expect, it } from 'vitest'
import { fileChanges, lineEdits } from '../node/diff'
import { markSourceLines } from '../node/markdown.mjs'
import { componentLines } from '../node/plugin'
import { addToLog } from '../node/protocol'
import type { ChatEvent } from '../node/protocol'
import { revertEdits } from '../node/undo'

const edit = (oldText: string | null, newText: string) => ({ path: 'a.md', oldText, newText })

describe('fileChanges', () => {
  const file = Array.from({ length: 30 }, (_, i) => `line ${i}`)

  it('keeps the changed lines and a little context', () => {
    const [change] = fileChanges([edit(file.join('\n'), file.with(10, 'new').join('\n'))])
    expect(change.lines).toEqual([[' ', 'line 8'], [' ', 'line 9'], ['-', 'line 10'], ['+', 'new'], [' ', 'line 11'], [' ', 'line 12']])
    expect(change).toMatchObject({ added: 1, removed: 1, more: 0 })
  })
  it('puts the parts of one file together', () => {
    const changes = fileChanges([edit('a', 'b'), edit('c', 'd')])
    expect(changes).toHaveLength(1)
    expect(changes[0].lines.map(l => l.join(''))).toEqual(['-a', '+b', '…', '-c', '+d'])
  })
  it('says how many lines it leaves out', () => {
    const [change] = fileChanges([edit(null, Array.from({ length: 1000 }, (_, i) => `${i}`).join('\n'))])
    expect(change.lines.length + change.more).toBe(1000)
    expect(change.more).toBeGreaterThan(0)
  })
})

describe('revertEdits', () => {
  it('takes an edit back and leaves other changes alone', () => {
    expect(revertEdits('mine\na\nNEW\nc\nmine too', [edit('a\nb\nc', 'a\nNEW\nc')])).toBe('mine\na\nb\nc\nmine too')
  })
  it('takes several back in turn, and makes them again', () => {
    const edits = [edit('a\nb', 'a\nx'), edit('a\nx', 'a\ny')]
    expect(revertEdits('a\ny\nz', edits)).toBe('a\nb\nz')
    expect(revertEdits('a\nb\nz', edits, true)).toBe('a\ny\nz')
  })
  it('refuses when the lines are gone, repeated, or only part of a line', () => {
    expect(revertEdits('a\nc', [edit('a', 'b')])).toBeNull()
    expect(revertEdits('b\nb', [edit('a', 'b')])).toBeNull()
    expect(revertEdits('- abc', [edit('- a', '- ab')])).toBeNull()
  })
  it('refuses a new file', () => {
    expect(revertEdits('b', [edit(null, 'b')])).toBeNull()
  })
  it('keeps CRLF and a dollar sign as they are', () => {
    expect(revertEdits('a\r\nnew\r\n', [edit('a\n$& $1\n', 'a\nnew\n')])).toBe('a\r\n$& $1\r\n')
    expect(revertEdits('a\r\nnew\nb', [edit('old', 'new')])).toBeNull()
  })
})

describe('lineEdits', () => {
  const before = `${Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n')}\n`
  it.each([
    ['lines in two places', before.replace('line 5\n', 'five\n').replace('line 30\n', '')],
    ['an addition at the end', `${before}\n---\n\n# New\n`],
    ['an addition at the start', `# New\n${before}`],
    ['a lost last newline', before.trimEnd()],
    ['everything', 'x'],
  ])('can be undone and redone: %s', (_, after) => {
    const edits = lineEdits('a.md', before, after)
    expect(revertEdits(after, edits)).toBe(before)
    expect(revertEdits(before, edits, true)).toBe(after)
  })
  it('sends only the parts that changed', () => {
    expect(lineEdits('a.md', before, before.replace('line 5\n', 'five\n').replace('line 30\n', ''))).toHaveLength(2)
  })
})

describe('componentLines', () => {
  const source = '# T\n\n<my-box />\n<MyBox>\n</MyBox>\n<MyBoxes />'
  it('finds the use of a component by its place', () => {
    expect(componentLines({ tag: 'div', component: 'MyBox', nth: [1, 2] }, source)).toEqual([3, 4])
  })
  it('gives up when the page shows another number of them', () => {
    expect(componentLines({ tag: 'div', component: 'MyBox', nth: [1, 3] }, source)).toBeUndefined()
  })
})

describe('markSourceLines', () => {
  function markHtml(content: string, id = '/deck.md__slidev_1.md') {
    let rule: (state: any) => void = () => {}
    markSourceLines({ core: { ruler: { push: (_name, fn) => { rule = fn } } }, renderer: { rules: {} } })
    const token = { type: 'html_block', nesting: 0, hidden: false, map: [4, 9], content, attrSet() {} }
    rule({ tokens: [token], env: { id } })
    return token.content
  }
  it('marks HTML tags with their lines', () => {
    expect(markHtml('<div a="x>y">\n  <img src="a"/></div>')).toBe('<div data-agent-chat-line="4-5" a="x>y">\n  <img data-agent-chat-line="5-6" src="a"/></div>')
  })
  it('leaves everything else alone', () => {
    for (const html of ['<MyBox a />', '<v-clicks>', '<!-- <div> -->', '<script>"<div>"</script>', '{{ a <b && c> d }}', '<template #x>', '<style>a>b{}</style>'])
      expect(markHtml(html)).toBe(html)
    expect(markHtml('<div>', '/other.md')).toBe('<div>')
  })
})

describe('addToLog', () => {
  it('keeps one plan per turn', () => {
    const log: ChatEvent[] = []
    const plan = (status: string): ChatEvent => ({ type: 'plan', entries: [{ content: 'x', status }] })
    for (const event of [{ type: 'user', text: '1' } as const, plan('pending'), plan('completed'), { type: 'user', text: '2' } as const, plan('pending')])
      addToLog(log, event)
    expect(log.map(e => e.type)).toEqual(['user', 'plan', 'user', 'plan'])
    expect(log[1]).toEqual(plan('completed'))
  })
})
