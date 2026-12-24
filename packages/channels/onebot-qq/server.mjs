// Generic OneBot 11 HTTP event adapter for agent-soul (zero hardcoded user or group IDs).
// Connects any OneBot 11 implementation (NapCat, Lagrange, LLOneBot, etc.) to SoulOrchestrator.
// Security: fails closed unless ONEBOT_ADAPTER_TOKEN matches Authorization: Bearer <token> or X-Adapter-Token.
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { ensureDataDirs, loadConfig, readApiKey } from '../../shared/config.mjs'
import { createInbox, safePublicText, validReceipt } from '../core-protocol/ingress.mjs'
import { startReflection } from '../../core-memoryd/owner-reflection.mjs'
import { openOwnerStore } from '../../core-memoryd/owner-store.mjs'
import { startInitiative } from '../../initiative/scheduler.mjs'
import { OwnerExpression } from '../../expression/owner.mjs'
import { SoulOrchestrator } from '../core-protocol/index.mjs'

function sendJson(res, code, obj) {
  const s = JSON.stringify(obj)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s) })
  res.end(s)
}

async function readBody(req) {
  const chunks = []
  let bytes = 0
  for await (const c of req) {
    bytes += c.length
    if (bytes > 65536) { chunks.length = 0; continue }
    chunks.push(c)
  }
  if (bytes > 65536 || !chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function safeTokenMatch(got, expected) {
  if (!expected || !got) return false
  const a = Buffer.from(String(got))
  const b = Buffer.from(String(expected))
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export function createOneBotAdapterServer(cfg = null, opts = {}) {
  const appCfg = cfg ?? loadConfig()
  ensureDataDirs(appCfg)
  const client = appCfg.channels?.onebot
  // Never open the legacy store from a channel or a message. The standalone
  // adapter can only read its own configured DB. Legacy binding is host-injected.
  let ownedStore = null
  const requested = client?.ownerWriter === 'agent-soul'
  if (!requested && !opts.orchestrator && !opts.ownerStore && client?.enabled === true && client.allowOwnerContext === true &&
      client.readOwnerStore === true && client.sessionId?.trim()) {
    ownedStore = openOwnerStore({ path:appCfg.paths.memorydDb, format:'native', handoff:opts.handoff, selfId:client.selfId,
      ownerId:client.ownerId, character:appCfg.persona?.characterId || 'default', ownerRef:appCfg.persona?.ownerId || 'user:owner' })
  }
  const paused=opts.paused ?? new Set()
  let groupEpoch=0, initiativeEpoch=0
  const expression = opts.orchestrator ? null : new OwnerExpression(appCfg,opts.voice,Date.now,paused)
  const orchestrator = opts.orchestrator ?? new SoulOrchestrator(appCfg, { ...opts, expression, ownerStore:opts.ownerStore ?? ownedStore })
  if (requested && (opts.orchestrator || opts.ownerStore)) throw Error('external owner components require host-managed handoff')
  const reflection = requested ? startReflection(orchestrator) : null
  if (requested && !reflection) throw Error('owner writer handoff incomplete')
  const tokenEnv = appCfg.channels?.onebot?.tokenEnv || 'ONEBOT_ADAPTER_TOKEN'
  const sendUrlEnv = appCfg.channels?.onebot?.sendUrlEnv || 'ONEBOT_SEND_URL'
  const getSendUrl=()=> (opts.sendUrl ?? readApiKey(sendUrlEnv) ?? '').replace(/\/+$/, '')
  let initiative=null, disposed=false
  function dispose() {
    if (disposed) return
    disposed=true
    try { initiative?.stop() } finally {
      try { reflection?.stop() } finally {
        if (!opts.orchestrator) orchestrator.close()
        ownedStore?.close()
      }
    }
  }
  try {
    if (!opts.orchestrator) initiative=startInitiative(orchestrator,{url:getSendUrl,
      automatic:opts.initiativeAutomatic!==false,now:opts.initiativeClock??Date.now,reflection})
  } catch(error) { dispose(); throw error }
  function invalidateModule(name) {
    if (name==='group')groupEpoch++
    if (name==='initiative') {initiativeEpoch++;initiative?.cancel()}
    if (name==='stickers' || name==='voice')expression?.invalidateMedia(name)
  }
  const connected=()=>!disposed && ownedStore?.authorized?.()!==false && (!reflection || reflection.active())
  const count = entries => Array.isArray(entries) ? new Set(entries.map(String)).size : 0
  const receive = createInbox({onRecall:key=>{initiative?.recall(key); orchestrator.ownerContext?.recall(key); reflection?.recall(key); expression?.recall(key)}})
  // Sequence generation, gating and receipt together, never queue recall notices.
  const tails = new Map()
  async function ordered(key, task) {
    const run = (tails.get(key) || Promise.resolve()).then(task)
    const tail = run.catch(() => {})
    tails.set(key, tail)
    try { return await run }
    finally { if (tails.get(key) === tail) tails.delete(key) }
  }

  const server = createServer(async (req, res) => {
    if (disposed) return sendJson(res,503,{ok:false})
    let url
    try { url = new URL(req.url || '/', 'http://127.0.0.1') }
    catch { return sendJson(res, 400, { ok: false }) }
    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        name: 'agent-soul-onebot-adapter',
        pid: process.pid,
        tokenConfigured: Boolean(opts.token ?? readApiKey(tokenEnv)),
        allowedPrivateCount: count(appCfg.channels?.onebot?.allowedPrivateUsers),
        allowedGroupCount: count(appCfg.channels?.onebot?.allowedGroups),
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
      const skip = skipped => sendJson(res, 200, { ok: true, skipped, delivered: false })
      try {
        const turn = receive(ev, () => appCfg.channels?.onebot)
        if (turn.skipped) {
          // Authenticated direct owner activity can cancel an old wait even
          // when an attachment is not accepted as input. Never open the attachment.
          if (initiative && ev?.post_type==='message' && ev.message_type==='private' &&
              ev.sub_type==='friend' && ev.group_id==null && String(ev.user_id)===client.ownerId &&
              String(ev.sender?.user_id)===client.ownerId && String(ev.self_id)===client.selfId &&
              ['unsupported','segments','not_direct','length','indirect'].includes(turn.skipped) &&
              Number.isSafeInteger(ev.time) && Math.abs(Date.now()-ev.time*1000)<90000) initiative.cancel()
          return skip(turn.skipped)
        }
        const groupAt=groupEpoch, followAt=initiativeEpoch, followEnabled=!paused.has('initiative')
        const available=()=>connected() && (!turn.event.isGroup || (!paused.has('group') && groupAt===groupEpoch))
        if (turn.event.isGroup && paused.has('group'))return skip('group_paused')
        if (!turn.event.isGroup) initiative?.incoming(turn)
        if (turn.correctionRef && !expression?.acceptsReference(turn)) return skip('not_direct')
        const url = getSendUrl()
        if (appCfg.channels.onebot.deliveryEnabled !== true || !url) return skip('preview_only')
        if (!turn.event.isGroup && opts.emergencyStop?.(turn.event.text)) {
          initiative?.cancel()
          orchestrator.ownerContext?.reset()
          return skip('stopped')
        }
        if (!available()) return skip('writer_unavailable')
        if (!turn.event.isGroup) expression?.observe(turn)
        return await ordered(turn.event.channelId, async () => {
          if (!available() || !turn.valid() || res.destroyed) return skip('expired')
          const out = await orchestrator.handle(turn.event, turn)
          if (!available() || !turn.valid() || !out.ok || !['llm', 'local'].includes(out.mode) || typeof out.reply !== 'string' ||
              !out.reply.trim() || /\[CQ:/i.test(out.reply)) return skip('suppressed')
          const group = turn.event.isGroup
          if (group && (!safePublicText(out.reply, 160) || /[@＠<>【】\[\]`]|(?:^|\s)主人|[a-z0-9-]+\.(?:com|cn|org|net)\b/iu.test(out.reply))) return skip('suppressed')
          if (group && /\[(?:语音|贴图|鱼图)\]/.test(out.reply)) return skip("suppressed")
          if (res.destroyed) return skip("expired")
          const prepared = !group && expression ? await expression.render(turn,out.reply) : null
          if (!available() || res.destroyed || !await orchestrator.permitDelivery(turn) || !available() || !turn.valid() || res.destroyed ||
              appCfg.channels.onebot.deliveryEnabled !== true) return skip('gate_closed')
          const endpoint = group ? '/send_group_msg' : '/send_private_msg'
          const result = prepared ? expression.finish(turn,prepared) : {message:out.reply,history:out.reply}
          if (!result?.message || !result.history?.trim()) return skip('suppressed')
          const payload = { [group ? 'group_id' : 'user_id']: Number(turn.target), message: result.message, auto_escape: true }
          const response = await fetch(url + endpoint, {
            method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload), signal: AbortSignal.timeout(5000),
          }).catch(() => null)
          const receipt = response?.ok ? await response.json().catch(() => null) : null
          const delivered = receipt?.status === 'ok' && receipt.retcode === 0 && validReceipt(receipt.data?.message_id)
          if (!group && !disposed) {
            if (delivered && orchestrator.ownerContext?.confirm(turn,result.history,receipt.data.message_id,turn.wasRecalled)) {
              const saved=expression?.confirmed(turn,result,receipt.data.message_id)
              if (saved===false) return sendJson(res,200,{ok:true,mode:out.mode,delivered,correctionSaved:false})
              if (out.mode!=='local') {
                try { if (followEnabled && followAt===initiativeEpoch && !paused.has('initiative'))initiative?.confirmed(turn) } catch { initiative?.stop() }
                reflection?.schedule()
              }
            } else expression?.failed(turn)
          }
          return sendJson(res, 200, { ok: true, mode: out.mode, delivered })
        })
      } catch {
        return skip('unavailable')
      }
    }

    return sendJson(res, 404, { error: 'not_found' })
  })

  server.once('close', dispose)
  return { server, orchestrator, cfg: appCfg, reflection, initiative, dispose, invalidateModule }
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