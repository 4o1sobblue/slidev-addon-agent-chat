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
