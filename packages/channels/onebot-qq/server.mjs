// Generic OneBot 11 HTTP event adapter for agent-soul (zero hardcoded user or group IDs).
// Connects any OneBot 11 implementation (NapCat, Lagrange, LLOneBot, etc.) to SoulOrchestrator.
// Security: fails closed unless ONEBOT_ADAPTER_TOKEN matches Authorization: Bearer <token> or X-Adapter-Token.
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { ensureDataDirs, loadConfig, readApiKey } from '../../shared/config.mjs'
import { lockAccount,checkTransport,checkAccount } from '../../core-memoryd/account-authority.mjs'
import { openInboxJournal,boundJournal } from './journal.mjs'
import { openSocial } from './social.mjs'
import { asksGroupStory } from './social-policy.mjs'
import { openInbound } from './inbound.mjs'
import { createForward } from './forward.mjs'
import { postAction, confirmedReceipt } from './delivery.mjs'
import { openPendingTurns } from '../core-protocol/pending-turns.mjs'
import { openGroupPacing } from './group-pacing.mjs'
import { allowPublicReply, groupGreeting } from './public-reply.mjs'
import { admit, createInbox } from '../core-protocol/ingress.mjs'
import { startReflection } from '../../core-memoryd/owner-reflection.mjs'
import { changedPlan, suspendReviews } from '../../core-memoryd/owner-plan-proof.mjs'
import { ownerLocation } from '../../core-memoryd/owner-writer.mjs'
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
  const initiallyLive=client?.deliveryEnabled===true
  let scope,ownedJournal
  function release(){
    try{ownedJournal?.close()}finally{scope?.close()}
  }
  try{
    if(initiallyLive){
      scope=lockAccount(client.selfId)
      const loc=ownerLocation(appCfg)
      const linked=checkTransport(appCfg,loc,scope)
      if(linked){
        if(opts.orchestrator||opts.ownerStore)throw Error('bound owner history required')
        if(!opts.journal)ownedJournal=openInboxJournal(appCfg.paths.dataDir)
        const journal=opts.journal??ownedJournal
        if(!boundJournal(journal,appCfg.paths.dataDir))throw Error('bound inbox required')
        opts={...opts,journal,handoff:{id:client.handoffId,binding:loc.binding}}
      }
      let claimHealthy=true
      const claim=key=>{
        try{return scope.claim(key)}
        catch{claimHealthy=false;return false}
      }
      const owns=opts.ownsAccount,self=client.selfId,id=client.handoffId
      opts={...opts,claim,ownsAccount:()=>{
        try{
          if(!claimHealthy || !scope.live() || self!==client.selfId || id!==client.handoffId || owns?.()===false)return false
          if(linked){
            const current=ownerLocation(appCfg)
            if(!client.legacyWriterStopped||!client.readOwnerStore||!client.allowOwnerContext||
                current.binding!==loc.binding || current.path!==loc.path)return false
            checkAccount(loc,id,198)
          }
          return true
        }catch{return false}
      }}
    }else{
      // A preview cannot be promoted by mutating its live configuration.
      opts={...opts,ownsAccount:()=>appCfg.channels.onebot.deliveryEnabled!==true}
    }
    return buildAdapter(appCfg,opts,release)
  }catch(error){release();throw error}
}

