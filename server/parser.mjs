import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

const DEFAULT_APP_DIRS = ['antigravity', 'antigravity-cli', 'antigravity-ide']

export function getBrainDirs() {
  if (process.env.ANTIGRAVITY_BRAIN_DIRS) {
    return process.env.ANTIGRAVITY_BRAIN_DIRS.split(delimiter).filter(Boolean)
  }
  const geminiHome = process.env.GEMINI_HOME || join(homedir(), '.gemini')
  return DEFAULT_APP_DIRS.map((name) => ({
    app: name,
    dir: join(geminiHome, name, 'brain'),
  }))
}

export function estimateTokens(text) {
  if (!text || typeof text !== 'string') return 0
  let cjk = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++
    }
  }
  const other = text.length - cjk
  return Math.ceil(cjk * 0.75 + other / 4)
}

export function inferModelPricing(model) {
  const m = String(model || '').toLowerCase()
  if (m.includes('gemini') && m.includes('flash')) return { input: 0.15, cacheRead: 0.0375, output: 0.6, tier: 'Gemini Flash' }
  if (m.includes('gemini')) return { input: 1.25, cacheRead: 0.3125, output: 10.0, tier: 'Gemini Pro' }
  if (m.includes('claude') && m.includes('opus')) return { input: 15.0, cacheRead: 1.5, output: 75.0, tier: 'Claude Opus' }
  if (m.includes('claude') && m.includes('haiku')) return { input: 0.8, cacheRead: 0.08, output: 4.0, tier: 'Claude Haiku' }
  if (m.includes('claude')) return { input: 3.0, cacheRead: 0.3, output: 15.0, tier: 'Claude Sonnet' }
  if (m.includes('gpt-5') || m.includes('o3') || m.includes('o4')) return { input: 2.5, cacheRead: 0.625, output: 10.0, tier: 'OpenAI' }
  if (m.includes('gpt-4')) return { input: 2.5, cacheRead: 1.25, output: 10.0, tier: 'GPT-4' }
  if (m.includes('deepseek')) return { input: 0.27, cacheRead: 0.07, output: 1.1, tier: 'DeepSeek' }
  return { input: 2.0, cacheRead: 0.2, output: 10.0, tier: 'Estimated' }
}

export function computeCost(model, uncachedInput, cacheRead, outputTokens) {
  const p = inferModelPricing(model)
  const u = Math.max(0, Number(uncachedInput) || 0)
  const c = Math.max(0, Number(cacheRead) || 0)
  const o = Math.max(0, Number(outputTokens) || 0)
  const estimatedUsd = (u / 1e6) * p.input + (c / 1e6) * p.cacheRead + (o / 1e6) * p.output
  const savedByCacheUsd = (c / 1e6) * Math.max(0, p.input - p.cacheRead)
  return {
    estimatedUsd: +estimatedUsd.toFixed(4),
    savedByCacheUsd: +savedByCacheUsd.toFixed(4),
    pricingTier: p.tier,
  }
}

export function inferContextLimit(model) {
  const m = String(model || '').toLowerCase()
  if (!m) return 200_000
  if (m.includes('gemini')) return 1_000_000
  if (m.includes('claude')) return 200_000
  if (m.includes('gpt-5') || m.includes('o3') || m.includes('o4')) return 400_000
  if (m.includes('gpt-4')) return 128_000
  if (m.includes('deepseek')) return 128_000
  return 200_000
}

function extractUserTitle(raw) {
  if (typeof raw !== 'string') return ''
  const reqMatch = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/)
  const text = (reqMatch ? reqMatch[1] : raw).replace(/\s+/g, ' ').trim()
  return text.length > 64 ? text.slice(0, 64) + '…' : text
}

function resolveTranscriptPath(convDir) {
  const logsDir = join(convDir, '.system_generated', 'logs')
  if (!existsSync(logsDir)) return null
  const full = join(logsDir, 'transcript_full.jsonl')
  if (existsSync(full)) return { path: full, isFull: true }
  const compact = join(logsDir, 'transcript.jsonl')
  if (existsSync(compact)) return { path: compact, isFull: false }
  return null
}

