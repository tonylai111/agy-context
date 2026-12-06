<p align="center">
  <img src="assets/logo.svg" alt="Context Inspector Logo" width="84" height="84" />
</p>

<h1 align="center">agy-context</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README_zh.md">简体中文</a> · <strong>日本語</strong>
</p>

<p align="center">
  <a href="https://github.com/tonylai111/agy-context/stargazers"><img src="https://img.shields.io/github/stars/tonylai111/agy-context?style=social" alt="GitHub stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="Node.js >= 18" />
  <img src="https://img.shields.io/badge/dependencies-0-success.svg" alt="Zero Dependencies" />
</p>

<p align="center">
  <strong><a href="https://antigravity.google/">Google Antigravity</a> 向けのコンテキストウィンドウ・Prompt Cache・トークン可視化ダッシュボード。</strong>
</p>

![セッションコンテキスト概要](docs/session-context.png)

---

## なぜ `agy-context` が必要なのか？

長時間のエージェント開発セッションは、気づかないうちに品質が劣化します。巨大な `run_command` ログや一度の Prompt Cache 失効だけで、チャット画面上は何事も起きていないように見えながら、応答速度が大幅に落ち、トークン消費が急増し、意図しない自動圧縮が発生します。

**`agy-context` は Antigravity のローカルセッションログをリアルタイムに可視化**し、**「今ウィンドウに何が入っているか」「なぜ急に遅くなったか」「いつ `/compact` すべきか」**を一目で把握できるようにします。

| よくある課題（ペインポイント） | `agy-context` の解決策 | 得られるメリット |
| --- | --- | --- |
| **「急にレスポンスが遅く・高くなった理由は？」** | ターンごとに正確な **Prompt Cache ヒット率**（`cache_read / total_input`）を算出し、**`⚠ Cache Drop`** を自動検出。 | キャッシュ失効が起きたターンを即座に特定でき、レイテンシ悪化の原因を推測する必要がなくなります。 |
| **「150k+ トークンを消費している犯人はどれ？」** | **6色のコンテキスト構成バー**と、推定トークン順の **Top Tool Outputs ランキング**を表示。 | ウィンドウを圧迫している `read_file` や `run_command` の出力を2秒で特定できます。 |
| **「知らない間に履歴が圧縮されていないか？」** | **ターン別推移グラフ**に **`✂ Compacted`** マーカーを自動表示し、150k 超過時は `/compact` を推奨。 | 意図しない自動圧縮の前に、自分のタイミングでコンテキストを整理できます。 |
| **「最近のセッションで一番重いのはどれ？」** | **クロスセッション Overview Dashboard** で過去7日間の推移と検索可能なセッション一覧を集計。 | 複数日にわたる利用傾向を俯瞰し、ワンクリックで該当セッションの詳細へ移動できます。 |
| **「導入で重くなったりコードが外部送信されない？」** | **Node.js 標準モジュールのみ + 単一 HTML の MCP App**。外部依存ゼロ・ローカル読み取り専用。 | ビルド不要で即導入でき、ログやコードが外部へ送信されることは一切ありません。 |

---

## 10秒でインストール

### 方法 1：Antigravity CLI からインストール（推奨）
```bash
agy plugin install https://github.com/tonylai111/agy-context
```

### 方法 2：ローカルへ手動クローン
```bash
git clone https://github.com/tonylai111/agy-context.git ~/.gemini/config/plugins/agy-context
```

ビルド手順も `npm install` も不要です。必要環境：**Node.js ≥ 18** および Google Antigravity（インタラクティブ UI パネルには Desktop App v2.34+、または Antigravity CLI）。

---

## 使い方

3つの入口から、同じリアルタイム分析画面にアクセスできます：

| 入口 | できること |
| --- | --- |
| **右サイドペイン**（`+` → **Context Inspector**） | チャットの横に常駐させ、作業しながらトークン使用率・キャッシュ率・ツール出力を監視。 |
| **左グローバルサイドバー**（**Context Inspector**） | ワイド画面でターン別タイムラインやクロスセッション統計をじっくり分析。 |
| **チャットから呼び出し**（同梱の `context-inspector` スキル） | 自然言語で依頼するだけ（例：*「Context Inspector を開いて」*、*「コンテキストを消費しているツール出力を分析して」*）。 |

---

## ⚡ v0.3.0：10倍トークン・コスト削減スイート

可視化の次は、実際の削減です。`v0.3.0` では Antigravity ネイティブの Hooks・Rules・MCP ツールのみで **4層の乗算最適化ループ** を実装しました（引き続き **npm 依存ゼロ・ネットワークプロキシ不要**）：

| レイヤー | 仕組み | 削減対象 |
| --- | --- | --- |
| **1. ソースダイエット** | `rules/token-diet.md` + `PreToolUse`（`hooks/read-guard.mjs`） | 並列呼び出しでターン数を削減し、同一範囲の重複 `read_file` や高水位（`>120k`）での画像直接読み込みを非ブロックで警告。重い探索を `flash` サブエージェントへ誘導します。 |
| **2. ゼロ消費アラート** | `PostInvocation`（`hooks/context-guard.mjs`） | 公式 `user_markdown` で**モデルトークン消費ゼロ**の段階的アラートを表示（`150k` 最適帯、`220k` 高水位、または 5 分以上アイドルでキャッシュ失効済みのゼロペナルティ圧縮窓）。`/compact` 後に自動リセットされます。 |
| **3. ロスレス履歴検索** | `search_session_history` MCP ツール（`server/history-search.mjs`） | ローカルの `transcript_full.jsonl` から `/compact` 前の原文をキーワード検索（応答は `<=4 KB` 上限）。詳細喪失を恐れず早めに圧縮できます。 |
| **4. 原因帰属 & 経済性** | `server/parser.mjs` + `ui/app.html`（コスト・所要時間・エラー・`Live 5s`） | すべての `⚠ Cache Drop` を原因分類（`TTL Idle` / `Model Switch` / `Post-Compact` / `Prefix/Media Spike`）し、圧縮で節約したトークンと費用を可視化します。 |

