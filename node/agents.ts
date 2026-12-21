import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface AgentSpec {
  /** Executable to start. Resolved from node_modules/.bin first, then PATH. */
  command: string
  args?: string[]
  env?: Record<string, string>
  /** Shown when the command cannot be found. */
  installHint?: string
  /** Shown when the agent says it is not signed in. */
  signInHint?: string
}

/**
 * Built-in presets. Each one points at an ACP agent the user installs and
 * signs in to themselves: this addon never ships or touches agent credentials.
 */
export const presets: Record<string, AgentSpec> = {
  claude: {
    command: 'claude-agent-acp',
    installHint: 'npm i -D @agentclientprotocol/claude-agent-acp (and sign in with `claude` once)',
    signInHint: 'Run `claude` in a terminal and sign in',
  },
  codex: {
    command: 'codex-acp',
    installHint: 'npm i -D @agentclientprotocol/codex-acp (and sign in with `codex login` once)',
    signInHint: 'Run `codex login` in a terminal',
  },
}

export type AgentConfig = string | AgentSpec

/** Picks the agent from the env var, then the headmatter, then the default. */
export function resolveAgent(config: AgentConfig | undefined): AgentSpec {
  const fromEnv = process.env.SLIDEV_CHAT_AGENT
  const chosen: AgentConfig = fromEnv || config || 'claude'
  if (typeof chosen === 'string') {
    const preset = presets[chosen]
    if (preset)
      return preset
    // Anything else is a command line, e.g. "my-agent --acp".
    const [command, ...args] = chosen.trim().split(/\s+/)
    return { command, args }
  }
  return chosen
}

/** Looks for the command in node_modules/.bin of the deck and its parents. */
export function resolveCommand(command: string, from: string): string {
  if (command.includes('/'))
    return command
  let dir = from
  while (true) {
    const candidate = join(dir, 'node_modules', '.bin', command)
    if (existsSync(candidate))
      return candidate
    const parent = dirname(dir)
    if (parent === dir)
      return command
    dir = parent
  }
}
