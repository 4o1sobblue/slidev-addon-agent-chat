import type { ChildProcess } from 'node:child_process'
import type { Plugin, ViteDevServer } from 'vite'
import type { AgentConfig, AgentSpec } from './agents'
import type { Diff } from './diff'
import type { ErrorInfo } from './errors'
import type { Snapshot } from './snapshot'
import type { ChatEvent, ChatStatus, PickedElement, PromptContext, PromptMessage, ShowIn, SlideComment, StatusMessage } from './protocol'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'
import { resolveAgent, resolveCommand } from './agents'
import { fileChanges } from './diff'
import { chatError } from './errors'
import { addToLog, EVENTS, SHOW_IN } from './protocol'
import { snapshotEdits, takeSnapshot } from './snapshot'
import { revertEdits } from './undo'

export interface AgentChatOptions {
  /** A preset name (claude, codex), a command line, or a full spec. */
  agent?: AgentConfig
  /**
   * Let the panel work when the dev server listens on the network
   * (`slidev --remote`, `--bind 0.0.0.0`). Off by default: anyone who can open
   * the page could then drive the agent on this machine.
   */
  allowRemote?: boolean
  /** How long to wait for an answer to a permission prompt. Default 10 minutes. */
  permissionTimeoutMs?: number
  /**
   * Where the panel appears: `both` (default), `presenter` (only the presenter
   * view, which the audience does not see) or `slides` (only the slide view).
   */
  showIn?: ShowIn
}

const MAX_LOG = 1000
const LOCAL_HOSTS = new Set<string | boolean | undefined>([undefined, false, 'localhost', '127.0.0.1', '::1', '[::1]'])

interface Running {
  child: ChildProcess
  conn: acp.ClientConnection
  sessionId: string
}

type ToolDetails = Pick<acp.ToolCallUpdate, 'content' | 'rawInput' | 'kind'>

/** How long an agent may take to start. Generous, since `npx` may download it first. */
const START_TIMEOUT = 2 * 60_000
/** How long the agent outlives a closed dev server, waiting for the next one. */
const RESTART_GRACE = 30_000

/**
 * One conversation. Slidev replaces the dev server, and loads this module again,
 * when the theme, fonts or other settings change, which the agent itself may do
 * halfway through a reply. So the conversation lives outside the plugin.
 */
interface Chat {
  /** The agent it talks to, to notice that the settings now name another one. */
  agent: string
  running: Running | null
  starting: Promise<Running> | null
  /** Gives up on the agent that is starting. */
  abortStart: ((reason: Error) => void) | null
  /** The agent process, from the moment it is spawned. */
  child: ChildProcess | null
  status: ChatStatus
  busy: boolean
  /** Goes up on reset, so that a turn from before it stays silent. */
  generation: number
  log: ChatEvent[]
  nextId: number
  pendingPermissions: Map<string, (answer: unknown) => void>
  view: Pick<StatusMessage, 'disabledReason' | 'disabledInfo' | 'showIn'>
  /** The agent's edits by tool call, to undo them. */
  edits: Map<string, { diffs: Diff[], done: boolean, undone: boolean }>
  undoing: boolean
  /** The deck's files as they were before the tool that is running. */
  files: Snapshot
  /** What to tell the agent with the next message. */
  notes: Map<string, string>
  /** The dev server the browser is connected to; null while Slidev restarts. */
  server: ViteDevServer | null
  graceTimer?: ReturnType<typeof setTimeout>
}

/** Compared by message: a class would differ between two loads of this module. */
const START_CANCELLED = 'Start cancelled'

function sharedChat(entry: string): Chat {
  const key = Symbol.for('slidev-addon-agent-chat')
  const store = globalThis as { [key]?: Map<string, Chat> }
  const chats = store[key] ??= new Map()
  let chat = chats.get(entry)
  if (!chat) {
    const created: Chat = {
      agent: '',
      running: null,
      starting: null,
      abortStart: null,
      child: null,
      status: 'idle',
      busy: false,
      generation: 0,
      log: [],
      nextId: 1,
      pendingPermissions: new Map(),
      view: { disabledReason: null, showIn: 'both' },
      edits: new Map(),
      undoing: false,
      files: new Map(),
      notes: new Map(),
      server: null,
    }
    process.once('exit', () => created.child?.kill('SIGTERM'))
    chats.set(entry, chat = created)
  }
  return chat
}

