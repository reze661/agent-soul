// Visual Soul Console HTTP server for agent-soul (zero runtime dependencies).
// Serves the Chinese 7-tab management dashboard and proxies API calls to core-memoryd & guard-proxy.
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { ensureDataDirs, loadConfig } from '../../shared/config.mjs'
import { buildIntegrations } from '../../shared/installers.mjs'
import { SoulOrchestrator } from '../core-protocol/index.mjs'
import { renderConsoleHtml } from './ui.mjs'

function sendJson(res, code, obj) {
  const s = JSON.stringify(obj)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s) })
  res.end(s)
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
  return res.ok ? await res.json() : null
}

async function proxyJson(res, url, init = {}, timeoutMs = 15000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), ...init })
  const data = await r.json().catch(() => ({}))
  return sendJson(res, r.status, data)
}

export function createWebUiServer(cfg = null, opts = {}) {
  const appCfg = cfg ?? loadConfig()
  ensureDataDirs(appCfg)
  const orchestrator = opts.orchestrator ?? new SoulOrchestrator(appCfg, opts)
  const memorydUrl = orchestrator.memorydUrl
  const guardUrl = orchestrator.guardUrl
  const ownerId = appCfg.persona?.ownerId || 'user:owner'
  const channelId = 'webui:local'

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${appCfg.ports.webUi}`)
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        const html = renderConsoleHtml(appCfg.persona?.name)
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': Buffer.byteLength(html) })
        return res.end(html)
      }
      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, { ok: true, name: 'agent-soul-console', pid: process.pid })
      }
      if (req.method === 'GET' && url.pathname === '/api/status') {
        const [memoryd, stats, state, stateRaw, mind, guard, budget, stop] = await Promise.all([
          getJson(`${memorydUrl}/health`).catch(() => null),
          getJson(`${memorydUrl}/stats`).catch(() => null),
          getJson(`${memorydUrl}/state/hint`).catch(() => null),
          getJson(`${memorydUrl}/state`).catch(() => null),
          getJson(`${memorydUrl}/mind/hint`).catch(() => null),
          getJson(`${guardUrl}/health`).catch(() => null),
          getJson(`${guardUrl}/v1/brain/budget`).catch(() => null),
          getJson(`${guardUrl}/v1/brain/stop`).catch(() => null),
        ])
        return sendJson(res, 200, { memoryd, stats, state, stateRaw, mind, guard, budget, stop })
      }

      // ── Memories ────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/memories') {
        return await proxyJson(res, `${memorydUrl}/memories${url.search}`)
      }
      if (req.method === 'POST' && url.pathname === '/api/remember') {
        const b = await readBody(req)
        return await proxyJson(res, `${memorydUrl}/remember`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ content: b.content, kind: b.kind || 'fact', visibility: b.visibility || 'normal', ownerId: b.ownerId || ownerId }),
        })
      }
      if (req.method === 'POST' && url.pathname === '/api/recall') {
        const b = await readBody(req)
        return await proxyJson(res, `${memorydUrl}/recall`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: b.query, ownerId: b.ownerId || ownerId, group: b.group === true, topK: b.topK ?? 6 }),
        })
      }
      if (req.method === 'POST' && url.pathname === '/api/forget') {
        const b = await readBody(req)
        return await proxyJson(res, `${memorydUrl}/forget`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(b),
        })
      }

      // ── Core blocks ─────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/core') {
        return await proxyJson(res, `${memorydUrl}/core`)
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/core/')) {
        const sub = url.pathname.slice('/api/core'.length)
        const b = await readBody(req)
        return await proxyJson(res, `${memorydUrl}/core${sub}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(b),
        })
      }

      // ── Open loops ──────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/open_loops') {
        return await proxyJson(res, `${memorydUrl}/open_loops${url.search}`)
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/open_loops')) {
        const sub = url.pathname.slice('/api/open_loops'.length)
        const b = await readBody(req)
        return await proxyJson(res, `${memorydUrl}/open_loops${sub}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(b),
        })
      }

      // ── P2 Corpus & Hint ────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/p2') {
        const q = url.searchParams.get('q') || ''
        const mode = url.searchParams.get('mode') || 'both'
        return await proxyJson(res, `${memorydUrl}/p2/hint?${new URLSearchParams({ q, mode })}`)
      }
      if (req.method === 'GET' && url.pathname === '/api/p2/stats') {
        return await proxyJson(res, `${memorydUrl}/p2/stats`)
      }
      if (req.method === 'POST' && url.pathname === '/api/p2/import') {
        const b = await readBody(req)
        return await proxyJson(res, `${memorydUrl}/p2/import`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(b),
        }, 30000)
      }

      // ── Guard Proxy Controls ────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/guard/test') {
        return await proxyJson(res, `${guardUrl}/v1/brain/test`, { method: 'POST' }, 20000)
      }
      if (req.method === 'POST' && url.pathname === '/api/guard/stop') {
        const b = await readBody(req).catch(() => ({}))
        return await proxyJson(res, `${guardUrl}/v1/brain/stop`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(b),
        })
      }

      // ── Harness Integrations ────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/integrations') {
        return sendJson(res, 200, { ok: true, items: buildIntegrations(appCfg) })
      }

      // ── Backups ─────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/backups') {
        return await proxyJson(res, `${memorydUrl}/backups`)
      }
      if (req.method === 'POST' && url.pathname === '/api/backups') {
        return await proxyJson(res, `${memorydUrl}/backups`, { method: 'POST' }, 30000)
      }

      // ── Debug Sandbox (compatibility) ───────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/history') {
        const items = orchestrator.archive.recent(channelId, 40)
        return sendJson(res, 200, { items })
      }
      if (req.method === 'POST' && url.pathname === '/api/chat') {
        const b = await readBody(req)
        const out = await orchestrator.handle({
          channel: 'webui',
          channelId: b.isGroup ? 'webui:group' : channelId,
          userId: b.userId || ownerId,
          who: appCfg.persona?.ownerName || 'Owner',
          isGroup: b.isGroup === true,
          text: b.text,
        })
        return sendJson(res, 200, out)
      }
      return sendJson(res, 404, { error: 'not_found' })
    } catch (err) {
      return sendJson(res, 500, { error: 'internal', message: String(err?.message || err) })
    }
  })

  return { server, orchestrator, cfg: appCfg }
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const cfg = loadConfig()
  const { server } = createWebUiServer(cfg)
  const host = process.env.SOUL_WEBUI_HOST || cfg.channels?.webUi?.host || '127.0.0.1'
  const port = Number(process.env.SOUL_WEBUI_PORT || cfg.ports.webUi || 8780)
  server.listen(port, host, () => {
    console.log(`agent-soul console listening on http://${host}:${port}`)
  })
}
