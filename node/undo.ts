import type { Diff } from './diff'

/** Where `part` stands in `text` as whole lines, or -1 if nowhere or in several places. */
function findLines(text: string, part: string) {
  if (text === part)
    return 0
  if (!part)
    return -1
  let found = -1
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
    const end = at + part.length
    if ((at > 0 && text[at - 1] !== '\n') || (end < text.length && text[end] !== '\n'))
      continue
    if (found >= 0)
      return -1
    found = at
  }
  return found
}

/**
 * Takes the edits of one file back, or makes them again. Only the edited lines are
 * touched, so other changes made since then stay. Returns null when those lines
 * are not there any more, or when it is not clear which ones they are.
 */
export function revertEdits(text: string, diffs: Diff[], redo = false): string | null {
  // Agents show CRLF as LF. A file that mixes them could not be written back as it was.
  const crlf = text.includes('\r\n')
  if (crlf && /(?:^|[^\r])\n/.test(text))
    return null
  const lf = (s: string) => s.replaceAll('\r\n', '\n')
  let result = lf(text)
  for (const { oldText, newText } of redo ? diffs : [...diffs].reverse()) {
    if (oldText == null)
      return null
    let [from, to] = redo ? [lf(oldText), lf(newText)] : [lf(newText), lf(oldText)]
    if (from.endsWith('\n') && to.endsWith('\n') && from !== result)
      [from, to] = [from.slice(0, -1), to.slice(0, -1)]
    const at = findLines(result, from)
    if (at < 0)
      return null
    result = result.slice(0, at) + to + result.slice(at + from.length)
  }
  return crlf ? result.replaceAll('\n', '\r\n') : result
}
