<script setup lang="ts">
import type { ChatEvent, ChatStatus, PromptContext, ShowIn, StatusMessage } from './node/protocol'
import { useNav } from '@slidev/client'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { addToLog, EVENTS } from './node/protocol'

const hot = import.meta.hot
const { isPlaying, isPresenter, isPrintMode, isEmbedded, currentSlideRoute } = useNav()

// Dev server only, on the slide view and/or the presenter view as `showIn`
// says (never the overview, export or embedded previews). Hidden until the
// server has said which, so the button never flashes on the wrong view.
const showIn = ref<ShowIn | null>(null)
const visible = computed(() => {
  if (!hot || isPrintMode.value || isEmbedded.value || !showIn.value)
    return false
  if (isPresenter.value)
    return showIn.value !== 'slides'
  return isPlaying.value && showIn.value !== 'presenter'
})

const OPEN_KEY = 'slidev-agent-chat:open'
const open = ref(readOpen())
const input = ref('')
const events = ref<ChatEvent[]>([])
const status = ref<ChatStatus>('idle')
const disabledReason = ref<string | null>(null)
const scroller = ref<HTMLElement>()
const textarea = ref<HTMLTextAreaElement>()
const root = ref<HTMLElement>()
// Follow new output only while the reader is at the bottom of the log.
let stick = true

const busy = computed(() => status.value === 'busy' || status.value === 'starting')
const resolved = computed(() => {
  const map = new Map<string, string | null>()
  for (const e of events.value) {
    if (e.type === 'permission_resolved')
      map.set(e.id, e.optionId)
  }
  return map
})
const shown = computed(() => events.value.filter(e => e.type !== 'permission_resolved'))
const waitingForPermission = computed(() =>
  events.value.some(e => e.type === 'permission' && !resolved.value.has(e.id)))

function apply(event: ChatEvent) {
  addToLog(events.value, event)
  // Show a permission request, but never take focus from the slide for it.
  if (event.type === 'permission')
    open.value = true
  if (event.type === 'user')
    stick = true
  scrollToBottom()
}

function scrollToBottom(force = false) {
  nextTick(() => {
    const el = scroller.value
    if (el && (stick || force))
      el.scrollTop = el.scrollHeight
  })
}

function onScroll() {
  const el = scroller.value
  if (el)
    stick = el.scrollHeight - el.scrollTop - el.clientHeight < 24
}

function readOpen() {
  try {
    return sessionStorage.getItem(OPEN_KEY) === '1'
  }
  catch {
    return false
  }
}

function onSync(data: { events: ChatEvent[] }) {
  events.value = data.events
  if (waitingForPermission.value)
    open.value = true
  scrollToBottom(true)
}
function onEvent(event: ChatEvent) {
  apply(event)
}
function onStatus(data: StatusMessage) {
  status.value = data.status
  disabledReason.value = data.disabledReason
  showIn.value = data.showIn ?? 'both'
}

// Slidev ignores its shortcuts (arrow keys, space, …) while a text field or a
// button has focus. Clicking the slide does not always take focus away from the
// panel, so do it here: any press outside the panel releases the panel's focus.
function onPointerDownOutside(e: PointerEvent) {
  const panel = root.value
  const active = document.activeElement as HTMLElement | null
  if (panel && active && panel.contains(active) && !panel.contains(e.target as Node))
    active.blur()
}

// Buttons in the panel act on click without keeping focus, so the arrow keys
// still move the slides right after you press Allow, Stop or New.
function onPanelMouseDown(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('button'))
    e.preventDefault()
}

// Moving and resizing. `rect` is null until the panel is first moved or
// resized; until then CSS keeps it in the bottom-right corner.
interface Rect { x: number, y: number, w: number, h: number }
const RECT_KEY = 'slidev-agent-chat:rect'
const MIN_W = 280
const MIN_H = 240
const MARGIN = 8
// `rect` is what the user chose; `fitted` is that rect fitted into the window
// as it is now, so a smaller window shrinks the panel only while it lasts.
const rect = ref<Rect | null>(readRect())
const viewport = ref({ w: window.innerWidth, h: window.innerHeight })
const panel = ref<HTMLElement>()
const fitted = computed(() => rect.value && clampRect(rect.value, viewport.value))
const panelStyle = computed(() => fitted.value
  ? { position: 'fixed' as const, left: `${fitted.value.x}px`, top: `${fitted.value.y}px`, width: `${fitted.value.w}px`, height: `${fitted.value.h}px`, maxWidth: 'none' }
  : undefined)
