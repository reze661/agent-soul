// Native DSH host plugin for agent-soul (zero dependency on dsh-fish-soul).
// 1) Mounts per-preset systemPrompt injection (core + state + working_mind + P2 hints)
// 2) Registers 4 read-only soul tools (soul_recall, soul_state, soul_core, soul_meme)
// 3) Registers same-origin /api/agent-soul/* HTTP routes so DSH's native Settings panel
//    renders a full visual dashboard without CORS issues.
import { defineTool } from './toolkit.mjs'
import { clip, consoleUrl, coreBlocks, guardUrl, memorydUrl, p2Hint, recallMemories, reqJson, stateHint } from './api-client.js'
import { config, injectionText, refresh } from './inject.js'

export const name = 'agent-soul-memory-adapter'
export const inject = ['tools', 'webServer']

function sendJson(res, status, body) {
  const s = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s) })
  res.end(s)
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function extractQueryText(payload, agent) {
  const fromContent = (c) => {
    if (typeof c === 'string') return c
    if (Array.isArray(c)) return c.map((p) => (typeof p === 'string' ? p : String(p?.text || ''))).join(' ')
    return ''
  }
  for (const cand of [
    payload?.text,
    payload?.message?.text,
    fromContent(payload?.message?.content),
    fromContent(payload?.content),
    fromContent(agent?.session?.messages?.at(-1)?.content),
  ]) {
    const clean = String(cand ?? '').replace(/\s+/g, ' ').trim()
    if (clean) return clean.slice(0, 240)
  }
  return ''
}

function presetOf(ctx, agent) {
  try {
    const svc = ctx?.get?.('agentPresets') ?? ctx?.agentPresets
    if (svc) {
      const bound = svc.composedPreset?.(agent?.ctx)
      if (typeof bound === 'string' && bound) return bound
      const recorded = svc.presetForSession?.(agent?.session)
      if (typeof recorded === 'string' && recorded) return recorded
    }
  } catch { /* ignore */ }
  return agent?.session?.header?.agentPreset || null
}

