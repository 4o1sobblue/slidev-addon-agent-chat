# slidev-addon-agent-chat

[![npm](https://img.shields.io/npm/v/slidev-addon-agent-chat)](https://www.npmjs.com/package/slidev-addon-agent-chat)
[![license](https://img.shields.io/npm/l/slidev-addon-agent-chat)](./LICENSE)

[English](./README.md) | 日本語

![Slidev の画面から Claude Code に、箇条書きの下へまとめの一文を追加するよう依頼した例](./docs/screenshot.ja.jpg)

Slidev の画面から Claude Code や Codex とチャットして、スライドを編集できるアドオンです。スライドを開いたまま「このスライドの箇条書きを2列にして」と入力すると、その場で反映されます。

[Agent Client Protocol（ACP）](https://agentclientprotocol.com) に対応したエージェントであれば、どれでも使えます。

## 特徴

- 表示中のスライドの番号・タイトル・ファイル・行番号を自動で送信。「このスライド」で通じます
- スライド上の要素をクリックしてコメント。複数のコメントをまとめて送信することもできます
- 変更内容を差分で表示。編集ごとに元に戻せます
- 許可が必要な操作は、実行前にチャット欄で確認
- 開発サーバー（`slidev`）専用。`slidev build` や `slidev export` の出力には影響しません

## インストール

macOS と Linux に対応しています。Windows は未対応です。

1. アドオンとエージェントをインストールします。

   ```bash
   npm i -D slidev-addon-agent-chat @agentclientprotocol/claude-agent-acp
   ```

2. ターミナルでエージェントにログインします。Claude Code の場合は `claude` を実行してください。ログイン済みなら不要です。

3. `slides.md` のヘッドマターに設定を追加します。

   ```yaml
   ---
   addons:
     - agent-chat
   agentChat:
     agent: claude
   ---
   ```

4. `slidev` を起動し、画面右下の「エージェント」をクリックします。

## 使い方

### チャット

| 操作 | 内容 |
| --- | --- |
| Enter / Shift+Enter | 送信 / 改行（日本語変換の確定では送信されません） |
| 停止 | エージェントの作業を中断 |
| 新規 | 新しいチャットを開始 |
| Esc / ✕ | チャット欄を閉じる |
| ヘッダーをドラッグ | チャット欄を移動（ダブルクリックでリセット） |
| 端をドラッグ | チャット欄のサイズを変更 |
| EN / JA | 表示言語を切り替え（初期値はブラウザの言語） |

会話はページを再読み込みしても残ります。チャット欄の外をクリックすると、矢印キーなど Slidev のショートカットが使えます。

### 要素にコメントする

![スライドの箇条書きを1つ選び、「もう少し短くして」とコメントしている画面](./docs/comment.ja.jpg)

「コメント」をクリックしてから、スライド上の要素を選びます。テキスト、画像、図、コード、HTML、コンポーネントに対応しています。レイアウトやテーマの要素は選べません。

- **親要素**: 1つ外側の要素を選択します
- **後で送信**（Ctrl/⌘ + Enter）: 送信せずに残しておき、ほかのコメントとまとめて送信します。別のスライドのコメントも一緒に送れます

未送信のコメントには番号が付き、番号をクリックすると編集できます。タブを閉じると消えます。

### 変更を確認する・元に戻す

エージェントがデッキのファイルを編集すると、チャットに「✓ slides.md を編集 +3 −1」のような行が表示されます。クリックすると差分が開き、右端の「元に戻す」でその編集だけを取り消せます。

次の場合は元に戻せません。

- 編集された行が、その後さらに変更されている
- 新しく作成されたファイル

### 発表中の表示

- 全画面表示中のスライドには、ボタンもチャット欄も表示されません。表示するには A キーを押します
- 全画面にしない場合は、A キーで表示と非表示を切り替えられます
- 発表者モードには全画面でも表示されます。発表者モードだけに表示するには `showIn: presenter` を設定します
- 許可の確認でチャット欄が自動的に開くのは、メッセージを送信した画面だけです

## エージェント

| `agent` | エージェント | インストール |
| --- | --- | --- |
| `claude`（デフォルト） | Claude Code | `npm i -D @agentclientprotocol/claude-agent-acp` |
| `codex` | Codex | `npm i -D @agentclientprotocol/codex-acp` |

そのほかの ACP 対応エージェントは、起動コマンドを指定します。

```yaml
agentChat:
  agent: my-agent --acp
```

引数や環境変数を分けて書くこともできます。

```yaml
agentChat:
  agent:
    command: my-agent
    args: [--acp]
    env: { MY_AGENT_MODE: fast }
```

環境変数 `SLIDEV_CHAT_AGENT` を設定すると、ヘッドマターより優先されます。

```bash
SLIDEV_CHAT_AGENT=codex npx slidev
```

コマンドは、デッキとその親ディレクトリの `node_modules/.bin`、`PATH` の順に検索します。

## 設定

```yaml
agentChat:
  agent: claude
  allowRemote: false
  permissionTimeoutMs: 600000
  showIn: both
```

| 項目 | デフォルト | 説明 |
| --- | --- | --- |
| `agent` | `claude` | 使用するエージェント |
| `allowRemote` | `false` | ネットワークに公開中もエージェントを有効にする（[セキュリティ](#セキュリティ)を参照） |
| `permissionTimeoutMs` | `600000` | 許可の確認を自動でキャンセルするまでの時間（ミリ秒） |
| `showIn` | `both` | 表示する画面。`both`、`presenter`（発表者モードのみ）、`slides`（スライドのみ） |

変更後は `slidev` を再起動してください。

## セキュリティ

- エージェントはローカルで、デッキのディレクトリを作業ディレクトリとして動作します。権限はエージェント自身の設定に従います。
- アドオンがログイン情報を要求したり、保存したりすることはありません。
- `slidev --remote` や `--bind 0.0.0.0` でネットワークに公開している間は、エージェントが無効になります。ページを開ける人なら誰でも操作できてしまうためです。`allowRemote: true` は、信頼できるネットワークでのみ使用してください。
- ブラウザとの通信には Vite の HMR 用 WebSocket を使用し、新しいポートは開きません。
- エージェントの返答は、エスケープしてから基本的な Markdown だけを表示します。

## 仕組み

```
Slidev の画面（global-top.vue） ⇄ Vite HMR WebSocket ⇄ 開発サーバーのプラグイン ⇄ ACP（stdio） ⇄ エージェント
```

最初のメッセージを送信したときにエージェントが起動し、開発サーバーの終了まで同じセッションを使います。「新規」をクリックすると、新しいセッションに切り替わります。エージェントがファイルを編集すると、Slidev のホットリロードで画面に反映されます。

## 開発

```bash
npm i
npm run typecheck
npx playwright-chromium install chromium # 初回のみ
npm test

cd playground
npm i
npm run dev
```

テストは Slidev 53 で実行されます。`playground` の依存関係もインストールしておくと、Slidev 52 でも実行されます。

エージェントを使わずに動作を確認するには、モックを指定します。

```bash
SLIDEV_CHAT_AGENT="node mock-agent.mjs" npm run dev
```

## 注意事項

本プロジェクトは Anthropic、OpenAI、Zed とは関係のない非公式のものです。エージェントの利用には各提供元の規約が適用され、利用量はご自身のプランまたは API キーに計上されます。

## ライセンス

MIT
