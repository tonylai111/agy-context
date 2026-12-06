import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getBrainDirs, listSessions } from './parser.mjs'

const MAX_RESPONSE_CHARS = 3800
const SNIPPET_RADIUS = 180

function findFullTranscript(sessionId) {
  let targetId = sessionId
  if (!targetId) {
    const recent = listSessions(1)
    if (!recent.length) return null
    targetId = recent[0].id
  }
  const brainDirs = getBrainDirs()
  for (const entry of brainDirs) {
    const dir = typeof entry === 'string' ? entry : entry.dir
    const logsDir = join(dir, targetId, '.system_generated', 'logs')
    const full = join(logsDir, 'transcript_full.jsonl')
    if (existsSync(full)) return { sessionId: targetId, path: full, isFull: true }
    const compact = join(logsDir, 'transcript.jsonl')
    if (existsSync(compact)) return { sessionId: targetId, path: compact, isFull: false }
  }
  return null
}

function extractSearchableText(step) {
  const parts = []
  if (typeof step.content === 'string' && step.content) parts.push(step.content)
  if (typeof step.error === 'string' && step.error) parts.push(`ERROR: ${step.error}`)
  if (Array.isArray(step.tool_calls)) {
    for (const tc of step.tool_calls) {
      if (tc?.name) parts.push(tc.name)
      if (tc?.args) {
        const s = typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args)
        if (s) parts.push(s)
      }
    }
  }
  return parts.join('\n')
}

function makeSnippet(text, terms) {
  const lower = text.toLowerCase()
  let idx = -1
  for (const t of terms) {
    const pos = lower.indexOf(t)
    if (pos !== -1 && (idx === -1 || pos < idx)) idx = pos
  }
  if (idx === -1) idx = 0
  const start = Math.max(0, idx - SNIPPET_RADIUS)
  const end = Math.min(text.length, idx + SNIPPET_RADIUS + 80)
  const prefix = start > 0 ? '...' : ''
  const suffix = end < text.length ? '...' : ''
  return (prefix + text.slice(start, end) + suffix).replace(/\s+/g, ' ').trim()
}

export function searchSessionHistory({ sessionId, query, maxResults = 6 } = {}) {
  const q = String(query || '').trim()
  if (!q) {
    return { error: 'Query must be a non-empty string.', matches: [], totalMatches: 0 }
  }
  const resolved = findFullTranscript(sessionId)
  if (!resolved) {
    return { error: 'No matching session transcript found.', matches: [], totalMatches: 0 }
  }

  const terms = q
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 8)
  const limit = Math.max(1, Math.min(12, Number(maxResults) || 6))

  const raw = readFileSync(resolved.path, 'utf8')
  const lines = raw.split('\n')
  const allMatches = []

  for (const line of lines) {
    if (!line || line[0] !== '{') continue
    let step
    try {
      step = JSON.parse(line)
    } catch {
      continue
    }
    const text = extractSearchableText(step)
    if (!text) continue
    const lower = text.toLowerCase()
    if (!terms.every((t) => lower.includes(t))) continue

    allMatches.push({
      stepIndex: step.step_index ?? null,
      type: step.type || step.source || 'STEP',
      createdAt: step.created_at || '',
      snippet: makeSnippet(text, terms),
    })
  }

  // Prefer most recent matches first, then cap total response size strictly
  const reversed = allMatches.slice().reverse()
  const matches = []
  let charBudget = MAX_RESPONSE_CHARS
  for (const m of reversed) {
    if (matches.length >= limit) break
    const est = m.snippet.length + 80
    if (matches.length > 0 && charBudget - est < 0) break
    const clipped =
      m.snippet.length > charBudget - 80
        ? m.snippet.slice(0, Math.max(60, charBudget - 83)) + '...'
        : m.snippet
    matches.push({ ...m, snippet: clipped })
    charBudget -= clipped.length + 80
  }

  return {
    sessionId: resolved.sessionId,
    source: resolved.isFull ? 'transcript_full.jsonl' : 'transcript.jsonl',
    query: q,
    totalMatches: allMatches.length,
    returned: matches.length,
    matches,
  }
}
