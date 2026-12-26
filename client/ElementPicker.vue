<script setup lang="ts">
import type { PickedElement, SlideComment } from '../node/protocol'
import type { Pick } from './pick'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { elementLabel } from '../node/protocol'
import { comments } from './comments'
import { t } from './i18n'
import { locate, pickAround, pickAt } from './pick'

const props = defineProps<{ slide: number, busy: boolean }>()
const emit = defineEmits<{
  add: [text: string, element: PickedElement]
  /** Sends all comments. */
  send: []
  goto: [slide: number]
  close: []
}>()

const BOX_W = 300
const BOX_H = 150
const GAP = 8

const hovered = shallowRef<Pick | null>(null)
const picked = shallowRef<Pick | null>(null)
const text = ref('')
const textarea = ref<HTMLTextAreaElement>()
/** The kept comment that the box is open for, if not a new one. */
const editing = shallowRef<SlideComment | null>(null)
const listOpen = ref(false)
// Measured again on resize.
const layoutTick = ref(0)

function rectOf(pick: Pick | null) {
  void layoutTick.value
  return pick?.el.getBoundingClientRect()
}
function outline(pick: Pick | null) {
  const r = rectOf(pick)
  return r && {
    left: `${r.left - 3}px`,
    top: `${r.top - 3}px`,
    width: `${r.width + 6}px`,
    height: `${r.height + 6}px`,
  }
}
const pickedOutline = computed(() => outline(picked.value))
// While a comment is open, the element under the pointer can still be picked instead.
const hoveredOutline = computed(() => hovered.value?.el === picked.value?.el ? undefined : outline(hovered.value))
// Below the element, above it when there is no room, and always on screen.
const boxStyle = computed(() => {
  const r = rectOf(picked.value)
  if (!r)
    return undefined
  const fit = (v: number, max: number) => Math.max(GAP, Math.min(v, max - GAP))
  const below = r.bottom + GAP
  const top = below + BOX_H + GAP <= window.innerHeight ? below : r.top - BOX_H - GAP
  return {
    width: `${BOX_W}px`,
    left: `${fit(r.left, window.innerWidth - BOX_W)}px`,
    top: `${fit(top, window.innerHeight - BOX_H)}px`,
  }
})
const larger = computed(() => picked.value && pickAround(picked.value, props.slide))

// On another slide, go on picking there. A comment already typed is kept.
watch(() => props.slide, () => {
  leaveEditing()
  hovered.value = null
  picked.value = null
})

// Numbers on the elements that have a kept comment. The page may be drawn anew at
// any time, by an edit or a click step, so look every now and then.
const pins = shallowRef<{ comment: SlideComment, number: number, el: Element }[]>([])
function placePins() {
  const known = new Map(pins.value.map(p => [p.comment, p.el]))
  pins.value = comments.value.flatMap((comment, i) => {
    if (comment.no !== props.slide)
      return []
    const before = known.get(comment)
    const el = before?.isConnected ? before : locate(comment.element, props.slide)
    return el ? [{ comment, number: i + 1, el }] : []
  })
  layoutTick.value++
}
function pinStyle(el: Element) {
  void layoutTick.value
  const r = el.getBoundingClientRect()
  return { left: `${Math.min(r.right, window.innerWidth - 12)}px`, top: `${Math.max(r.top, 12)}px` }
}
watch([comments, () => props.slide], placePins, { deep: true, immediate: true, flush: 'post' })
const pinTimer = setInterval(() => comments.value.length && placePins(), 500)

/** Saves the changes to a kept comment, so that the next one gets a box of its own. */
function leaveEditing() {
  if (!editing.value)
    return
  const comment = text.value.trim()
  if (comment)
    Object.assign(editing.value, { text: comment, element: picked.value?.info ?? editing.value.element })
  editing.value = null
  text.value = ''
}

function edit(comment: SlideComment, el: Element) {
  if (comment === editing.value)
    return
  // A new comment being written is not lost to the one opened.
  if (editing.value)
    leaveEditing()
  else
    keep()
  hovered.value = null
  editing.value = comment
  picked.value = { el, info: comment.element }
  text.value = comment.text
  nextTick(() => textarea.value?.focus())
}

function remove(comment: SlideComment) {
  comments.value = comments.value.filter(c => c !== comment)
}

