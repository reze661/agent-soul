// Synchronous prompt cache + async prefetcher for the native DSH adapter.
import { clip, coreBlocks, mindHint, p2Hint, stateHint } from './api-client.js'

const cache = { core: '', state: '', mind: '', p2: '', p2Skipped: null, updatedAt: 0 }
let inflight = null

export function config() {
  return {
    preset: process.env.SOUL_DSH_PRESET || 'default',
    mindEnabled: process.env.SOUL_MIND_ENABLED !== '0',
    p2Enabled: process.env.SOUL_P2_ENABLED !== '0',
    p2Budget: Number(process.env.SOUL_P2_BUDGET) || 420,
    ttlMs: Number(process.env.SOUL_PREFETCH_TTL_MS) || 30_000,
  }
}

export async function refresh({ force = false, query = '' } = {}) {
  const cfg = config()
  if (!force && !query && Date.now() - cache.updatedAt < cfg.ttlMs) return cache
  if (inflight && !query) return inflight

  inflight = (async () => {
    try {
      const [blocks, state, mind, p2] = await Promise.all([
        coreBlocks().catch(() => null),
        stateHint().catch(() => null),
        cfg.mindEnabled ? mindHint().catch(() => null) : Promise.resolve(null),
        cfg.p2Enabled && query ? p2Hint(query, 'both', cfg.p2Budget).catch(() => null) : Promise.resolve(undefined),
      ])
      if (Array.isArray(blocks) && blocks.length) {
        cache.core = blocks.map((b) => `[${b.title}] ${clip(b.content, 160)}`).join('\n')
      }
      if (typeof state === 'string') cache.state = state
      if (typeof mind === 'string') cache.mind = mind
      if (p2 !== undefined) {
        // Clear stale P2 hint cleanly on no_hit or serious-scene skip.
        cache.p2 = p2?.text ? String(p2.text) : ''
        cache.p2Skipped = p2?.skipped ?? null
      }
      cache.updatedAt = Date.now()
    } finally {
      inflight = null
    }
    return cache
  })()

  return inflight
}

export function injectionText() {
  return [cache.core, cache.state, cache.mind, cache.p2].filter(Boolean).join('\n\n')
}
