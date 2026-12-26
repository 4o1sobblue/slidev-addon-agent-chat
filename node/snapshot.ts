import type { Diff } from './diff'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { lineEdits } from './diff'

// Agents also change files in ways they do not report, such as with a shell
// command. So compare the deck's own files before and after.

const FOLDERS = ['components', 'layouts', 'pages', 'setup', 'snippets', 'styles']
const TEXT_FILE = /\.(?:md|vue|[jt]sx?|mjs|css|scss|less|html|json|ya?ml|svg)$/
const MAX_SIZE = 1_000_000
const MAX_FILES = 500

export type Snapshot = Map<string, string>

/** The text of the deck's files: its slides, and what is in Slidev's folders. */
export function takeSnapshot(root: string, slideFiles: string[]): Snapshot {
  const paths = new Set(slideFiles.map(file => resolve(root, file)))
  const list = (folder: string, recursive: boolean) => {
    try {
      for (const entry of readdirSync(folder, { recursive, withFileTypes: true })) {
        if (entry.isFile() && TEXT_FILE.test(entry.name) && !entry.parentPath.includes('node_modules'))
          paths.add(join(entry.parentPath, entry.name))
      }
    }
    catch {}
  }
  for (const folder of FOLDERS)
    list(join(root, folder), true)

  const files: Snapshot = new Map()
  for (const path of [...paths].slice(0, MAX_FILES)) {
    try {
      if (statSync(path).size <= MAX_SIZE)
        files.set(path, readFileSync(path, 'utf8'))
    }
    catch {}
  }
  return files
}

export function snapshotEdits(before: Snapshot, after: Snapshot): Diff[] {
  return [...after].flatMap(([path, text]) => {
    const old = before.get(path)
    if (old === text)
      return []
    return old == null ? [{ path, oldText: null, newText: text }] : lineEdits(path, old, text)
  })
}
