<script setup lang="ts">
import type { FileChange } from '../node/protocol'
import { t } from './i18n'

defineProps<{ changes: FileChange[] }>()
</script>

<template>
  <div v-for="(c, i) in changes" :key="i" class="agent-diff">
    <div class="agent-diff__path">
      {{ c.path }}
    </div>
    <div class="agent-diff__lines">
      <div v-for="([mark, text], j) in c.lines" :key="j" :data-mark="mark">
        <span class="agent-diff__mark">{{ mark }}</span><span>{{ text }}</span>
      </div>
      <p v-if="!c.lines.length">
        {{ t.noChange }}
      </p>
    </div>
    <!-- Outside the scrolling part, so that it cannot be missed. -->
    <div v-if="c.more" class="agent-diff__more">
      {{ t.moreLines(c.more) }}
    </div>
  </div>
</template>

<style scoped>
.agent-diff {
  margin-top: 6px;
  border: 1px solid var(--acp-border);
  border-radius: 6px;
  overflow: hidden;
  font: 11.5px/1.5 ui-monospace, monospace;
}
.agent-diff__path,
.agent-diff__more {
  padding: 2px 8px;
  background: var(--acp-border);
  overflow-wrap: anywhere;
}
.agent-diff__more {
  color: var(--acp-danger);
}
.agent-diff__lines {
  max-height: 200px;
  overflow-y: auto;
}
.agent-diff__lines p {
  margin: 0;
  padding: 2px 8px;
}
.agent-diff__lines > div {
  display: flex;
  padding-right: 8px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.agent-diff__lines > div > span:last-child {
  min-width: 0;
}
.agent-diff__lines > [data-mark='-'] {
  background: color-mix(in srgb, #cf222e 16%, transparent);
}
.agent-diff__lines > [data-mark='+'] {
  background: color-mix(in srgb, #1a7f37 18%, transparent);
}
.agent-diff__lines > [data-mark='…'] {
  color: var(--acp-muted);
}
.agent-diff__mark {
  flex: none;
  width: 20px;
  text-align: center;
  user-select: none;
}
</style>
