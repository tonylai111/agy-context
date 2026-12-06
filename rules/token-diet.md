---
trigger: always_on
---
# agy-context Token Diet (10x Efficiency)

Apply these lightweight habits to minimize round-trips, quadratic context bloat, and Prompt Cache misses:

1. **Cut turns ($N$)**: Batch independent read-only lookups, searches, or edits in parallel in a single turn.
2. **Read surgical ranges**: For large files (`>300` lines), inspect outlines or read targeted `StartLine`/`EndLine` ranges instead of full files. Never re-read an unchanged range already in context.
3. **Keep verbose outputs out of context**: Filter noisy CLI logs (`head`/`tail`/error grep) or redirect verbose output to a file before inspecting only the relevant lines.
4. **Route heavy exploration to cheaper subagents**: Delegate broad codebase surveys, multi-file audits, or bulk image/screenshot checks (especially when context `>120k`) to `research` or `flash`/`flash_lite` subagents returning concise text summaries.
5. **Protect Prompt Cache & recall cleanly**: Avoid switching models mid-session unless necessary. After `/compact`, use `search_session_history` from `agy-context_context` to recover exact pre-compaction snippets instead of asking the user to repeat them.
