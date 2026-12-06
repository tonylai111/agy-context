---
name: context-inspector
description: Inspect Antigravity session context window usage, Prompt Cache hit rate and miss attribution, token composition breakdown, compaction economics, and search pre-compaction history. Use when the user asks about current context usage, token count, cache hit rate, why a session feels slow or bloated, wants to recover details after /compact, or wants to open the Context Inspector panel.
---

# Context Inspector & 10x Token Optimizer

1. **Inspect live context & diagnostics**: Call `open_context_inspector` from `agy-context_context` (pass `sessionId` if targeting a specific conversation; otherwise omit for the latest active session). Summarize occupancy, cache hit rate, top cache-miss cause, and whether `/compact` is worthwhile.
2. **Lossless recall after `/compact`**: When exact code, stack traces, file paths, or earlier decisions were folded during `/compact`, call `search_session_history` with targeted space-separated keywords to retrieve compact excerpts directly from local `transcript_full.jsonl` without bloating context.