type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const edges: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

function readRect(): Rect | null {
  try {
    const r = JSON.parse(localStorage.getItem(RECT_KEY) || 'null')
    return r && [r.x, r.y, r.w, r.h].every(Number.isFinite) ? { x: r.x, y: r.y, w: r.w, h: r.h } : null
  }
  catch {
    return null
  }
}

function saveRect() {
  try {
    if (rect.value)
      localStorage.setItem(RECT_KEY, JSON.stringify(rect.value))
    else
      localStorage.removeItem(RECT_KEY)
  }
  catch {}
}

// Keep the panel on screen: never smaller than the minimum (unless the window
// is), never larger than the window, and with its header always reachable.
function clampRect(r: Rect, { w: vw, h: vh } = viewport.value): Rect {
  const w = Math.min(Math.max(r.w, MIN_W), vw - MARGIN * 2)
  const h = Math.min(Math.max(r.h, MIN_H), vh - MARGIN * 2)
  const x = Math.min(Math.max(r.x, MARGIN), vw - w - MARGIN)
  const y = Math.min(Math.max(r.y, MARGIN), vh - h - MARGIN)
  return { x, y, w, h }
}

function currentRect(): Rect | null {
  if (fitted.value)
    return fitted.value
  const b = panel.value?.getBoundingClientRect()
  return b ? { x: b.left, y: b.top, w: b.width, h: b.height } : null
}

// One pointer gesture: `apply` gets the start rect and how far the pointer moved.
function track(e: PointerEvent, apply: (start: Rect, dx: number, dy: number) => Rect) {
  const start = currentRect()
  if (!start || e.button !== 0)
    return
  e.preventDefault()
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  const x0 = e.clientX
  const y0 = e.clientY
  document.documentElement.classList.add('agent-chat-dragging')
  const move = (ev: PointerEvent) => {
    rect.value = clampRect(apply(start, ev.clientX - x0, ev.clientY - y0))
  }
  const end = () => {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', end)
    target.removeEventListener('pointercancel', end)
    document.documentElement.classList.remove('agent-chat-dragging')
    saveRect()
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', end)
  target.addEventListener('pointercancel', end)
}

function startMove(e: PointerEvent) {
  // The header's buttons stay clickable.
  if ((e.target as HTMLElement).closest('button'))
    return
  track(e, (r, dx, dy) => ({ ...r, x: r.x + dx, y: r.y + dy }))
}

function startResize(e: PointerEvent, edge: Edge) {
  track(e, (r, dx, dy) => {
    let { x, y, w, h } = r
    if (edge.includes('e'))
      w = Math.max(MIN_W, r.w + dx)
    if (edge.includes('s'))
      h = Math.max(MIN_H, r.h + dy)
    if (edge.includes('w')) {
      w = Math.max(MIN_W, r.w - dx)
      x = r.x + r.w - w
    }
    if (edge.includes('n')) {
      h = Math.max(MIN_H, r.h - dy)
      y = r.y + r.h - h
    }
    return { x, y, w, h }
  })
}

// Double-click the header to put the panel back in its corner at its default size.
function resetRect() {
  rect.value = null
  saveRect()
}

function onWindowResize() {
  viewport.value = { w: window.innerWidth, h: window.innerHeight }
}

function openPanel() {
  open.value = true
  nextTick(() => textarea.value?.focus())
}

function closePanel() {
  const active = document.activeElement as HTMLElement | null
  if (active && root.value?.contains(active))
    active.blur()
  open.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDownOutside, true)
  window.addEventListener('resize', onWindowResize)
  if (!hot)
    return
  hot.on(EVENTS.sync, onSync)
  hot.on(EVENTS.event, onEvent)
  hot.on(EVENTS.status, onStatus)
  hot.send(EVENTS.hello, {})
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDownOutside, true)
  window.removeEventListener('resize', onWindowResize)
  hot?.off?.(EVENTS.sync, onSync)
  hot?.off?.(EVENTS.event, onEvent)
  hot?.off?.(EVENTS.status, onStatus)
})

watch(open, (v) => {
  try {
    sessionStorage.setItem(OPEN_KEY, v ? '1' : '0')
  }
  catch {}
  if (v) {
    stick = true
    scrollToBottom(true)
  }
})