function buildAdapter(appCfg,opts,release){
  const client=appCfg.channels.onebot
  const journal = opts.journal
  if ((client?.transport ?? 'http') !== (opts.wsUrl ? 'ws' : 'http')) throw Error('invalid transport binding')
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
  // Only evaluated by a later receipt or timer, after the transport exists.
  const reflection = requested ? startReflection(orchestrator,{available:()=>online() && listening()}) : null
  if (requested && !reflection) throw Error('owner writer handoff incomplete')
  const tokenEnv = appCfg.channels?.onebot?.tokenEnv || 'ONEBOT_ADAPTER_TOKEN'
  const sendUrlEnv = appCfg.channels?.onebot?.sendUrlEnv || 'ONEBOT_SEND_URL'
  const getSendUrl=()=> opts.wsUrl || (opts.sendUrl ?? readApiKey(sendUrlEnv) ?? '').replace(/\/+$/, '')
  let social=null, initiative=null, disposed=false, receipt='none', lastAttempt=0, since=0
  const shutdown = new AbortController()
  const pending=openPendingTurns(), greetings=new Map()
  const pacing=openGroupPacing(journal ? appCfg.paths.dataDir : null)
  const forward = opts.wsUrl ? createForward({
    url:opts.wsUrl, token:opts.token, selfId:client.selfId, onEvent:dispatch,
    invalidate() {
      // Old work still owns its invalid ticket. Do not let it hold a fresh
      // connection's queue while the old model or voice service winds down.
      social?.reset()
      pending.reset()
      tails.clear()
      orchestrator.pending?.clear()
      initiative?.cancel()
      orchestrator.ownerContext?.reset()
    },
  }) : null
  const inbound=openInbound({voice:opts.voice,vision:opts.vision,mediaSource:opts.mediaSource,forward,
    timeoutMs:opts.inboundTimeoutMs})
  const online = () => !disposed && opts.ownsAccount?.() !== false && journal?.healthy() !== false && (!forward || forward.ready())
  // Both solicited and proactive sends share exactly one transport. Never
  // fall back to another endpoint or resubmit on missing acknowledgement.
  async function send(action, params, url=getSendUrl()) {
    if (!online() || !url || url !== getSendUrl()) return null
    const attempt = ++lastAttempt
    receipt = 'pending'
    let result = null
    try {
      result = forward ? await forward.send(action,params) :
        await postAction(url,action,params,AbortSignal.any([shutdown.signal,AbortSignal.timeout(5000)]))
    } catch { /* ambiguous result */ }
    if (lastAttempt === attempt) receipt = confirmedReceipt(result) ? 'confirmed' : 'unknown'
    return result
  }
  function dispose() {
    if (disposed) return
    disposed=true
    try{
      pending.reset()
      pacing.close()
      shutdown.abort()
      forward?.stop()
      social?.close()
      try { initiative?.stop() } finally {
        try { reflection?.stop() } finally {
          if (!opts.orchestrator) orchestrator.close()
          ownedStore?.close()
        }
      }
    }finally{release()}
  }
  try {
    if (!opts.orchestrator && journal) {
      social=openSocial(appCfg,{paused:{has:key=>paused.has(key) || (key==='group' && !pacing.healthy())}})
      orchestrator.social=social
    }
    if (!opts.orchestrator) initiative=startInitiative(orchestrator,{url:getSendUrl,send,social,
      available:()=>connected() && !paused.has('initiative'),
      automatic:opts.initiativeAutomatic!==false,now:opts.initiativeClock??Date.now,reflection})
  } catch(error) { dispose(); throw error }
  function invalidateModule(name) {
    if (name==='group') {groupEpoch++;social?.reset()}
    if (name==='initiative') {initiativeEpoch++;initiative?.cancel()}
    if (name==='stickers' || name==='voice')expression?.invalidateMedia(name)
  }
  const connected=()=>online() && ownedStore?.authorized?.()!==false && (!reflection || reflection.active())
  const count = entries => Array.isArray(entries) ? new Set(entries.map(String)).size : 0
  // A new withdrawal takes effect before a model call, even if this turn
  // never receives a reply, or initiative is temporarily disabled.
  const reviewScope=client?.handoffId && client.deliveryEnabled===true ?
    {binding:ownerLocation(appCfg).binding,id:client.handoffId} : null
  function suspend() {
    if (!reviewScope) return
    try { suspendReviews(appCfg.paths.dataDir,reviewScope) }
    catch { initiative?.stop() }
  }
  const receive = createInbox({journal,claim:opts.claim,onRecall:key=>{
    if (reviewScope && !reflection) {
      const [self,kind,target]=JSON.parse(key)
      if (self===client.selfId && kind==='private' && target===client.ownerId) suspend()
    }
    orchestrator.ownerContext?.recall(key)
    pending.recall(key); social?.recall(key); initiative?.recall(key); reflection?.recall(key); expression?.recall(key)}})
  // Sequence generation, gating and receipt together, never queue recall notices.
  const tails = new Map()
  async function ordered(key, task) {
    const run = (tails.get(key) || Promise.resolve()).then(task)
    const tail = run.catch(() => {})
    tails.set(key, tail)
    try { return await run }
    finally { if (tails.get(key) === tail) tails.delete(key) }
  }

  async function dispatch(ev, live, boundary, controller=new AbortController()) {
    let turn
    const skip = skipped => ({ ok: true, skipped, delivered: false })
    try {
      if (!live() || opts.ownsAccount?.()===false) return skip('expired')
      if (social?.leave(ev)) return skip('group_decrease')
      turn = receive(ev, () => appCfg.channels?.onebot, live, boundary, controller.signal)
      if (turn.skipped) {
        // Even in the ambiguous startup second, an authorized STOP is safe.
        // Do not run the model, replay a reply, or persist a chat turn.
        if (turn.skipped==='before_connection' && ev.time===Math.floor(boundary/1000) &&
            ev.message_type==='private' && client.deliveryEnabled===true && opts.emergencyStop) {
          const control=admit(ev,client)
          if (control.event && opts.emergencyStop(control.event.text)) {
            pending.reset()
            initiative?.cancel()
            orchestrator.ownerContext?.reset()
            return skip('stopped')
          }
        }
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
      const available=()=>connected() && (!turn.event.isGroup || (pacing.healthy() && !paused.has('group') && groupAt===groupEpoch))
      const group=turn.event.isGroup
      const control=group && social?.prepare(turn)
      if (turn.event.isGroup && paused.has('group'))return skip('group_paused')
      const sticker=!!turn.correctionRef && expression?.acceptsReference(turn)
      const isolated=!!(turn.attachments || (turn.replyRef && !sticker))
      if (turn.correctionRef && !sticker && !isolated) {
        initiative?.cancel()
        return skip('not_direct')
      }
      const url = getSendUrl()
      if (appCfg.channels.onebot.deliveryEnabled !== true || !url) return skip('preview_only')
      if (!turn.event.isGroup && opts.emergencyStop?.(turn.event.text)) {
        pending.reset()
        initiative?.cancel()
        orchestrator.ownerContext?.reset()
        return skip('stopped')
      }
      if (!available()) return skip('writer_unavailable')
      if (!group) {
        // A new inbox may have no record of this owner's earlier delivery.
        // Check before queuing, reading media or starting any model request.
        const history=reflection ?? ownedStore
        if (client.handoffId && !history) return skip('writer_unavailable')
        if (history && history.seenInput(turn.key)) return skip('duplicate_or_capacity')
        if (isolated) initiative?.cancel()
        else initiative?.incoming(turn)
      }
      if (isolated && opts.orchestrator) return skip('unsupported')
      const quote=isolated && turn.replyRef ? orchestrator.ownerContext.reference(turn) : null
      if (isolated && turn.replyRef && !quote) return skip('unverified_reference')
      if (!group && !sticker && reviewScope && changedPlan(turn.event.text)) suspend()
      if (control==='unavailable') return skip('unavailable')
      const reserve=()=>pacing.reserve(turn,client.quickFollow===true && social?.quick(turn))
      if (!pending.start(turn,controller,reserve,sticker,quote)) return skip(group?'group_limited':'cancelled')
      const asking=!group && !isolated && !turn.correctionRef && asksGroupStory(turn.event.text)
      const approved=asking && !opts.orchestrator ? social?.story(false,turn.event.text) : null
      if (!group && !asking && !isolated) expression?.observe(turn)
      return await ordered(turn.event.channelId, async () => {
        await pending.settle(turn)
        if (!available() || !turn.valid() || !live()) return skip('expired')
        if (isolated) {
          const current=()=>available() && live() && turn.valid() && url===getSendUrl() &&
            (!quote || quote.valid()) && (!opts.budgetBlocked || opts.budgetBlocked()===false)
          const out=await inbound.receive(turn,quote,{url,current,phrases:appCfg.guard?.stopPhrases,
            running:()=>orchestrator.running(turn.signal),
            generate:body=>orchestrator.answerInbound(turn,body,current)})
          if (!out || !current() || !await orchestrator.permitStory(turn,current) || !current()) return skip('suppressed')
          if (journal && !journal.attempt(turn.key,Date.now())) return skip('unavailable')
          if (!current()) return skip('expired')
          pending.submit(turn)
          const receipt=await send('send_private_msg',{user_id:Number(turn.target),message:out.reply,auto_escape:true},url)
          const delivered=confirmedReceipt(receipt)
          if (journal && !disposed) journal.finish(turn.key,delivered)
          return {ok:true,mode:out.mode,delivered}
        }
        if (asking && !opts.orchestrator) {
          // The question, reviewed text and fallback never enter private
          // history. Re-read all approvals at the last possible moment.
          const story=approved
          const valid=()=>available() && live() && turn.valid() && groupAt===groupEpoch &&
            (!story || (!paused.has('group') && story.valid()))
          if (!valid() || !await orchestrator.permitStory(turn,valid) || !valid()) return skip('gate_closed')
          const message=story?.text ?? '这会儿没有适合转述的群聊趣事。'
          if (journal && !journal.attempt(turn.key,Date.now())) return skip('unavailable')
          if (!valid() || (story && !story.claim())) return skip('withdrawn')
          pending.submit(turn)
          const receipt=await send('send_private_msg',{user_id:Number(turn.target),message,auto_escape:true},url)
          const delivered=confirmedReceipt(receipt)
          if (journal && !disposed) journal.finish(turn.key,delivered)
          return {ok:true,mode:'local',delivered}
        }
        const out = control ? {ok:true,mode:'local',reply:control==='forgotten'?
          '已清除这个群里你的前文、兴趣和待分享来源，并停用这份授权。':'这份群聊印象没有启用。'} :
          await orchestrator.handle(turn.event, turn)
        if (!available() || !turn.valid() || !out.ok || !['llm', 'local'].includes(out.mode) || typeof out.reply !== 'string' ||
            !out.reply.trim() || /\[CQ:/i.test(out.reply)) return skip('suppressed')
        const reply=group && turn.bare ? groupGreeting(greetings.get(turn.event.channelId)) : out.reply
        if (group && !allowPublicReply(reply,turn.event.text)) return skip('suppressed')
        if (!live()) return skip("expired")
        const prepared = !group && expression ? await expression.render(turn,out.reply) : null
        if (!available() || !live() || !await orchestrator.permitDelivery(turn) || !available() || !turn.valid() || !live() ||
            appCfg.channels.onebot.deliveryEnabled !== true) return skip('gate_closed')
        const action = group ? 'send_group_msg' : 'send_private_msg'
        const result = prepared ? expression.finish(turn,prepared) : {message:reply,history:reply}
        if (!result?.message || !result.history?.trim()) return skip('suppressed')
        const payload = { [group ? 'group_id' : 'user_id']: Number(turn.target), message: result.message, auto_escape: true }
        if (journal && !journal.attempt(turn.key, Date.now())) return skip('unavailable')
        if (!available() || !live() || !turn.valid() || (group && social?.valid(turn)===false)) return skip('expired')
        pending.submit(turn)
        const receipt = await send(action,payload,url)
        const delivered = confirmedReceipt(receipt)
        if (journal && !disposed) journal.finish(turn.key,delivered)
        if (group && turn.bare && delivered && !disposed) greetings.set(turn.event.channelId,reply)
        if (group && !disposed && delivered && available() && out.mode==='llm')
          social?.confirm(turn,result.history,receipt.data.message_id)
        else if (group) social?.abandon(turn)
        if (!group && !disposed) {
          if (delivered && available() && turn.valid() && orchestrator.ownerContext?.confirm(turn,result.history,receipt.data.message_id,turn.wasRecalled,typeof result.message==='string')) {
            const saved=expression?.confirmed(turn,result,receipt.data.message_id)
            if (saved===false) return {ok:true,mode:out.mode,delivered,correctionSaved:false}
            if (out.mode!=='local') {
              try { if (followEnabled && followAt===initiativeEpoch && !paused.has('initiative'))initiative?.confirmed(turn) } catch { initiative?.stop() }
              reflection?.schedule()
            }
          } else expression?.failed(turn)
        }
        return { ok: true, mode: out.mode, delivered }
      })
    } catch {
      return skip('unavailable')
    } finally { if (turn) pending.finish(turn) }
  }

  const server = createServer(async (req, res) => {
    if (forward) return sendJson(res, 404, { ok: false })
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
      const controller=new AbortController()
      res.once('close',()=>{if(!res.writableEnded)controller.abort()})
      const result = await dispatch(ev, () => !disposed && !res.destroyed, since, controller)
      if (!res.destroyed) return sendJson(res, 200, result)
      return
    }

    return sendJson(res, 404, { error: 'not_found' })
  })

  if (journal) server.once('listening', () => { since = Date.now() })
  server.once('close', dispose)
  const listening = () => forward ? forward.ready() : server.listening
  const transport = () => ({
    kind: forward ? 'ws' : 'http',
    link: forward ? forward.link() : server.listening ? 'listening' : 'inactive',
    pacing:pacing.healthy()?'ready':'failed',
    receipt, journal: !journal ? 'inactive' : journal.healthy() ? 'ready' : 'failed',
  })
  return { server, forward, listening, transport, groupReady:pacing.healthy, social, orchestrator, cfg: appCfg, reflection, initiative, dispose, invalidateModule }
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
