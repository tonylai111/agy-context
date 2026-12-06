<p align="center">
  <img src="assets/logo.svg" alt="Context Inspector Logo" width="84" height="84" />
</p>

<h1 align="center">agy-context</h1>

<p align="center">
  <strong>English</strong> · <a href="README_zh.md">简体中文</a> · <a href="README_ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/tonylai111/agy-context/stargazers"><img src="https://img.shields.io/github/stars/tonylai111/agy-context?style=social" alt="GitHub stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="Node.js >= 18" />
  <img src="https://img.shields.io/badge/dependencies-0-success.svg" alt="Zero Dependencies" />
</p>

<p align="center">
  <strong>Visual context window, Prompt Cache, and token telemetry dashboard for <a href="https://antigravity.google/">Google Antigravity</a>.</strong>
</p>

![Session Context Overview](docs/session-context.png)

---

## Why `agy-context`?

Long agentic coding sessions fail silently. One oversized `run_command` log or an unnoticed Prompt Cache break can quietly double your latency, burn through your context window, and trigger lossy auto-compaction—while the chat UI looks completely normal.

**`agy-context` turns Antigravity's local session transcripts into an interactive X-ray**, so you always know **what is inside your context window, why a session slowed down, and when to `/compact`**.

| The Pain Point | How `agy-context` Solves It | What You Gain |
| --- | --- | --- |
| **"Why did responses suddenly get slow and expensive?"** | Computes true **Prompt Cache hit rate** (`cache_read / total_input`) on every turn and flags **`⚠ Cache Drop`** cliffs automatically. | Catch cache invalidations the exact turn they happen instead of wondering why TTFT spiked 5×. |
| **"What is eating 150k+ tokens of my window?"** | Renders a **6-color Context Composition bar** plus a **Top Tool Outputs** leaderboard ranked by estimated token footprint. | Pinpoint the exact `read_file` or `run_command` output bloating your context in 2 seconds. |
| **"Did Antigravity silently compact my history?"** | Detects sudden context drops on the **Turn-by-Turn Evolution** chart with **`✂ Compacted`** markers and warns when you cross 150k tokens. | Stay ahead of auto-compaction—run `/compact` on your own terms before quality degrades. |
| **"Which of my recent sessions are heaviest?"** | Aggregates recent local sessions into a **Cross-Session Overview Dashboard** with 7-day trends and searchable session cards. | Audit multi-day context habits and jump straight into any heavy session with one click. |
| **"Will an observability plugin bloat my setup or leak code?"** | Pure **Node.js built-ins + self-contained HTML MCP App**. Zero `npm install`, zero runtime hooks, 100% local read-only file access. | Instant install, zero overhead, and complete privacy—nothing ever leaves your machine. |

---

## Install in 10 Seconds

### Option 1: Antigravity CLI (Recommended)
```bash
agy plugin install https://github.com/tonylai111/agy-context
```

### Option 2: Manual Local Clone
```bash
git clone https://github.com/tonylai111/agy-context.git ~/.gemini/config/plugins/agy-context
```

No build step, no `npm install`. Requires **Node.js ≥ 18** and Google Antigravity (Desktop App v2.34+ for interactive MCP App panels, or Antigravity CLI).

---

## Use It

Three surfaces, one live story—what your agent is carrying, how it got there, and which tools cost the most:

| Where | What You Get |
| --- | --- |
| **Right Side Pane** (`+` → **Context Inspector**) | Keep live token occupancy, cache hit rate, and top tool outputs docked right next to your chat. |
| **Left Global Sidebar** (**Context Inspector**) | Full-width dashboard view for deep turn-by-turn inspection and cross-session analytics. |
| **In Chat** (bundled `context-inspector` skill) | Ask naturally—e.g. *"Open Context Inspector"*, *"Which tool outputs are bloating this session?"*, or *"Check my Prompt Cache hit rate"*. |

---

## ⚡ v0.3.0: 10x Token & Cost Optimization Suite

Inspecting tokens is step one—cutting waste is the payoff. `v0.3.0` ships a 4-layer multiplicative optimization loop using Antigravity's native Hooks, Rules, and MCP tools (still **zero npm dependencies**, **zero network proxy**):

| Layer | Mechanism | What It Eliminates |
| --- | --- | --- |
| **1. Source Diet** | `rules/token-diet.md` + `PreToolUse` (`hooks/read-guard.mjs`) | Cuts round-trips via parallel batching, warns on exact duplicate `read_file` calls and high-water (`>120k`) main-session image reads, and routes heavy exploration to `flash` subagents. |
| **2. Zero-Token Waterline Guard** | `PostInvocation` (`hooks/context-guard.mjs`) | Renders a **zero-model-token** `user_markdown` banner once per pressure band (`150k` sweet spot, `220k` high waterline, or `>5m` TTL-expired zero-penalty compact window). Resets automatically after `/compact`. |
| **3. Lossless Compaction Recall** | `search_session_history` MCP tool (`server/history-search.mjs`) | Searches local `transcript_full.jsonl` (pre-compaction history) by keywords with a strict `<=4 KB` output cap—so you can `/compact` early without fear of losing code or stack traces. |
| **4. Attribution & Economics** | `server/parser.mjs` + `ui/app.html` (`Live 5s`, Cost, Timing, Errors) | Classifies every `⚠ Cache Drop` (`TTL Idle`, `Model Switch`, `Post-Compact`, `Prefix/Media Spike`), tracks **Compaction Economics**, and quantifies active time & error retries. |

