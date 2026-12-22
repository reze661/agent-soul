// Unified channel protocol for agent-soul ("our own lightweight shell").
// Any channel (CLI, WebUI, OneBot 11 QQ, Discord, Telegram, custom webhook) normalizes
// incoming messages into InboundEvent and receives OutboundAction from SoulOrchestrator.
import { loadConfig } from '../../shared/config.mjs'
import { ChatArchive } from '../archive/index.mjs'

/**
 * @typedef {object} InboundEvent
 * @property {string} channel       e.g. 'webui' | 'cli' | 'onebot' | 'custom'
 * @property {string} channelId     conversation/room id (e.g. 'webui:local' | 'qq:group:123')
 * @property {string} userId        trusted sender identity
 * @property {string} [who]         display name
 * @property {boolean} [isGroup]    true for group chats (excludes private memories)
 * @property {string} text          normalized plain text
 * @property {number} [at]          timestamp ms
 */

/**
 * @typedef {object} OutboundAction
 * @property {boolean} ok
 * @property {string} reply
 * @property {string} mode          'llm' | 'stopped' | 'offline_preview' | 'error' | 'degraded'
 * @property {object} context       summary of soul layers injected into this turn
 * @property {number} latencyMs
 */

async function fetchJson(url, init = {}, timeoutMs = 5000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), ...init })
  const body = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, body }
}