export function agentChatPlugin(opts: {
  userRoot: string
  entry: string
  options: AgentChatOptions
  /** The Markdown of slide `no`, and the 0-based line of its file where that starts. */
  slideContent: (no: number) => { line: number, text: string } | undefined
  /** The Markdown files that the deck is made of. */
  slideFiles: () => string[]
}): Plugin {
  const spec: AgentSpec = resolveAgent(opts.options.agent)
  // Error messages name the command, which is what the user installed.
  const name = spec.command
  const permissionTimeout = opts.options.permissionTimeoutMs ?? 10 * 60_000
  const showInOption = opts.options.showIn ?? 'both'
  const showIn: ShowIn = SHOW_IN.includes(showInOption) ? showInOption : 'both'

  const chat = sharedChat(opts.entry)

  // Tool titles often hold absolute paths ("sed -n 1,20p /Users/…/deck/slides.md").
  // Show the ones inside the deck folder relative to it: shorter, and they keep
  // the user's home folder out of screenshots.
  function shortenPaths(title: string | null | undefined) {
    return title?.split(`${opts.userRoot}/`).join('') ?? undefined
  }

  function emit(event: ChatEvent) {
    addToLog(chat.log, structuredClone(event))
    if (chat.log.length > MAX_LOG)
      chat.log = chat.log.slice(-MAX_LOG)
    chat.server?.ws.send(EVENTS.event, event)
  }

  function statusMessage(current: ChatStatus = chat.status): StatusMessage {
    return { status: current, ...chat.view }
  }

  function setStatus(next: ChatStatus) {
    chat.status = next
    chat.server?.ws.send(EVENTS.status, statusMessage())
  }

  function fail(err: unknown) {
    emit({ type: 'error', message: errorMessage(err), info: errorInfo(err) })
  }

  async function start(): Promise<Running> {
    const command = resolveCommand(spec.command, opts.userRoot)
    setStatus('starting')
    const stderrTail: string[] = []
    const child = spawn(command, spec.args ?? [], {
      cwd: opts.userRoot,
      env: { ...process.env, ...spec.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    chat.child = child

    // Rejects when the start fails for a reason the agent does not report itself.
    const { promise: aborted, reject: abort } = withReject()
    chat.abortStart = abort
    const timer = setTimeout(() => {
      abort(chatError('timeout', name, String(START_TIMEOUT / 1000)))
    }, START_TIMEOUT)

    child.once('error', (err: NodeJS.ErrnoException) => {
      abort(err.code === 'ENOENT'
        ? chatError('notFound', spec.command, spec.install ?? '')
        : err)
    })
    // A write to an agent that just went away; its exit is reported below.
    child.stdin!.on('error', () => {})

    child.stderr!.setEncoding('utf8')
    child.stderr!.on('data', (chunk: string) => {
      for (const line of chunk.split('\n').filter(Boolean)) {
        stderrTail.push(line)
        if (stderrTail.length > 20)
          stderrTail.shift()
      }
    })

    child.once('exit', (code, signal) => {
      if (chat.child === child)
        chat.child = null
      const tail = stderrTail.slice(-5).join('\n')
      const exited = chatError('exited', name, String(code ?? signal), tail)
      abort(exited)
      if (chat.running?.child === child) {
        chat.running = null
        chat.busy = false
        cancelAllPermissions()
        if (code !== 0 && signal !== 'SIGTERM')
          fail(exited)
        setStatus('idle')
      }
    })

    try {
      return await Promise.race([connect(child), aborted])
    }
    catch (err) {
      child.kill('SIGTERM')
      throw err
    }
    finally {
      clearTimeout(timer)
      if (chat.abortStart === abort)
        chat.abortStart = null
    }
  }

  async function connect(child: ChildProcess): Promise<Running> {
    toolDetails.clear()
    const app = acp.client({ name: 'slidev-addon-agent-chat' })
      .onNotification(acp.methods.client.session.update, ({ params }) => {
        handleUpdate(params.update)
      })
      .onRequest(acp.methods.client.session.requestPermission, async ({ params }) => {
        const optionId = await askPermission(params)
        return optionId == null
          ? { outcome: { outcome: 'cancelled' } }
          : { outcome: { outcome: 'selected', optionId } }
      })

    const conn = app.connect(acp.ndJsonStream(
      Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>,
    ))

    try {
      await conn.agent.request(acp.methods.agent.initialize, {
        protocolVersion: acp.PROTOCOL_VERSION,
        // No fs or terminal capabilities: agents use their own tools, inside
        // their own permission rules, instead of a file API we would have to jail.
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'slidev-addon-agent-chat', version: '0.2.0' },
      })
      const session = await conn.agent.request(acp.methods.agent.session.new, {
        cwd: opts.userRoot,
        mcpServers: [],
      })
      return { child, conn, sessionId: session.sessionId }
    }
    catch (err) {
      // The caller adds the sign-in hint for auth errors; keep the code so it can tell.
      throw Object.assign(chatError('noSession', name, errorMessage(err)), { code: errorCode(err) })
    }
  }

  // What the agent said about its unfinished tool calls. A permission request
  // names the call, and often leaves the details to that earlier message.
  const toolDetails = new Map<string, ToolDetails>()

  function rememberTool(update: ToolDetails & { toolCallId: string, status?: string | null }) {
    if (update.status === 'completed' || update.status === 'failed') {
      toolDetails.delete(update.toolCallId)
      return
    }
    const known = toolDetails.get(update.toolCallId)
    toolDetails.set(update.toolCallId, {
      content: update.content ?? known?.content,
      rawInput: update.rawInput ?? known?.rawInput,
      kind: update.kind ?? known?.kind,
    })
  }

  function changesIn(details: ToolDetails | undefined) {
    const diffs = details?.content?.filter(c => c.type === 'diff') ?? []
    return diffs.length ? fileChanges(diffs.map(d => ({ ...d, path: shortenPaths(d.path) ?? d.path }))) : undefined
  }

  /** The changes to files and the command that a permission request is about. */
  function permissionDetails(call: ToolDetails & { toolCallId: string, title?: string | null }) {
    const known = toolDetails.get(call.toolCallId)
    const input = (call.rawInput ?? known?.rawInput) as { command?: unknown } | null | undefined
    const command = typeof input?.command === 'string' ? input.command : undefined
    return {
      changes: changesIn(call) ?? changesIn(known),
      // Usually the title is the command already, but it may be cut short.
      command: command && !call.title?.includes(command) ? shortenPaths(command) : undefined,
    }
  }

  function rememberEdit({ toolCallId: id, status, content }: ToolDetails & { toolCallId: string, status?: string | null }) {
    if (status === 'failed') {
      chat.edits.delete(id)
      return
    }
    const diffs = content?.filter(c => c.type === 'diff') ?? []
    const known = chat.edits.get(id)
    if (diffs.length)
      chat.edits.set(id, { diffs, done: known?.done || status === 'completed', undone: false })
    else if (known && status === 'completed')
      known.done = true
  }

  /** What a finished tool changed in the deck without saying so. */
  function unreportedEdit(id: string, kind: string | null | undefined, status: string | null | undefined): ToolDetails | undefined {
    if (status !== 'completed' && status !== 'failed')
      return undefined
    const before = chat.files
    chat.files = takeSnapshot(opts.userRoot, opts.slideFiles())
    if (status === 'failed' || chat.edits.has(id) || ['read', 'search', 'fetch', 'think'].includes(kind ?? ''))
      return undefined
    const diffs = snapshotEdits(before, chat.files)
    if (!diffs.length)
      return undefined
    chat.edits.set(id, { diffs, done: true, undone: false })
    return { content: diffs.map(d => ({ type: 'diff', ...d })) }
  }

  /** Not for a new file, as undoing that would mean to delete it. */
  function undoable(id: string) {
    const edit = chat.edits.get(id)
    return edit?.done ? edit.diffs.every(d => d.oldText != null) : undefined
  }

  function handleUpdate(update: acp.SessionUpdate) {
    let unreported: ToolDetails | undefined
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      const kind = update.kind ?? toolDetails.get(update.toolCallId)?.kind
      rememberTool(update)
      rememberEdit(update)
      unreported = unreportedEdit(update.toolCallId, kind, update.status)
    }
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        if (update.content.type === 'text')
          emit({ type: 'agent_text', text: update.content.text })
        break
      case 'tool_call':
        emit({
          type: 'tool',
          id: update.toolCallId,
          title: shortenPaths(update.title),
          kind: update.kind ?? 'other',
          status: update.status ?? 'pending',
          paths: update.locations?.map(l => l.path),
          changes: changesIn(update) ?? changesIn(unreported),
          undoable: undoable(update.toolCallId),
        })
        break
      case 'tool_call_update':
        emit({
          type: 'tool',
          id: update.toolCallId,
          title: shortenPaths(update.title ?? undefined),
          kind: update.kind ?? undefined,
          status: update.status ?? undefined,
          paths: update.locations?.map(l => l.path),
          changes: changesIn(update) ?? changesIn(unreported),
          undoable: undoable(update.toolCallId),
        })
        break
      case 'plan':
        emit({ type: 'plan', entries: update.entries.map(e => ({ content: e.content, status: e.status })) })
        break
    }
  }

  function askPermission(params: acp.RequestPermissionRequest): Promise<string | null> {
    const id = `perm-${chat.nextId++}`
    emit({
      type: 'permission',
      id,
      title: shortenPaths(params.toolCall.title) ,
      ...permissionDetails(params.toolCall),
      options: params.options.map(o => ({ optionId: o.optionId, name: o.name, kind: o.kind })),
    })
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(null), permissionTimeout)
      const offered = new Set(params.options.map(o => o.optionId))
      function finish(answer: unknown) {
        // Only an option the agent offered counts; anything else cancels.
        const optionId = typeof answer === 'string' && offered.has(answer) ? answer : null
        clearTimeout(timer)
        chat.pendingPermissions.delete(id)
        emit({ type: 'permission_resolved', id, optionId })
        resolve(optionId)
      }
      chat.pendingPermissions.set(id, finish)
    })
  }

  function cancelAllPermissions() {
    for (const finish of [...chat.pendingPermissions.values()])
      finish(null)
  }

  async function prompt(message: PromptMessage) {
    if (chat.view.disabledReason)
      return fail(Object.assign(new Error(chat.view.disabledReason), { info: chat.view.disabledInfo }))
    if (chat.busy)
      return fail(chatError('busy'))
    chat.busy = true
    const generation = chat.generation
    emit({ type: 'user', text: message.text, slide: message.context?.no, comments: message.comments })
    try {
      if (!chat.running) {
        const starting = chat.starting = start()
        try {
          const started = await starting
          if (generation !== chat.generation) {
            started.child.kill('SIGTERM')
            return
          }
          chat.running = started
        }
        finally {
          if (chat.starting === starting)
            chat.starting = null
        }
      }
      setStatus('busy')
      chat.files = takeSnapshot(opts.userRoot, opts.slideFiles())
      const { conn, sessionId } = chat.running
      const res = await conn.agent.request(acp.methods.agent.session.prompt, {
        sessionId,
        prompt: [{ type: 'text', text: withContext(message) }],
      })
      if (generation === chat.generation)
        emit({ type: 'stop', reason: res.stopReason })
    }
    catch (err) {
      if (generation !== chat.generation)
        return
      if (errorMessage(err) === START_CANCELLED) {
        emit({ type: 'stop', reason: 'cancelled' })
        return
      }
      fail(isAuthError(err) ? chatError('signIn', errorMessage(err), spec.login ?? '') : err)
      // A failed sign-in leaves the agent unusable: start a fresh one next time.
      if (isAuthError(err))
        dropAgent()
    }
    finally {
      if (generation === chat.generation) {
        chat.busy = false
        cancelAllPermissions()
        setStatus(chat.running ? 'ready' : 'idle')
      }
    }
  }

  function withContext({ text, context, comments }: PromptMessage) {
    const lines = [
      `[Context from Slidev] The user is presenting the Slidev deck ${opts.entry} and is chatting with you from the slide view.`,
    ]
    if (context)
      lines.push(`They are looking at ${describeSlide(context)}. "This slide" means that one.`)
    lines.push(...chat.notes.values())
    chat.notes.clear()
    lines.push('Edit the Markdown or component files directly; the dev server reloads the page by itself, so do not start or restart it. Keep replies short.')
    if (comments?.length) {
      lines.push(
        '',
        `They clicked ${comments.length === 1 ? 'an element and commented on it' : `${comments.length} elements and commented on each`}. In a comment, "this" and "here" mean its element. Classes are those on the page, which may differ from the source. Lines may have moved since; then go by the text.`,
        ...comments.map((c, i) => `${i + 1}. On ${describeSlide(c)}: ${describeElement(c)}.\n   Comment: ${c.text.replaceAll('\n', '\n   ')}`),
      )
    }
    return text ? `${lines.join('\n')}\n\n${text}` : lines.join('\n')
  }

  function describeSlide({ no, title, filepath, start }: PromptContext) {
    return `slide ${no}${title ? ` ("${title}")` : ''}${filepath ? `, which starts around line ${(start ?? 0) + 1} of ${filepath}` : ''}`
  }

  function describeElement({ no, filepath, element: el }: SlideComment) {
    let what = el.kind ? `the ${el.kind}` : `<${el.tag}${el.classes ? ` class="${el.classes}"` : ''}>`
    if (el.component)
      what += ` drawn by the component ${el.component}${el.componentFile ? ` (${shortenPaths(el.componentFile)})` : ''}`
    if (el.src)
      what += `, src "${el.src}"`
    if (el.text)
      what += `, with the text "${el.text}"`
    const content = opts.slideContent(no)
    const lines = el.lines ?? (content && componentLines(el, content.text))
    if (lines && content) {
      const from = content.line + lines[0] + 1
      const to = Math.max(from, content.line + lines[1])
      what += `, written around ${from === to ? `line ${from}` : `lines ${from}-${to}`} of ${filepath ?? 'the deck'}`
    }
    return what
  }

  /**
   * Takes an edit of the agent back, or makes it again. All files are worked out
   * before the first is written, so it happens as a whole or not at all.
   */
  async function toggleEdit(id: string) {
    const edit = chat.edits.get(id)
    if (!edit?.done || chat.undoing)
      return
    if (chat.busy)
      return fail(chatError('busy'))
    chat.undoing = true
    try {
      const results = new Map<string, string>()
      for (const path of new Set(edit.diffs.map(d => d.path))) {
        const file = resolve(opts.userRoot, path)
        const text = await readFile(file, 'utf8').catch(() => null)
        const result = text == null ? null : revertEdits(text, edit.diffs.filter(d => d.path === path), edit.undone)
        if (result == null)
          return fail(chatError('undoChanged', shortenPaths(path) ?? path))
        results.set(file, result)
      }
      for (const [file, text] of results)
        await writeFile(file, text)
      edit.undone = !edit.undone
      // Tell the agent with the next message, or it would take its edit for granted.
      if (!chat.notes.delete(id))
        chat.notes.set(id, `Since your last reply, the user ${edit.undone ? 'undid' : 'made again'} your edit to ${[...results.keys()].map(shortenPaths).join(', ')}.`)
      emit({ type: 'tool', id, undone: edit.undone })
    }
    catch (err) {
      fail(err)
    }
    finally {
      chat.undoing = false
    }
  }

  async function stop() {
    cancelAllPermissions()
    chat.abortStart?.(new Error(START_CANCELLED))
    if (chat.running && chat.busy) {
      await chat.running.conn.agent.notify(acp.methods.agent.session.cancel, { sessionId: chat.running.sessionId })
        .catch(() => {})
    }
  }

  function dropAgent() {
    const r = chat.running
    chat.running = null
    chat.abortStart?.(new Error(START_CANCELLED))
    r?.conn.close()
    chat.child?.kill('SIGTERM')
  }

  function reset() {
    chat.generation++
    cancelAllPermissions()
    dropAgent()
    chat.busy = false
    chat.log = []
    chat.edits.clear()
    chat.notes.clear()
    chat.server?.ws.send(EVENTS.sync, { events: chat.log })
    setStatus('idle')
  }

  return {
    name: 'slidev-addon-agent-chat',
    apply: 'serve',
    configureServer(server) {
      let disabledReason: string | null = null
      let disabledInfo: ErrorInfo | undefined
      const host = server.config.server.host
      if (!opts.options.allowRemote && !LOCAL_HOSTS.has(host)) {
        const disabled = chatError('disabled', String(host))
        disabledReason = disabled.message
        disabledInfo = disabled.info
        server.config.logger.warn(`[agent-chat] ${disabledReason}`)
      }
      if (showIn !== showInOption)
        server.config.logger.warn(`[agent-chat] Unknown showIn "${String(showInOption)}"; use ${SHOW_IN.join(', ')}. Showing the panel in both views.`)

      // Take over the conversation, from the previous server if Slidev restarted.
      clearTimeout(chat.graceTimer)
      chat.server = server
      chat.view = { disabledReason, disabledInfo, showIn }
      const agent = JSON.stringify(spec)
      if (disabledReason || (chat.agent && chat.agent !== agent))
        reset()
      chat.agent = agent

      server.ws.on(EVENTS.hello, (_data, client) => {
        client.send(EVENTS.sync, { events: chat.log })
        client.send(EVENTS.status, statusMessage())
      })
      server.ws.on(EVENTS.prompt, (data: PromptMessage) => {
        const text = typeof data?.text === 'string' ? data.text.trim() : ''
        const comments = Array.isArray(data?.comments)
          ? data.comments.filter(c => typeof c?.text === 'string' && c.text.trim() && c.element)
          : []
        if (text || comments.length)
          prompt({ text, context: data.context, comments: comments.length ? comments : undefined })
      })
      server.ws.on(EVENTS.undo, (data: { id?: unknown }) => {
        if (typeof data?.id === 'string')
          toggleEdit(data.id)
      })
      server.ws.on(EVENTS.permission, (data: { id?: unknown, optionId?: unknown }) => {
        if (typeof data?.id === 'string')
          chat.pendingPermissions.get(data.id)?.(data.optionId)
      })
      server.ws.on(EVENTS.cancel, () => { stop() })
      server.ws.on(EVENTS.reset, () => reset())

      server.httpServer?.once('close', () => {
        if (chat.server !== server)
          return
        chat.server = null
        chat.graceTimer = setTimeout(dropAgent, RESTART_GRACE)
      })
    },
  }
}

