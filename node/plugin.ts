import type { ChildProcess } from 'node:child_process'
import type { Plugin, ViteDevServer } from 'vite'
import type { AgentConfig, AgentSpec } from './agents'
import type { ChatEvent, ChatStatus, PromptContext, ShowIn, StatusMessage } from './protocol'
import { spawn } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'
import { resolveAgent, resolveCommand } from './agents'
import { addToLog, EVENTS, SHOW_IN } from './protocol'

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
  view: Pick<StatusMessage, 'disabledReason' | 'showIn'>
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

  function fail(message: string) {
    emit({ type: 'error', message })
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
      abort(new Error(`${name} did not answer within ${START_TIMEOUT / 1000} seconds. Check that the command is an ACP agent.`))
    }, START_TIMEOUT)

    child.once('error', (err: NodeJS.ErrnoException) => {
      abort(err.code === 'ENOENT'
        ? new Error(`Agent command "${spec.command}" was not found.${spec.installHint ? ` Install it: ${spec.installHint}` : ''}`)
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
      const message = `${name} exited (code ${code ?? signal}).${tail ? `\n${tail}` : ''}`
      abort(new Error(message))
      if (chat.running?.child === child) {
        chat.running = null
        chat.busy = false
        cancelAllPermissions()
        if (code !== 0 && signal !== 'SIGTERM')
          fail(message)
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
        clientInfo: { name: 'slidev-addon-agent-chat', version: '0.1.0' },
      })
      const session = await conn.agent.request(acp.methods.agent.session.new, {
        cwd: opts.userRoot,
        mcpServers: [],
      })
      return { child, conn, sessionId: session.sessionId }
    }
    catch (err) {
      // The caller adds the sign-in hint for auth errors; keep the code so it can tell.
      throw Object.assign(new Error(`${name} did not start a session: ${errorMessage(err)}`), { code: errorCode(err) })
    }
  }

  function handleUpdate(update: acp.SessionUpdate) {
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
      title: shortenPaths(params.toolCall.title) ?? 'The agent wants to use a tool',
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

  async function prompt(text: string, context: PromptContext | undefined) {
    if (chat.view.disabledReason)
      return fail(chat.view.disabledReason)
    if (chat.busy)
      return fail('The agent is still working. Wait for it or press Stop.')
    chat.busy = true
    const generation = chat.generation
    emit({ type: 'user', text, slide: context?.no })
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
      const { conn, sessionId } = chat.running
      const res = await conn.agent.request(acp.methods.agent.session.prompt, {
        sessionId,
        prompt: [{ type: 'text', text: withContext(text, context) }],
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
      fail(isAuthError(err)
        ? `${errorMessage(err)}\n${spec.signInHint ?? 'Sign in to the agent in a terminal'}, then send the message again.`
        : errorMessage(err))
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

  function withContext(text: string, ctx: PromptContext | undefined) {
    const lines = [
      `[Context from Slidev] The user is presenting the Slidev deck ${opts.entry} and is chatting with you from the slide view.`,
    ]
    if (ctx) {
      let where = `They are looking at slide ${ctx.no}`
      if (ctx.title)
        where += ` ("${ctx.title}")`
      if (ctx.filepath)
        where += `, which starts around line ${(ctx.start ?? 0) + 1} of ${ctx.filepath}`
      lines.push(`${where}. "This slide" means that one.`)
    }
    lines.push('Edit the Markdown or component files directly; the dev server reloads the page by itself, so do not start or restart it. Keep replies short.')
    return `${lines.join('\n')}\n\n${text}`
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
    chat.server?.ws.send(EVENTS.sync, { events: chat.log })
    setStatus('idle')
  }

  return {
    name: 'slidev-addon-agent-chat',
    apply: 'serve',
    configureServer(server) {
      let disabledReason: string | null = null
      const host = server.config.server.host
      if (!opts.options.allowRemote && !LOCAL_HOSTS.has(host)) {
        disabledReason = `The agent panel is off because the dev server listens on "${host}". Set agentChat.allowRemote: true to allow it (anyone who can open the page could then run the agent).`
        server.config.logger.warn(`[agent-chat] ${disabledReason}`)
      }
      if (showIn !== showInOption)
        server.config.logger.warn(`[agent-chat] Unknown showIn "${String(showInOption)}"; use ${SHOW_IN.join(', ')}. Showing the panel in both views.`)

      // Take over the conversation, from the previous server if Slidev restarted.
      clearTimeout(chat.graceTimer)
      chat.server = server
      chat.view = { disabledReason, showIn }
      const agent = JSON.stringify(spec)
      if (disabledReason || (chat.agent && chat.agent !== agent))
        reset()
      chat.agent = agent

      server.ws.on(EVENTS.hello, (_data, client) => {
        client.send(EVENTS.sync, { events: chat.log })
        client.send(EVENTS.status, statusMessage())
      })
      server.ws.on(EVENTS.prompt, (data: { text: string, context?: PromptContext }) => {
        if (typeof data?.text === 'string' && data.text.trim())
          prompt(data.text.trim(), data.context)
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

function errorCode(err: unknown): unknown {
  return err && typeof err === 'object' && 'code' in err ? err.code : undefined
}

function isAuthError(err: unknown): boolean {
  // -32000 is ACP's "authentication required". The wording is for agents that use
  // another code; keep it narrow, since a match throws the session away.
  return errorCode(err) === -32000
    || /\bauthentication (is )?required\b|\bnot (logged|signed) in\b/i.test(errorMessage(err))
}
