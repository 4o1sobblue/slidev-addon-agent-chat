import type { FileChange } from './protocol'

const CONTEXT = 2
/** Above this many line pairs, matching the lines up takes too long. */
const MAX_PAIRS = 4_000_000
/** What the panel gets to show of one file. */
const MAX_LINES = 300

type Line = FileChange['lines'][number]

function split(text: string) {
  const lines = text.split('\n')
  if (lines.at(-1) === '')
    lines.pop()
  return lines
}

/** Every line, marked as kept, removed or added. */
function compare(before: string[], after: string[]): Line[] {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start])
    start++
  let end = 0
  while (end < before.length - start && end < after.length - start && before.at(-1 - end) === after.at(-1 - end))
    end++
  const a = before.slice(start, before.length - end)
  const b = after.slice(start, after.length - end)

  const middle: Line[] = []
  let i = 0
  let j = 0
  if (a.length * b.length <= MAX_PAIRS) {
    // Longest common subsequence: `common[i * w + j]` is its length for a[i..] and b[j..].
    const w = b.length + 1
    const common = new Uint32Array((a.length + 1) * w)
    for (let x = a.length - 1; x >= 0; x--) {
      for (let y = b.length - 1; y >= 0; y--)
        common[x * w + y] = a[x] === b[y] ? common[(x + 1) * w + y + 1] + 1 : Math.max(common[(x + 1) * w + y], common[x * w + y + 1])
    }
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        middle.push([' ', a[i++]])
        j++
      }
      else if (common[(i + 1) * w + j] >= common[i * w + j + 1]) {
        middle.push(['-', a[i++]])
      }
      else {
        middle.push(['+', b[j++]])
      }
    }
  }
  while (i < a.length)
    middle.push(['-', a[i++]])
  while (j < b.length)
    middle.push(['+', b[j++]])

  return [
    ...before.slice(0, start).map((l): Line => [' ', l]),
    ...middle,
    ...before.slice(before.length - end).map((l): Line => [' ', l]),
  ]
}

export interface Diff {
  path: string
  oldText?: string | null
  newText: string
}

/** One change per file: agents may send each changed part of a file on its own. */
export function fileChanges(diffs: Diff[]): FileChange[] {
  const files = new Map<string, Line[]>()
  for (const { path, oldText, newText } of diffs) {
    const lines = changedLines(oldText, newText)
    const known = files.get(path)
    files.set(path, known?.length && lines.length ? [...known, ['…', ''], ...lines] : [...known ?? [], ...lines])
  }
  return [...files].map(([path, lines]) => ({
    path,
    lines: lines.slice(0, MAX_LINES),
    more: Math.max(0, lines.length - MAX_LINES),
    added: lines.filter(([mark]) => mark === '+').length,
    removed: lines.filter(([mark]) => mark === '-').length,
  }))
}

/** The changed lines with a little context. Agents may send the whole file. */
function changedLines(before: string | null | undefined, after: string): Line[] {
  const all = compare(split(before ?? ''), split(after))
  const near = new Uint8Array(all.length)
  all.forEach(([mark], i) => {
    if (mark !== ' ')
      near.fill(1, Math.max(0, i - CONTEXT), i + CONTEXT + 1)
  })
  const lines: Line[] = []
  all.forEach((line, i) => {
    if (near[i])
      lines.push(line)
    else if (near[i - 1] && near.indexOf(1, i) > 0)
      lines.push(['…', ''])
  })
  return lines
}

/** Each changed part of a file with some lines around it, enough to find it again. */
export function lineEdits(path: string, before: string, after: string): Diff[] {
  const all = compare(before.split('\n'), after.split('\n'))
  const near = new Uint8Array(all.length)
  all.forEach(([mark], i) => {
    if (mark !== ' ')
      near.fill(1, Math.max(0, i - 3), i + 4)
  })
  const edits: Diff[] = []
  for (let from = near.indexOf(1); from >= 0;) {
    const end = near.indexOf(0, from)
    const part = all.slice(from, end < 0 ? undefined : end)
    const text = (skip: string) => part.filter(([mark]) => mark !== skip).map(([, line]) => line).join('\n')
    edits.push({ path, oldText: text('+'), newText: text('-') })
    from = end < 0 ? -1 : near.indexOf(1, end)
  }
  return edits
}
