# slidev-addon-agent-chat

[![npm](https://img.shields.io/npm/v/slidev-addon-agent-chat)](https://www.npmjs.com/package/slidev-addon-agent-chat)
[![license](https://img.shields.io/npm/l/slidev-addon-agent-chat)](./LICENSE)

English | [日本語](./README.ja.md)

![Asking Claude Code, from the Slidev screen, to add a takeaway under a slide's list](./docs/screenshot.jpg)

Edit your slides by chatting with Claude Code or Codex, without leaving Slidev. Open a slide, type "make this slide's list two columns", and watch it change.

Works with any agent that supports the [Agent Client Protocol (ACP)](https://agentclientprotocol.com).

## Features

- Tells the agent which slide you are on (number, title, file and line), so "this slide" just works
- Click any element on a slide to comment on it, and send several comments at once
- See every change as a diff, and undo edits one by one
- Approve or reject actions that need permission in the chat panel
- Runs only in the dev server (`slidev`), so it never ends up in the output of `slidev build` or `slidev export`

## Installation

Supports macOS and Linux. Windows is not supported yet.

1. Install the addon and an agent.

   ```bash
   npm i -D slidev-addon-agent-chat @agentclientprotocol/claude-agent-acp
   ```

2. Log in to the agent in a terminal. For Claude Code, run `claude`. Skip this if you are already logged in.

3. Add the settings to the headmatter of `slides.md`.

   ```yaml
   ---
   addons:
     - agent-chat
   agentChat:
     agent: claude
   ---
   ```

4. Start `slidev` and click "Agent" in the bottom-right corner.

## Usage

### Chat

| Action | What it does |
| --- | --- |
| Enter / Shift+Enter | Send / new line (pressing Enter to confirm IME input does not send) |
| Stop | Interrupt the agent |
| New | Start a new chat |
| Esc / ✕ | Close the panel |
| Drag the header | Move the panel (double-click to reset) |
| Drag an edge | Resize the panel |
| EN / JA | Switch the display language (defaults to the browser's language) |

The conversation survives page reloads. Click outside the panel to use Slidev's shortcuts, such as the arrow keys.

### Comment on an element

![Selecting one list item on a slide and commenting "Make this shorter"](./docs/comment.jpg)

Click "Comment", then select an element on the slide. Text, images, diagrams, code, HTML and components are supported. Elements of the layout or theme cannot be selected.

- **Parent**: selects the element one level up
- **Save for later** (Ctrl/⌘ + Enter): saves the comment so you can send it together with others, even ones on different slides

Unsent comments are numbered on the slide. Click a number to edit the comment. They are lost when you close the tab.

### Review and undo changes

When the agent edits the deck's files, the chat shows a line such as "✓ Edited slides.md +3 −1". Click it to open the diff. "Undo" on the right reverts only that edit.

An edit cannot be undone if:

- the same lines have been changed again since
- the edit created a new file

### While presenting

- In full screen, the buttons and the panel are hidden from the slide. Press A to show them
- Outside full screen, press A to show or hide them
- Presenter mode shows them even in full screen. To show them only there, set `showIn: presenter`
- When the agent asks for permission, the panel opens only in the window you sent the message from

## Agents

| `agent` | Agent | Install |
| --- | --- | --- |
| `claude` (default) | Claude Code | `npm i -D @agentclientprotocol/claude-agent-acp` |
| `codex` | Codex | `npm i -D @agentclientprotocol/codex-acp` |

For any other ACP agent, specify the command that starts it.

```yaml
agentChat:
  agent: my-agent --acp
```

You can also specify arguments and environment variables separately.

```yaml
agentChat:
  agent:
    command: my-agent
    args: [--acp]
    env: { MY_AGENT_MODE: fast }
```

The `SLIDEV_CHAT_AGENT` environment variable takes precedence over the headmatter.

```bash
SLIDEV_CHAT_AGENT=codex npx slidev
```

Commands are looked up in `node_modules/.bin` of the deck and its parent directories, then on `PATH`.

## Configuration

```yaml
agentChat:
  agent: claude
  allowRemote: false
  permissionTimeoutMs: 600000
  showIn: both
```

| Option | Default | Description |
| --- | --- | --- |
| `agent` | `claude` | The agent to use |
| `allowRemote` | `false` | Keep the agent enabled while the server is exposed to the network (see [Security](#security)) |
| `permissionTimeoutMs` | `600000` | How long to wait before cancelling an unanswered permission request, in milliseconds |
| `showIn` | `both` | Where to show the addon: `both`, `presenter` (presenter mode only) or `slides` (slides only) |

Restart `slidev` after changing any of these.

## Security

- The agent runs on your machine, in the deck's directory, with the permissions set in its own settings.
- The addon never asks for or stores login credentials.
- While the server is exposed to the network with `slidev --remote` or `--bind 0.0.0.0`, the agent is disabled, because anyone who can open the page could control it. Use `allowRemote: true` only on a network you trust.
- The browser and the dev server communicate over Vite's HMR WebSocket. No extra port is opened.
- Agent replies are escaped, and only basic Markdown is rendered.

## How it works

```
Slidev page (global-top.vue) ⇄ Vite HMR WebSocket ⇄ dev server plugin ⇄ ACP (stdio) ⇄ agent
```

The agent starts when you send the first message, and the same session is used until the dev server stops. "New" switches to a new session. When the agent edits a file, Slidev's hot reload updates the page.

## Development

```bash
npm i
npm run typecheck
npx playwright-chromium install chromium # first time only
npm test

cd playground
npm i
npm run dev
```

The tests run on Slidev 53, and also on Slidev 52 if the dependencies of `playground` are installed.

To try it without a real agent, use the mock agent.

```bash
SLIDEV_CHAT_AGENT="node mock-agent.mjs" npm run dev
```

## Notes

This is an unofficial project, not affiliated with Anthropic, OpenAI or Zed. Use of each agent is subject to its provider's terms, and usage counts against your own plan or API key.

## License

MIT
