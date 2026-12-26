// A tiny ACP agent for testing the panel without a real model.
// Every prompt asks for permission, then reports the answer.
// Run the playground with: SLIDEV_CHAT_AGENT="node mock-agent.mjs" npm run dev
import { readFile, writeFile } from 'node:fs/promises'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'

// A diff of the one changed line with a line around it, as real agents send it.
function around(path, oldText, newText) {
  const [a, b] = [oldText.split('\n'), newText.split('\n')]
  const at = a.findIndex((line, i) => line !== b[i])
  const part = lines => lines.slice(at - 1, at + 2).join('\n')
  return [{ type: 'diff', path, oldText: part(a), newText: part(b) }]
}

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
      for (const chunk of ['## Plan\n\nI will **change** two things:\n\n1. Split', ' the list into `two columns`\n\n2. Add a [link](https://sli.dev)\n\n```md\n**raw**\n```\n\n3. Keep `**stars**` and **bold with `code`**\n\n- one\n- two\n\n```md\n<div class="grid grid-cols-2">\n  <script>alert(1)</script>\n</div>\n```\n\n> A **quote**\n> <img src=x onerror=alert(2)>\n>\n> - with a list\n\nDone, as 2 > 1. <img src=x onerror=alert(1)>'])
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
    // "replace A => B": really edit the deck, without asking.
    // "shell A => B": the same with a shell command, which comes without a diff.
    const swap = /^(?:replace|shell) (.+) => (.+)$/m.exec(text)
    const file = / of (\S+\.md)/.exec(text)?.[1]
    if (swap && file) {
      const oldText = await readFile(file, 'utf8')
      const newText = oldText.replace(swap[1], () => swap[2])
      await writeFile(file, newText)
      // Like Claude Code: first the bare strings, then that it is done, then the lines.
      const toolCallId = `t${++tool}`
      if (/^shell /m.test(text)) {
        for (const update of [{ sessionUpdate: 'tool_call', title: 'python3 - <<EOF', kind: 'execute', status: 'pending' }, { sessionUpdate: 'tool_call_update', status: 'completed' }])
          await client.notify(acp.methods.client.session.update, { sessionId, update: { toolCallId, ...update } })
        return { stopReason: 'end_turn' }
      }
      for (const update of [
        { sessionUpdate: 'tool_call', title: 'Edit the deck', kind: 'edit', status: 'pending', content: [{ type: 'diff', path: file, oldText: swap[1], newText: swap[2] }] },
        { sessionUpdate: 'tool_call_update', status: 'completed' },
        { sessionUpdate: 'tool_call_update', content: around(file, oldText, newText) },
      ])
        await client.notify(acp.methods.client.session.update, { sessionId, update: { toolCallId, ...update } })
      await say('Replaced.')
      return { stopReason: 'end_turn' }
    }
    // "echo": reply with the message as the agent gets it.
    if (/\becho\b/.test(text)) {
      await say(`\`\`\`\n${text}\n\`\`\``)
      return { stopReason: 'end_turn' }
    }
    // "auto test": edit without asking, as in Claude's auto mode: one edit in two parts, then a failed one.
    if (/^auto test$/m.test(text)) {
      const path = `${process.cwd()}/slides.md`
      const send = update => client.notify(acp.methods.client.session.update, { sessionId, update })
      for (const [id, status] of [[`t${++tool}`, 'completed'], [`t${++tool}`, 'failed']]) {
        const diff = (oldText, newText) => ({ type: 'diff', path, oldText, newText })
        await send({ sessionUpdate: 'tool_call', toolCallId: id, title: 'Edit slides.md', kind: 'edit', status: 'pending', content: [diff('- りんご', '- メロン')] })
        await send({ sessionUpdate: 'tool_call_update', toolCallId: id, status, ...(status === 'completed' && { content: [diff('# 2枚目\n\n- りんご', '# 2枚目\n\n- メロン'), diff('- いちご', '- いちご\n- バナナ')] }) })
      }
      await say('Edited.')
      return { stopReason: 'end_turn' }
    }
    // "write test", "long test" and "command test": ask with the details in the request itself.
    const kind = /^(write|long|command) test$/m.exec(text)?.[1]
    if (kind) {
      const before = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`)
      const after = kind === 'long' ? Array.from({ length: 500 }, (_, i) => `new ${i}`) : before.flatMap(l => l === 'line 5' ? ['line five', 'line 5b'] : l === 'line 30' ? [] : [l])
      const command = 'cat <<EOF > notes.txt\n<b>hello</b>\nEOF'
      await client.request(acp.methods.client.session.requestPermission, {
        sessionId,
        toolCall: kind === 'command'
          ? { toolCallId: 'x', title: 'Run a command', rawInput: { command } }
          : { toolCallId: 'x', title: 'Write notes.txt', content: [{ type: 'diff', path: `${process.cwd()}/notes.txt`, oldText: before.join('\n'), newText: after.join('\n') }] },
        options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
      })
      return { stopReason: 'end_turn' }
    }
    await say(`Got it. ${where} `)
    const id = `t${++tool}`
    await client.notify(acp.methods.client.session.update, {
      sessionId,
      update: { sessionUpdate: 'tool_call', toolCallId: id, title: 'Edit slides.md', kind: 'edit', status: 'pending', locations: [{ path: `${process.cwd()}/slides.md` }], content: [{ type: 'diff', path: `${process.cwd()}/slides.md`, oldText: '- りんご\n- みかん', newText: '- メロン\n- みかん' }] },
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
