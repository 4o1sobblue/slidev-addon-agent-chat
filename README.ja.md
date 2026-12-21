# slidev-addon-agent-chat

[English](./README.md) | 日本語

![Slidev の画面から Claude Code に、スライドのリストの下にまとめの一文を足すよう頼んだところ](./docs/screenshot.jpg)

Slidev の画面から、コーディングエージェントとチャットしてスライドを直せるアドオンです。スライドを見ながら「このスライドのリストを2列にして」と頼むと、その場で書き換わります。

[Agent Client Protocol（ACP）](https://agentclientprotocol.com)でエージェントとやりとりするので、Claude Code や Codex など、ACP に対応したエージェントならどれでも使えます。

- 今どのスライドを見ているか（番号・タイトル・ファイル・行）をエージェントに伝えるので、「このスライド」で通じます
- 返答を少しずつ表示し、エージェントが使ったツールも表示します。許可が必要な操作の前には、画面で確認を求めます
- 途中で止める Stop ボタンがあります。ページを再読み込みしても会話は残ります
- 動くのは `slidev`（開発サーバー）のときだけです。`slidev build` や `slidev export` ではエージェントを起動せず、出力にチャット欄も出ません

## 導入

macOS と Linux で動きます。Windows にはまだ対応していません。

1. デッキにアドオンと ACP エージェントを入れます。

   ```bash
   npm i -D slidev-addon-agent-chat @agentclientprotocol/claude-agent-acp
   ```

2. ターミナルで、いつもどおりエージェントに一度ログインしておきます。Claude Code なら `claude` を起動してログインします。このアドオンがログイン情報を求めたり、保存したり、ほかへ渡したりすることはありません。

3. デッキ先頭の設定（ヘッドマター）で有効にします。

   ```yaml
   ---
   addons:
     - agent-chat
   agentChat:
     agent: claude
   ---
   ```

4. `slidev` を起動し、画面右下のボタンを押します。

## エージェント

| `agent:` | エージェント | 入れるもの |
| --- | --- | --- |
| `claude`（既定） | Claude Code | `npm i -D @agentclientprotocol/claude-agent-acp` |
| `codex` | Codex | `npm i -D @agentclientprotocol/codex-acp` |

ほかの ACP エージェントも起動コマンドを書けば使えます。

```yaml
agentChat:
  agent: my-agent --acp
```

細かく指定することもできます。

```yaml
agentChat:
  agent:
    command: my-agent
    args: [--acp]
    env: { MY_AGENT_MODE: fast }
```

起動するときに環境変数 `SLIDEV_CHAT_AGENT` でエージェントを指定すると、ヘッドマターの指定より優先されます（例：`SLIDEV_CHAT_AGENT=codex npx slidev`）。

コマンドはデッキ（とその親フォルダ）の `node_modules/.bin` から先に探し、見つからなければ `PATH` から探します。

## オプション

```yaml
agentChat:
  agent: claude
  allowRemote: false          # 「安全について」を参照
  permissionTimeoutMs: 600000 # 許可の確認にこの時間（ミリ秒）答えがなければ取り消す
  showIn: both                # both / presenter / slides
```

`showIn: presenter` にすると、通常のスライド画面にはチャット欄が出なくなるので、スクリーンにも映りません。`agentChat` の設定を変えたら `slidev` を起動し直してください。

## 操作

- Enter で送信、Shift+Enter で改行します。日本語入力の変換を確定する Enter では送信されません
- Esc か ✕ でチャット欄を閉じます。New で新しい会話を始めます
- 見出しをドラッグすると動かせます。縁や角をドラッグすると大きさを変えられます。見出しをダブルクリックすると元の位置と大きさに戻ります
- チャット欄は発表者モードの画面にも出ます。発表者モードの画面は聴衆には見えません。出す画面は `showIn` で選べます
- チャット欄の外をクリックすれば、矢印キーなど Slidev のショートカットがそのまま使えます

## 安全について

- エージェントはあなたの PC 上で、デッキのフォルダを作業場所として、そのエージェント自身の権限ルールに従って動きます。エージェントが求める許可の確認は、チャット欄に表示されます。
- ブラウザと開発サーバーは、Vite の HMR 用 WebSocket でやりとりします。新しいポートは開きません。
- 開発サーバーがネットワークに公開されている場合（`slidev --remote` や `--bind 0.0.0.0`）、チャット欄は自動で止まります。ページを開ける人なら誰でもエージェントを動かせてしまうからです。同じネットワークの全員を信頼できる場合だけ、`allowRemote: true` にしてください。
- エージェントの返答はいったんすべてエスケープしてから表示します。書式として表示するのは、段落・見出し・箇条書き・コード・**太字**・http(s) のリンクといった基本的な Markdown だけです。

## 仕組み

```
Slidev の画面（global-top.vue）  ⇄  Vite の HMR 用 WebSocket  ⇄  開発サーバーのプラグイン  ⇄  標準入出力で ACP  ⇄  エージェント
```

プラグインは最初のメッセージが送られたときにエージェントを起動し、開発サーバーが動いている間はひとつの ACP セッションを使い続けます（New で新しいセッションになります）。ACP でファイル操作やターミナルを代行する機能はエージェントに提供しません。エージェントは自分のツールを使います。エージェントがスライドのファイルを書き換えると、Slidev のホットリロードで画面が更新されます。

## 開発

```bash
npm i
npm run typecheck   # vue-tsc で型チェック

cd playground
npm i
npm run dev                                        # slides.md で指定したエージェントを使う
SLIDEV_CHAT_AGENT="node mock-agent.mjs" npm run dev # 必ず許可を求める偽のエージェントを使う
```

## 注意

このプロジェクトは Anthropic、OpenAI、Zed とは関係ありません。製品名はどのエージェントで使えるかを示すためだけに使っています。各エージェントの利用にはそれぞれの提供元の規約が適用され、使った量はあなた自身のプランや API キーの利用分になります。

## ライセンス

MIT
