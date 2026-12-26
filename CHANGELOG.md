# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- The conversation and the running agent survive Slidev restarting its dev server, for example after a change to `theme` or `fonts`
- Stop works while the agent is starting, and an agent that does not answer within 2 minutes is given up on
- An agent that was still starting is no longer left running after `slidev` exits
- Esc while typing with an IME (Japanese, Chinese, …) no longer closes the panel
- New works while the agent is busy, so an agent that ignores Stop no longer blocks the panel
- An error that only mentions "auth" is no longer taken for a missing sign-in, which ended the session
- Plan updates change the plan on screen instead of adding another copy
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
