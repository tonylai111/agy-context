#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getOverview, inspectSession, listSessions } from './parser.mjs'
import { searchSessionHistory } from './history-search.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const APP_URI = 'ui://agy-context/app.html'
const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

const TOOL_DEFINITIONS = [
  {
    name: 'open_context_inspector',
    title: 'Context Inspector',
    description:
      'Open the Antigravity Context Inspector panel to inspect real context window usage, Prompt Cache hit rate, token composition breakdown, turn-by-turn evolution (with compaction and cache-drop markers), and top tool outputs.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional conversationId to inspect; defaults to the most recently active session.',
        },
      },
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Context Inspector' },
          { type: 'global', title: 'Context Inspector' },
        ],
      },
    },
  },
  {
    name: 'search_session_history',
    title: 'Search Pre-Compaction Session History',
    description:
      'Search full local session transcripts (including pre-compaction turns in transcript_full.jsonl) by keywords to recover exact code, errors, or notes after /compact without bloating context.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'Space-separated keywords (case-insensitive AND match) to locate in full session history.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional conversationId; defaults to the most recently active session.',
        },
        maxResults: {
          type: 'number',
          description: 'Max excerpts to return (1-12, default 6). Total output is capped at <=4 KB.',
        },
      },
    },
  },
  {
    name: 'context_list_sessions',
    title: 'List local Antigravity sessions',
    description: 'Internal UI-only tool for Context Inspector MCP App.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'number' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'context_inspect_session',
    title: 'Inspect session context breakdown',
    description: 'Internal UI-only tool for Context Inspector MCP App.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        sessionId: { type: 'string' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'context_overview',
    title: 'Cross-session context dashboard overview',
    description: 'Internal UI-only tool for Context Inspector MCP App.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'number' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
]

function readAppHtml() {
  const htmlPath = process.env.AGY_CONTEXT_APP_HTML || join(ROOT, 'ui', 'app.html')
  if (!existsSync(htmlPath)) {
    throw new Error(`Context Inspector UI missing at ${htmlPath}`)
  }
  return readFileSync(htmlPath, 'utf8')
}

function formatNum(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k'
  return String(n)
}

export function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return null
  const { id, method, params } = msg
  const isNotification = id === undefined || id === null
  const ok = (result) => (isNotification ? null : { jsonrpc: '2.0', id, result })
  const err = (code, message) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message } })

  try {
    if (method === 'initialize') {
      const reqVer = params?.protocolVersion
      const protocolVersion = SUPPORTED_VERSIONS.includes(reqVer) ? reqVer : SUPPORTED_VERSIONS[0]
      return ok({
        protocolVersion,
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'agy-context', version: '0.3.0' },
      })
    }
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null
    }
    if (method === 'ping') {
      return ok({})
    }
    if (method === 'tools/list') {
      return ok({ tools: TOOL_DEFINITIONS })
    }
    if (method === 'tools/call') {
      const name = params?.name
      const args = params?.arguments || {}

      if (name === 'open_context_inspector') {
        const data = inspectSession(args.sessionId)
        if (!data) {
          return ok({
            content: [{ type: 'text', text: 'No local Antigravity session transcripts found yet.' }],
            structuredContent: { sessionId: null },
          })
        }
        const s = data.summary
        const pct = (s.occupancyRate * 100).toFixed(1)
        const cachePct = (s.latestCacheRate * 100).toFixed(0)
        const text = `Opened Context Inspector: ${data.title} (${data.model}) — Context ${formatNum(s.latestTotalInput)} / ${formatNum(data.contextLimit)} (${pct}%), latest cache hit ${cachePct}%, ${s.invocations} model turns.`
        return ok({
          content: [{ type: 'text', text }],
          structuredContent: { sessionId: data.id },
        })
      }

      if (name === 'search_session_history') {
        const res = searchSessionHistory({
          sessionId: args.sessionId,
          query: args.query,
          maxResults: args.maxResults,
        })
        if (res.error) {
          return ok({ content: [{ type: 'text', text: res.error }], isError: true })
        }
        const lines = res.matches.map(
          (m) => `[step ${m.stepIndex ?? '?'} · ${m.type}${m.createdAt ? ' · ' + m.createdAt : ''}] ${m.snippet}`
        )
        const summary =
          res.matches.length > 0
            ? `Found ${res.totalMatches} match(es) in ${res.source} (showing ${res.returned}):\n` + lines.join('\n')
            : `No matches for "${res.query}" in ${res.source} (${res.sessionId}).`
        return ok({
          content: [{ type: 'text', text: summary }],
          structuredContent: res,
        })
      }

      if (name === 'context_list_sessions') {
        const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.min(args.limit, 100) : 30
        const sessions = listSessions(limit)
        return ok({
          content: [{ type: 'text', text: JSON.stringify({ count: sessions.length }) }],
          structuredContent: { sessions },
        })
      }

      if (name === 'context_inspect_session') {
        const data = inspectSession(args.sessionId)
        return ok({
          content: [{ type: 'text', text: data ? data.id : 'not_found' }],
          structuredContent: { session: data },
        })
      }

      if (name === 'context_overview') {
        const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.min(args.limit, 100) : 40
        const overview = getOverview(limit)
        return ok({
          content: [{ type: 'text', text: JSON.stringify({ sessions: overview.sessions.length }) }],
          structuredContent: { overview },
        })
      }

      return err(-32602, `Unknown tool: ${name}`)
    }
    if (method === 'resources/list') {
      return ok({
        resources: [
          {
            uri: APP_URI,
            name: 'Antigravity Context Inspector',
            description: 'Interactive context window, cache hit rate, and tool output inspector.',
            mimeType: 'text/html;profile=mcp-app',
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      })
    }
    if (method === 'resources/read') {
      if (params?.uri !== APP_URI) return err(-32002, `Resource not found: ${params?.uri}`)
      return ok({
        contents: [
          {
            uri: APP_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: readAppHtml(),
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      })
    }
    return err(-32601, `Method not found: ${method}`)
  } catch (e) {
    return err(-32603, e?.message || String(e))
  }
}

function main() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  const send = (obj) => {
    if (obj) process.stdout.write(JSON.stringify(obj) + '\n')
  }
  rl.on('line', (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let msg
    try {
      msg = JSON.parse(trimmed)
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }
    send(handleMessage(msg))
  })
  rl.on('close', () => process.exit(0))
  process.on('SIGINT', () => process.exit(0))
  process.on('SIGTERM', () => process.exit(0))
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main()
}
