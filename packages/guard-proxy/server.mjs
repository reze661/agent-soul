// Standalone OpenAI-compatible guard proxy for agent-soul:
//   1) STOP file kill-switch + inbound emergency stop phrases (0 upstream LLM calls)
//   2) Daily token budget cap with `countCachedTokens: false` (degrade or block)
//   3) Outbound cooldown gate for autonomous messaging
import { createServer } from 'node:http'
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ensureDataDirs, loadConfig, readApiKey } from '../shared/config.mjs'
import { isStopped, stopInfo, matchInbound, triggerStop } from './stop.mjs'
import { budgetStatus, recordUsage, allowOutbound } from './budget.mjs'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
}

function sendJson(res, status, obj) {
  const s = JSON.stringify(obj)
  res.writeHead(status, { ...CORS, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s) })
  res.end(s)
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function makeBudgetCfgFile(cfg) {
  const f = `${cfg.paths.dataDir}/guard-budget-runtime.json`
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, JSON.stringify({
    version: 1,
    dailyTokens: cfg.guard?.dailyTokenCap ?? 2_000_000,
    countCachedTokens: cfg.guard?.countCachedTokens === true,
    cooldown: { defaultMinIntervalMs: cfg.guard?.outboundCooldownMs ?? 30_000, perChannel: {} },
    stop: { phrases: cfg.guard?.stopPhrases ?? ['STOP', '急停', '紧急停止'] },
  }, null, 2), 'utf8')
  return f
}

