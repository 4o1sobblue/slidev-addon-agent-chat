// Messages between the slide view and the dev server, over Vite's HMR socket.

export const EVENTS = {
  // browser -> server
  hello: 'agent-chat:hello',
  prompt: 'agent-chat:prompt',
  permission: 'agent-chat:permission',
  cancel: 'agent-chat:cancel',
  reset: 'agent-chat:reset',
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
  showIn: ShowIn
}

export interface PromptContext {
  no: number
  title?: string
  filepath?: string
  /** 0-based line where the slide starts in `filepath`. */
  start?: number
}

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed'

export type ChatEvent =
  | { type: 'user', text: string, slide?: number }
  | { type: 'agent_text', text: string }
  | { type: 'tool', id: string, title?: string, kind?: string, status?: ToolStatus, paths?: string[] }
  | { type: 'plan', entries: { content: string, status: string }[] }
  | { type: 'permission', id: string, title: string, options: { optionId: string, name: string, kind: string }[] }
  | { type: 'permission_resolved', id: string, optionId: string | null }
  | { type: 'stop', reason: string }
  | { type: 'error', message: string }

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
