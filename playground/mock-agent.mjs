// A tiny ACP agent for testing the panel without a real model.
// Every prompt asks for permission, then reports the answer.
// Run the playground with: SLIDEV_CHAT_AGENT="node mock-agent.mjs" npm run dev
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'

const cancelled = new Set()
let n = 0
let tool = 0

const app = acp.agent({ name: 'mock-agent' })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: {},
    agentInfo: { name: 'mock-agent', version: '0.0.0' },
  }))
  .onRequest(acp.methods.agent.session.new, () => ({ sessionId: `s${++n}` }))
  .onNotification(acp.methods.agent.session.cancel, ({ params }) => {
    cancelled.add(params.sessionId)
  })
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const { sessionId } = params
    cancelled.delete(sessionId)
    const say = text => client.notify(acp.methods.client.session.update, {
      sessionId,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
    })
    const text = params.prompt.map(b => b.type === 'text' ? b.text : '').join('')
    const where = text.split('\n').find(l => l.startsWith('They are looking at')) ?? '(no slide context)'
    // The message "markdown test": reply with a sample of every format the panel renders.
    if (/^markdown test$/m.test(text)) {
      for (const chunk of ['## Plan\n\nI will **change** two things:\n\n1. Split', ' the list into `two columns`\n\n2. Add a [link](https://sli.dev)\n\n```md\n**raw**\n```\n\n3. Keep `**stars**` and **bold with `code`**\n\n- one\n- two\n\n```md\n<div class="grid grid-cols-2">\n  <script>alert(1)</script>\n</div>\n```\n\nDone. <img src=x onerror=alert(1)>'])
        await say(chunk)
      return { stopReason: 'end_turn' }
    }
    // "plan test": send a plan, then update it.
    if (/^plan test$/m.test(text)) {
      for (const status of ['pending', 'in_progress', 'completed']) {
        await client.notify(acp.methods.client.session.update, {
          sessionId,
          update: { sessionUpdate: 'plan', entries: [{ content: 'Edit the list', priority: 'medium', status }] },
        })
        await say(`${status} `)
      }
      return { stopReason: 'end_turn' }
    }
    // "hang test": never answer, not even to Stop.
    if (/^hang test$/m.test(text))
      return new Promise(() => {})
    // "auth test": fail with an error that mentions auth but is not about signing in.
    if (/^auth test$/m.test(text))
      throw new acp.RequestError(-32603, 'Could not read src/auth.ts (auth module)')
    await say(`Got it. ${where} `)
    const id = `t${++tool}`
    await client.notify(acp.methods.client.session.update, {
      sessionId,
      update: { sessionUpdate: 'tool_call', toolCallId: id, title: 'Edit slides.md', kind: 'edit', status: 'pending', locations: [{ path: `${process.cwd()}/slides.md` }] },
    })
    const res = await client.request(acp.methods.client.session.requestPermission, {
      sessionId,
      toolCall: { toolCallId: id, title: 'Edit slides.md' },
      options: [
        { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
        { optionId: 'no', name: 'Reject', kind: 'reject_once' },
      ],
    })
    if (cancelled.has(sessionId) || res.outcome.outcome === 'cancelled')
      return { stopReason: 'cancelled' }
    const ok = res.outcome.optionId === 'yes'
    await client.notify(acp.methods.client.session.update, {
      sessionId,
      update: { sessionUpdate: 'tool_call_update', toolCallId: id, status: ok ? 'completed' : 'failed' },
    })
    await say(ok ? 'Done: **allowed** and edited `slides.md`.' : 'OK, I left it **unchanged**.')
    return { stopReason: 'end_turn' }
  })

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
