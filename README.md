<p align="center">
  <img src="assets/logo.svg" alt="Context Inspector Logo" width="88" height="88" />
</p>

<h1 align="center">Context Inspector (<code>agy-context</code>)</h1>

<p align="center">
  <strong>Visual context window, Prompt Cache, and token telemetry dashboard for Google Antigravity.</strong>
</p>

---

## What It Does

Long coding sessions degrade silently when the context window bloats or Prompt Cache hits drop. **Context Inspector** gives you an interactive visual dashboard right inside Antigravity—inspired by DeepSeek Harness (`dsh-context`)—to see **what is filling your context window, when Prompt Cache breaks, and which tool outputs cost the most tokens**.

- **Zero dependencies & 100% local**: Pure Node.js built-ins + a self-contained HTML MCP App. Reads local session transcripts in read-only mode with zero network requests.
- **Exact token & cache accounting**: Computes true window occupancy (`input_tokens + cache_read_tokens`) and Prompt Cache hit rate (`cache_read_tokens / total_input`) directly from Antigravity's `PLANNER_RESPONSE` logs.

---

## Features

### 1. Session Context View
- **4 Core KPIs**: Context Window Occupancy (`used / limit`), Prompt Cache Hit Rate (latest & cumulative average), Model Turns / Steps, and Total Output Tokens.
- **6-Color Context Composition Bar**: Toggle between **Current Context** and **Context Limit** (showing remaining free window) across Base Prompt & Tools, Tool Results, Assistant, System / Hooks, User Messages, and Free Window.
- **Interactive Turn-by-Turn Evolution (SVG)**:
  - Switch between **Cache View** (Cache Read vs. Uncached Input) and **Composition View** (per-turn stacked breakdown).
  - Automatic `✂` **Compaction** and `⚠` **Cache Drop** markers, plus a `/compact` hint when context exceeds 150k tokens.
  - Click any bar to inspect exact token numbers and tool calls for that turn.
- **Bottom Inspector Tabs**:
  - **Top Tool Outputs**: Top 12 largest tool responses ranked by estimated token footprint.
  - **Event Stream**: Recent 80 steps filterable by `user / system / assistant / tools`, clickable to expand full previews.

### 2. Cross-Session Overview Dashboard
- **Global KPIs**: Total sessions scanned, total model turns, weighted cache hit rate, and one-click jump to your heaviest session.
- **7-Day Context & Cache Trend**: Daily context volume vs. cache read chart.
- **Searchable Session Cards**: Filter recent sessions by title, model, or session ID and click any card to drill into its Session Context view.

---

## Installation

### Option 1: Install via Antigravity CLI (Recommended)
```bash
agy plugin install https://github.com/tonylai111/agy-context
```

### Option 2: Manual Local Install
```bash
git clone https://github.com/tonylai111/agy-context.git ~/.gemini/config/plugins/agy-context
```
Then restart or reload plugins in Antigravity—the plugin is discovered automatically.

**Requirements**: Node.js `>= 18` and Google Antigravity (Desktop App v2.34+ for interactive MCP App panels, or Antigravity CLI).

---

## How to Use

Once installed and enabled, open **Context Inspector** in any of three ways:

1. **Right Side Pane**: Click `+` in the auxiliary pane and select **Context Inspector**.
2. **Left Sidebar**: Open **Context Inspector** from the global navigation bar for a full-width dashboard view.
3. **In Chat**: Simply ask Antigravity:
   - *"Open the Context Inspector to check current session token usage and cache hit rate"*
   - *"Analyze which tool outputs are consuming the most context window in this session"*
   - *"Check my recent sessions for context compactions or prompt cache drops"*

---

## How It Works

Context Inspector runs a lightweight local MCP server (`server/mcp-server.mjs`) that reads local Antigravity transcripts from:
```text
~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversation-id>/.system_generated/logs/
```
It prefers `transcript_full.jsonl` when present and falls back to `transcript.jsonl`. No transcripts are ever modified or uploaded.

---

## Project Structure

```text
agy-context/
├── plugin.json                     # Antigravity plugin manifest
├── mcp_config.json                 # Local MCP server registration
├── README.md                       # Documentation
├── assets/
│   └── logo.svg                    # Spectral Context Lens icon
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

## License

MIT
