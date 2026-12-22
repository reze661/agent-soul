// Minimal OpenAI-compatible embedding client (fail-open: returns null if unconfigured or unreachable).
import { loadConfig, readApiKey } from '../shared/config.mjs'

export class Embedder {
  constructor(cfg = null) {
    const appCfg = cfg ?? loadConfig()
    this.cfg = {
      enabled: appCfg.embedding?.enabled === true && Boolean(appCfg.embedding?.baseURL),
      baseURL: appCfg.embedding?.baseURL || '',
      model: appCfg.embedding?.model || 'text-embedding-3-small',
      apiKeyEnv: appCfg.embedding?.apiKeyEnv || 'EMBEDDING_API_KEY',
      timeoutMs: Number(appCfg.embedding?.timeoutMs || 5000),
    }
    this.cache = new Map()
    this.calls = 0
  }

  async embed(text, { useCache = true } = {}) {
    if (!this.cfg.enabled || !this.cfg.baseURL) return null
    const apiKey = readApiKey(this.cfg.apiKeyEnv)
    if (!apiKey) return null
    const key = `${this.cfg.model}\0${text}`
    if (useCache && this.cache.has(key)) return this.cache.get(key)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), this.cfg.timeoutMs)
    try {
      const res = await fetch(`${this.cfg.baseURL.replace(/\/+$/, '')}/embeddings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: this.cfg.model, input: [text] }),
        signal: ctl.signal,
      })
      if (!res.ok) return null
      const data = await res.json()
      const vec = data?.data?.[0]?.embedding
      if (!Array.isArray(vec)) return null
      this.calls++
      if (useCache) this.cache.set(key, vec)
      return vec
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}

export function cosine(a, b) {
  const n = Math.min(a.length, b.length)
  let s = 0
  for (let i = 0; i < n; i++) s += a[i] * b[i]
  return s
}

export function blobToArray(blob) {
  const buf = Buffer.from(blob)
  const f32 = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4)
  return Array.from(f32)
}
