# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-26

### Added

- Open an edit in the chat to see what it changed, also when the agent did not ask first
- Permission requests show the change to the file, or the full command, before you allow it
- The slide view shows nothing of the addon in full screen, and the A key hides or shows it at any time
- Comment on one element: press Comment, click text, an image, a diagram, a code block, HTML or a component on the slide, and say what to change. The agent gets the element and the lines it comes from
- Save comments for later, on any slides, and send them together
- Undo and redo the agent's edits one by one from the chat, leaving other changes alone
- The panel speaks Japanese as well as English: it follows the browser's language, and a button in the panel switches it

### Changed

- A permission request opens the panel only in the window that asked the agent, not in others, which may be on the projector

### Fixed

- The conversation and the running agent survive Slidev restarting its dev server, for example after a change to `theme` or `fonts`
- Stop works while the agent is starting, and an agent that does not answer within 2 minutes is given up on
- An agent that was still starting is no longer left running after `slidev` exits
- Esc while typing with an IME (Japanese, Chinese, …) no longer closes the panel
- New works while the agent is busy, so an agent that ignores Stop no longer blocks the panel
- An error that only mentions "auth" is no longer taken for a missing sign-in, which ended the session
- Plan updates change the plan on screen instead of adding another copy
- Quotes (`> `) in replies are shown as quotes
- `**` and links inside inline code are shown as written, and numbered lists keep their numbers across blank lines and code blocks

## [0.1.0] - 2026-12-22

First release.

### Added

- Chat panel on the Slidev slide view and presenter view (bottom-right button), shown only under `slidev` (dev); `showIn` picks the views
- Follows Slidev's dark mode; replies render basic Markdown (headings, lists, code blocks, links)
- Connects to any ACP agent over stdio; presets for Claude Code (`claude`) and Codex (`codex`), plus custom commands and the `SLIDEV_CHAT_AGENT` environment variable
- Sends the current slide's number, title, file and starting line with every message
- Streams replies and tool calls; permission requests appear as buttons in the panel
- Paths inside the deck folder are shown relative to it in tool calls
- Stop and New buttons; the conversation survives page reloads
- Move the panel by its header and resize it from any edge or corner; position and size are remembered
- Turns itself off when the dev server listens on the network, unless `allowRemote: true`
- Keeps its `agentChat` settings out of `slidev build` and `slidev export` output
- Answers to permission prompts must be one of the options the agent offered
- English and Japanese READMEs

### Known limitations

- macOS and Linux only; Windows is not supported yet
