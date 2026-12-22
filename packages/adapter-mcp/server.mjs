// Universal zero-dependency stdio MCP Server (JSON-RPC 2.0) for agent-soul.
// Plugs straight into Claude Code, Codex, Cursor, DSH, OpenCode, or any MCP-compatible harness.
import { createInterface } from 'node:readline'
import { loadConfig } from '../shared/config.mjs'

const cfg = loadConfig()
const BASE = String(process.env.SOUL_MEMORYD_URL || `http://127.0.0.1:${cfg.ports.memoryd}`).replace(/\/+$/, '')

async function api(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(5000), ...init })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`memoryd HTTP ${res.status}: ${JSON.stringify(body)}`)
  return body
}

const TOOLS = [
  {
    name: 'soul_recall',
    description: 'Search long-term memory with owner/group visibility isolation.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Topic or question to recall.' },
        topK: { type: 'integer', description: 'Max memories (1-10, default 5).' },
        ownerId: { type: 'string', description: 'Trusted caller identity (defaults to configured ownerId).' },
        group: { type: 'boolean', description: 'True for group chats (excludes private memories).' },
      },
      required: ['query'],
    },
    async run(args) {
      return await api('/recall', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: args.query, topK: args.topK ?? 5, ownerId: args.ownerId, group: args.group === true }),
      })
    },
  },
  {
    name: 'soul_remember',
    description: 'Store an explicit long-term memory entry.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string' },
        kind: { type: 'string' },
        visibility: { type: 'string', enum: ['normal', 'private', 'shared'] },
        ownerId: { type: 'string' },
      },
      required: ['content'],
    },
    async run(args) {
      return await api('/remember', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(args),
      })
    },
  },
  {
    name: 'soul_core',
    description: 'Read editable identity blocks (values, about_master, self, style).',
    inputSchema: { type: 'object', properties: {} },
    async run() { return await api('/core') },
  },
  {
    name: 'soul_state_hint',
    description: 'Read current inner-state tone hint (energy/mood/social).',
    inputSchema: { type: 'object', properties: {} },
    async run() { return await api('/state/hint') },
  },
  {
    name: 'soul_mind_hint',
    description: 'Read compact working_mind and fresh open_loops hint (<= 320 chars).',
    inputSchema: { type: 'object', properties: { maxChars: { type: 'integer' } } },
    async run(args) { return await api(`/mind/hint?maxChars=${Number(args?.maxChars) || 320}`) },
  },
  {
    name: 'soul_p2_hint',
    description: 'Fetch playful paired style examples & external meme context (auto-skips serious/privacy/safety scenes).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        mode: { type: 'string', enum: ['both', 'style', 'meme'] },
        maxChars: { type: 'integer' },
      },
      required: ['query'],
    },
    async run(args) {
      const qs = new URLSearchParams({ q: String(args.query), mode: args.mode || 'both', maxChars: String(Number(args.maxChars) || 420) })
      return await api(`/p2/hint?${qs.toString()}`)
    },
  },
]

const byName = new Map(TOOLS.map((t) => [t.name, t]))

function write(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', async (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let msg
  try { msg = JSON.parse(trimmed) } catch { return }
  const { id, method, params } = msg
  try {
    if (method === 'initialize') {
      return write({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-11-25',
          capabilities: { tools: {} },
          serverInfo: { name: 'agent-soul-mcp', version: '1.0.0' },
        },
      })
    }
    if (method === 'notifications/initialized') return
    if (method === 'tools/list') {
      return write({
        jsonrpc: '2.0',
        id,
        result: {
          tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
        },
      })
    }
    if (method === 'tools/call') {
      const tool = byName.get(params?.name)
      if (!tool) {
        return write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${params?.name}` } })
      }
      const value = await tool.run(params?.arguments ?? {})
      return write({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
      })
    }
    if (id !== undefined) {
      write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
    }
  } catch (err) {
    if (id !== undefined) {
      write({ jsonrpc: '2.0', id, error: { code: -32000, message: String(err?.message ?? err) } })
    }
  }
})