export function createGuardProxyServer(cfg = null, embedded = null) {
  const appCfg = cfg ?? loadConfig()
  ensureDataDirs(appCfg)
  const stopFile = appCfg.paths.stopFile
  const statePath = appCfg.paths.budgetState
  const budgetCfgPath = makeBudgetCfgFile(appCfg)
  const logFile = appCfg.paths.guardLog
  const phrases = appCfg.guard?.stopPhrases ?? ['STOP', '急停', '紧急停止']
  const overLimit = embedded ? 'block' : process.env.GUARD_PROXY_OVER_LIMIT || appCfg.guard?.overLimit || 'degrade'
  const timeout=ms=>embedded ? AbortSignal.any([embedded.signal,AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms)
  const budgetOpts = { configPath: budgetCfgPath, statePath, stopFile }
  let served = 0, modelResult = 'untried'
  let last = null

  const logRow = (row) => {
    try { appendFileSync(logFile, JSON.stringify({ ts: Date.now(), ...row }) + '\n') } catch { /* ignore */ }
  }

  const server = createServer(async (req, res) => {
    let url
    try { url = new URL(req.url || '/', `http://127.0.0.1:${appCfg.ports.guardProxy}`) } catch {return sendJson(res,400,{ok:false})}
    if (embedded) {
      if (embedded.signal.aborted || !url.pathname.startsWith(embedded.prefix+'/') || req.headers.origin) return sendJson(res,404,{ok:false})
      url.pathname=url.pathname.slice(embedded.prefix.length)
      const request=req.method+' '+url.pathname
      if (!['GET /v1/brain/stop','POST /v1/brain/outbound-gate','POST /v1/chat/completions'].includes(request)) return sendJson(res,404,{ok:false})
    }
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end() }

    if (req.method === 'GET' && url.pathname === '/health') {
      const budget = budgetStatus(Date.now(), budgetOpts)
      const stop = stopInfo(stopFile)
      return sendJson(res, 200, {
        ok: true,
        name: 'agent-soul-guard-proxy',
        pid: process.pid,
        served,
        budget,
        stop,
        upstream: {
          baseURL: appCfg.llm?.baseURL || '',
          model: appCfg.llm?.model || '',
          hasKey: Boolean(readApiKey(appCfg.llm?.apiKeyEnv || 'LLM_API_KEY')),
        },
        last,
      })
    }

    if (req.method === 'GET' && url.pathname === '/v1/brain/stop') {
      return sendJson(res, 200, stopInfo(stopFile))
    }

    // Trigger emergency STOP locally (intentional design: NO remote resume endpoint — delete data/STOP manually).
    if (req.method === 'POST' && url.pathname === '/v1/brain/stop') {
      const body = await readBody(req).catch(() => ({}))
      const info = triggerStop(String(body.reason || 'console_manual'), { source: 'console_ui' }, stopFile)
      logRow({ event: 'manual_stop', reason: body.reason || 'console_manual' })
      return sendJson(res, 200, info)
    }

    if (req.method === 'POST' && url.pathname === '/v1/brain/test') {
      const upstreamBase = String(appCfg.llm?.baseURL || process.env.LLM_BASE_URL || '').replace(/\/+$/, '')
      const model = String(appCfg.llm?.model || process.env.LLM_MODEL || '')
      const apiKey = embedded ? embedded.key : readApiKey(appCfg.llm?.apiKeyEnv || 'LLM_API_KEY')
      if (!upstreamBase || !apiKey) {
        return sendJson(res, 200, { ok: false, configured: false, error: 'LLM_BASE_URL 或 LLM_API_KEY 未配置（当前为离线预览模式）' })
      }
      const t0 = Date.now()
      try {
        const r = await fetch(`${upstreamBase}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 16, stream: false }),
          signal: AbortSignal.timeout(15_000),
        })
        const data = await r.json().catch(() => null)
        return sendJson(res, 200, {
          ok: r.ok,
          configured: true,
          status: r.status,
          model: data?.model || model,
          latencyMs: Date.now() - t0,
          usage: data?.usage ?? null,
          error: r.ok ? null : (data?.error?.message || `HTTP ${r.status}`),
        })
      } catch (err) {
        return sendJson(res, 200, { ok: false, configured: true, latencyMs: Date.now() - t0, error: String(err?.message || err) })
      }
    }

    if (req.method === 'GET' && url.pathname === '/v1/brain/budget') {
      return sendJson(res, 200, budgetStatus(Date.now(), budgetOpts))
    }

    if (req.method === 'POST' && url.pathname === '/v1/brain/outbound-gate') {
      const body = await readBody(req).catch(() => ({}))
      const channelKey = `${String(body.channel || 'default')}:${String(body.target || 'default')}`
      // An authenticated inbound turn is already deduplicated. Only unsolicited
      // messages consume the proactive cooldown. Both paths honor budget and STOP.
      const out = embedded && body.reply===true
        ? {allowed:!isStopped(stopFile) && !budgetStatus(Date.now(),budgetOpts).degraded}
        : allowOutbound(channelKey, Date.now(), budgetOpts)
      return sendJson(res, 200, out)
    }

    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      const t0 = Date.now()
      const body = await readBody(req).catch(() => null)
      if (!body || !Array.isArray(body.messages)) {
        return sendJson(res, 400, { error: { message: 'messages array required', type: 'invalid_request_error' } })
      }
      const hitPhrase = matchInbound(body.messages, phrases)
      if (hitPhrase) {
        triggerStop('inbound_phrase', { phrase: hitPhrase }, stopFile)
      }
      if (isStopped(stopFile)) {
        logRow({ event: 'stopped', ms: Date.now() - t0 })
        const replyText = 'Emergency stop is active (STOP file present). Upstream LLM was not called.'
        if (body.stream) {
          res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream; charset=utf-8' })
          res.write(`data: ${JSON.stringify({ id: 'stop', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: replyText }, finish_reason: null }] })}\n\n`)
          res.write(`data: ${JSON.stringify({ id: 'stop', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`)
          res.write('data: [DONE]\n\n')
          return res.end()
        }
        return sendJson(res, 200, {
          id: 'guard-stop',
          object: 'chat.completion',
          model: body.model || appCfg.llm?.model || 'stopped',
          choices: [{ index: 0, message: { role: 'assistant', content: replyText }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          guard: { stopped: true },
        })
      }

      const b = budgetStatus(Date.now(), budgetOpts)
      const payload = { ...body }
      let guardMode = 'ok'
      if (b.degraded) {
        if (overLimit === 'block') {
          logRow({ event: 'budget_blocked', used: b.used, cap: b.cap })
          return sendJson(res, 429, { error: { message: 'Daily token budget exhausted', type: 'budget_degraded' } })
        }
        guardMode = 'degraded'
        delete payload.tools
        delete payload.tool_choice
      }

      const upstreamBase = String(appCfg.llm?.baseURL || process.env.LLM_BASE_URL || '').replace(/\/+$/, '')
      const apiKey = embedded ? embedded.key : readApiKey(appCfg.llm?.apiKeyEnv || 'LLM_API_KEY')
      if (!upstreamBase || !apiKey) {
        return sendJson(res, 503, { error: { message: 'Upstream LLM not configured in .env or soul.config.json', type: 'upstream_unconfigured' } })
      }
      if (!payload.model && appCfg.llm?.model) payload.model = appCfg.llm.model
      if (payload.stream) payload.stream_options = { ...(payload.stream_options || {}), include_usage: true }

      // The embedded adapter can cancel a private, ephemeral request during
      // recognition or generation. Forward cancellation, never this local header.
      const ephemeral=embedded && req.headers['x-soul-ephemeral']==='1' && !payload.stream
      const gone=ephemeral ? new AbortController() : null
      if (gone) {
        if (res.destroyed) return
        res.once('close',()=>{if (!res.writableEnded) gone.abort()})
      }
      try {
        const deadline=timeout(Number(appCfg.llm?.timeoutMs || 120_000))
        const upRes = await fetch(`${upstreamBase}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload),
          signal: gone ? AbortSignal.any([deadline,gone.signal]) : deadline, redirect:'error',
        })
        if (payload.stream && upRes.ok && upRes.body) {
          res.writeHead(upRes.status, { ...CORS, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' })
          let usage = null
          let buf = ''
          for await (const chunk of upRes.body) {
            const s = Buffer.from(chunk).toString('utf8')
            res.write(s)
            buf += s
            const lines = buf.split('\n')
            buf = lines.pop() ?? ''
            for (const line of lines) {
              if (!line.startsWith('data: ') || line.includes('[DONE]')) continue
              try {
                const j = JSON.parse(line.slice(6))
                if (j?.usage) usage = j.usage
              } catch { /* ignore partial */ }
            }
          }
          res.end()
          const after = usage ? recordUsage(usage, Date.now(), budgetOpts) : budgetStatus(Date.now(), budgetOpts)
          served++
          last = { ts: Date.now(), ms: Date.now() - t0, stream: true, usage, guardMode, usedTokens: after.used }
          logRow({ ms: last.ms, stream: true, guardMode, usedTokens: after.used, calls: after.calls })
          return
        }
        const data = await upRes.json().catch(() => null)
        if (embedded?.signal.aborted || gone?.signal.aborted) return
        const message = data?.choices?.[0]?.message
        modelResult = upRes.ok && message?.role === 'assistant' && typeof message.content === 'string' &&
          message.content.trim() ? 'responded' : 'failed'
        if (upRes.ok && data?.usage) {
          const after = recordUsage(data.usage, Date.now(), budgetOpts)
          last = { ts: Date.now(), ms: Date.now() - t0, stream: false, usage: data.usage, guardMode, usedTokens: after.used }
          logRow({ ms: last.ms, stream: false, guardMode, usedTokens: after.used, calls: after.calls })
        }
        served++
        return sendJson(res, upRes.status, data ?? { error: { message: 'empty upstream body' } })
      } catch (err) {
        if (embedded?.signal.aborted || gone?.signal.aborted) return
        modelResult = 'failed'
        logRow({ event: 'upstream_error' })
        return sendJson(res, 502, { error: { message: String(err?.message || err), type: 'upstream_error' } })
      }
    }

    return sendJson(res, 404, { error: { message: 'not_found', path: url.pathname } })
  })

  return { server, cfg: appCfg, modelResult:()=>modelResult, budgetBlocked:()=>budgetStatus(Date.now(),budgetOpts).degraded }
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const cfg = loadConfig()
  const { server } = createGuardProxyServer(cfg)
  const host = process.env.GUARD_PROXY_HOST || '127.0.0.1'
  const port = Number(process.env.GUARD_PROXY_PORT || cfg.ports.guardProxy || 8791)
  server.listen(port, host, () => {
    console.log(`agent-soul guard-proxy listening on http://${host}:${port}`)
  })
}