function clip(s, n) {
  const clean = String(s ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > n ? `${clean.slice(0, n - 1)}…` : clean
}

export class SoulOrchestrator {
  constructor(cfg = null, { archive = null, memorydUrl = null, guardUrl = null } = {}) {
    this.cfg = cfg ?? loadConfig()
    this.memorydUrl = String(memorydUrl || process.env.SOUL_MEMORYD_URL || `http://127.0.0.1:${this.cfg.ports.memoryd}`).replace(/\/+$/, '')
    this.guardUrl = String(guardUrl || process.env.SOUL_GUARD_URL || `http://127.0.0.1:${this.cfg.ports.guardProxy}`).replace(/\/+$/, '')
    this.archive = archive ?? new ChatArchive(this.cfg.paths.archiveDb, { memorydUrl: this.memorydUrl })
    this.ownsArchive = archive === null
  }

  async assembleContext(ev) {
    const query = String(ev.text || '').trim()
    const ownerId = ev.userId || this.cfg.persona?.ownerId || 'user:owner'
    const isGroup = ev.isGroup === true
    const memBudget = Number(this.cfg.memory?.charBudget) || 520
    const mindBudget = Number(this.cfg.memory?.mindBudget) || 320
    const p2Budget = Number(this.cfg.p2?.maxChars) || 420

    const [coreRes, stateRes, mindRes, p2Res, recallRes] = await Promise.all([
      fetchJson(`${this.memorydUrl}/core`).catch(() => ({ ok: false })),
      fetchJson(`${this.memorydUrl}/state/hint`).catch(() => ({ ok: false })),
      this.cfg.memory?.mindEnabled !== false
        ? fetchJson(`${this.memorydUrl}/mind/hint?maxChars=${mindBudget}`).catch(() => ({ ok: false }))
        : Promise.resolve({ ok: false }),
      this.cfg.p2?.enabled === true
        ? fetchJson(`${this.memorydUrl}/p2/hint?${new URLSearchParams({ q: query, mode: 'both', maxChars: String(p2Budget) })}`).catch(() => ({ ok: false }))
        : Promise.resolve({ ok: false }),
      query
        ? fetchJson(`${this.memorydUrl}/recall`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query, ownerId, group: isGroup, topK: 5 }),
        }).catch(() => ({ ok: false }))
        : Promise.resolve({ ok: false }),
    ])

    const blocks = coreRes.ok && Array.isArray(coreRes.body?.blocks) ? coreRes.body.blocks : []
    const coreText = blocks.map((b) => `[${b.title}] ${clip(b.content, 160)}`).join('\n')
    const stateText = stateRes.ok && stateRes.body?.text ? String(stateRes.body.text) : ''
    const mindText = mindRes.ok && mindRes.body?.text ? String(mindRes.body.text) : ''
    const p2Text = p2Res.ok && p2Res.body?.text ? String(p2Res.body.text) : ''
    const p2Skipped = p2Res.ok ? (p2Res.body?.skipped ?? null) : 'unavailable'
    const hits = recallRes.ok && Array.isArray(recallRes.body?.hits) ? recallRes.body.hits : []

    let memText = ''
    if (hits.length) {
      const lines = hits.map((h) => `- (${h.kind}) ${clip(h.content, 120)}`)
      memText = clip(`[相关记忆]\n${lines.join('\n')}`, memBudget)
    }

    const sections = [
      this.cfg.persona?.rolePrompt || 'You are a grounded, concise AI agent with persistent memory.',
      coreText,
      stateText,
      mindText,
      memText,
      p2Text,
    ].filter(Boolean)

    return {
      systemPrompt: sections.join('\n\n'),
      summary: {
        coreBlocks: blocks.length,
        hasState: Boolean(stateText),
        hasMind: Boolean(mindText),
        memoryHits: hits.length,
        p2Active: Boolean(p2Text),
        p2Skipped,
        p2Chars: p2Text.length,
      },
      details: { stateText, mindText, memHits: hits, p2Text },
    }
  }

  /** @param {InboundEvent} ev @returns {Promise<OutboundAction>} */
  async handle(ev) {
    const t0 = Date.now()
    const text = String(ev?.text ?? '').trim()
    const channelId = String(ev?.channelId || `${ev?.channel || 'local'}:default`)
    const channel = String(ev?.channel || 'local')
    const userId = String(ev?.userId || this.cfg.persona?.ownerId || 'user:owner')
    const who = String(ev?.who || userId)
    const isGroup = ev?.isGroup === true

    if (!text) {
      return { ok: false, reply: '', mode: 'error', context: {}, latencyMs: Date.now() - t0 }
    }

    // 1. Archive inbound message first and mirror to core-memoryd raw_messages.
    await this.archive.append({ channelId, channel, userId, who, isSelf: false, content: text, at: ev.at || Date.now() })

    // 2. Check STOP kill-switch before spending any recall/LLM effort.
    const stopRes = await fetchJson(`${this.guardUrl}/v1/brain/stop`).catch(() => ({ ok: false }))
    if (stopRes.ok && stopRes.body?.stopped) {
      return {
        ok: true,
        reply: 'Emergency stop is active (STOP file present).',
        mode: 'stopped',
        context: { stopped: true },
        latencyMs: Date.now() - t0,
      }
    }

    // 3. Assemble isolated memory/core/state/mind/P2 context.
    const ctx = await this.assembleContext({ ...ev, channelId, channel, userId, isGroup, text })

    // 4. Build short conversation window from local archive.
    const recent = this.archive.recent(channelId, 12)
    const messages = [
      { role: 'system', content: ctx.systemPrompt },
      ...recent.map((r) => ({ role: r.is_self ? 'assistant' : 'user', content: r.content })),
    ]

    // 5. Route completion through guard-proxy (enforces STOP phrases, budget cap, usage accounting).
    const llmRes = await fetchJson(`${this.guardUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: this.cfg.llm?.model || undefined, messages, stream: false }),
    }, Number(this.cfg.llm?.timeoutMs || 60_000)).catch((err) => ({ ok: false, status: 0, body: { error: { message: String(err?.message || err) } } }))

    let reply = ''
    let mode = 'llm'
    if (llmRes.ok && llmRes.body?.choices?.[0]?.message?.content) {
      reply = String(llmRes.body.choices[0].message.content)
      if (llmRes.body?.guard?.stopped) mode = 'stopped'
      else if (llmRes.body?.guard?.mode === 'degraded') mode = 'degraded'
    } else if (llmRes.status === 503 && llmRes.body?.error?.type === 'upstream_unconfigured') {
      mode = 'offline_preview'
      reply = [
        `[Offline preview — LLM not configured yet]`,
        `Set LLM_BASE_URL, LLM_MODEL, LLM_API_KEY in .env to enable live replies.`,
        `Context assembled: core=${ctx.summary.coreBlocks}, memoryHits=${ctx.summary.memoryHits}, state=${ctx.summary.hasState}, mind=${ctx.summary.hasMind}, p2=${ctx.summary.p2Active} (${ctx.summary.p2Skipped || 'hit'}).`,
      ].join('\n')
    } else {
      mode = 'error'
      reply = `Guard proxy error (${llmRes.status}): ${llmRes.body?.error?.message || 'upstream unreachable'}`
    }

    // 6. Archive assistant reply (unless STOP blocked the turn).
    if (mode !== 'stopped' && mode !== 'error' && reply) {
      await this.archive.append({
        channelId,
        channel,
        userId: 'self',
        who: this.cfg.persona?.name || 'SoulAgent',
        isSelf: true,
        content: reply,
        at: Date.now(),
      })
    }

    return {
      ok: mode !== 'error',
      reply,
      mode,
      context: ctx.summary,
      details: ctx.details,
      latencyMs: Date.now() - t0,
    }
  }

  close() {
    if (this.ownsArchive) this.archive.close()
  }
}
