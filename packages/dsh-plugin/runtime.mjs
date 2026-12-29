import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { lstatSync,existsSync } from 'node:fs'
import { isStopped,matchStopPhrase,triggerStop } from '../guard-proxy/stop.mjs'
import { createGuardProxyServer } from '../guard-proxy/server.mjs'
import { checkAccount } from '../core-memoryd/account-authority.mjs'
import { ownerLocation } from '../core-memoryd/owner-writer.mjs'
import { openInboxJournal } from '../channels/onebot-qq/journal.mjs'
import { readOwnerNotes, readNotebookIndex, readOwnerImpact, readCorrectionSnapshot, readDecisionSnapshot, readOwnerAgenda } from '../core-memoryd/owner-notebook.mjs'
import { checkCorrectionSnapshot } from '../core-memoryd/owner-correction.mjs'
import { readReviewedNotebook } from '../core-memoryd/legacy-notebook.mjs'
import { canHear } from '../channels/onebot-qq/inbound.mjs'
import { personalKeyHash } from '../channels/onebot-qq/social-policy.mjs'
import { createOneBotAdapterServer } from '../channels/onebot-qq/server.mjs'
import { ConfigError,readRuntime } from './config.mjs'

const loop='127.0.0.1'
const hex64=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value)
function sameKey(value,expected) {
  if (typeof value!=='string' || typeof expected!=='string') return false
  const a=Buffer.from(value),b=Buffer.from(expected)
  return a.length===b.length && timingSafeEqual(a,b)
}
function fresh(receipt) {
  const age=Date.now()-receipt.at
  return age>=0 && age<120000 && performance.now()-receipt.started<120000
}
const listen=(server,port)=>new Promise((resolve,reject)=>{
  const fail=e=>{server.off('listening',ok);reject(e)}
  const ok=()=>{server.off('error',fail);resolve(server.address().port)}
  server.once('error',fail)
  server.once('listening',ok)
  server.listen({host:loop,port,exclusive:true})
})
const release=server=>new Promise(resolve=>{
  if (!server?.listening)return resolve()
  server.close(()=>resolve())
  server.closeAllConnections?.()
})

// A transaction on a separate lock file protects the entire data directory,
// including read-only listeners and writers with another configured port.
function lock(dir) {
  const path=join(dir,'dsh-runtime.sqlite')
  if (existsSync(path) && !lstatSync(path).isFile())throw new ConfigError('data_dir')
  const db=new DatabaseSync(path,{allowExtension:false})
  try {
    db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE')
    return db
  } catch {db.close();throw new ConfigError('already_running')}
}

// One live DSH sender per local account, even across profiles/data directories.
// This IPC name carries no data. The OS releases it on process exit.
async function claimSender(selfId) {
  if (!['win32','linux'].includes(process.platform)) return null
  const name='agent-soul-onebot-'+createHash('sha256').update(selfId).digest('hex')
  const path=process.platform==='win32'?'\\\\.\\pipe\\'+name:'\0'+name
  const guard=createServer({pauseOnConnect:true},socket=>socket.destroy())
  try {
    await new Promise((resolve,reject)=>{
      guard.once('error',reject)
      guard.listen({path,exclusive:true},resolve)
    })
    guard.removeAllListeners('error')
    guard.on('error',()=>guard.close())
    return guard
  } catch { throw new ConfigError('sender_busy') }
}