function readJsonl(filePath) {
  const raw = readFileSync(filePath, 'utf8')
  const rows = []
  for (const line of raw.split('\n')) {
    if (!line || line[0] !== '{') continue
    try {
      rows.push(JSON.parse(line))
    } catch {
      // Ignore partial/trailing line while writer is flushing
    }
  }
  return rows
}

function quickPeekSessionMeta(filePath, convId, appName, mtimeMs, sizeBytes) {
  let title = ''
  let model = ''
  let totalSteps = 0
  let invocations = 0
  let latestTotalInput = 0
  let latestCacheRead = 0
  let sumUncached = 0
  let sumCacheRead = 0
  let sumOutput = 0
  let errorCount = 0
  let startedAt = ''
  let updatedAt = ''

  let raw
  try {
    raw = readFileSync(filePath, 'utf8')
  } catch {
    return null
  }

  for (const line of raw.split('\n')) {
    if (!line || line[0] !== '{') continue
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    totalSteps++
    if (!startedAt && e.created_at) startedAt = e.created_at
    if (e.created_at) updatedAt = e.created_at
    if (!title && e.type === 'USER_INPUT' && e.source === 'USER_EXPLICIT') {
      title = extractUserTitle(e.content)
    }
    if (e.type === 'ERROR_MESSAGE' || (typeof e.error === 'string' && e.error.trim())) {
      errorCount++
    }
    if (e.type === 'PLANNER_RESPONSE') {
      invocations++
      if (e.model) model = e.model
      const inp = Number(e.input_tokens) || 0
      const cache = Number(e.cache_read_tokens) || 0
      const out = Number(e.output_tokens) || 0
      sumUncached += inp
      sumCacheRead += cache
      sumOutput += out
      if (inp + cache > 0) {
        latestTotalInput = inp + cache
        latestCacheRead = cache
      }
    }
  }

  if (totalSteps === 0) return null
  const cacheRate = latestTotalInput > 0 ? latestCacheRead / latestTotalInput : 0
  const cost = computeCost(model, sumUncached, sumCacheRead, sumOutput)
  const parsedUpdated = updatedAt ? Date.parse(updatedAt) : NaN
  const lastActiveMs = Number.isFinite(parsedUpdated) ? parsedUpdated : mtimeMs

  return {
    id: convId,
    app: appName,
    title: title || `Session ${convId.slice(0, 8)}`,
    model: model || 'unknown',
    steps: totalSteps,
    invocations,
    latestTotalInput,
    latestCacheRead,
    cacheRate,
    contextLimit: inferContextLimit(model),
    estimatedUsd: cost.estimatedUsd,
    savedByCacheUsd: cost.savedByCacheUsd,
    errorCount,
    startedAt,
    updatedAt,
    lastActiveMs,
    mtimeMs,
    sizeBytes,
  }
}