### Empirical Benchmark (59 Real Local Sessions · `170.57M` Input Tokens)
Replaying 10 heavy sessions (`>=120k` peak, deducting summarization + 1-turn cold-start cache rebuild):
- **`150k` threshold alone**: **-41.2% input tokens**, **-27.4% net cost** (8 sessions saved, **0 hurt**; up to **-60.1% tokens / -51.3% cost** on 180-turn sessions).
- **All 4 layers combined** (Source Diet × `150k` Waterline × Cache Shield × `flash` Subagent Routing): **~4x–6x raw input token reduction** and **~10x effective cost reduction**. Run `node scripts/benchmark-10x.mjs` anytime to verify all invariants locally.

---

## 📊 Session Context — Cache View & Top Tool Outputs

Open any session in **Session Context** mode to inspect real-time window pressure and cache efficiency:

![Session Context — Cache View & Top Tool Outputs](docs/session-context.png)

| Card | The Question It Answers |
| --- | --- |
| **KPI Band** | *How full is my window right now, and is Prompt Cache actually working?* Shows exact `used / limit` occupancy, latest & cumulative average cache hit rate, turns/steps, and total output tokens—with `✂ Compacted`, `⚠ Cache Drop`, and `Consider /compact` badges in the header. |
| **Context Composition** | *Where did my tokens go?* Six-color stacked bar across **Base Prompt & Tools**, **Tool Results**, **Assistant**, **System / Hooks**, **User Messages**, and **Free Window**. |
| **Turn-by-Turn Evolution** | *How did the window grow—and where did it break?* Each bar is one model call (green = Cache Read, blue = Uncached Input). Click any bar to inspect exact token numbers and tool calls for that turn in the detail strip below. |
| **Top Tool Outputs** | *Which specific tool calls bloated this session?* Ranks the top 12 largest tool responses with proportion bars, step numbers, estimated tokens, character counts, and one-line previews. |

---

## 🔬 Composition View & Filterable Event Stream

Toggle **Context Limit**, **Composition View**, and **Event Stream** to see how much headroom remains and drill into individual steps:

![Session Context — Composition View & Event Stream](docs/session-composition.png)

- **Current Context vs. Context Limit**: Switch between relative share of active tokens and absolute occupancy against the model's full window (including remaining **Free Window**).
- **Composition View**: See the per-turn stacked breakdown evolve turn by turn, making it immediately obvious when tool outputs overtake conversation history.
- **Event Stream**: Browse the latest 80 steps, filter by `All / user / system / assistant / tools`, and click any row to expand its full text preview.

---

## 🗂️ Overview Dashboard — Cross-Session Insights

Switch to **Overview Dashboard** in the top bar for a bird's-eye view across your recent Antigravity sessions:

![Overview Dashboard — Cross-Session Insights](docs/overview-dashboard.png)

| Section | The Question It Answers |
| --- | --- |
| **Cross-Session KPIs** | *How heavily am I using Antigravity overall?* Total sessions scanned, cumulative model turns, weighted Prompt Cache hit rate, and a clickable **Heaviest Session** card. |
| **7-Day Context & Cache Trend** | *How have my daily context volume and cache efficiency trended this week?* Compares daily total context against cached reads with session counts above each bar. |
| **Searchable Session Cards** | *Which session do I want to inspect?* Search by title, model (`claude-sonnet-4`, `gemini-2.5-pro`, `gpt-5`, …), or session ID—click any card to jump straight into its Session Context view. |

---

## How Accounting Works

`agy-context` runs a lightweight, zero-dependency local stdio MCP server (`server/mcp-server.mjs`) that reads local Antigravity transcripts in **read-only** mode from:

```text
~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversation-id>/.system_generated/logs/
```

- **Exact window occupancy**: On `PLANNER_RESPONSE` steps, Antigravity logs uncached new tokens in `input_tokens` and cached tokens in `cache_read_tokens`. True window usage is `totalInput = input_tokens + cache_read_tokens`, and Prompt Cache hit rate is `cache_read_tokens / totalInput`.
- **Strict breakdown invariant**: Visible step categories are normalized with largest-remainder rounding so `sum(breakdown) === totalInput` holds strictly on every turn and on the final summary.
- **Zero mutation**: Transcripts are never modified, intercepted, or sent over the network.

---

## Project Structure

```text
agy-context/
├── plugin.json                     # Antigravity plugin manifest
├── mcp_config.json                 # Local MCP server registration
├── README.md                       # Documentation
├── LICENSE                         # MIT License
├── assets/
│   └── logo.svg                    # Spectral Context Lens icon
├── docs/                           # Screenshots for README
├── skills/
│   └── context-inspector/
│       └── SKILL.md                # Auto-trigger skill for chat prompts
├── server/
│   ├── mcp-server.mjs              # Zero-dependency stdio MCP server
│   └── parser.mjs                  # Transcript parser & token accounting
└── ui/
    └── app.html                    # Self-contained dual-view MCP App UI
```

---

## Credits & License

- Visual design language inspired by [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context) for DeepSeek Harness.
- Released under the [MIT License](LICENSE).
