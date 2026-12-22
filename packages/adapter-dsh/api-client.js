// HTTP client for agent-soul core-memoryd & guard-proxy (configured via env or defaults).
export function memorydUrl() {
  return String(process.env.SOUL_MEMORYD_URL || 'http://127.0.0.1:8731').replace(/\/+$/, '')
}

export function guardUrl() {
  return String(process.env.SOUL_GUARD_URL || 'http://127.0.0.1:8791').replace(/\/+$/, '')
}

export function consoleUrl() {
  return String(process.env.SOUL_CONSOLE_URL || 'http://127.0.0.1:8780').replace(/\/+$/, '')
}

export function clip(s, n) {
  const clean = String(s ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > n ? `${clean.slice(0, n - 1)}…` : clean
}

export async function reqJson(base, path, init = {}, timeoutMs = 6000) {
  const res = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(timeoutMs), ...init })
  const data = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, data }
}

export async function recallMemories(query, limit = 5, opts = {}) {
  const { ok, data } = await reqJson(memorydUrl(), '/recall', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: String(query ?? ''),
      topK: Math.min(10, Math.max(1, Number(limit) || 5)),
      ownerId: opts.ownerId,
      group: opts.group === true,
    }),
  })
  if (!ok) return []
  return (data?.hits || []).map((h) => ({ id: h.id, content: clip(h.content, 200), at: h.createdAt }))
}

export async function stateHint() {
  const { ok, data } = await reqJson(memorydUrl(), '/state/hint')
  return ok ? String(data?.text || '') : ''
}

export async function mindHint(maxChars = 320) {
  const { ok, data } = await reqJson(memorydUrl(), `/mind/hint?maxChars=${Number(maxChars) || 320}`)
  return ok ? String(data?.text || '') : ''
}

export async function coreBlocks(onlyId = '') {
  const { ok, data } = await reqJson(memorydUrl(), '/core')
  if (!ok) return []
  const blocks = data?.blocks || []
  return onlyId ? blocks.filter((b) => b.id === onlyId) : blocks
}

export async function p2Hint(query, mode = 'both', maxChars = 420) {
  const qs = new URLSearchParams({ q: String(query ?? ''), mode, maxChars: String(Number(maxChars) || 420) })
  const { ok, data } = await reqJson(memorydUrl(), `/p2/hint?${qs.toString()}`)
  return ok ? data : null
}