function context(): PromptContext {
  const route = currentSlideRoute.value
  const slide = route?.meta?.slide
  return {
    no: route?.no ?? 1,
    title: slide?.title,
    // Slidev only exposes these in dev, which is the only place this panel runs.
    filepath: slide?.filepath || undefined,
    start: slide?.start,
  }
}

function send() {
  const text = input.value.trim()
  if (!text || busy.value || !hot)
    return
  hot.send(EVENTS.prompt, { text, context: context() })
  input.value = ''
}

// While composing (IME), Enter confirms the text and Esc cancels it.
function isComposing(e: KeyboardEvent) {
  return e.isComposing || e.keyCode === 229
}

function onKeydown(e: KeyboardEvent) {
  // Enter sends; Shift+Enter is a new line.
  if (e.key === 'Enter' && !e.shiftKey && !isComposing(e)) {
    e.preventDefault()
    send()
  }
}

function onPanelKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && !isComposing(e)) {
    e.preventDefault()
    closePanel()
  }
}

function answer(id: string, optionId: string | null) {
  hot?.send(EVENTS.permission, { id, optionId })
}
function cancel() {
  hot?.send(EVENTS.cancel, {})
}
// Works while the agent is busy too: it is the way out when Stop gets no answer.
function reset() {
  hot?.send(EVENTS.reset, {})
}

function optionLabel(e: Extract<ChatEvent, { type: 'permission' }>, optionId: string | null | undefined) {
  if (optionId == null)
    return 'Cancelled'
  return e.options.find(o => o.optionId === optionId)?.name ?? optionId
}

function toolIcon(status?: string) {
  switch (status) {
    case 'completed': return '✓'
    case 'failed': return '✕'
    case 'in_progress': return '…'
    default: return '·'
  }
}