function onMove(e: PointerEvent) {
  hovered.value = pickAt(e.clientX, e.clientY, props.slide)
}

// Another element takes over the comment; a click beside them all closes it.
// Either way the text stays, as only ✕ and Esc mean to drop it.
function onClick(e: MouseEvent) {
  leaveEditing()
  hovered.value = null
  picked.value = pickAt(e.clientX, e.clientY, props.slide)
  if (picked.value)
    nextTick(() => textarea.value?.focus())
}

/** Drops the comment and goes back to picking. */
function unpick() {
  hovered.value = null
  picked.value = null
  editing.value = null
  text.value = ''
}

/** Puts the comment with the ones to send. */
function keep() {
  const comment = text.value.trim()
  if (!comment || !picked.value)
    return false
  if (editing.value)
    leaveEditing()
  else
    emit('add', comment, picked.value.info)
  unpick()
  return true
}

function send() {
  if (!props.busy && keep())
    emit('send')
}

function onKeydown(e: KeyboardEvent) {
  // While composing (IME), Enter and Esc belong to the input method.
  if (e.isComposing || e.keyCode === 229)
    return
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    if (picked.value)
      unpick()
    else
      emit('close')
  }
  else if (e.key === 'Enter' && !e.shiftKey && e.target === textarea.value) {
    e.preventDefault()
    // The text field is gone when Slidev sees the key, and to Slidev 53 Ctrl/⌘ +
    // Enter outside a text field means to start presenting.
    e.stopPropagation()
    // The agent takes one message at a time; what comes meanwhile is kept.
    if (props.busy || e.metaKey || e.ctrlKey)
      keep()
    else
      send()
  }
}

