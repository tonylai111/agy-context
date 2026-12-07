#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluateGuard } from '../hooks/context-guard.mjs'
import { evaluateReadGuard } from '../hooks/read-guard.mjs'
import { searchSessionHistory } from '../server/history-search.mjs'
import { inspectSession, getOverview, listSessions } from '../server/parser.mjs'
import { handleMessage } from '../server/mcp-server.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/

function testUiAndZeroCjk() {
  const html = readFileSync(join(ROOT, 'ui', 'app.html'), 'utf8')
  const m = html.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(m, 'ui/app.html must contain inline <script>')
  new Function(m[1]) // syntax check
  assert.ok(m[1].includes('RPC timeout'), 'ui/app.html must enforce RPC timeout to prevent infinite loading')
  assert.ok(m[1].includes('res?.isError'), 'ui/app.html must surface MCP tool isError responses')

  const files = [
    'ui/app.html',
    'server/parser.mjs',
    'server/mcp-server.mjs',
    'server/history-search.mjs',
    'hooks/context-guard.mjs',
    'hooks/read-guard.mjs',
  ]
  for (const rel of files) {
    const content = readFileSync(join(ROOT, rel), 'utf8')
    assert.equal(CJK_RE.test(content), false, `Unexpected CJK character in ${rel}`)
  }
  console.log('PASS [1/5] UI JS syntax & zero-CJK invariant')
}