function withReject() {
  let reject!: (reason: Error) => void
  const promise = new Promise<never>((_, r) => { reject = r })
  // It may reject after the race it takes part in is over.
  promise.catch(() => {})
  return { promise, reject }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error)
    return err.message
  if (err && typeof err === 'object' && 'message' in err)
    return String(err.message)
  return String(err)
}

function errorInfo(err: unknown): ErrorInfo | undefined {
  return err && typeof err === 'object' && 'info' in err ? err.info as ErrorInfo : undefined
}

/**
 * The line of a component used in the slide. Components carry no line of their own,
 * so count them in the source, and give up if that finds another number of them
 * than the page shows (because of `v-for`, `v-if` or examples in code blocks).
 */
export function componentLines({ component, nth }: PickedElement, source: string): [number, number] | undefined {
  if (!component || !nth || !/^\w+$/.test(component))
    return undefined
  const kebab = component.replace(/\B([A-Z])/g, '-$1').toLowerCase()
  const uses = [...source.matchAll(new RegExp(`<(?:${component}|${kebab})(?=[\\s/>])`, 'g'))]
  if (uses.length !== nth[1] || !uses[nth[0]])
    return undefined
  const line = source.slice(0, uses[nth[0]].index).split('\n').length - 1
  return [line, line + 1]
}

function errorCode(err: unknown): unknown {
  return err && typeof err === 'object' && 'code' in err ? err.code : undefined
}

function isAuthError(err: unknown): boolean {
  // -32000 is ACP's "authentication required". The wording is for agents that use
  // another code; keep it narrow, since a match throws the session away.
  return errorCode(err) === -32000
    || /\bauthentication (is )?required\b|\bnot (logged|signed) in\b/i.test(errorMessage(err))
}
