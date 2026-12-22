// HTTP client for agent-soul core-memoryd (configurable via SOUL_MEMORYD_URL).
export function memorydUrl() {
  return String(process.env.SOUL_MEMORYD_URL || 'http://127.0.0.1:8731').replace(/\/+$/, '')
}

export function clip(s, n) {
  const clean = String(s ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > n ? `${clean.slice(0, n - 1)}…` : clean
}

async function reqJson(path, init = {}, timeoutMs = 5000) {
  const res = await fetch(`${memorydUrl()}${path}`, { signal: AbortSignal.timeout(timeoutMs), ...init })
  if (!res.ok) return null
  return await res.json().catch(() => null)
}

export async function recallMemories(query, limit = 5, opts = {}) {
  const body = await reqJson('/recall', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: String(query ?? ''),
      topK: Math.min(10, Math.max(1, Number(limit) || 5)),
      ownerId: opts.ownerId,
      group: opts.group === true,
    }),
  })
  return (body?.hits || []).map((h) => ({ id: h.id, content: clip(h.content, 200), at: h.createdAt }))
}

export async function stateHint() {
  const body = await reqJson('/state/hint')
  return String(body?.text || '')
}

export async function mindHint(maxChars = 320) {
  const body = await reqJson(`/mind/hint?maxChars=${Number(maxChars) || 320}`)
  return String(body?.text || '')
}

export async function coreBlocks(onlyId = '') {
  const body = await reqJson('/core')
  const blocks = body?.blocks || []
  return onlyId ? blocks.filter((b) => b.id === onlyId) : blocks
}

export async function p2Hint(query, mode = 'both', maxChars = 420) {
  const qs = new URLSearchParams({ q: String(query ?? ''), mode, maxChars: String(Number(maxChars) || 420) })
  return await reqJson(`/p2/hint?${qs.toString()}`)
}
