#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { readTailTurns } from './context-guard.mjs'

const MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'])
const MEDIA_WARN_TOKENS = Number(process.env.AGY_CONTEXT_MEDIA_WARN_TOKENS || 120_000)
const DUP_WINDOW_MS = 20 * 60 * 1000

function readStdinSync() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function getCachePath() {
  const base = process.env.PLUGIN_DATA || join(tmpdir(), 'agy-context-data')
  return join(base, 'read-guard-cache.json')
}

function loadCache(cachePath) {
  try {
    if (existsSync(cachePath)) return JSON.parse(readFileSync(cachePath, 'utf8'))
  } catch {
    // ignore
  }
  return {}
}

function saveCache(cachePath, data) {
  try {
    mkdirSync(dirname(cachePath), { recursive: true })
    const keys = Object.keys(data)
    if (keys.length > 50) {
      keys.sort((a, b) => (data[a]?.updatedAt || 0) - (data[b]?.updatedAt || 0))
      for (const k of keys.slice(0, keys.length - 50)) delete data[k]
    }
    writeFileSync(cachePath, JSON.stringify(data), 'utf8')
  } catch {
    // non-fatal
  }
}

export function evaluateReadGuard(payload, cacheMap, nowMs = Date.now()) {
  const convId = payload?.conversationId || 'unknown'
  const args = payload?.toolCall?.args || {}
  const targetPath = args.Path || args.path || ''
  if (!targetPath) return { output: { decision: 'allow' }, nextCache: cacheMap }

  const start = args.StartLine ?? args.startLine ?? ''
  const end = args.EndLine ?? args.endLine ?? ''
  const sig = `${targetPath}:${start}-${end}`

  const entry = cacheMap[convId] || { reads: {}, updatedAt: 0 }
  entry.updatedAt = nowMs

  const reasons = []

  // 1. High-water image read advisory
  const ext = extname(targetPath).toLowerCase()
  if (MEDIA_EXTS.has(ext) && payload?.transcriptPath) {
    const turns = readTailTurns(payload.transcriptPath, 65536)
    const latestTotal = turns.length ? turns[turns.length - 1].total : 0
    if (latestTotal >= MEDIA_WARN_TOKENS) {
      reasons.push(
        `Context is ${(latestTotal / 1000).toFixed(0)}k tokens: loading image "${targetPath}" into the main session risks Prompt Cache churn; consider delegating bulk visual inspection to a flash subagent.`
      )
    }
  }

  // 2. Exact duplicate read detection within window
  const prevTs = entry.reads[sig]
  if (prevTs && nowMs - prevTs < DUP_WINDOW_MS) {
    reasons.push(`Exact range already read recently (${sig}); reuse context if file did not change.`)
  }
  entry.reads[sig] = nowMs

  // Trim read keys per conversation
  const rKeys = Object.keys(entry.reads)
  if (rKeys.length > 150) {
    for (const k of rKeys.slice(0, rKeys.length - 150)) delete entry.reads[k]
  }
  cacheMap[convId] = entry

  if (reasons.length > 0) {
    return {
      output: { decision: 'allow', reason: reasons.join(' ') },
      nextCache: cacheMap,
    }
  }
  return { output: { decision: 'allow' }, nextCache: cacheMap }
}

function main() {
  const raw = readStdinSync()
  if (!raw.trim()) {
    process.stdout.write('{"decision":"allow"}')
    return
  }
  try {
    const payload = JSON.parse(raw)
    const cachePath = getCachePath()
    const cache = loadCache(cachePath)
    const { output, nextCache } = evaluateReadGuard(payload, cache)
    saveCache(cachePath, nextCache)
    process.stdout.write(JSON.stringify(output))
  } catch {
    process.stdout.write('{"decision":"allow"}')
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
}
