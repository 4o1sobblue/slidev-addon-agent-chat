<script setup lang="ts">
defineProps<{ name: 'comment' | 'agent' }>()
</script>

<template>
  <svg class="agent-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path v-if="name === 'comment'" d="M6 4h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-5 4v-4H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8 9h8M8 12.5h5" />
    <path v-else d="M10 5l1.8 5.2L17 12l-5.2 1.8L10 19l-1.8-5.2L3 12l5.2-1.8zM19 3v5M16.5 5.5h5M19 17v3M17.5 18.5h3" />
  </svg>
</template>

<style scoped>
.agent-icon {
  flex: none;
  width: 14px;
  height: 14px;
}
</style>
