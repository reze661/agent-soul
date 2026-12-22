// Generic OneBot 11 HTTP event adapter for agent-soul (zero hardcoded user or group IDs).
// Connects any OneBot 11 implementation (NapCat, Lagrange, LLOneBot, etc.) to SoulOrchestrator.
// Security: fails closed unless ONEBOT_ADAPTER_TOKEN matches Authorization: Bearer <token> or X-Adapter-Token.
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { ensureDataDirs, loadConfig, readApiKey } from '../../shared/config.mjs'
import { SoulOrchestrator } from '../core-protocol/index.mjs'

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

function safeTokenMatch(got, expected) {
  if (!expected || !got) return false
  const a = Buffer.from(String(got))
  const b = Buffer.from(String(expected))
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function extractPlainText(msg) {
  if (typeof msg === 'string') return msg.replace(/\[CQ:[^\]]*\]/g, '').trim()
  if (Array.isArray(msg)) {
    return msg
      .filter((seg) => seg?.type === 'text')
      .map((seg) => String(seg?.data?.text ?? ''))
      .join('')
      .trim()
  }
  return ''
}

export function createOneBotAdapterServer(cfg = null, opts = {}) {
  const appCfg = cfg ?? loadConfig()
  ensureDataDirs(appCfg)
  const orchestrator = opts.orchestrator ?? new SoulOrchestrator(appCfg, opts)
  const tokenEnv = appCfg.channels?.onebot?.tokenEnv || 'ONEBOT_ADAPTER_TOKEN'
  const sendUrlEnv = appCfg.channels?.onebot?.sendUrlEnv || 'ONEBOT_SEND_URL'
  const allowedPrivate = new Set((appCfg.channels?.onebot?.allowedPrivateUsers || []).map(String))
  const allowedGroups = new Set((appCfg.channels?.onebot?.allowedGroups || []).map(String))
  const seenIds = new Set()

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${appCfg.ports.onebot}`)
    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        name: 'agent-soul-onebot-adapter',
        pid: process.pid,
        tokenConfigured: Boolean(opts.token ?? readApiKey(tokenEnv)),
        allowedPrivateCount: allowedPrivate.size,
        allowedGroupCount: allowedGroups.size,
      })
    }

    if (req.method === 'POST' && url.pathname === '/onebot/event') {
      const expected = opts.token ?? readApiKey(tokenEnv)
      const auth = String(req.headers.authorization || '')
      const got = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(req.headers['x-adapter-token'] || '').trim()
      if (!safeTokenMatch(got, expected)) {
        return sendJson(res, expected ? 401 : 403, { ok: false, error: expected ? 'invalid_token' : 'token_not_configured' })
      }

      const ev = await readBody(req).catch(() => null)
      if (!ev || ev.post_type !== 'message') return sendJson(res, 200, { ok: true, skipped: 'non_message' })
      if (String(ev.self_id || '') && String(ev.user_id || '') === String(ev.self_id || '')) {
        return sendJson(res, 200, { ok: true, skipped: 'self_message' })
      }
      const mid = ev.message_id !== undefined ? String(ev.message_id) : ''
      if (mid && seenIds.has(mid)) return sendJson(res, 200, { ok: true, skipped: 'duplicate' })
      if (mid) {
        seenIds.add(mid)
        if (seenIds.size > 500) seenIds.delete(seenIds.values().next().value)
      }

      const isGroup = ev.message_type === 'group'
      const uid = String(ev.user_id || '')
      const gid = String(ev.group_id || '')
      if (isGroup) {
        if (allowedGroups.size > 0 && !allowedGroups.has(gid)) {
          return sendJson(res, 200, { ok: true, skipped: 'group_not_allowed' })
        }
      } else if (allowedPrivate.size > 0 && !allowedPrivate.has(uid)) {
        return sendJson(res, 200, { ok: true, skipped: 'user_not_allowed' })
      }

      const text = extractPlainText(ev.message ?? ev.raw_message)
      if (!text) return sendJson(res, 200, { ok: true, skipped: 'empty_text' })

      const out = await orchestrator.handle({
        channel: 'onebot',
        channelId: isGroup ? `onebot:group:${gid}` : `onebot:private:${uid}`,
        userId: `onebot:${uid}`,
        who: String(ev.sender?.card || ev.sender?.nickname || uid),
        isGroup,
        text,
        at: ev.time ? Number(ev.time) * 1000 : Date.now(),
      })

      const sendUrl = (opts.sendUrl ?? readApiKey(sendUrlEnv)).replace(/\/+$/, '')
      let delivered = false
      if (sendUrl && out.ok && out.reply) {
        const endpoint = isGroup ? '/send_group_msg' : '/send_private_msg'
        const payload = isGroup ? { group_id: Number(gid) || gid, message: out.reply } : { user_id: Number(uid) || uid, message: out.reply }
        const r = await fetch(`${sendUrl}${endpoint}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(5000),
        }).catch(() => null)
        delivered = Boolean(r?.ok)
      }

      return sendJson(res, 200, { ok: out.ok, mode: out.mode, delivered, reply: out.reply, context: out.context })
    }

    return sendJson(res, 404, { error: 'not_found' })
  })

  return { server, orchestrator, cfg: appCfg }
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const cfg = loadConfig()
  const { server } = createOneBotAdapterServer(cfg)
  const host = process.env.SOUL_ONEBOT_HOST || cfg.channels?.onebot?.host || '127.0.0.1'
  const port = Number(process.env.SOUL_ONEBOT_PORT || cfg.ports.onebot || 8800)
  server.listen(port, host, () => {
    console.log(`agent-soul onebot-adapter listening on http://${host}:${port}`)
  })
}
