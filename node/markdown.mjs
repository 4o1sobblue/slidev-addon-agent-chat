import { LINE_ATTR } from './line-attr.mjs'

// The parts of markdown-it used here, so that the addon needs no types package for it.
/**
 * @typedef {object} Token
 * @property {string} type
 * @property {number} nesting
 * @property {boolean} hidden
 * @property {[number, number] | null} map
 * @property {string} content
 * @property {(name: string, value: string) => void} attrSet
 */
/** @typedef {(tokens: Token[], idx: number, ...rest: any[]) => string | Promise<string>} Rule */
/**
 * @typedef {object} Markdown
 * @property {{ ruler: { push: (name: string, rule: (state: { tokens: Token[], env?: { id?: string } }) => void) => void } }} core
 * @property {{ rules: Record<string, Rule | undefined> }} renderer
 */

const SLIDE_ID = /__slidev_\d+\.md$/
/** Rendered by a rule that ignores the token's attributes, often to a component. */
const CUSTOM_RENDERED = ['fence', 'math_block']

/**
 * Marks the elements of a slide with the lines they come from, as
 * `data-agent-chat-line="start-end"`: 0-based, from the start of the slide's
 * content, `end` not included. The server turns them into lines of the file.
 * @param {Markdown} md
 */
export function markSourceLines(md) {
  md.core.ruler.push('agent_chat_lines', ({ tokens, env }) => {
    if (!env?.id || !SLIDE_ID.test(env.id))
      return
    for (const token of tokens) {
      if (!token.map)
        continue
      if (token.type === 'html_block')
        token.content = markHtml(token.content, token.map[0])
      else if (token.nesting >= 0 && !token.hidden)
        token.attrSet(LINE_ATTR, token.map.join('-'))
    }
  })

  for (const type of CUSTOM_RENDERED) {
    const render = md.renderer.rules[type]
    if (!render)
      continue
    md.renderer.rules[type] = (tokens, idx, ...rest) => {
      // Rules may change the token, so read it first.
      const { map } = tokens[idx]
      const id = rest[1]?.id
      const mark = (/** @type {string} */ html) => map && id && SLIDE_ID.test(id)
        ? html.replace(/^\s*<[a-z][\w-]*/i, tag => `${tag} ${LINE_ATTR}="${map.join('-')}"`)
        : html
      const html = render(tokens, idx, ...rest)
      return typeof html === 'string' ? mark(html) : html.then(mark)
    }
  }
}

// Comments, {{ expressions }}, scripts and styles are matched to step over them.
// Only plain HTML tags are marked: a component may have no single root element
// to take the attribute, and is recognized in the browser instead.
const HTML_PARTS = /<!--[\s\S]*?-->|\{\{[\s\S]*?\}\}|<(script|style)\b[\s\S]*?<\/\1>|<([a-z][a-z0-9]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/g
const NOT_ELEMENTS = new Set(['template', 'slot', 'component', 'transition'])

/**
 * @param {string} html
 * @param {number} firstLine
 */
function markHtml(html, firstLine) {
  return html.replace(HTML_PARTS, (part, _raw, /** @type {string | undefined} */ tag, /** @type {number} */ offset) => {
    if (!tag || NOT_ELEMENTS.has(tag))
      return part
    const line = firstLine + html.slice(0, offset).split('\n').length - 1
    return `<${tag} ${LINE_ATTR}="${line}-${line + 1}"${part.slice(tag.length + 1)}`
  })
}
