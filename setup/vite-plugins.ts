import type { ResolvedSlidevOptions, SlidevData } from '@slidev/types'
import type { AgentChatOptions } from '../node/plugin'
import { agentChatPlugin } from '../node/plugin'

// Only `slidev` (dev) gets the agent: never `slidev build` or `slidev export`.
export default function setup(options: ResolvedSlidevOptions) {
  // `agentChat` is our own headmatter key, so Slidev's types don't know it.
  const headmatter = options.data.headmatter as { agentChat?: AgentChatOptions }
  const config: AgentChatOptions = headmatter.agentChat ?? {}
  if (options.mode !== 'dev') {
    removeSettings(options.data)
    return []
  }
  return [
    agentChatPlugin({
      userRoot: options.userRoot,
      entry: options.entry,
      options: config,
      slideContent: no => slideContent(options.data, no),
      slideFiles: () => Object.keys(options.data.markdownFiles),
    }),
  ]
}

// Slidev cuts the frontmatter and the blank lines off a slide's content, so look
// up where the content starts in the slide's source. `data` is kept up to date by
// Slidev as the files change.
function slideContent(data: SlidevData, no: number) {
  const source = data.slides[no - 1]?.source
  if (!source)
    return undefined
  const { raw, contentRaw, frontmatterRaw } = source
  const afterFrontmatter = frontmatterRaw ? raw.indexOf(frontmatterRaw) + frontmatterRaw.length : 0
  const at = raw.indexOf(contentRaw, afterFrontmatter)
  return at < 0 ? undefined : { line: source.start + raw.slice(0, at).split('\n').length - 1, text: contentRaw }
}

// Slidev puts the headmatter (parsed, as raw YAML, and merged into its config)
// into the built site. Our settings can hold commands, paths and `env` values,
// so a deck published with `slidev build` (or exported) must not carry them.
// Not done in dev, where Slidev's editor writes the frontmatter back to slides.md.
function removeSettings(data: SlidevData) {
  const first = data.slides[0]
  // `agentChat` is not a Slidev config key, so the type has no room for it.
  const config = data.config as unknown as Record<string, unknown>
  for (const frontmatter of [data.headmatter, config, first?.frontmatter, first?.source?.frontmatter])
    delete frontmatter?.agentChat
  const doc = first?.source?.frontmatterDoc
  if (!first || !doc?.has('agentChat'))
    return
  doc.delete('agentChat')
  const raw = doc.toString()
  first.frontmatterRaw = raw
  first.source.frontmatterRaw = raw
}
