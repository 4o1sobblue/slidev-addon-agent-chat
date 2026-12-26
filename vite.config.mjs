import { markSourceLines } from './node/markdown.mjs'

// Slidev merges the Vite config of every addon into the deck's. `markdownSetup`
// is the one Markdown hook that both Slidev 52 and 53 have.
// Plain JavaScript, since Node does not run TypeScript from node_modules and Vite
// is moving to load configs with Node itself.
export default (/** @type {{ command: 'build' | 'serve' }} */ { command }) =>
  command === 'serve' ? { slidev: { markdown: { markdownSetup: markSourceLines } } } : {}
