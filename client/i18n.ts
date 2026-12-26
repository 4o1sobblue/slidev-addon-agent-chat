import type { ErrorCode } from '../node/errors'
import { computed, ref } from 'vue'
import { errors } from '../node/errors'

// The panel's own words. What the agent writes is shown as it comes.
// `en` and `ja` say the same, line by line.
const en = {
  agent: 'Agent',
  agentTitle: 'Chat with the agent (press A to show/hide)',
  comment: 'Comment',
  commentTitle: 'Select an element to comment on',
  commentStop: 'Stop commenting (Esc)',
  newChat: 'New',
  newChatTitle: 'New chat',
  close: 'Close (Esc)',
  dragTitle: 'Drag to move, double-click to reset position',
  otherLang: 'JA',
  otherLangTitle: '日本語で表示',
  off: 'Disabled',
  starting: 'Starting…',
  busy: 'Working…',
  waiting: 'Needs approval',
  ready: 'Ready',
  idle: 'Not started',
  placeholder: 'Type a message…',
  send: 'Send',
  sendAll: (n: number) => n === 1 ? 'Send 1 comment' : `Send ${n} comments`,
  unsent: (n: number) => n === 1 ? '1 unsent comment' : `${n} unsent comments`,
  keep: 'Save for later',
  keepTitle: 'Save this comment and send it later with others (Ctrl/⌘ + Enter)',
  remove: 'Delete',
  undo: 'Undo',
  undoTitle: 'Undo this edit',
  redo: 'Redo',
  edited: (files: string) => `Edited ${files}`,
  toolFallback: 'The agent wants to use a tool',
  stop: 'Stop',
  cancelled: 'Cancelled',
  stopped: 'Stopped',
  changes: 'Changes',
  noChange: 'No changes to show',
  moreLines: (n: number) => n === 1 ? '1 more line' : `${n} more lines`,
  hidden: 'Chat hidden (press A to show it again)',
  pickHelp: 'Click an element to comment on (Esc to finish)',
  pickLabel: 'Comment on this element',
  pickPlaceholder: 'Type a comment (Enter to send)',
  pickPlaceholderBusy: 'Type a comment (Enter to add)',
  pickClose: 'Discard comment (Esc)',
  wider: 'Parent',
  widerTitle: 'Select the parent element',
  kinds: { 'code block': 'code block', 'formula': 'formula' } as Record<string, string>,
  errors: errors as Record<ErrorCode, (...params: string[]) => string>,
}

// Worded like other tools in Japanese (VS Code and the like): short, without です・ます
// on buttons and tooltips.
const ja: typeof en = {
  agent: 'エージェント',
  agentTitle: 'エージェントとチャット（A キーで表示/非表示）',
  comment: 'コメント',
  commentTitle: '要素を選んでコメント',
  commentStop: 'コメントを終了（Esc）',
  newChat: '新規',
  newChatTitle: '新しいチャット',
  close: '閉じる（Esc）',
  dragTitle: 'ドラッグで移動、ダブルクリックで位置をリセット',
  otherLang: 'EN',
  otherLangTitle: 'Show in English',
  off: '無効',
  starting: '起動中…',
  busy: '作業中…',
  waiting: '承認待ち',
  ready: '待機中',
  idle: '未起動',
  placeholder: 'メッセージを入力…',
  send: '送信',
  sendAll: n => `${n} 件を送信`,
  unsent: n => `未送信のコメント ${n} 件`,
  keep: '後で送信',
  keepTitle: 'ほかのコメントとまとめて後で送信（Ctrl/⌘ + Enter）',
  remove: '削除',
  undo: '元に戻す',
  undoTitle: 'この編集を元に戻す',
  redo: 'やり直す',
  edited: files => `${files} を編集`,
  toolFallback: 'ツールの使用許可を求めています',
  stop: '停止',
  cancelled: 'キャンセル済み',
  stopped: '停止しました',
  changes: '変更内容',
  noChange: '表示できる差分はありません',
  moreLines: n => `ほか ${n} 行`,
  hidden: 'チャットを非表示にしました（A キーで再表示）',
  pickHelp: 'コメントする要素をクリック（Esc で終了）',
  pickLabel: 'この要素にコメント',
  pickPlaceholder: 'コメントを入力（Enter で送信）',
  pickPlaceholderBusy: 'コメントを入力（Enter で追加）',
  pickClose: 'コメントを破棄（Esc）',
  wider: '親要素',
  widerTitle: '親要素を選択',
  kinds: { 'code block': 'コードブロック', 'formula': '数式' },
  errors: {
    disabled: host => `開発サーバーが「${host}」で公開されているため、エージェントを無効にしています。有効にするには agentChat.allowRemote: true を設定してください。ページを開ける人は誰でもエージェントを操作できるようになります。`,
    busy: () => 'エージェントが作業中です。完了を待つか、停止してください。',
    timeout: (command, seconds) => `${command} から ${seconds} 秒以内に応答がありませんでした。ACP 対応のエージェントか確認してください。`,
    notFound: (command, install) => `コマンド「${command}」が見つかりません。${install ? `\nインストール: ${install}` : ''}`,
    exited: (command, code, output) => `${command} が終了しました（終了コード: ${code}）。${output ? `\n${output}` : ''}`,
    noSession: (command, reason) => `${command} のセッションを開始できませんでした: ${reason}`,
    signIn: (reason, command) => `${reason}\nターミナルで${command ? `「${command}」を実行し、` : 'エージェントに'}ログインしてから、もう一度送信してください。`,
    undoChanged: path => `${path} を更新できませんでした。対象の行がその後変更されたか、同じ内容の行が複数あります。`,
  },
}

type Lang = 'en' | 'ja'
const KEY = 'slidev-agent-chat:lang'
const lang = ref<Lang>(initialLang())

/** What the user chose in the panel, or else the browser's language. */
function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'ja')
      return saved
  }
  catch {}
  return navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en'
}

export const t = computed(() => lang.value === 'ja' ? ja : en)
export { lang }

export function switchLang() {
  lang.value = lang.value === 'ja' ? 'en' : 'ja'
  try {
    localStorage.setItem(KEY, lang.value)
  }
  catch {}
}