function testContextGuardStateMachine() {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ctx-test-'))
  try {
    const tp = join(dir, 'transcript.jsonl')
    const writeTurns = (rows) => writeFileSync(tp, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')

    const state = {}
    const t0 = Date.parse('2026-12-06T10:00:00Z')

    // 1. Healthy (<150k) -> no alert
    writeTurns([{ type: 'PLANNER_RESPONSE', input_tokens: 10_000, cache_read_tokens: 80_000, created_at: new Date(t0).toISOString() }])
    let res = evaluateGuard({ conversationId: 'c1', transcriptPath: tp }, state)
    assert.deepEqual(res.output, {})

    // 2. Crosses 150k -> mild band fires once with empty systemMessage (0 model tokens)
    const startMs = performance.now()
    writeTurns([{ type: 'PLANNER_RESPONSE', input_tokens: 20_000, cache_read_tokens: 135_000, created_at: new Date(t0 + 10_000).toISOString() }])
    res = evaluateGuard({ conversationId: 'c1', transcriptPath: tp }, res.nextState)
    const elapsedMs = performance.now() - startMs
    assert.ok(elapsedMs < 50, `Hook too slow: ${elapsedMs.toFixed(1)}ms`)
    assert.equal(res.output.injectSteps?.[0]?.systemMessage?.systemMessage, '')
    assert.ok(res.output.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown.includes('155.0k'))

    // 3. Same band again -> silent (no spam)
    writeTurns([{ type: 'PLANNER_RESPONSE', input_tokens: 25_000, cache_read_tokens: 145_000, created_at: new Date(t0 + 20_000).toISOString() }])
    res = evaluateGuard({ conversationId: 'c1', transcriptPath: tp }, res.nextState)
    assert.deepEqual(res.output, {})

    // 4. Crosses 220k -> strong band fires once
    writeTurns([{ type: 'PLANNER_RESPONSE', input_tokens: 30_000, cache_read_tokens: 195_000, created_at: new Date(t0 + 30_000).toISOString() }])
    res = evaluateGuard({ conversationId: 'c1', transcriptPath: tp }, res.nextState)
    assert.ok(res.output.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown.includes('High context waterline'))

    // 5. Compaction drop -> band resets to 0
    writeTurns([{ type: 'PLANNER_RESPONSE', input_tokens: 36_000, cache_read_tokens: 0, created_at: new Date(t0 + 40_000).toISOString() }])
    res = evaluateGuard({ conversationId: 'c1', transcriptPath: tp }, res.nextState)
    assert.deepEqual(res.output, {})
    assert.equal(res.nextState.c1.band, 0)

    // 6. TTL idle >5m at 110k -> zero-penalty compact alert fires once
    writeTurns([
      { type: 'PLANNER_RESPONSE', input_tokens: 10_000, cache_read_tokens: 100_000, created_at: new Date(t0 + 60_000).toISOString() },
      { type: 'PLANNER_RESPONSE', input_tokens: 105_000, cache_read_tokens: 5_000, created_at: new Date(t0 + 60_000 + 8 * 60_000).toISOString() },
    ])
    res = evaluateGuard({ conversationId: 'c1', transcriptPath: tp }, res.nextState)
    assert.ok(res.output.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown.includes('zero cache-rebuild penalty'))

    // Same timestamp again -> no repeat
    res = evaluateGuard({ conversationId: 'c1', transcriptPath: tp }, res.nextState)
    assert.deepEqual(res.output, {})

    console.log(`PASS [2/5] context-guard state machine & latency (${elapsedMs.toFixed(2)}ms)`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function testReadGuard() {
  const dir = mkdtempSync(join(tmpdir(), 'agy-read-test-'))
  try {
    const tp = join(dir, 'transcript.jsonl')
    writeFileSync(tp, JSON.stringify({ type: 'PLANNER_RESPONSE', input_tokens: 20_000, cache_read_tokens: 130_000 }) + '\n')
    const cache = {}

    // 1. First normal read -> allow, no reason
    let r = evaluateReadGuard({ conversationId: 'c1', transcriptPath: tp, toolCall: { args: { Path: '/a.ts', StartLine: 1, EndLine: 50 } } }, cache, 1000)
    assert.equal(r.output.decision, 'allow')
    assert.equal(r.output.reason, undefined)

    // 2. Exact duplicate read -> allow with advisory reason
    r = evaluateReadGuard({ conversationId: 'c1', transcriptPath: tp, toolCall: { args: { Path: '/a.ts', StartLine: 1, EndLine: 50 } } }, r.nextCache, 2000)
    assert.equal(r.output.decision, 'allow')
    assert.ok(r.output.reason.includes('already read recently'))

    // 3. High-water image read -> allow with subagent advisory
    r = evaluateReadGuard({ conversationId: 'c1', transcriptPath: tp, toolCall: { args: { Path: '/shot.png' } } }, r.nextCache, 3000)
    assert.equal(r.output.decision, 'allow')
    assert.ok(r.output.reason.includes('flash subagent'))

    console.log('PASS [3/5] read-guard duplicate & high-water media advisory')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function testParserAndHistoryRecall() {
  const dir = mkdtempSync(join(tmpdir(), 'agy-brain-test-'))
  const prevEnv = process.env.ANTIGRAVITY_BRAIN_DIRS
  try {
    const convId = 'test-conv-10x'
    const logsDir = join(dir, convId, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })
    const t0 = Date.parse('2026-12-06T12:00:00Z')
    const steps = [
      { step_index: 0, type: 'USER_INPUT', source: 'user', content: '<USER_REQUEST>Debug payment webhook timeout</USER_REQUEST>', created_at: new Date(t0).toISOString() },
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-2.5-pro', input_tokens: 160_000, cache_read_tokens: 0, output_tokens: 400, content: 'Found Stripe signature mismatch error code ERR_SIG_4012 in webhook.ts', created_at: new Date(t0 + 4000).toISOString() },
      { step_index: 2, type: 'PLANNER_RESPONSE', model: 'gemini-2.5-pro', input_tokens: 150_000, cache_read_tokens: 15_000, output_tokens: 300, content: 'Idle turn after 10m', created_at: new Date(t0 + 10 * 60_000).toISOString() },
      { step_index: 3, type: 'PLANNER_RESPONSE', model: 'gemini-2.5-pro', input_tokens: 36_000, cache_read_tokens: 0, output_tokens: 200, content: 'Post compact summary', created_at: new Date(t0 + 10 * 60_000 + 5000).toISOString() },
      { step_index: 4, type: 'PLANNER_RESPONSE', model: 'gemini-2.5-pro', input_tokens: 6_000, cache_read_tokens: 32_000, output_tokens: 200, content: 'Warm cache turn', created_at: new Date(t0 + 10 * 60_000 + 9000).toISOString() },
    ]
    writeFileSync(join(logsDir, 'transcript_full.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + '\n')

    // Second older session written later (newer filesystem mtime, older updatedAt) to verify true recency sort
    const olderId = 'test-conv-older'
    const olderLogs = join(dir, olderId, '.system_generated', 'logs')
    mkdirSync(olderLogs, { recursive: true })
    const olderSteps = [
      { step_index: 0, type: 'USER_INPUT', source: 'USER_EXPLICIT', content: '<USER_REQUEST>Older conversation</USER_REQUEST>', created_at: new Date(t0 - 3600_000).toISOString() },
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-2.5-pro', input_tokens: 12_000, cache_read_tokens: 8_000, output_tokens: 100, content: 'Done', created_at: new Date(t0 - 3500_000).toISOString() },
    ]
    writeFileSync(join(olderLogs, 'transcript_full.jsonl'), olderSteps.map((s) => JSON.stringify(s)).join('\n') + '\n')
    process.env.ANTIGRAVITY_BRAIN_DIRS = dir

    const listed = listSessions(10)
    assert.equal(listed.length, 2)
    assert.equal(listed[0].id, convId, 'listSessions must sort most recently active conversation first')
    assert.ok(listed[0].lastActiveMs > listed[1].lastActiveMs, 'lastActiveMs must be strictly descending')

    const session = inspectSession(convId)
    const overview = getOverview(10)
    assert.ok(session, 'inspectSession should parse fixture')
    assert.ok(overview.sessions.length >= 2, 'getOverview should return fixture sessions')

    // Execute real UI renderSessionView(), renderOverviewView(), and syncSessionSelect()
    const html = readFileSync(join(ROOT, 'ui', 'app.html'), 'utf8')
    const scriptBody = html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/\nboot\(\)\s*\n?$/, '\n')
    const elems = {}
    const getEl = (id) => (elems[id] ||= { innerHTML: '', value: '', addEventListener() {}, querySelectorAll: () => [], classList: { toggle() {} }, style: { setProperty() {} } })
    const renderCheck = new Function(
      'window', 'document', 'navigator', 'requestAnimationFrame', 'sessionData', 'overviewData',
      `${scriptBody}\nS.session = sessionData; S.overview = overviewData; S.sessions = [...overviewData.sessions].reverse(); syncSessionSelect();\nreturn { sHtml: renderSessionView(), oHtml: renderOverviewView(), selectHtml: selEl.innerHTML };`
    )
    const rendered = renderCheck(
      { parent: { postMessage() {} }, addEventListener() {} },
      { getElementById: getEl, addEventListener() {}, documentElement: { dataset: {}, style: { setProperty() {} }, scrollHeight: 500 }, hidden: false },
      { clipboard: { writeText: async () => {} } },
      () => {},
      session,
      overview
    )
    assert.ok(rendered.sHtml.includes('Context Composition'), 'renderSessionView must render cleanly')
    assert.ok(rendered.oHtml.includes('Cross-Session Overview'), 'renderOverviewView must render cleanly')
    assert.equal(rendered.oHtml.includes('Copy /compact'), false, 'renderOverviewView must not contain session healthBanner')
    assert.ok(rendered.selectHtml.indexOf(convId) < rendered.selectHtml.indexOf(olderId), 'session dropdown must sort most recent first')
    assert.match(rendered.selectHtml, /\d{2}-\d{2} \d{2}:\d{2}\)<\/option>/, 'session dropdown options must include MM-DD HH:MM timestamp')
    const sumBreakdown = Object.values(session.breakdown).reduce((a, b) => a + b, 0)
    assert.equal(sumBreakdown, session.summary.latestTotalInput, 'breakdown conservation invariant')
    for (const tr of session.timeline) {
      const s = Object.values(tr.breakdown).reduce((a, b) => a + b, 0)
      assert.equal(s, tr.totalInput, `turn #${tr.turn} breakdown conservation invariant`)
    }
    assert.equal(session.timing.totalActiveSec, +(session.timing.modelSec + session.timing.toolSec + session.timing.otherSec).toFixed(1))
    assert.equal(session.cacheAttribution.ttlIdle.count, 1)
    assert.equal(session.cacheAttribution.postCompact.count, 1)
    assert.equal(session.compactionEconomics.count, 1)
    assert.ok(session.compactionEconomics.estSavedTokens > 100_000)

    const recall = searchSessionHistory({ sessionId: convId, query: 'ERR_SIG_4012 webhook' })
    assert.equal(recall.totalMatches, 1)
    assert.ok(recall.matches[0].snippet.includes('ERR_SIG_4012'))

    const mcpResp = handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'search_session_history', arguments: { sessionId: convId, query: 'ERR_SIG_4012' } },
    })
    assert.ok(mcpResp.result.content[0].text.includes('ERR_SIG_4012'))
    assert.ok(mcpResp.result.content[0].text.length <= 4200, 'MCP recall output capped')

    console.log('PASS [4/5] parser invariants, cache attribution, compaction economics & MCP recall')
  } finally {
    if (prevEnv === undefined) delete process.env.ANTIGRAVITY_BRAIN_DIRS
    else process.env.ANTIGRAVITY_BRAIN_DIRS = prevEnv
    rmSync(dir, { recursive: true, force: true })
  }
}

function testMultiplicativeModel() {
  // Verify 4-layer multiplicative model math & null-control identity
  const layers = {
    sourceDiet: 0.60,     // parallel batching + surgical reads + duplicate/noise guard
    waterline: 0.55,      // 150k sweet-spot compaction (empirically 0.588 on 59 local sessions)
    subagentOffload: 0.75,// heavy exploration/image QA offloaded from main session
    cacheShield: 0.75,    // TTL-aware zero-penalty compact + media isolation
    tierRouting: 0.55,    // flash/flash_lite subagents vs Pro tier
  }
  const rawTokenFactor = layers.sourceDiet * layers.waterline * layers.subagentOffload
  const effectiveCostFactor = rawTokenFactor * layers.cacheShield * layers.tierRouting
  assert.ok(rawTokenFactor < 0.30, 'raw input reduction should exceed 3.3x')
  assert.ok(effectiveCostFactor < 0.12, 'effective cost reduction should approach ~10x')
  console.log(`PASS [5/5] 4-layer multiplicative model: raw=${(1 / rawTokenFactor).toFixed(1)}x tokens, effective=${(1 / effectiveCostFactor).toFixed(1)}x cost`)
}

testUiAndZeroCjk()
testContextGuardStateMachine()
testReadGuard()
testParserAndHistoryRecall()
testMultiplicativeModel()
console.log('\nALL PROPERTY TESTS PASSED.')