export function mountWebRoutes(ctx) {
  const ws = ctx?.webServer
  if (!ws || typeof ws.register !== 'function') return false
  ws.register({
    kind: 'prefix',
    path: '/api/agent-soul',
    handler: async (req, res) => {
      const fullUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
      const route = fullUrl.pathname.replace(/^\/api\/agent-soul/, '') || '/'
      const md = memorydUrl()
      const gp = guardUrl()
      try {
        if (route === '/status' && req.method === 'GET') {
          const [memoryd, stats, state, stateRaw, mind, guard, budget, stop] = await Promise.all([
            reqJson(md, '/health').then((r) => r.ok ? r.data : null).catch(() => null),
            reqJson(md, '/stats').then((r) => r.ok ? r.data : null).catch(() => null),
            reqJson(md, '/state/hint').then((r) => r.ok ? r.data : null).catch(() => null),
            reqJson(md, '/state').then((r) => r.ok ? r.data : null).catch(() => null),
            reqJson(md, '/mind/hint').then((r) => r.ok ? r.data : null).catch(() => null),
            reqJson(gp, '/health').then((r) => r.ok ? r.data : null).catch(() => null),
            reqJson(gp, '/v1/brain/budget').then((r) => r.ok ? r.data : null).catch(() => null),
            reqJson(gp, '/v1/brain/stop').then((r) => r.ok ? r.data : null).catch(() => null),
          ])
          return sendJson(res, 200, { ok: true, memorydUrl: md, guardUrl: gp, consoleUrl: consoleUrl(), preset: config().preset, memoryd, stats, state, stateRaw, mind, guard, budget, stop })
        }
        if (route === '/memories' && req.method === 'GET') {
          const r = await reqJson(md, `/memories${fullUrl.search}`)
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/remember' && req.method === 'POST') {
          const b = await readBody(req)
          const r = await reqJson(md, '/remember', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/forget' && req.method === 'POST') {
          const b = await readBody(req)
          const r = await reqJson(md, '/forget', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/core' && req.method === 'GET') {
          const r = await reqJson(md, '/core')
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route.startsWith('/core/') && req.method === 'POST') {
          const b = await readBody(req)
          const r = await reqJson(md, route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/open_loops' && req.method === 'GET') {
          const r = await reqJson(md, `/open_loops${fullUrl.search}`)
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route.startsWith('/open_loops') && req.method === 'POST') {
          const b = await readBody(req)
          const r = await reqJson(md, route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/p2/stats' && req.method === 'GET') {
          const r = await reqJson(md, '/p2/stats')
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/p2/hint' && req.method === 'GET') {
          const r = await reqJson(md, `/p2/hint${fullUrl.search}`)
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/p2/import' && req.method === 'POST') {
          const b = await readBody(req)
          const r = await reqJson(md, '/p2/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }, 30000)
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/guard/test' && req.method === 'POST') {
          const r = await reqJson(gp, '/v1/brain/test', { method: 'POST' }, 20000)
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/guard/stop' && req.method === 'POST') {
          const b = await readBody(req).catch(() => ({}))
          const r = await reqJson(gp, '/v1/brain/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/backups' && req.method === 'GET') {
          const r = await reqJson(md, '/backups')
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/backups' && req.method === 'POST') {
          const r = await reqJson(md, '/backups', { method: 'POST' }, 30000)
          return sendJson(res, r.status, r.data ?? {})
        }
        if (route === '/integrations' && req.method === 'GET') {
          try {
            const [{ loadConfig }, { buildIntegrations }] = await Promise.all([
              import('../shared/config.mjs'),
              import('../shared/installers.mjs'),
            ])
            return sendJson(res, 200, { ok: true, items: buildIntegrations(loadConfig()) })
          } catch {
            return sendJson(res, 200, {
              ok: true,
              items: [
                { id: 'dsh', name: 'DSH (DeepSeek Harness)', mode: '原生插件（当前已加载）', recommended: true, command: `SOUL_MEMORYD_URL=${md} SOUL_GUARD_URL=${gp}` },
                { id: 'mcp', name: '通用 MCP 客户端', mode: 'stdio JSON-RPC 2.0', recommended: false, command: 'node --no-warnings <agent-soul>/bin/agent-soul.mjs mcp' },
              ],
            })
          }
        }
        return sendJson(res, 404, { ok: false, error: `unknown_route:${route}` })
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: String(err?.message || err) })
      }
    },
  })
  return true
}

export function apply(ctx) {
  try { mountWebRoutes(ctx) } catch { /* host lacks webServer */ }

  const injected = (globalThis[Symbol.for('agent-soul.dsh.injected')] ??= new WeakSet())
  const bySession = new Map()

  const mount = (agent, knownPreset = null) => {
    if (!agent || injected.has(agent)) return false
    const want = String(config().preset)
    const got = knownPreset ?? presetOf(ctx, agent)
    if (got !== want) return false
    const agentCtx = agent?.ctx
    if (typeof agentCtx?.systemPrompt?.section !== 'function' || typeof agentCtx?.effect !== 'function') return false
    agentCtx.effect(() => agentCtx.systemPrompt.section({
      name: 'agent-soul-memory-inject',
      order: 89600,
      interpolate: false,
      text: () => {
        void refresh().catch(() => {})
        return injectionText()
      },
    }), 'agent-soul: core + state + mind + p2')
    injected.add(agent)
    void refresh({ force: true }).catch(() => {})
    return true
  }

  try {
    ctx.on('agent/created', async (payload) => {
      const agent = payload?.agent
      if (!agent) return
      const sid = String(agent?.session?.id ?? '')
      if (sid) bySession.set(sid, agent)
      if (mount(agent)) await refresh({ force: true }).catch(() => null)
    })
    ctx.on('agent/disposed', (payload) => {
      const sid = String(payload?.agent?.session?.id ?? '')
      if (sid) bySession.delete(sid)
    })
    ctx.on('session/event', (session, event) => {
      if (event?.type !== 'agent-preset/selected') return
      const sid = String(session?.id ?? event?.sessionId ?? '')
      const agent = bySession.get(sid)
      if (agent) mount(agent, String(event?.data?.agentPreset ?? ''))
    })
    ctx.on('agent/inbox/inserted', (payload) => {
      const agent = payload?.agent
      if (!agent) return
      if (!injected.has(agent)) mount(agent)
      if (!injected.has(agent)) return
      const query = extractQueryText(payload, agent)
      void refresh(query ? { query } : {}).catch(() => {})
    })
  } catch { /* host lacks event hooks */ }

  ctx.tools.register(defineTool({
    name: 'soul_recall',
    description: 'Search long-term memory with owner/group isolation.',
    parameters: {
      query: { type: 'string', required: true, description: 'What to recall.' },
      limit: { type: 'integer', required: false, description: 'Max memories (1-10, default 5).' },
    },
    async execute(args) {
      const items = await recallMemories(args.query, args.limit)
      return { count: items.length, items }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'soul_state',
    description: 'Read current inner-state tone hint.',
    parameters: {},
    async execute() { return { text: await stateHint() } },
  }))

  ctx.tools.register(defineTool({
    name: 'soul_core',
    description: 'Read core editable identity blocks.',
    parameters: {
      block: { type: 'string', required: false, description: 'Optional block id: values | about_master | self | style.' },
    },
    async execute(args) {
      const blocks = await coreBlocks(args?.block || '')
      return { text: blocks.map((b) => `${b.id}: ${clip(b.content, 200)}`).join('\n') || '(empty)' }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'soul_meme',
    description: 'Look up internet slang or memes from read-only external knowledge corpus.',
    parameters: {
      query: { type: 'string', required: true, description: 'Phrase to look up.' },
      limit: { type: 'integer', required: false, description: 'Max items (1-3, default 2).' },
    },
    async execute(args) {
      const r = await p2Hint(args.query, 'meme', 360)
      const list = (r?.meme || []).slice(0, Math.min(3, Math.max(1, Number(args?.limit) || 2)))
      return { count: list.length, text: list.map((m) => m.summary).join('\n') || '(no hit)' }
    },
  }))
}