### 実測ベンチマーク（ローカル 59 セッション・`170.57M` 入力トークン）
要約コストと圧縮直後 1 ターンのキャッシュ再構築コストを差し引いた厳密検証：
- **`150k` 閾値圧縮のみ**：平均 **-41.2% トークン**・**-27.4% コスト**（8 件改善・**悪化 0 件**、180 ターン超では最大 **-60.1% トークン / -51.3% コスト**）。
- **4層すべての組み合わせ**（ソースダイエット × `150k` 水位 × キャッシュ保護 × `flash` 分散）：**生入力トークン 4〜6 倍削減、実効コスト約 10 倍削減**。`node scripts/benchmark-10x.mjs` で全不変条件をローカル検証できます。

---

## 📊 Session Context — キャッシュ視点 & ツール出力ランキング

**Session Context** ビューでは、現在のセッション（または任意の過去セッション）のウィンドウ圧迫度とキャッシュ効率をリアルタイムに確認できます：

![Session Context — キャッシュ視点とツール出力ランキング](docs/session-context.png)

| カード | 答えてくれる問い |
| --- | --- |
| **KPI バンド** | *今ウィンドウはどれくらい埋まっているか？キャッシュは効いているか？* 正確な `使用量 / 上限`、最新・累積平均の Prompt Cache ヒット率、ターン数/ステップ数、総出力トークンを表示。ヘッダーには `✂ Compacted` / `⚠ Cache Drop` / `Consider /compact` バッジが表示されます。 |
| **Context Composition** | *トークンは何に使われているか？* **Base Prompt & Tools**、**Tool Results**、**Assistant**、**System / Hooks**、**User Messages**、**Free Window** の6色バーで内訳を可視化します。 |
| **Turn-by-Turn Evolution** | *どのターンで増え、どこでキャッシュが崩れたか？* 各バーが1回のモデル呼び出しを表します（緑 = Cache Read、青 = 新規入力）。任意のバーをクリックすると、下部の詳細バーでそのターンの正確なトークン数と実行ツールを確認できます。 |
| **Top Tool Outputs** | *どのツール出力がウィンドウを圧迫しているか？* トークン消費が大きい上位12件のツール結果を、比率バー・ステップ番号・推定トークン・文字数・プレビュー付きでランキング表示します。 |

---

## 🔬 構成ビュー & フィルタ可能なイベントストリーム

**Context Limit**・**Composition View**・**Event Stream** に切り替えると、モデル上限に対する残余量や各ステップの詳細まで追跡できます：

![Session Context — 構成ビューとイベントストリーム](docs/session-composition.png)

- **Current Context / Context Limit 切替**：現在のコンテキスト内比率と、モデル上限全体に対する占有率（残りの **Free Window** 含む）をワンクリックで切り替え。
- **Composition View**：ターンごとのカテゴリ別積み上げ推移を表示し、ツール結果が会話本体を上回るタイミングを直感的に把握できます。
- **Event Stream**：直近80ステップを `All / user / system / assistant / tools` でフィルタリングし、行をクリックしてプレビュー全文を展開できます。

---

## 🗂️ Overview Dashboard — クロスセッション分析

上部バーから **Overview Dashboard** に切り替えると、最近の Antigravity セッション全体を俯瞰できます：

![Overview Dashboard — クロスセッション分析](docs/overview-dashboard.png)

| セクション | 答えてくれる問い |
| --- | --- |
| **クロスセッション KPI** | *全体としてどれくらい使っているか？* スキャン済みセッション数、総モデル呼び出し数、加重キャッシュヒット率、クリックで即遷移できる **Heaviest Session** カードを表示。 |
| **過去7日間の推移チャート** | *今週のコンテキスト量とキャッシュ効率はどう変化したか？* 日別の総コンテキスト量とキャッシュ読み込み量を比較し、各バーの上にセッション数を表示します。 |
| **検索可能なセッションカード** | *どのセッションを確認したいか？* タイトル・モデル名（`claude-sonnet-4`, `gemini-2.5-pro`, `gpt-5` など）・セッション ID で絞り込み、カードをクリックして詳細ビューへ移動できます。 |

---

## 計測ロジックとプライバシー

`agy-context` は依存ゼロの軽量ローカル stdio MCP サーバー（`server/mcp-server.mjs`）として動作し、ローカルの Antigravity ログを**読み取り専用**で解析します：

```text
~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversation-id>/.system_generated/logs/
```

- **正確なウィンドウ占有計算**：`PLANNER_RESPONSE` に記録される新規入力（`input_tokens`）とキャッシュ読み込み（`cache_read_tokens`）を合算し、`totalInput = input_tokens + cache_read_tokens` および `cacheHitRate = cache_read_tokens / totalInput` を算出します。
- **厳密な内訳正規化**：最大剰余法により、すべてのターンおよび最終サマリーで `sum(breakdown) === totalInput` が厳密に成り立ちます。
- **完全ローカル＆非侵襲**：ログの改変、実行時のフック介入、外部ネットワーク送信は一切行いません。

---

## クレジット・ライセンス

- UI デザインの着想は DeepSeek Harness 向けプラグイン [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context) に基づいています。
- [MIT License](LICENSE) の下で公開されています。
