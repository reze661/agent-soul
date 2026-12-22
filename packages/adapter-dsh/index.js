// Optional thin DSH adapter for agent-soul (zero dependency on any specific third-party chat plugin).
// Connects DSH agent presets to agent-soul core-memoryd via HTTP API.
import { defineTool } from './toolkit.mjs'
import { clip, coreBlocks, p2Hint, recallMemories, stateHint } from './client.js'
import { config, injectionText, refresh } from './inject.js'

export const name = 'agent-soul-memory'
export const inject = ['tools']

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

export function apply(ctx) {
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
