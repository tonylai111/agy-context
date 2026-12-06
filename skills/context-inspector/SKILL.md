---
name: context-inspector
description: Inspect Antigravity session context window usage, Prompt Cache hit rate, token composition breakdown, turn-by-turn evolution, and top context-consuming tool outputs. Use when the user asks about current context usage, token count, cache hit rate, why a session feels slow or bloated, or wants to open the Context Inspector panel.
---

# Context Inspector

When the user asks to check context usage, token occupancy, Prompt Cache hit rate, or which tool calls consumed the most context:

1. Call the `open_context_inspector` tool from the `agy-context_context` MCP server (pass `sessionId` if the user asks about a specific conversation; otherwise omit it to inspect the most recently active session).
2. Summarize the key numbers returned by the tool briefly in plain language (current token occupancy, cache hit rate, and whether `/compact` is worth considering). Do not dump raw JSON.