// DSH owns a single lifecycle. No detached CLI processes or global agent hooks.
export function createRuntime({configPath='',env=process.env,voice=null,vision=null,mediaSource=null}={}) {
  let phase='off', issue='', active=null, starting=null, stopping=null, waiting=null, epoch=0
  const status=()=>{
    const c=active?.cfg.channels.onebot, ready=phase==='running' && !!c
    const stopped=ready && isStopped(active.cfg.paths.stopFile)
    const writing=ready && !!active.adapter.reflection?.active()
    const invalid=ready && active.adapter.orchestrator.ownerContext.store?.authorized?.()===false
    const senderLost=ready && active.sender?.listening===false
    const journalFailed=ready && !active.journal.healthy()
    const writerLost=ready && !!active.adapter.reflection && !writing
    const stale=senderLost || journalFailed || invalid || writerLost
    let speech=false
    try {speech=ready && c.expression.enabled===true && c.expression.voice!=='never' &&
      voice?.readyFor?.('tts')===true && typeof voice.synthesize==='function' && voice.getConfig?.()?.speak!=='never' && (voice.quotaLeft?.('tts')??1)>0}catch{}
    const voiceRequested=ready && c.expression.enabled===true && c.expression.voice!=='never'
    const listening=ready && active.adapter.listening() && active.guard.listening
    let budget='unchecked'
    if (ready) {
      try {budget=active.budgetBlocked()?'exhausted':'available'}catch{budget='unavailable'}
    }
    const delivery=!!(listening && !stopped && !stale && c.deliveryEnabled && budget==='available')
    const reason=senderLost?'sender_busy':journalFailed?'journal':invalid?'store_inactive':stale?'writer_lost':issue
    const notebook=ready && !stale && !stopped && active.canNotebook &&
      active.adapter.orchestrator.ownerContext.store?.authorized?.()===true
    const notebookApply=notebook && active.canCorrect && writing
    const expressionReview=!!(notebook && active.canExpressionReview && c.notebook.allowExpressionReview===true && writing)
    const notebookPlans=!!(notebook && c.notebook.readPlans)
    const notebookReview=!!(notebookPlans && active.canReview && writing)
    const notebookForget=!!(notebook && active.canForget && writing)
    const decision=active?.decisionReceipt
    if (decision && (!(decision.action==='forget'?notebookForget:notebookReview) || !fresh(decision))) active.decisionReceipt=null
    // Once observed, a STOP, expired ticket or lost lease cannot be undone by a later poll.
    if (active?.correctionReceipt && (!notebookApply || !fresh(active.correctionReceipt))) active.correctionReceipt=null
    if (active?.expressionReceipt && (!expressionReview || !fresh(active.expressionReceipt))) active.expressionReceipt=null
    const social=ready && active.adapter.social ? active.adapter.social.status() :
      {state:'off',context:false,impression:false,share:false,proactive:false}
    const shareReview=!!(ready && !stopped && !stale && c.individualReview===true &&
      ['ready','paused'].includes(social.state))
    const shareApproval=!!(shareReview && delivery && social.state==='ready')
    if (active) for (const [owner,proof] of active.shareTickets) {
      if (!shareReview || !fresh(proof) || (proof.action==='approve' && !shareApproval))
        active.shareTickets.delete(owner)
    }
    return {version:161,shareReview,shareApproval,expressionReview,notebookPlans,notebookReview,notebookForget,notebookImpact:notebook,notebookCorrection:notebook,notebookApply,notebookConfirm:notebookApply,
      ...(ready ? {inbound:{
        quotes:c.inbound.quotes,images:!c.inbound.images?'off':typeof vision==='function'?'configured':'missing',
        records:!c.inbound.records?'off':canHear(voice)?'configured':'missing',
      }} : {}),
      ...(ready ? {transport:{...active.adapter.transport(),model:active.modelResult()}} : {}),
      social,
      checks:{
        configuration:ready?'loaded':phase==='off'?'off':phase==='blocked'?'invalid':'pending',
        ingress:listening?'listening':ready?'unavailable':'unchecked',
        model:ready?(c.deliveryEnabled?'configured':'skipped'):'unchecked',
        memory:!ready?'unchecked':invalid?'inactive':writerLost?'lost':writing?'writer':
          active.adapter.orchestrator.ownerContext.store?'reader':'disabled',
        voice:!ready?'unchecked':!voiceRequested?'disabled':speech?'ready':'missing',
        budget,
        delivery:stopped?'stopped':stale || phase==='blocked'?'blocked':!ready?'unchecked':
          !c.deliveryEnabled?'preview':delivery?'permitted':'blocked'
      },
      control:ready && !stale && !stopped && active.canManage,
      revision:ready?active.revision:'',
      paused:ready?[...active.paused]:[],
      voiceRequested,phase:stopped?'stopped':stale?'blocked':phase,
      issue:reason,delivery,
      notebook,
      modules:{listener:ready && active.adapter.listening(),
        guard:ready && active.guard.listening,ownerMemory:ready && !invalid && !!active.adapter.orchestrator.ownerContext.store,
        reflection:writing,persona:ready && !!c.ownerProfilePath,expression:ready && c.expression.enabled===true,
        stickers:ready && c.expression.enabled===true && !!c.expression.packDir,voice:!!speech,
        initiative:ready && active.adapter.initiative?.active() ? c.initiative.mode : 'off',
        group:ready && c.allowedGroups.length>0 && active.adapter.groupReady()}}
  }
  function notebook(key,revision,schema=1,ref=null,correction=false,digest=null,draftHash=null) {
    const r=active
    if (!r || !status().notebook || !sameKey(key,r.notebookKey)) return {code:403}
    if (revision!==r.revision) return {code:409}
    if (draftHash!==null && (!correction || !hex64(digest) || !hex64(draftHash))) return {code:400}
    if (draftHash!==null && !status().notebookConfirm) return {code:403}
    try {
      // Legacy dates refer to the day recorded in the diary, fixed at UTC+8.
      // Read current owner evidence last, after the slower snapshot checks.
      const now=Date.now()
      const {diary,people,suspended}=readReviewedNotebook(r.cfg,now)
      let data
      if (correction) {
        const evidence=readCorrectionSnapshot(r.cfg,Date.now(),r.referenceKey,ref)
        if (evidence.writerActive!==status().modules.reflection) return {code:409}
        data=checkCorrectionSnapshot(r.referenceKey,revision,evidence,{diary,people},digest)
      } else if (ref!==null) {
        const {counts,related,unlisted,guard,agenda}=readOwnerImpact(r.cfg,now,r.referenceKey,ref)
        // Snapshot totals describe the manual review scope only. Never infer
        // provenance from matching days, names, text or account identifiers.
        const configured=!!r.cfg.channels.onebot.notebook.legacyDbPath
        data={schema:1,ref,counts,related,unlisted,...(agenda?{agenda}:{}),...(status().notebookForget && guard?{guard}:{}),
          legacy:{configured,diary:diary.length,people:people.length,...(suspended?{suspended}: {})}}
      } else {
        const {memories,truncated}=schema===2 ? readNotebookIndex(r.cfg,now,r.referenceKey,true) : readOwnerNotes(r.cfg,now)
        const today=new Date(now+480*60000).toISOString().slice(0,10)
        data={schema,today,offsetMinutes:480,memories,truncated,diary,people,...(suspended?{suspended}: {})}
      }
      if (r!==active || !status().notebook || revision!==r.revision) return {code:403}
      // Ordinary draft reads and automatic polls never issue, replace or renew a ticket.
      // A manual review supersedes the previous ticket. Only the hash is held here.
      if (draftHash!==null) {
        if (!data.rechecked || !data.writerActive || !status().notebookConfirm) return {code:409}
        const ticket=randomBytes(32).toString('hex')
        r.decisionReceipt=null
        r.correctionReceipt={revision,ref,digest,draftHash,ticket,at:Date.now(),started:performance.now()}
        data.ticket=ticket
      }
      return {code:200,data}
    } catch { return {code:409} }
  }
  function expressionView(r,row) {
    if (!hex64(row.basis)) throw Error('expression evidence unavailable')
    const ref=createHmac('sha256',r.referenceKey).update(JSON.stringify(['expression-v1',r.revision,row.id,row.basis])).digest('hex')
    return {ref,kind:row.kind,content:row.content,situation:row.situation,meaning:row.meaning,example:row.example,
      status:row.status,count:row.count,hits:row.hits,sourceAt:row.sourceAt,createdAt:row.createdAt,updatedAt:row.updatedAt}
  }
  function expressionDigest(r,action,view) {
    return createHmac('sha256',r.referenceKey).update(JSON.stringify(['expression-review-v1',r.revision,action,view])).digest('hex')
  }
  function expressionRows(r,status='all') {
    const rows=r.adapter.reflection?.expressions(status)
    if (!Array.isArray(rows) || rows.length>200) throw Error('expressions unavailable')
    return rows.map(row=>({row,view:expressionView(r,row)}))
  }
  function expressionReview(v={},commit=false) {
    const r=active, s=status()
    if (!r || !s.expressionReview || !sameKey(v.key,r.notebookKey)) return {code:403}
    if (v.revision!==r.revision) return {code:409}
    if (!commit && v.ref===undefined && v.action===undefined) {
      if (!['all','candidate','active','rejected','retired'].includes(v.status)) return {code:400}
      try { return {code:200,data:{schema:1,items:expressionRows(r,v.status).map(x=>x.view)}} }
      catch { return {code:409} }
    }
    if (commit) {
      if (!sameKey(v.correctionKey,r.correctionKey) || v.confirmed!==true || !hex64(v.ticket) || !hex64(v.digest)) return {code:403}
      const receipt=r.expressionReceipt
      if (!receipt || !sameKey(receipt.ticket,v.ticket)) return {code:409}
      r.expressionReceipt=null
      if (!fresh(receipt) || !sameKey(receipt.digest,v.digest) || receipt.ref!==v.ref ||
          receipt.action!==v.action || receipt.revision!==v.revision) return {code:409}
      try {
        // The writer passes the source-bound row while holding its transaction.
        const valid=row=>r===active && status().expressionReview && fresh(receipt) && v.revision===r.revision &&
          (row===undefined || sameKey(receipt.digest,expressionDigest(r,receipt.action,expressionView(r,row))))
        const result=r.adapter.reflection.reviewExpression(receipt.id,receipt.action,'owner-panel','',valid)
        return {code:200,data:{schema:1,kind:'expression-review-committed',ok:true,action:receipt.action,
          expression:expressionView(r,result)}}
      } catch { return {code:409} }
    }
    try {
      if (!['approve','reject','retire'].includes(v.action)) return {code:409}
      const required=v.action==='retire'?'active':'candidate'
      const entry=expressionRows(r,required).find(x=>x.view.ref===v.ref)
      if (!entry || entry.row.status!==required) return {code:409}
      const digest=expressionDigest(r,v.action,entry.view)
      const ticket=randomBytes(32).toString('hex')
      r.expressionReceipt={id:entry.row.id,ref:v.ref,action:v.action,digest,ticket,revision:r.revision,at:Date.now(),started:performance.now()}
      return {code:200,data:{schema:1,kind:'expression-review',ref:v.ref,action:v.action,digest,ticket,expression:entry.view}}
    } catch { return {code:409} }
  }
  function applyCorrection({key,correctionKey,revision,ref,digest,replacement,confirmed,ticket}={}) {
    const r=active
    if (!r || !status().notebookConfirm) return {code:404}
    if (!sameKey(key,r.notebookKey) || !sameKey(correctionKey,r.correctionKey)) return {code:403}
    const receipt=r.correctionReceipt
    if (!receipt || !hex64(ticket) || !sameKey(ticket,receipt.ticket)) return {code:409}
    // Claim once, before reading external review data or attempting a transaction.
    r.correctionReceipt=null
    if (confirmed!==true || revision!==r.revision || receipt.revision!==revision || receipt.ref!==ref ||
        receipt.digest!==digest || !fresh(receipt) || typeof replacement!=='string' || replacement!==replacement.trim() ||
        !sameKey(createHash('sha256').update(replacement,'utf8').digest('hex'),receipt.draftHash)) return {code:409}
    try {
      const {diary,people}=readReviewedNotebook(r.cfg,Date.now())
      const valid=()=>r===active && revision===r.revision && status().notebookConfirm && fresh(receipt)
      // The writer recomputes the source and lease digest on its locked connection.
      const data=r.adapter.reflection.correct({secret:r.referenceKey,revision,ref,digest,content:replacement,
        legacy:{diary,people},confirmed:true},valid)
      return {code:200,data}
    } catch { return {code:409} }
  }
  function action(v,commit=false) {
    const r=active
    const forget=v.action==='forget'
    const available=()=>r===active && !!r && status()[forget?'notebookForget':'notebookReview'] && v.revision===r.revision
    if (!available()) return {code:409}
    if (!sameKey(v.key,r.notebookKey)) return {code:403}
    const {ref,action,due,revision}=v
    if (commit && !sameKey(v.writeKey,forget?r.forgetKey:r.correctionKey)) return {code:403}
    const receipt=r.decisionReceipt
    if (commit) {
      if (!receipt || !sameKey(v.ticket,receipt.ticket)) return {code:409}
      r.decisionReceipt=null
      if (!fresh(receipt) || !v.confirmed || receipt.action!==action || receipt.ref!==ref ||
          receipt.due!==due || receipt.revision!==revision || !sameKey(receipt.digest,v.digest)) return {code:409}
    }
    try {
      const {diary,people}=readReviewedNotebook(r.cfg,Date.now())
      const input={action,ref,due,revision,secret:r.referenceKey,guard:commit?receipt.guard:v.guard,legacy:{diary,people}}
      if (!commit) {
        const {digest}=readDecisionSnapshot(r.cfg,Date.now(),input)
        if (!available()) return {code:409}
        const ticket=randomBytes(32).toString('hex')
        r.decisionReceipt={action,ref,due,revision,digest,guard:v.guard,ticket,at:Date.now(),started:performance.now()}
        r.correctionReceipt=null
        return {code:200,data:{schema:1,kind:'decision-review',action,ref,due,digest,ticket}}
      }
      const data=r.adapter.reflection.decide({...input,digest:v.digest,confirmed:true},()=>available() && fresh(receipt))
      return {code:200,data}
    } catch {return {code:409}}
  }
  function agenda(v) {
    const r=active
    if (!r || !status().notebookPlans || !sameKey(v.key,r.notebookKey)) return {code:403}
    if (v.revision!==r.revision) return {code:409}
    try {
      const data=readOwnerAgenda(r.cfg,Date.now(),r.referenceKey)
      if (active!==r || !status().notebookPlans || v.revision!==r.revision) return {code:409}
      return {code:200,data:{schema:1,...data}}
    } catch {return {code:409}}
  }
  function share(v,kind) {
    const s=status(), r=active, hash=personalKeyHash(v.key)
    if (!s.shareReview || !r || !hash || r.reservedHashes.has(hash)) return {code:403}
    if (v.revision!==r.revision) return {code:409}
    const {action,ref}=v
    if (kind!=='list' && action==='approve' && !s.shareApproval) return {code:409}
    if (kind==='apply') {
      const receipt=r.shareTickets.get(hash)
      if (!receipt || !sameKey(v.ticket,receipt.ticket)) return {code:409}
      r.shareTickets.delete(hash)
      if (receipt.action!==action || receipt.ref!==ref || v.confirmed!==true || !fresh(receipt)) return {code:409}
      const result=r.adapter.social.personalReview(v.key,{ref,action})
      return result?.ok ? {code:200,data:{schema:1,ok:true,action}} : {code:409}
    }
    const list=r.adapter.social.personalReview(v.key)
    if (!list) return {code:403}
    if (kind==='list') return {code:200,data:{schema:1,...list,canApprove:list.canApprove && s.shareApproval}}
    const card=list.cards.find(card=>card.ref===ref)
    if (kind!=='review' || !card || !(card.approved?action==='withdraw':['approve','decline'].includes(action))) return {code:409}
    // This receipt is private to one credential. Neither polling nor another
    // contributor reviewing the same text replaces or renews it.
    if (r.shareTickets.size>=128 && !r.shareTickets.has(hash)) return {code:409}
    const ticket=randomBytes(32).toString('hex')
    r.shareTickets.set(hash,{action,ref,ticket,at:Date.now(),started:performance.now()})
    return {code:200,data:{schema:1,kind:'share-review',action,ref,ticket}}
  }
  function invalidate(r) {
    if (!r || r.aborted)return
    r.aborted=true
    r.shareTickets.clear()
    r.decisionReceipt=null
    r.correctionReceipt=null
    r.referenceKey.fill(0)
    r.cfg.channels.onebot.paused=true
    r.cfg.channels.onebot.deliveryEnabled=false
    r.controller.abort()
    r.adapter?.dispose()
  }
  async function cleanup(r) {
    if (!r)return
    try {invalidate(r)} finally {
      try {await Promise.all([release(r.adapter?.server),release(r.guard)])}
      finally {
        try { await release(r.sender) }
        finally { try { r.journal?.close() } finally { r.lock.close() } }
      }
    }
  }
  async function attach(r,generation) {
    const {cfg,options}=r
    try {
      if (generation!==epoch)throw new ConfigError('cancelled')
      r.adapter=createOneBotAdapterServer(cfg,options)
      if (r.adapter.forward) r.adapter.forward.start()
      else await listen(r.adapter.server,cfg.ports.onebot)
      if (generation!==epoch)throw new ConfigError('cancelled')
      active=r
      phase='running'
      issue=''
    } catch (error) {
      // A previous writer may have crashed before returning its lease. Keep
      // the directory lock and the same validated settings. Never force it.
      if (generation===epoch && error.code==='OWNER_LEASE_ACTIVE' && !r.adapter) {
        issue='writer_busy'
        waiting=r
        r.timer=setTimeout(()=>{
          if (generation!==epoch || waiting!==r) return
          waiting=null
          starting=attach(r,generation).finally(()=>{starting=null})
        },error.retryMs)
        r.timer.unref()
        return status()
      }
      return failed(r,generation,error)
    }
    return status()
  }
  async function failed(r,generation,error) {
    await cleanup(r)
    if (generation===epoch) {
      phase='blocked'
      issue=error instanceof ConfigError ? error.message : error.message==='owner handoff not active' ? 'store_inactive' : error.code==='EADDRINUSE' ? 'port_busy' : 'startup'
    }
    return status()
  }
  async function open(generation) {
    let r
    try {
      const {cfg,token,key,sendUrl,wsUrl,handoff}=readRuntime(configPath,env)
      const controller=new AbortController(),prefix='/'+randomBytes(32).toString('hex')
      const secret=env.AGENT_SOUL_PANEL_KEY
      const canManage=typeof secret==='string' && /^[!-~]{32,128}$/.test(secret) && ![token,key].includes(secret)
      const notebookKey=env.AGENT_SOUL_NOTEBOOK_KEY
      const canNotebook=cfg.channels.onebot.notebook.enabled && typeof notebookKey==='string' &&
        /^[!-~]{32,128}$/.test(notebookKey) && ![secret,token,key,env[cfg.llm?.apiKeyEnv],
          env[cfg.embedding?.apiKeyEnv]].some(value=>typeof value==='string' && value.trim()===notebookKey)
      const correctionKey=env.AGENT_SOUL_CORRECTION_KEY
      const forgetKey=env.AGENT_SOUL_FORGET_KEY
      const canEdit=typeof correctionKey==='string' &&
        /^[!-~]{32,128}$/.test(correctionKey) && ![secret,token,key,notebookKey,env[cfg.llm?.apiKeyEnv],
          env[cfg.embedding?.apiKeyEnv]].some(value=>typeof value==='string' && value.trim()===correctionKey)
      const options=cfg.channels.onebot.notebook
      const canCorrect=canEdit && options.allowCorrections===true
      const canReview=canEdit && options.allowPlanReview===true
      const canExpressionReview=canEdit && options.allowExpressionReview===true
      const canForget=options.allowForgetting===true && typeof forgetKey==='string' &&
        /^[!-~]{32,128}$/.test(forgetKey) && ![secret,token,key,notebookKey,correctionKey,env[cfg.llm?.apiKeyEnv],
          env[cfg.embedding?.apiKeyEnv]].some(value=>typeof value==='string' && value.trim()===forgetKey)
      const reservedHashes=new Set([secret,token,key,notebookKey,correctionKey,forgetKey,
        env[cfg.llm?.apiKeyEnv],env[cfg.embedding?.apiKeyEnv]].map(k=>personalKeyHash(typeof k==='string'?k.trim():'')).filter(Boolean))
      r={cfg,controller,canManage,canNotebook,canCorrect,canReview,canExpressionReview,canForget,forgetKey,decisionReceipt:null,
        shareTickets:new Map(),reservedHashes,
        notebookKey,correctionKey,correctionReceipt:null,expressionReceipt:null,referenceKey:randomBytes(32),
        paused:new Set(),revision:randomBytes(16).toString('hex'),lock:lock(cfg.paths.dataDir)}
      const check=()=>{if(generation!==epoch)throw new ConfigError('cancelled')}
      check()
      if (cfg.channels.onebot.deliveryEnabled) {
        r.sender=await claimSender(cfg.channels.onebot.selfId)
        check()
        try { checkAccount(ownerLocation(cfg),cfg.channels.onebot.handoffId) }
        catch { throw new ConfigError('account_handoff') }
      }
      try { r.journal=openInboxJournal(cfg.paths.dataDir,8192,!cfg.channels.onebot.deliveryEnabled) } catch { throw new ConfigError('journal') }
      const proxy=createGuardProxyServer(cfg,{prefix,key,signal:controller.signal})
      r.guard=proxy.server
      r.modelResult=proxy.modelResult
      r.budgetBlocked=proxy.budgetBlocked
      const port=await listen(r.guard,0)
      check()
      const guardUrl='http://'+loop+':'+port+prefix
      const emergencyStop=q=>{
        if (!matchStopPhrase(q,cfg.guard.stopPhrases))return false
        triggerStop('owner_phrase',{},cfg.paths.stopFile)
        if (!isStopped(cfg.paths.stopFile)) {
          cfg.channels.onebot.paused=true
          cfg.channels.onebot.deliveryEnabled=false
          phase='blocked';issue='stop_file'
        }
        return true
      }
      r.options={token,sendUrl,wsUrl,guardUrl,voice,vision,mediaSource,budgetBlocked:r.budgetBlocked,emergencyStop,handoff,paused:r.paused,journal:r.journal,
        ownsAccount:()=>r.sender?.listening!==false}
      return attach(r,generation)
    } catch(error) {
      return failed(r,generation,error)
    }
  }
  function start() {
    if (stopping)return stopping.then(start)
    if (starting)return starting
    if (active || waiting || !configPath)return Promise.resolve(status())
    phase='starting';issue=''
    starting=open(++epoch).finally(()=>{starting=null})
    return starting
  }
  function stop() {
    if (stopping)return stopping
    epoch++
    phase='stopping'
    const current=active ?? waiting
    clearTimeout(waiting?.timer)
    waiting=null
    active=null
    stopping=Promise.all([starting,cleanup(current)]).then(()=>{
      phase='off';issue='';return status()
    }).finally(()=>{stopping=null})
    return stopping
  }
  function change({revision,module,paused}={}) {
    const info=status()
    if (!info.control || info.revision!==revision || typeof paused!=='boolean' ||
        !['group','initiative','voice','stickers'].includes(module) ||
        (!active.paused.has(module) && (!info.modules[module] || info.modules[module]==='off')))return false
    if (paused)active.paused.add(module)
    else active.paused.delete(module)
    active.adapter.invalidateModule(module)
    active.correctionReceipt=null
    active.expressionReceipt=null
    active.decisionReceipt=null
    active.shareTickets.clear()
    active.referenceKey.fill(0)
    active.referenceKey=randomBytes(32)
    active.revision=randomBytes(16).toString('hex')
    return true
  }
  return Object.freeze({start,stop,status,change,notebook,expressionReview,applyCorrection,agenda,action,share})
}
