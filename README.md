# slidev-addon-agent-chat

English | [日本語](./README.ja.md)

![Asking Claude Code, from the Slidev screen, to add a takeaway under a slide's list](./docs/screenshot.jpg)

Chat with your coding agent from the Slidev screen. Ask "make this slide's list two columns" while looking at the slide, and watch it change.

The addon speaks the [Agent Client Protocol (ACP)](https://agentclientprotocol.com), so it works with any ACP agent: Claude Code, Codex, and others.

- Knows which slide you are on (number, title, file and line), so "this slide" just works
- Streams replies, shows tool calls, and asks you before the agent does something that needs permission
- Stop the agent mid-reply; the conversation survives page reloads
- Runs only under `slidev` (dev). The agent is never started by `slidev build` or `slidev export`, and the panel never appears in their output

## Setup

Works on macOS and Linux. Windows is not supported yet.

1. Install the addon and an ACP agent in your deck:

   ```bash
   npm i -D slidev-addon-agent-chat @agentclientprotocol/claude-agent-acp
   ```

2. Sign in to the agent once in a terminal, the way you normally do (for Claude Code: run `claude`). The addon never asks for, stores or passes on credentials.

3. Enable it in your headmatter:

   ```yaml
   ---
   addons:
     - agent-chat
   agentChat:
     agent: claude
   ---
   ```

4. Run `slidev` and click the button in the bottom-right corner.

## Agents

| `agent:` | Agent | Install |
| --- | --- | --- |
| `claude` (default) | Claude Code | `npm i -D @agentclientprotocol/claude-agent-acp` |
| `codex` | Codex | `npm i -D @agentclientprotocol/codex-acp` |

Any other ACP agent works through its command line:

```yaml
agentChat:
  agent: my-agent --acp
```

or a full spec:

```yaml
agentChat:
  agent:
    command: my-agent
    args: [--acp]
    env: { MY_AGENT_MODE: fast }
```

The `SLIDEV_CHAT_AGENT` environment variable overrides the headmatter, for example `SLIDEV_CHAT_AGENT=codex npx slidev`.

Commands are looked up in `node_modules/.bin` (the deck's and its parents'), then on `PATH`.

## Options

```yaml
agentChat:
  agent: claude
  allowRemote: false          # see Security
  permissionTimeoutMs: 600000 # unanswered permission prompts are cancelled after this
  showIn: both                # both / presenter / slides
```

`showIn: presenter` keeps the panel off the slide view, so it never shows on the projector. Restart `slidev` after changing `agentChat`.

## Using the panel

- Enter sends, Shift+Enter adds a line. Pressing Enter to confirm IME input (Japanese, Chinese, …) does not send
- Esc or ✕ closes the panel. New starts a fresh conversation
- Drag the header to move the panel, and its edges or corners to resize it. Double-click the header to put it back
- The panel also appears in the presenter view, which the audience does not see (see `showIn`)
- Click outside the panel and Slidev's shortcuts, such as the arrow keys, work as usual

## Security

- The agent runs on your machine, in your deck's folder, with your agent's own permission rules. Its permission prompts appear in the panel.
- The browser and the dev server talk over Vite's HMR WebSocket; no extra port is opened.
- When the dev server listens on the network (`slidev --remote`, `--bind 0.0.0.0`), the panel turns itself off, because anyone who can open the page could then drive the agent. Set `allowRemote: true` only if you trust everyone on that network.
- Agent replies are escaped before they are shown; only basic Markdown (paragraphs, headings, lists, code, **bold**, http(s) links) is rendered.

## How it works

```
Slidev page (global-top.vue)  ⇄  Vite HMR socket  ⇄  dev server plugin  ⇄  ACP over stdio  ⇄  agent
```

The plugin starts the agent on your first message and keeps one ACP session for the life of the dev server ("New" starts a fresh one). It does not offer the agent file-system or terminal access through ACP; agents use their own tools. When the agent edits a slide file, Slidev's hot reload updates the page.

## Development

```bash
npm i
npm run typecheck   # vue-tsc

cd playground
npm i
npm run dev                                       # uses the agent in slides.md
SLIDEV_CHAT_AGENT="node mock-agent.mjs" npm run dev # a fake agent that always asks for permission
```

## Notes

This project is not affiliated with Anthropic, OpenAI or Zed. Product names are used only to say which agents it works with. Use of each agent is subject to its provider's terms, and usage counts against your own plan or API key.

## License

MIT