// Just enough Markdown for agent replies: paragraphs, headings, lists,
// fenced code, and inline `code`, **bold** and [links](https://…).
// Everything is escaped first, so nothing from the agent becomes raw HTML.
function escapeHtml(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderInline(escaped: string) {
  // Set code spans aside, so that ** and links inside them stay as written.
  const code: string[] = []
  return escaped
    .replace(/\0/g, '')
    .replace(/`([^`\n]+)`/g, (_, c: string) => `\0${code.push(c) - 1}\0`)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\0(\d+)\0/g, (_, i: string) => `<code>${code[Number(i)]}</code>`)
}

function renderMarkdown(text: string) {
  const lines = escapeHtml(text.trim()).split('\n')
  const out: string[] = []
  let para: string[] = []
  let list: { tag: 'ul' | 'ol', start: number, items: string[] } | null = null
  const flushPara = () => {
    if (para.length)
      out.push(`<p>${para.map(renderInline).join('<br>')}</p>`)
    para = []
  }
  const flushList = () => {
    if (list)
      out.push(`<${list.tag}${list.start > 1 ? ` start="${list.start}"` : ''}>${list.items.map(i => `<li>${renderInline(i)}</li>`).join('')}</${list.tag}>`)
    list = null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    // A fence that is still open while the reply streams in runs to the end.
    if (/^\s*```/.test(line)) {
      flushPara()
      flushList()
      const code: string[] = []
      while (++i < lines.length && !/^\s*```/.test(lines[i]))
        code.push(lines[i])
      out.push(`<pre><code>${code.join('\n')}</code></pre>`)
      continue
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/)
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/)
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    const item = bullet ?? numbered
    if (item) {
      flushPara()
      const tag = bullet ? 'ul' : 'ol'
      if (list && list.tag !== tag)
        flushList()
      // Keep the agent's number when a list goes on after a code block or a paragraph.
      list ??= { tag, start: numbered ? Number(numbered[1]) : 1, items: [] }
      list.items.push(item.at(-1)!)
    }
    else if (heading) {
      flushPara()
      flushList()
      out.push(`<p class="agent-chat__h">${renderInline(heading[1])}</p>`)
    }
    else if (!line.trim()) {
      flushPara()
      // Blank lines between items do not end the list.
      const next = lines.slice(i + 1).find(l => l.trim())
      if (!next || !(list?.tag === 'ol' ? /^\s*\d+[.)]\s/ : /^\s*[-*+]\s/).test(next))
        flushList()
    }
    else if (list && /^\s{2,}\S/.test(line)) {
      // A wrapped line that belongs to the list item above.
      list.items[list.items.length - 1] += ` ${line.trim()}`
    }
    else {
      flushList()
      para.push(line)
    }
  }
  flushPara()
  flushList()
  return out.join('')
}

function shortPath(p: string) {
  return p.split('/').slice(-2).join('/')
}

const statusText = computed(() => {
  if (disabledReason.value)
    return 'Off'
  switch (status.value) {
    case 'starting': return 'Starting…'
    case 'busy': return waitingForPermission.value ? 'Waiting for you' : 'Working…'
    case 'ready': return 'Ready'
    default: return 'Not started'
  }
})
</script>

<template>
  <Teleport v-if="visible" to="body">
    <div ref="root" class="agent-chat" :class="{ 'agent-chat--open': open, 'agent-chat--presenter': isPresenter }" @mousedown="onPanelMouseDown" @keydown="onPanelKeydown">
      <button
        v-if="!open"
        class="agent-chat__fab"
        :class="{ 'agent-chat__fab--busy': busy }"
        :title="'Chat with the agent'"
        @click="openPanel"
      >
        <span class="agent-chat__dot" :data-status="status" />
        Agent
      </button>

      <section v-else ref="panel" class="agent-chat__panel" :style="panelStyle" aria-label="Agent chat">
        <div
          v-for="edge in edges"
          :key="edge"
          class="agent-chat__resize"
          :class="`agent-chat__resize--${edge}`"
          aria-hidden="true"
          @pointerdown="startResize($event, edge)"
        />
        <header class="agent-chat__header" title="Drag to move, double-click to reset" @pointerdown="startMove" @dblclick="resetRect">
          <span class="agent-chat__dot" :data-status="status" />
          <strong>Agent</strong>
          <span class="agent-chat__status">{{ statusText }}</span>
          <span class="agent-chat__spacer" />
          <button class="agent-chat__icon" title="New conversation" @click="reset">
            New
          </button>
          <button class="agent-chat__icon" title="Close (Esc)" @click="closePanel">
            ✕
          </button>
        </header>

        <div ref="scroller" class="agent-chat__log" @scroll.passive="onScroll">
          <p v-if="disabledReason" class="agent-chat__error">
            {{ disabledReason }}
          </p>
          <p v-else-if="!shown.length" class="agent-chat__hint">
            Ask for a change to the deck. The agent knows which slide you are on.
          </p>

          <template v-for="(e, i) in shown" :key="i">
            <div v-if="e.type === 'user'" class="agent-chat__msg agent-chat__msg--user">
              <span v-if="e.slide" class="agent-chat__slide">#{{ e.slide }}</span>{{ e.text }}
            </div>

            <!-- eslint-disable-next-line vue/no-v-html -- escaped in renderMarkdown -->
            <div v-else-if="e.type === 'agent_text'" class="agent-chat__msg agent-chat__msg--agent" v-html="renderMarkdown(e.text)" />

            <div v-else-if="e.type === 'tool'" class="agent-chat__tool" :data-status="e.status">
              <span class="agent-chat__tool-icon">{{ toolIcon(e.status) }}</span>
              <span class="agent-chat__tool-title">{{ e.title }}</span>
              <span v-if="e.paths?.length" class="agent-chat__tool-path">{{ e.paths.map(shortPath).join(', ') }}</span>
            </div>

            <ul v-else-if="e.type === 'plan'" class="agent-chat__plan">
              <li v-for="(p, j) in e.entries" :key="j" :data-status="p.status">
                {{ p.content }}
              </li>
            </ul>

            <div v-else-if="e.type === 'permission'" class="agent-chat__perm">
              <div class="agent-chat__perm-title">
                {{ e.title }}
              </div>
              <div v-if="!resolved.has(e.id)" class="agent-chat__perm-actions">
                <button
                  v-for="o in e.options"
                  :key="o.optionId"
                  :data-kind="o.kind"
                  @click="answer(e.id, o.optionId)"
                >
                  {{ o.name }}
                </button>
              </div>
              <div v-else class="agent-chat__perm-done">
                → {{ optionLabel(e, resolved.get(e.id)) }}
              </div>
            </div>

            <div v-else-if="e.type === 'stop' && e.reason !== 'end_turn'" class="agent-chat__note">
              Stopped ({{ e.reason }})
            </div>

            <pre v-else-if="e.type === 'error'" class="agent-chat__error">{{ e.message }}</pre>
          </template>
        </div>

        <footer class="agent-chat__input">
          <textarea
            ref="textarea"
            v-model="input"
            rows="2"
            :placeholder="busy ? 'Working…' : 'Ask for a change (Enter to send)'"
            :disabled="!!disabledReason"
            @keydown="onKeydown"
          />
          <button v-if="busy" class="agent-chat__send agent-chat__send--stop" @click="cancel">
            Stop
          </button>
          <button v-else class="agent-chat__send" :disabled="!input.trim() || !!disabledReason" @click="send">
            Send
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.agent-chat {
  --acp-bg: #ffffff;
  --acp-fg: #1f2328;
  --acp-muted: #6e7781;
  --acp-border: rgba(0, 0, 0, 0.12);
  --acp-user: #eef2ff;
  --acp-accent: #4f46e5;
  --acp-danger: #cf222e;
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 200;
  font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, 'Hiragino Sans', sans-serif;
  color: var(--acp-fg);
}
/* Clear the presenter view's bottom bar (timer and controls). */
.agent-chat--presenter {
  bottom: 88px;
}
.agent-chat--presenter .agent-chat__panel {
  height: min(560px, calc(100vh - 104px));
}
/* Slidev puts `dark` on <html> in dark mode. */
html.dark .agent-chat {
  --acp-bg: #1c1d21;
  --acp-fg: #e6e6e6;
  --acp-muted: #9aa0a6;
  --acp-border: rgba(255, 255, 255, 0.14);
  --acp-user: #2b2f45;
  --acp-accent: #8b85ff;
  --acp-danger: #ff7b72;
}
.agent-chat button {
  font: inherit;
  cursor: pointer;
}
.agent-chat button:disabled {
  cursor: default;
  opacity: 0.5;
}
.agent-chat__fab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--acp-border);
  border-radius: 999px;
  background: var(--acp-bg);
  color: var(--acp-fg);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  opacity: 0.55;
  transition: opacity 0.15s;
}
.agent-chat__fab:hover,
.agent-chat__fab--busy {
  opacity: 1;
}
.agent-chat__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--acp-muted);
  flex: none;
}
.agent-chat__dot[data-status='ready'] {
  background: #2da44e;
}
.agent-chat__dot[data-status='busy'],
.agent-chat__dot[data-status='starting'] {
  background: #d4a72c;
  animation: acp-pulse 1s ease-in-out infinite;
}
@keyframes acp-pulse {
  50% {
    opacity: 0.3;
  }
}
.agent-chat__panel {
  position: relative;
  display: flex;
  flex-direction: column;
  width: clamp(280px, 32vw, 400px);
  max-width: calc(100vw - 32px);
  height: min(560px, calc(100vh - 32px));
  border: 1px solid var(--acp-border);
  border-radius: 12px;
  background: var(--acp-bg);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.22);
}
.agent-chat__header {
  cursor: move;
  user-select: none;
  touch-action: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px 8px 12px;
  border-bottom: 1px solid var(--acp-border);
}
.agent-chat__header strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-chat__status {
  flex: none;
  color: var(--acp-muted);
  font-size: 12px;
}
.agent-chat__spacer {
  flex: 1;
}
.agent-chat__icon {
  border: none;
  background: none;
  color: var(--acp-muted);
  padding: 2px 6px;
  border-radius: 6px;
}
.agent-chat__icon:hover:not(:disabled) {
  background: var(--acp-border);
  color: var(--acp-fg);
}
.agent-chat__log {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.agent-chat__hint,
.agent-chat__note {
  color: var(--acp-muted);
  font-size: 12px;
  margin: 0;
}
.agent-chat__msg {
  white-space: pre-wrap;
  word-break: break-word;
}
.agent-chat__msg--agent {
  white-space: normal;
}
.agent-chat__msg--agent :deep(p),
.agent-chat__msg--agent :deep(ul),
.agent-chat__msg--agent :deep(ol),
.agent-chat__msg--agent :deep(pre) {
  margin: 0 0 6px;
}
.agent-chat__msg--agent > :deep(:last-child) {
  margin-bottom: 0;
}
.agent-chat__msg--agent :deep(ul),
.agent-chat__msg--agent :deep(ol) {
  padding-left: 1.4em;
}
.agent-chat__msg--agent :deep(ul) {
  list-style: disc;
}
.agent-chat__msg--agent :deep(ol) {
  list-style: decimal;
}
.agent-chat__msg--agent :deep(.agent-chat__h) {
  font-weight: 600;
}
.agent-chat__msg--agent :deep(code) {
  font: 12px ui-monospace, monospace;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--acp-border);
}
.agent-chat__msg--agent :deep(pre) {
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--acp-border);
  overflow-x: auto;
  white-space: pre;
}
.agent-chat__msg--agent :deep(pre code) {
  padding: 0;
  background: none;
}
.agent-chat__msg--agent :deep(a) {
  color: var(--acp-accent);
}
.agent-chat__msg--user {
  align-self: flex-end;
  max-width: 85%;
  padding: 6px 10px;
  border-radius: 10px;
  background: var(--acp-user);
}
.agent-chat__slide {
  color: var(--acp-muted);
  font-size: 11px;
  margin-right: 6px;
}
.agent-chat__tool {
  display: flex;
  gap: 6px;
  align-items: baseline;
  font-size: 12px;
  color: var(--acp-muted);
  min-width: 0;
}
.agent-chat__tool[data-status='failed'] {
  color: var(--acp-danger);
}
.agent-chat__tool-icon {
  flex: none;
  width: 1em;
  text-align: center;
}
.agent-chat__tool-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-chat__tool-path {
  flex: none;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  opacity: 0.8;
}
.agent-chat__plan {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--acp-muted);
}
.agent-chat__plan li[data-status='completed'] {
  text-decoration: line-through;
}
.agent-chat__perm {
  border: 1px solid var(--acp-accent);
  border-radius: 8px;
  padding: 8px 10px;
}
.agent-chat__perm-title {
  font-weight: 600;
  margin-bottom: 6px;
  word-break: break-word;
}
.agent-chat__perm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.agent-chat__perm-actions button {
  border: 1px solid var(--acp-border);
  border-radius: 6px;
  background: none;
  color: var(--acp-fg);
  padding: 3px 10px;
}
.agent-chat__perm-actions button[data-kind^='allow'] {
  border-color: var(--acp-accent);
  color: var(--acp-accent);
}
.agent-chat__perm-actions button[data-kind^='reject'] {
  color: var(--acp-danger);
}
.agent-chat__perm-done {
  color: var(--acp-muted);
  font-size: 12px;
}
.agent-chat__error {
  margin: 0;
  color: var(--acp-danger);
  white-space: pre-wrap;
  word-break: break-word;
  font: 12px/1.5 ui-monospace, monospace;
}
.agent-chat__input {
  display: flex;
  gap: 8px;
  padding: 10px;
  border-top: 1px solid var(--acp-border);
}
.agent-chat__input textarea {
  flex: 1;
  resize: none;
  border: 1px solid var(--acp-border);
  border-radius: 8px;
  padding: 6px 8px;
  background: transparent;
  color: var(--acp-fg);
  font: inherit;
}
.agent-chat__input textarea:focus {
  outline: 2px solid var(--acp-accent);
  outline-offset: -1px;
}
.agent-chat__send {
  align-self: flex-end;
  border: none;
  border-radius: 8px;
  padding: 6px 14px;
  background: var(--acp-accent);
  color: #fff;
}
.agent-chat__send--stop {
  background: var(--acp-danger);
}
.agent-chat__resize {
  position: absolute;
  z-index: 1;
  touch-action: none;
}
.agent-chat__resize--n,
.agent-chat__resize--s {
  left: 10px;
  right: 10px;
  height: 8px;
  cursor: ns-resize;
}
.agent-chat__resize--n {
  top: -4px;
}
.agent-chat__resize--s {
  bottom: -4px;
}
.agent-chat__resize--e,
.agent-chat__resize--w {
  top: 10px;
  bottom: 10px;
  width: 8px;
  cursor: ew-resize;
}
.agent-chat__resize--e {
  right: -4px;
}
.agent-chat__resize--w {
  left: -4px;
}
.agent-chat__resize--ne,
.agent-chat__resize--nw,
.agent-chat__resize--se,
.agent-chat__resize--sw {
  width: 16px;
  height: 16px;
}
.agent-chat__resize--ne {
  top: -4px;
  right: -4px;
  cursor: nesw-resize;
}
.agent-chat__resize--sw {
  bottom: -4px;
  left: -4px;
  cursor: nesw-resize;
}
.agent-chat__resize--nw {
  top: -4px;
  left: -4px;
  cursor: nwse-resize;
}
.agent-chat__resize--se {
  bottom: -4px;
  right: -4px;
  cursor: nwse-resize;
}
/* While dragging, keep the cursor and stop text selection everywhere. */
:global(html.agent-chat-dragging),
:global(html.agent-chat-dragging *) {
  user-select: none !important;
}
</style>
