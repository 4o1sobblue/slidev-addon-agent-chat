import type { SlideComment } from '../node/protocol'
import { ref, watch } from 'vue'

// Comments written but not sent yet. They outlive comment mode and page reloads.
const KEY = 'slidev-agent-chat:comments'

function load(): SlideComment[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || '[]')
    return Array.isArray(saved) ? saved : []
  }
  catch {
    return []
  }
}

export const comments = ref<SlideComment[]>(load())

watch(comments, (list) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(list))
  }
  catch {}
}, { deep: true })
