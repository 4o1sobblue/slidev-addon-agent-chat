// Errors of the addon's own. The browser gets the code and the parts along with
// the English text, so that it can say the same in the user's language.

export const errors = {
  disabled: (host: string) => `The agent is disabled because the dev server is exposed to the network (listening on "${host}"). To enable it anyway, set agentChat.allowRemote: true. Anyone who can open the page will then be able to control the agent.`,
  busy: () => 'The agent is working. Wait for it to finish, or stop it.',
  timeout: (command: string, seconds: string) => `${command} did not respond within ${seconds} seconds. Check that it is an ACP agent.`,
  notFound: (command: string, install: string) => `Command "${command}" was not found.${install ? `\nInstall: ${install}` : ''}`,
  exited: (command: string, code: string, output: string) => `${command} exited (code ${code}).${output ? `\n${output}` : ''}`,
  noSession: (command: string, reason: string) => `Could not start a session with ${command}: ${reason}`,
  signIn: (reason: string, command: string) => `${reason}\n${command ? `Run "${command}" in a terminal and log in` : 'Log in to the agent in a terminal'}, then send the message again.`,
  undoChanged: (path: string) => `Could not update ${path}. Those lines have changed since the edit, or they appear more than once in the file.`,
}

export type ErrorCode = keyof typeof errors
export interface ErrorInfo {
  code: ErrorCode
  params: string[]
}

export function chatError(code: ErrorCode, ...params: string[]) {
  const message = (errors[code] as (...params: string[]) => string)(...params)
  return Object.assign(new Error(message), { info: { code, params } satisfies ErrorInfo })
}
