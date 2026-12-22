// Minimal OpenAI-compatible chat client driven by soul.config.json / .env.
import { loadConfig, readApiKey } from '../shared/config.mjs'

export async function chat(messages, { json = true, maxTokens = 2000, temperature = 0.2, cfg = null } = {}) {
  const appCfg = cfg ?? loadConfig()
  const baseURL = String(process.env.LLM_BASE_URL || appCfg.llm?.baseURL || '').replace(/\/+$/, '')
  const model = String(process.env.LLM_MODEL || appCfg.llm?.model || '')
  const apiKey = readApiKey(appCfg.llm?.apiKeyEnv || 'LLM_API_KEY')
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || appCfg.llm?.timeoutMs || 60000)

  if (!baseURL || !model || !apiKey) {
    throw new Error('LLM provider not configured (set LLM_BASE_URL, LLM_MODEL, LLM_API_KEY in .env or soul.config.json)')
  }

  const started = Date.now()
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: ctl.signal,
    })
    const body = await res.json().catch(() => null)
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${body?.error?.message ?? 'no body'}`)
    const text = body?.choices?.[0]?.message?.content ?? ''
    if (!text) throw new Error('LLM returned empty content')
    return {
      text,
      usage: { prompt: body?.usage?.prompt_tokens ?? 0, completion: body?.usage?.completion_tokens ?? 0 },
      latencyMs: Date.now() - started,
    }
  } finally {
    clearTimeout(timer)
  }
}

export function parseJsonLoose(text) {
  const fenced = String(text ?? '').match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = (fenced ? fenced[1] : String(text ?? '')).trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('No JSON object found in model output')
  return JSON.parse(raw.slice(start, end + 1))
}