export function listSessions(limit = 30) {
  const candidates = []
  for (const entry of getBrainDirs()) {
    const appName = typeof entry === 'string' ? 'antigravity' : entry.app
    const brainDir = typeof entry === 'string' ? entry : entry.dir
    if (!existsSync(brainDir)) continue
    let dirs
    try {
      dirs = readdirSync(brainDir)
    } catch {
      continue
    }
    for (const convId of dirs) {
      if (convId.startsWith('.')) continue
      const convDir = join(brainDir, convId)
      const resolved = resolveTranscriptPath(convDir)
      if (!resolved) continue
      let st
      try {
        st = statSync(resolved.path)
      } catch {
        continue
      }
      if (!st.isFile() || st.size === 0) continue
      candidates.push({
        convId,
        appName,
        filePath: resolved.path,
        mtimeMs: st.mtimeMs,
        sizeBytes: st.size,
      })
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const sessions = []
  const maxScan = Math.min(candidates.length, Math.max(limit * 2, 50))
  for (let i = 0; i < maxScan; i++) {
    const c = candidates[i]
    const meta = quickPeekSessionMeta(c.filePath, c.convId, c.appName, c.mtimeMs, c.sizeBytes)
    if (meta) sessions.push(meta)
  }
  sessions.sort((a, b) => (b.lastActiveMs || b.mtimeMs) - (a.lastActiveMs || a.mtimeMs))
  return sessions.slice(0, limit)
}

export function findSessionFile(sessionId) {
  for (const entry of getBrainDirs()) {
    const appName = typeof entry === 'string' ? 'antigravity' : entry.app
    const brainDir = typeof entry === 'string' ? entry : entry.dir
    if (!existsSync(brainDir)) continue
    const convDir = join(brainDir, sessionId)
    const resolved = resolveTranscriptPath(convDir)
    if (resolved) return { ...resolved, appName, convId: sessionId }
  }
  return null
}

function classifyStep(step) {
  if (step.type === 'USER_INPUT' && step.source === 'USER_EXPLICIT') return 'user'
  if (step.type === 'SYSTEM_MESSAGE' || step.source === 'SYSTEM_SDK') return 'system'
  if (step.type === 'PLANNER_RESPONSE') return 'assistant'
  return 'tools'
}

function stepTextSize(step) {
  let chars = 0
  if (typeof step.content === 'string') chars += step.content.length
  if (typeof step.thinking === 'string') chars += step.thinking.length
  if (Array.isArray(step.tool_calls)) {
    try {
      chars += JSON.stringify(step.tool_calls).length
    } catch {
      // ignore
    }
  }
  return chars
}

function stepEstimatedTokens(step) {
  let tokens = 0
  if (typeof step.content === 'string') tokens += estimateTokens(step.content)
  if (typeof step.thinking === 'string') tokens += estimateTokens(step.thinking)
  if (Array.isArray(step.tool_calls)) {
    try {
      tokens += estimateTokens(JSON.stringify(step.tool_calls))
    } catch {
      // ignore
    }
  }
  return tokens
}

function makePreview(step) {
  if (step.type === 'USER_INPUT') return extractUserTitle(step.content)
  const raw = typeof step.content === 'string' && step.content.trim()
    ? step.content
    : typeof step.thinking === 'string'
      ? step.thinking
      : Array.isArray(step.tool_calls) && step.tool_calls.length
        ? step.tool_calls.map((t) => t.name).join(', ')
        : ''
  const oneLine = raw.replace(/\s+/g, ' ').trim()
  return oneLine.length > 100 ? oneLine.slice(0, 100) + '…' : oneLine
}

function normalizeBreakdown(totalInput, baseEstimate, buckets) {
  if (totalInput <= 0) {
    return { base: 0, user: 0, system: 0, assistant: 0, tools: 0 }
  }
  const base = Math.min(totalInput, Math.max(0, Math.round(baseEstimate ?? 0)))
  const dynBudget = totalInput - base
  const keys = ['user', 'system', 'assistant', 'tools']
  const rawSum = keys.reduce((acc, k) => acc + (buckets[k] || 0), 0)
  if (dynBudget === 0 || rawSum === 0) {
    return { base: totalInput, user: 0, system: 0, assistant: 0, tools: 0 }
  }
  const floors = {}
  let used = 0
  const remainders = []
  for (const k of keys) {
    const exact = ((buckets[k] || 0) * dynBudget) / rawSum
    const fl = Math.floor(exact)
    floors[k] = fl
    used += fl
    remainders.push({ k, frac: exact - fl })
  }
  remainders.sort((a, b) => b.frac - a.frac)
  let rem = dynBudget - used
  for (let i = 0; i < rem; i++) {
    floors[remainders[i % remainders.length].k]++
  }
  return { base, ...floors }
}

export function inspectSession(sessionId) {
  let target = sessionId ? findSessionFile(sessionId) : null
  if (!target) {
    const latest = listSessions(1)[0]
    if (!latest) return null
    target = findSessionFile(latest.id)
    if (!target) return null
  }

  const rows = readJsonl(target.path)
  let title = ''
  let model = ''
  let totalOutputTokens = 0
  let totalUncachedInput = 0
  let totalCacheRead = 0
  let compactionCount = 0
  let cacheDropCount = 0

  const timeline = []
  const toolOutputs = []
  const stepEntries = []
  const errorEntries = []
  const stepDurations = []
  let modelSec = 0
  let toolSec = 0
  let otherSec = 0
  let prevTs = null

  // Track pending tool_calls from the last PLANNER_RESPONSE to label subsequent GENERIC tool results
  let pendingToolNames = []
  let firstInvocationBaseEstimate = null
  let lastCompactionStepIdx = -1
  let prevTotalInput = 0
  let prevCacheRead = 0
  let prevTurnTs = null
  let prevTurnModel = ''
  let cumulativeVisibleEst = 0
  let runningBuckets = { user: 0, system: 0, assistant: 0, tools: 0 }
  const cacheAttribution = {
    firstTurn: { count: 0, uncachedTokens: 0 },
    postCompact: { count: 0, uncachedTokens: 0 },
    ttlIdle: { count: 0, uncachedTokens: 0 },
    modelSwitch: { count: 0, uncachedTokens: 0 },
    structuralSpike: { count: 0, uncachedTokens: 0 },
  }
  const compactionEvents = []
  let activeCompactionSavingsPerTurn = 0
  let estCompactionSavedTokens = 0
  let mediaTurns = 0
  let highWaterInputSum = 0
  const seenReadSigs = new Set()
  let duplicateReads = 0

  for (let i = 0; i < rows.length; i++) {
    const step = rows[i]
    const category = classifyStep(step)
    const estTokens = stepEstimatedTokens(step)
    const chars = stepTextSize(step)
    const stepIndex = typeof step.step_index === 'number' ? step.step_index : i

    if (!title && category === 'user') {
      title = extractUserTitle(step.content)
    }

    if (Array.isArray(step.media) && step.media.length > 0) {
      mediaTurns++
    }
    if (Array.isArray(step.tool_calls)) {
      for (const tc of step.tool_calls) {
        if (tc?.name === 'read_file' && tc?.args?.Path) {
          const sig = `${tc.args.Path}:${tc.args.StartLine ?? ''}-${tc.args.EndLine ?? ''}`
          if (seenReadSigs.has(sig)) duplicateReads++
          else seenReadSigs.add(sig)
        }
      }
    }

    let toolLabel = ''
    if (step.type === 'PLANNER_RESPONSE') {
      if (step.model) model = step.model
      pendingToolNames = Array.isArray(step.tool_calls)
        ? step.tool_calls.map((t) => t?.name || 'tool')
        : []

      const inp = Number(step.input_tokens) || 0
      const cache = Number(step.cache_read_tokens) || 0
      const out = Number(step.output_tokens) || 0
      const totalInput = inp + cache

      if (totalInput > 0) {
        totalUncachedInput += inp
        totalCacheRead += cache
        totalOutputTokens += out

        if (firstInvocationBaseEstimate === null) {
          firstInvocationBaseEstimate = Math.max(0, totalInput - cumulativeVisibleEst)
        }

        const compacted = prevTotalInput > 0 && totalInput < prevTotalInput * 0.7 && prevTotalInput - totalInput > 5000
        if (compacted) {
          compactionCount++
          lastCompactionStepIdx = i
          runningBuckets = { user: 0, system: 0, assistant: 0, tools: 0 }
          const dropTokens = prevTotalInput - totalInput
          activeCompactionSavingsPerTurn = Math.max(0, dropTokens)
          compactionEvents.push({
            turn: timeline.length + 1,
            beforeTokens: prevTotalInput,
            afterTokens: totalInput,
            dropPct: +(prevTotalInput > 0 ? (dropTokens / prevTotalInput) * 100 : 0).toFixed(1),
          })
        } else if (activeCompactionSavingsPerTurn > 0) {
          estCompactionSavedTokens += activeCompactionSavingsPerTurn
        }

        if (totalInput >= 100_000) highWaterInputSum += totalInput

        const cacheRate = totalInput > 0 ? cache / totalInput : 0
        const cacheDrop = prevCacheRead > 10_000 && cacheRate < 0.2
        if (cacheDrop) cacheDropCount++

        const curTurnTs = step.created_at ? Date.parse(step.created_at) : NaN
        const curTurnModel = step.model || model || 'unknown'
        let cacheMissReason = ''
        if (cacheRate < 0.5 && inp > 5000) {
          if (timeline.length === 0) {
            cacheMissReason = 'First Turn'
            cacheAttribution.firstTurn.count++
            cacheAttribution.firstTurn.uncachedTokens += inp
          } else if (compacted) {
            cacheMissReason = 'Post-Compact'
            cacheAttribution.postCompact.count++
            cacheAttribution.postCompact.uncachedTokens += inp
          } else if (prevTurnModel && curTurnModel && prevTurnModel !== curTurnModel) {
            cacheMissReason = 'Model Switch'
            cacheAttribution.modelSwitch.count++
            cacheAttribution.modelSwitch.uncachedTokens += inp
          } else if (prevTurnTs !== null && !Number.isNaN(curTurnTs) && curTurnTs - prevTurnTs > 5 * 60 * 1000) {
            const mins = Math.round((curTurnTs - prevTurnTs) / 60000)
            cacheMissReason = `TTL Idle (${mins}m)`
            cacheAttribution.ttlIdle.count++
            cacheAttribution.ttlIdle.uncachedTokens += inp
          } else {
            cacheMissReason = 'Structural / Media Spike'
            cacheAttribution.structuralSpike.count++
            cacheAttribution.structuralSpike.uncachedTokens += inp
          }
        }

        const snapBreakdown = normalizeBreakdown(totalInput, firstInvocationBaseEstimate, runningBuckets)

        timeline.push({
          turn: timeline.length + 1,
          stepIndex,
          createdAt: step.created_at || '',
          model: curTurnModel,
          inputTokens: inp,
          cacheReadTokens: cache,
          totalInput,
          outputTokens: out,
          cacheRate,
          compacted,
          cacheDrop,
          cacheMissReason,
          toolCalls: pendingToolNames,
          breakdown: snapBreakdown,
        })

        prevTotalInput = totalInput
        prevCacheRead = cache
        if (!Number.isNaN(curTurnTs)) prevTurnTs = curTurnTs
        prevTurnModel = curTurnModel
      }
    } else if (category === 'tools') {
      toolLabel = pendingToolNames.length > 0 ? pendingToolNames.shift() : (step.type || 'tool_result')
      toolOutputs.push({
        stepIndex,
        toolName: toolLabel,
        chars,
        estTokens,
        createdAt: step.created_at || '',
        preview: makePreview(step),
      })
    }

    cumulativeVisibleEst += estTokens
    runningBuckets[category] += estTokens

    if (step.type === 'ERROR_MESSAGE' || (typeof step.error === 'string' && step.error.trim())) {
      const errMsg = String(step.error || step.content || 'Unknown error').replace(/\s+/g, ' ').trim()
      errorEntries.push({
        stepIndex,
        type: step.type || 'ERROR',
        toolName: toolLabel || step.source || 'system',
        createdAt: step.created_at || '',
        message: errMsg.length > 180 ? errMsg.slice(0, 180) + '…' : errMsg,
      })
    }

    const ts = step.created_at ? Date.parse(step.created_at) : NaN
    if (!Number.isNaN(ts)) {
      if (prevTs !== null) {
        const deltaSec = (ts - prevTs) / 1000
        if (deltaSec > 0 && deltaSec <= 120) {
          if (step.type === 'PLANNER_RESPONSE') modelSec += deltaSec
          else if (category === 'tools') toolSec += deltaSec
          else otherSec += deltaSec
          if (deltaSec >= 0.5) {
            stepDurations.push({
              stepIndex,
              category,
              label: toolLabel || (Array.isArray(step.tool_calls) && step.tool_calls.length ? step.tool_calls.map((t) => t.name).join(', ') : (step.type || 'step')),
              durationSec: +deltaSec.toFixed(1),
              createdAt: step.created_at || '',
            })
          }
        }
      }
      prevTs = ts
    }

    stepEntries.push({
      stepIndex,
      category,
      type: step.type || 'UNKNOWN',
      source: step.source || '',
      toolName: toolLabel || (Array.isArray(step.tool_calls) && step.tool_calls.length ? step.tool_calls.map((t) => t.name).join(', ') : ''),
      chars,
      estTokens,
      createdAt: step.created_at || '',
      preview: makePreview(step),
    })
  }

  // Compute current context breakdown since the last compaction (or start)
  const latestPoint = timeline.length > 0 ? timeline[timeline.length - 1] : null
  const latestTotalInput = latestPoint ? latestPoint.totalInput : 0
  const latestCacheRead = latestPoint ? latestPoint.cacheReadTokens : 0
  const latestCacheRate = latestPoint ? latestPoint.cacheRate : 0
  const contextLimit = inferContextLimit(model)

  const rawBuckets = { user: 0, system: 0, assistant: 0, tools: 0 }
  const startIdx = lastCompactionStepIdx >= 0 ? lastCompactionStepIdx : 0
  for (let i = startIdx; i < rows.length; i++) {
    const cat = classifyStep(rows[i])
    rawBuckets[cat] += stepEstimatedTokens(rows[i])
  }

  // Normalize visible categories so sum(breakdown) === latestTotalInput exactly
  const breakdown = normalizeBreakdown(latestTotalInput, firstInvocationBaseEstimate, rawBuckets)

  toolOutputs.sort((a, b) => b.estTokens - a.estTokens)
  const topToolOutputs = toolOutputs.slice(0, 12)

  // Overall cumulative cache hit rate across invocations after turn 1
  const totalInputAllTurns = totalUncachedInput + totalCacheRead
  const avgCacheRate = totalInputAllTurns > 0 ? totalCacheRead / totalInputAllTurns : 0
  const cost = computeCost(model, totalUncachedInput, totalCacheRead, totalOutputTokens)
  stepDurations.sort((a, b) => b.durationSec - a.durationSec)
  const rModelSec = +modelSec.toFixed(1)
  const rToolSec = +toolSec.toFixed(1)
  const rOtherSec = +otherSec.toFixed(1)
  const timing = {
    totalActiveSec: +(rModelSec + rToolSec + rOtherSec).toFixed(1),
    modelSec: rModelSec,
    toolSec: rToolSec,
    otherSec: rOtherSec,
    slowestSteps: stepDurations.slice(0, 5),
  }
  const errors = {
    count: errorEntries.length,
    items: errorEntries.slice(-20).reverse(),
  }

  const pricing = inferModelPricing(model)
  const estCompactionSavedUsd = +((estCompactionSavedTokens / 1e6) * pricing.cacheRead).toFixed(4)
  const compactionEconomics = {
    count: compactionEvents.length,
    events: compactionEvents,
    estSavedTokens: estCompactionSavedTokens,
    estSavedUsd: estCompactionSavedUsd,
  }

  const highWaterSharePct = totalInputAllTurns > 0 ? +((highWaterInputSum / totalInputAllTurns) * 100).toFixed(1) : 0
  const lastMiss = latestPoint?.cacheMissReason || ''
  let healthBand = 'healthy'
  let healthHeadline = 'Healthy context & cache efficiency'
  let healthDetail = `Current waterline ${(latestTotalInput / 1000).toFixed(1)}k tokens · Cache ${(latestCacheRate * 100).toFixed(0)}%.`

  if (latestTotalInput >= 220_000) {
    healthBand = 'strong'
    healthHeadline = `High waterline (${(latestTotalInput / 1000).toFixed(0)}k tokens) — strong /compact candidate`
    healthDetail = `High-water turns account for ${highWaterSharePct}% of total input. Run /compact to cut future input 40–60%; pre-compaction details stay searchable via search_session_history.`
  } else if (latestTotalInput >= 150_000) {
    healthBand = 'mild'
    healthHeadline = `Sweet-spot compact zone (${(latestTotalInput / 1000).toFixed(0)}k tokens)`
    healthDetail = `If >6 turns remain, /compact saves ~41% tokens on average with zero cache-loss regret. Use search_session_history anytime to recall old details.`
  } else if (lastMiss.startsWith('TTL Idle') && latestTotalInput >= 100_000) {
    healthBand = 'ttl_ready'
    healthHeadline = `Zero-penalty compact window (${lastMiss})`
    healthDetail = `Prompt Cache already cooled down after idle time. Running /compact now costs zero extra cache rebuild.`
  } else if (mediaTurns >= 4 && latestTotalInput >= 100_000) {
    healthBand = 'mild'
    healthHeadline = `${mediaTurns} media turns in main session`
    healthDetail = `Consider delegating bulk image/screenshot checks to a flash subagent to keep the main Prompt Cache stable.`
  }

  const health = {
    band: healthBand,
    headline: healthHeadline,
    detail: healthDetail,
    mediaTurns,
    duplicateReads,
    highWaterSharePct,
  }

  return {
    id: target.convId,
    app: target.appName,
    isFullTranscript: target.isFull,
    title: title || `Session ${target.convId.slice(0, 8)}`,
    model: model || 'unknown',
    contextLimit,
    summary: {
      steps: rows.length,
      invocations: timeline.length,
      latestTotalInput,
      latestCacheRead,
      latestCacheRate,
      occupancyRate: contextLimit > 0 ? latestTotalInput / contextLimit : 0,
      avgCacheRate,
      totalOutputTokens,
      compactionCount,
      cacheDropCount,
    },
    cost,
    timing,
    errors,
    cacheAttribution,
    compactionEconomics,
    health,
    breakdown,
    timeline,
    topToolOutputs,
    recentSteps: stepEntries.slice(-80).reverse(),
  }
}

export function getOverview(limit = 40) {
  const sessions = listSessions(limit)
  const dailyMap = new Map()
  const now = new Date()
  for (let d = 6; d >= 0; d--) {
    const dt = new Date(now.getTime() - d * 86400_000)
    const key = dt.toISOString().slice(0, 10)
    dailyMap.set(key, { date: key, sessions: 0, invocations: 0, totalContext: 0, cacheRead: 0 })
  }

  let totalInvocations = 0
  let totalContextSum = 0
  let totalCacheSum = 0
  let totalEstimatedUsd = 0
  let totalSavedByCacheUsd = 0
  let totalErrors = 0
  let heaviest = null

  for (const s of sessions) {
    totalInvocations += s.invocations
    totalContextSum += s.latestTotalInput
    totalCacheSum += s.latestCacheRead
    totalEstimatedUsd += s.estimatedUsd || 0
    totalSavedByCacheUsd += s.savedByCacheUsd || 0
    totalErrors += s.errorCount || 0
    if (!heaviest || s.latestTotalInput > heaviest.latestTotalInput) {
      heaviest = s
    }
    const dayKey = (s.updatedAt || new Date(s.mtimeMs).toISOString()).slice(0, 10)
    if (dailyMap.has(dayKey)) {
      const bucket = dailyMap.get(dayKey)
      bucket.sessions++
      bucket.invocations += s.invocations
      bucket.totalContext += s.latestTotalInput
      bucket.cacheRead += s.latestCacheRead
    }
  }

  return {
    sessions,
    totals: {
      sessionCount: sessions.length,
      totalInvocations,
      avgCacheRate: totalContextSum > 0 ? totalCacheSum / totalContextSum : 0,
      totalEstimatedUsd: +totalEstimatedUsd.toFixed(4),
      totalSavedByCacheUsd: +totalSavedByCacheUsd.toFixed(4),
      totalErrors,
      heaviestSession: heaviest
        ? { id: heaviest.id, title: heaviest.title, tokens: heaviest.latestTotalInput, model: heaviest.model }
        : null,
    },
    daily: [...dailyMap.values()],
  }
}
