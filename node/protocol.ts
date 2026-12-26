import type { ErrorInfo } from './errors'

// Messages between the slide view and the dev server, over Vite's HMR socket.

export const EVENTS = {
  // browser -> server
  hello: 'agent-chat:hello',
  prompt: 'agent-chat:prompt',
  permission: 'agent-chat:permission',
  cancel: 'agent-chat:cancel',
  reset: 'agent-chat:reset',
  undo: 'agent-chat:undo',
  // server -> browser
  sync: 'agent-chat:sync',
  event: 'agent-chat:event',
  status: 'agent-chat:status',
} as const

export type ChatStatus = 'idle' | 'starting' | 'busy' | 'ready'

/** Where the panel appears: the slide view, the presenter view, or both. */
export type ShowIn = 'both' | 'presenter' | 'slides'
export const SHOW_IN: readonly ShowIn[] = ['both', 'presenter', 'slides']

export interface StatusMessage {
  status: ChatStatus
  disabledReason: string | null
  disabledInfo?: ErrorInfo
  showIn: ShowIn
}

export interface PromptContext {
  no: number
  title?: string
  filepath?: string
  /** 0-based line where the slide starts in `filepath`. */
  start?: number
}

/** A comment on one element of a slide. Several can be sent at once. */
export interface SlideComment extends PromptContext {
  text: string
  element: PickedElement
}

export interface PromptMessage {
  text: string
  context?: PromptContext
  comments?: SlideComment[]
}

/** An element of the slide that the user clicked to comment on. */
export interface PickedElement {
  tag: string
  /** What it was in the Markdown, when the tag does not tell: a code block or a formula. */
  kind?: string
  classes?: string
  text?: string
  /** Of the image, video or iframe that it is or holds. */
  src?: string
  /** The Vue component it is the root of, and that component's file. */
  component?: string
  componentFile?: string
  /** Which use of that component on the slide it is (from 0), and how many there are. */
  nth?: [number, number]
  /** 0-based, from the start of the slide's content; the second is not included. */
  lines?: [number, number]
}

/** A short name for people, such as `li “Apples”`. `kinds` has the words for `kind`. */
export function elementLabel({ tag, kind, classes, component, text, src }: PickedElement, kinds: Record<string, string>) {
  const name = component ?? (kind && (kinds[kind] ?? kind)) ?? (classes ? `${tag}.${classes.trim().split(/\s+/)[0]}` : tag)
  const detail = text ? `“${text.length > 40 ? `${text.slice(0, 40)}…` : text}”` : src?.split(/[?#]/)[0].split('/').pop()
  return detail ? `${name} ${detail}` : name
}

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed'

/** What a tool changes in a file, or would change if the user allows it. */
export interface FileChange {
  path: string
  /** `…` stands for unchanged lines left out. */
  lines: [mark: ' ' | '-' | '+' | '…', text: string][]
  /** How many more lines there are than `lines` holds. */
  more: number
  added: number
  removed: number
}

export type ChatEvent =
  | { type: 'user', text: string, slide?: number, comments?: SlideComment[] }
  | { type: 'agent_text', text: string }
  | { type: 'tool', id: string, title?: string, kind?: string, status?: ToolStatus, paths?: string[], changes?: FileChange[], undoable?: boolean, undone?: boolean }
  | { type: 'plan', entries: { content: string, status: string }[] }
  | { type: 'permission', id: string, title?: string, changes?: FileChange[], command?: string, options: { optionId: string, name: string, kind: string }[] }
  | { type: 'permission_resolved', id: string, optionId: string | null }
  | { type: 'stop', reason: string }
  | { type: 'error', message: string, info?: ErrorInfo }

/**
 * Adds an event to the log, on the server and in the panel alike. Streamed text,
 * tool updates and plan updates change the entry they belong to instead of adding one.
 */
export function addToLog(log: ChatEvent[], event: ChatEvent) {
  const last = log.at(-1)
  if (event.type === 'agent_text' && last?.type === 'agent_text') {
    last.text += event.text
    return
  }
  if (event.type === 'tool') {
    const existing = log.find(e => e.type === 'tool' && e.id === event.id)
    if (existing) {
      Object.assign(existing, Object.fromEntries(Object.entries(event).filter(([, v]) => v != null)))
      return
    }
  }
  if (event.type === 'plan') {
    // An agent sends its whole plan each time. A new turn gets a plan of its own.
    const turn = log.findLastIndex(e => e.type === 'user')
    const existing = log.find((e, i) => i > turn && e.type === 'plan')
    if (existing) {
      Object.assign(existing, event)
      return
    }
  }
  log.push(event)
}