function onResize() {
  layoutTick.value++
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  clearInterval(pinTimer)
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <!-- Lies over the slide, so that a click neither changes slides nor lands in an iframe. -->
  <div class="agent-pick__cover" @pointermove="onMove" @pointerleave="hovered = null" @click="onClick" />
  <div v-if="pickedOutline" class="agent-pick__outline" :style="pickedOutline" />
  <div v-if="hovered && hoveredOutline" class="agent-pick__outline agent-pick__outline--hover" :style="hoveredOutline">
    <span class="agent-pick__tag">{{ elementLabel(hovered.info, t.kinds) }}</span>
  </div>
  <button
    v-for="p in pins"
    :key="p.number"
    class="agent-pick__pin"
    :style="pinStyle(p.el)"
    :title="p.comment.text"
    @click="edit(p.comment, p.el)"
  >
    {{ p.number }}
  </button>
  <div v-if="!picked" class="agent-pick__help">
    <ol v-if="listOpen && comments.length" class="agent-pick__list">
      <li v-for="(c, i) in comments" :key="i">
        <button class="agent-pick__item" @click="emit('goto', c.no)">
          <span class="agent-pick__where">{{ i + 1 }}. #{{ c.no }} {{ elementLabel(c.element, t.kinds) }}</span>
          <span>{{ c.text }}</span>
        </button>
        <button :title="t.remove" @click="remove(c)">
          ✕
        </button>
      </li>
    </ol>
    <div class="agent-pick__bar">
      <span>{{ t.pickHelp }}</span>
      <template v-if="comments.length">
        <button :aria-expanded="listOpen" @click="listOpen = !listOpen">
          {{ t.unsent(comments.length) }} {{ listOpen ? '▾' : '▴' }}
        </button>
        <button class="agent-pick__send" :disabled="busy" @click="emit('send')">
          {{ t.sendAll(comments.length) }}
        </button>
      </template>
    </div>
  </div>
  <div v-else class="agent-pick__box" :style="boxStyle" role="dialog" :aria-label="t.pickLabel">
    <div class="agent-pick__head">
      <span class="agent-pick__label">{{ elementLabel(picked.info, t.kinds) }}</span>
      <button v-if="larger" :title="t.widerTitle" @click="picked = larger">
        {{ t.wider }}
      </button>
      <button :title="t.pickClose" @click="unpick">
        ✕
      </button>
    </div>
    <textarea ref="textarea" v-model="text" :placeholder="busy ? t.pickPlaceholderBusy : t.pickPlaceholder" />
    <div class="agent-pick__actions">
      <button class="agent-pick__keep" :title="t.keepTitle" :disabled="!text.trim()" @click="keep">
        {{ t.keep }}
      </button>
      <button class="agent-pick__send" :disabled="!text.trim() || busy" @click="send">
        {{ comments.length ? t.sendAll(comments.length + (editing ? 0 : 1)) : t.send }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* As in the panel, whose styles do not reach in here. */
button {
  font: inherit;
  cursor: pointer;
}
button:disabled {
  cursor: default;
  opacity: 0.5;
}
.agent-pick__cover {
  position: fixed;
  inset: 0;
  cursor: crosshair;
}
.agent-pick__outline {
  position: fixed;
  border: 2px solid var(--acp-accent);
  border-radius: 4px;
  background: color-mix(in srgb, var(--acp-accent) 12%, transparent);
  pointer-events: none;
}
.agent-pick__outline--hover {
  border-style: dashed;
}
.agent-pick__tag {
  position: absolute;
  left: -2px;
  bottom: 100%;
  max-width: 320px;
  padding: 1px 6px;
  border-radius: 4px 4px 0 0;
  background: var(--acp-accent);
  color: #fff;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-pick__pin {
  position: fixed;
  width: 22px;
  height: 22px;
  padding: 0;
  transform: translate(-50%, -50%);
  border: 2px solid var(--acp-bg);
  border-radius: 50%;
  background: var(--acp-accent);
  color: #fff;
  font-size: 11px;
  line-height: 18px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
}
/* Lets clicks through to the slide, except on its buttons and list. */
.agent-pick__help {
  position: fixed;
  left: 50%;
  bottom: 60px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: max-content;
  max-width: calc(100vw - 32px);
  pointer-events: none;
}
.agent-pick__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 12px;
  padding: 6px 14px;
  border: 1px solid var(--acp-border);
  border-radius: 18px;
  background: var(--acp-bg);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
}
.agent-pick__bar button,
.agent-pick__list {
  pointer-events: auto;
}
.agent-pick__bar button:not(.agent-pick__send) {
  padding: 0;
  border: none;
  background: none;
  color: var(--acp-accent);
}
.agent-pick__list {
  box-sizing: border-box;
  width: 360px;
  max-width: 100%;
  max-height: 40vh;
  margin: 0;
  padding: 6px;
  overflow-y: auto;
  list-style: none;
  border: 1px solid var(--acp-border);
  border-radius: 12px;
  background: var(--acp-bg);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.25);
}
.agent-pick__list li {
  display: flex;
  align-items: flex-start;
  margin: 0;
  padding: 0;
}
.agent-pick__list button {
  flex: none;
  padding: 4px 8px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--acp-muted);
}
.agent-pick__list button:hover {
  background: var(--acp-border);
}
.agent-pick__list .agent-pick__item {
  flex: 1;
  min-width: 0;
  color: var(--acp-fg);
  text-align: left;
  overflow-wrap: anywhere;
}
.agent-pick__where {
  display: block;
  color: var(--acp-accent);
  font-size: 11px;
}
.agent-pick__box {
  position: fixed;
  z-index: 1;
  box-sizing: border-box;
  height: 150px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--acp-border);
  border-radius: 12px;
  background: var(--acp-bg);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.25);
}
.agent-pick__head {
  display: flex;
  gap: 4px;
  align-items: center;
}
.agent-pick__label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--acp-muted);
}
.agent-pick__head button {
  flex: none;
  padding: 0 6px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--acp-muted);
  font-size: 12px;
}
.agent-pick__head button:hover {
  background: var(--acp-border);
  color: var(--acp-fg);
}
.agent-pick__box textarea {
  flex: 1;
  resize: none;
  padding: 6px 8px;
  border: 1px solid var(--acp-border);
  border-radius: 8px;
  background: transparent;
  color: var(--acp-fg);
  font: inherit;
}
.agent-pick__box textarea:focus {
  outline: 2px solid var(--acp-accent);
  outline-offset: -1px;
}
.agent-pick__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.agent-pick__keep {
  padding: 3px 14px;
  border: 1px solid var(--acp-accent);
  border-radius: 8px;
  background: none;
  color: var(--acp-accent);
}
.agent-pick__send {
  padding: 3px 14px;
  border: none;
  border-radius: 8px;
  background: var(--acp-accent);
  color: #fff;
}
</style>
