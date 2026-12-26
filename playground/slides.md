---
theme: default
title: Agent Chat Playground
addons:
  - agent-chat
agentChat:
  agent: claude
layout: cover
class: hero
---

<div class="badge">Agent Client Protocol × Slidev</div>

# Agent Chat<br><span class="grad">Playground</span>

<p class="lead">右下のボタンからエージェントと話して、<br>このデッキを直してみてください</p>

<div class="hint">↘ Talk to the agent</div>

<style>
.slidev-layout.hero {
  background:
    radial-gradient(circle at 15% 20%, rgba(124, 58, 237, 0.55), transparent 45%),
    radial-gradient(circle at 85% 80%, rgba(6, 182, 212, 0.45), transparent 45%),
    linear-gradient(135deg, #0b0f1a 0%, #111827 100%);
  color: #f1f5f9;
  position: relative;
  overflow: hidden;
}
.slidev-layout.hero::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
  background-size: 40px 40px;
  mask-image: radial-gradient(ellipse at center, black 30%, transparent 75%);
  pointer-events: none;
}
.badge {
  display: inline-block;
  padding: 0.3rem 0.9rem;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 999px;
  font-size: 0.8rem;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  background: rgba(255, 255, 255, 0.06);
  backdrop-filter: blur(6px);
}
.hero h1 {
  font-size: 4.2rem !important;
  font-weight: 800;
  line-height: 1.05 !important;
  letter-spacing: -0.02em;
  margin-top: 1.2rem !important;
}
.grad {
  background: linear-gradient(90deg, #a78bfa, #22d3ee, #34d399);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.lead {
  font-size: 1.15rem;
  opacity: 0.8 !important;
  margin-top: 1.5rem;
}
.hint {
  position: absolute;
  right: 5rem;
  bottom: 2.5rem;
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
  color: #22d3ee;
  opacity: 0.85;
  animation: nudge 1.6s ease-in-out infinite;
}
@keyframes nudge {
  0%, 100% { transform: translate(0, 0); }
  50% { transform: translate(6px, 6px); }
}
</style>

---

# 2枚目

<div class="columns-2">

- りんご
- みかん
- ぶどう
- もも
- いちご
- バナナ
- さくらんぼ
- メロン
- すいか
- なし
- キウイ
- パイナップル

</div>

---

# Picking fruit

- Choose fruit that feels heavy for its size
- Smell near the stem for ripeness
- Skip fruit with bruises or soft spots

**Takeaway:** Trust your hands and nose more than your eyes.

---

# アジェンダ

1. Agent Client Protocol とは？
2. Slidev の中でエージェントとチャットする
3. ライブデモ：このスライドを編集する

---

# Agent Client Protocol とは？

エディタなどの**クライアント**と、**AI コーディングエージェント**をつなぐオープンなプロトコル

- **LSP のエージェント版**：一度対応すれば、どのクライアントでもどのエージェントでも使える
- **JSON-RPC over stdio**：クライアントがエージェントをサブプロセスとして起動して通信する
- **双方向**：エージェントはファイルの読み書きや権限の確認をクライアントに依頼できる
- **ストリーミング**：思考・ツール呼び出し・差分を逐次クライアントに送る

```mermaid
flowchart LR
  C[Client<br/>Slidev / Zed など] <-->|JSON-RPC<br/>stdio| A[Agent<br/>Claude Code / Gemini CLI など]
```
