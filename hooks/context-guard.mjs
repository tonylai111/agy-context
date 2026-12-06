#!/usr/bin/env node
import { existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync, closeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const MILD_THRESHOLD = Number(process.env.AGY_CONTEXT_MILD_TOKENS || 150_000)
const STRONG_THRESHOLD = Number(process.env.AGY_CONTEXT_STRONG_TOKENS || 220_000)
const TTL_COMPACT_MIN_TOKENS = Number(process.env.AGY_CONTEXT_TTL_MIN_TOKENS || 100_000)
const TTL_IDLE_MS = Number(process.env.AGY_CONTEXT_TTL_IDLE_MS || 5 * 60 * 1000)

function readStdinSync() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

export function readTailTurns(transcriptPath, maxBytes = 131072) {
  if (!transcriptPath || !existsSync(transcriptPath)) return []
  const st = statSync(transcriptPath)
  const start = Math.max(0, st.size - maxBytes)
  const len = st.size - start
  if (len <= 0) return []
  const buf = Buffer.alloc(len)
  const fd = openSync(transcriptPath, 'r')
  try {
    readSync(fd, buf, 0, len, start)
  } finally {
    closeSync(fd)
  }
  const text = buf.toString('utf8')
  const lines = text.split('\n')
  if (start > 0 && lines.length > 0) lines.shift()
  const turns = []
  for (const line of lines) {
    if (!line || line[0] !== '{') continue
    try {
      const s = JSON.parse(line)
      const inp = Number(s.input_tokens || 0)
      const cache = Number(s.cache_read_tokens || 0)
      const total = inp + cache
      if (total > 0) {
        turns.push({
          total,
          inp,
          cache,
          cacheRate: cache / total,
          ts: s.created_at ? Date.parse(s.created_at) : null,
          model: s.model || '',
        })
      }
    } catch {
      // ignore partial line
    }
  }
  return turns
}

function getStatePath() {
  const base = process.env.PLUGIN_DATA || join(tmpdir(), 'agy-context-data')
  return join(base, 'guard-state.json')
}

function loadState(statePath) {
  try {
    if (existsSync(statePath)) return JSON.parse(readFileSync(statePath, 'utf8'))
  } catch {
    // ignore corrupt state
  }
  return {}
}

function saveState(statePath, state) {
  try {
    mkdirSync(dirname(statePath), { recursive: true })
    // Cap state map to latest 100 conversations
    const keys = Object.keys(state)
    if (keys.length > 100) {
      keys.sort((a, b) => (state[a]?.updatedAt || 0) - (state[b]?.updatedAt || 0))
      for (const k of keys.slice(0, keys.length - 100)) delete state[k]
    }
    writeFileSync(statePath, JSON.stringify(state), 'utf8')
  } catch {
    // non-fatal
  }
}

function fmtK(n) {
  return `${(n / 1000).toFixed(1)}k`
}

export function evaluateGuard(payload, stateMap) {
  const convId = payload?.conversationId || 'unknown'
  const transcriptPath = payload?.transcriptPath
  const turns = readTailTurns(transcriptPath)
  if (!turns.length) return { output: {}, nextState: stateMap }

  const latest = turns[turns.length - 1]
  const prev = turns.length >= 2 ? turns[turns.length - 2] : null
  const entry = stateMap[convId] || { band: 0, peak: 0, ttlAlertedAt: 0, updatedAt: 0 }

  // Detect compaction reset
  if (entry.peak >= 60_000 && latest.total < entry.peak * 0.65) {
    entry.band = 0
    entry.peak = latest.total
    entry.ttlAlertedAt = 0
  } else if (latest.total > entry.peak) {
    entry.peak = latest.total
  }
  entry.updatedAt = Date.now()

  const cachePct = Math.round(latest.cacheRate * 100)
  const idleMs = prev?.ts && latest.ts ? latest.ts - prev.ts : 0
  const isTtlExpired = idleMs > TTL_IDLE_MS && latest.cacheRate < 0.5 && latest.total >= TTL_COMPACT_MIN_TOKENS

  let userMarkdown = ''

  if (latest.total >= STRONG_THRESHOLD && entry.band < 2) {
    entry.band = 2
    userMarkdown = `> **Context Inspector** — High context waterline: **${fmtK(latest.total)} tokens** (Cache hit **${cachePct}%**). Running \`/compact\` now typically cuts 40–60% of future input tokens, and \`search_session_history\` keeps pre-compaction details searchable.`
  } else if (latest.total >= MILD_THRESHOLD && entry.band < 1) {
    entry.band = 1
    userMarkdown = `> **Context Inspector** — Context reached **${fmtK(latest.total)} tokens** (Cache hit **${cachePct}%**). If you have more than ~6 turns left, \`/compact\` hits the sweet spot (~41% token savings). Pre-compaction history stays searchable via \`search_session_history\`.`
  } else if (isTtlExpired && latest.ts && entry.ttlAlertedAt !== latest.ts) {
    entry.ttlAlertedAt = latest.ts
    const mins = Math.round(idleMs / 60000)
    userMarkdown = `> **Context Inspector** — Prompt Cache expired after **${mins}m idle** (**${fmtK(latest.total)} tokens**, Cache hit **${cachePct}%**). Because cache is already cold, running \`/compact\` right now has **zero cache-rebuild penalty**.`
  }

  stateMap[convId] = entry

  if (!userMarkdown) return { output: {}, nextState: stateMap }
  return {
    output: {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: '',
            metadata: { user_markdown: userMarkdown },
          },
        },
      ],
      terminationBehavior: '',
    },
    nextState: stateMap,
  }
}

function main() {
  const raw = readStdinSync()
  if (!raw.trim()) {
    process.stdout.write('{}')
    return
  }
  try {
    const payload = JSON.parse(raw)
    const statePath = getStatePath()
    const state = loadState(statePath)
    const { output, nextState } = evaluateGuard(payload, state)
    saveState(statePath, nextState)
    process.stdout.write(JSON.stringify(output))
  } catch {
    process.stdout.write('{}')
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
}
