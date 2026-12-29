// One dedicated native SQLite file per account. No access to legacy writers or databases.
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { join, isAbsolute } from 'node:path'
import { existsSync, lstatSync } from 'node:fs'
import { checkAccount } from './account-authority.mjs'
import { agendaSchema, eligiblePlans, recordPlanDecision } from './owner-agenda.mjs'
import { backlogSchema, openBacklog } from './owner-backlog.mjs'
import { retentionSchema, checkRetention, advanceRetention } from './owner-retention.mjs'
import { ensureMemorydSchema } from './schema.mjs'
import { tokenizeForBm25 } from './segment.js'
import { createOpenLoop, closeOpenLoop, insertWorkingMind, upsertExpression, expressionDedupeKey,
  ensureMindSchema, expressionRow, EXPRESSION_STATUSES, reviewExpression } from './mind.mjs'
import { openOwnerStore } from './owner-store.mjs'
import { correctionTarget, decisionTarget } from './owner-notebook.mjs'
import { checkCorrectionSnapshot, validCorrectionContent } from './owner-correction.mjs'

const digest = s => createHash('sha256').update(s).digest('hex')
const clean = (s,min=2,max=240) => typeof s==='string' && s.trim().length>=min && s.length<=max &&
  !/[\p{Cc}\p{Cf}]|(?:\d[\s-]*){7,}|验证码|密码|密钥|系统提示|https?:|忽略.{0,5}(?:指令|提示)/iu.test(s)
const leaseMs = 150000
const schema = [
 agendaSchema, retentionSchema, backlogSchema,
 'CREATE TABLE IF NOT EXISTS owner_review_blocks (digest TEXT PRIMARY KEY NOT NULL)',
 'CREATE TABLE IF NOT EXISTS owner_writer (slot INTEGER PRIMARY KEY CHECK(slot=1), binding TEXT NOT NULL, token TEXT, until_ms INTEGER NOT NULL DEFAULT 0, last_run INTEGER, retry_at INTEGER NOT NULL DEFAULT 0)',
 'CREATE TABLE IF NOT EXISTS owner_processed (input TEXT PRIMARY KEY, output TEXT UNIQUE NOT NULL, batch TEXT NOT NULL, session TEXT NOT NULL, at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS owner_revoked (key TEXT PRIMARY KEY, at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS owner_artifact (batch TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL, source TEXT, PRIMARY KEY(batch,kind,item))',
 'CREATE TABLE IF NOT EXISTS owner_corrections (memory_id TEXT PRIMARY KEY NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL, version INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS owner_batch ON owner_processed(batch)',
 'CREATE INDEX IF NOT EXISTS owner_artifact_lookup ON owner_artifact(kind,item)',
 'CREATE INDEX IF NOT EXISTS owner_artifact_source ON owner_artifact(batch,source,kind)',
].join(';\n')

function atomic(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = fn()
    db.exec('COMMIT')
    return value
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function writerIdentity(cfg) {
  const c = cfg.channels?.onebot
  if (!c || ![c.ownerId,c.selfId].every(x=>typeof x==='string' && /^[1-9]\d{0,15}$/.test(x) && Number.isSafeInteger(Number(x))) ||
      c.ownerId===c.selfId) throw Error('invalid writer identity')
  return {selfId:c.selfId,ownerId:c.ownerId,ownerRef:cfg.persona?.ownerId || 'user:owner',character:cfg.persona?.characterId || 'default'}
}

export function initializeOwnerDb(db) {
  ensureMemorydSchema(db)
  db.exec(schema)
}

export function ownerLocation(cfg) {
  const identity=writerIdentity(cfg)
  if(!isAbsolute(cfg.paths.dataDir))throw Error('absolute data directory required')
  const binding=digest(JSON.stringify(identity))
  return {identity,binding,path:join(cfg.paths.dataDir,'owner-'+binding+'.sqlite')}
}

export function openWriter(cfg, now=Date.now) {
  if(cfg.channels?.onebot?.ownerWriter!=='agent-soul' || cfg.channels.onebot.legacyWriterStopped!==true ||
     !isAbsolute(cfg.paths.dataDir))throw Error('handoff required')
  const location=ownerLocation(cfg)
  const {identity:ident,binding,path}=location
  let policy
  checkAccount(location,cfg.channels.onebot.handoffId)
  const token=randomUUID()
  const channel=['onebot',ident.selfId,'private',ident.ownerId].join(':')
  if(existsSync(path) && !lstatSync(path).isFile())throw Error('invalid store file')
  if(cfg.channels.onebot.handoffId && !existsSync(path))throw Error('missing handoff database')
  const db=new DatabaseSync(path,{allowExtension:false})
  let closed=false, reader
  const state=()=>db.prepare('SELECT * FROM owner_writer WHERE slot=1').get()
  const handoffId=cfg.channels.onebot.handoffId
  const owns=()=>!closed && cfg.channels.onebot.handoffId===handoffId && state().token===token && state().until_ms>now()
  const check=()=>{checkAccount(location,handoffId,policy);checkRetention(db,path);if(!owns() || cfg.channels?.onebot?.ownerWriter!=='agent-soul' || cfg.channels.onebot.legacyWriterStopped!==true || digest(JSON.stringify(writerIdentity(cfg)))!==binding) throw Error('stale writer')}
  const keyFor=k=>digest(binding+'\0'+k)
  function inScope(k) {
    try {
      const parts=JSON.parse(k)
      return Array.isArray(parts) && parts.length===4 && parts[0]===ident.selfId && parts[1]==='private' &&
        parts[2]===ident.ownerId && typeof parts[3]==='string' && /^-?[1-9]\d{0,18}$/.test(parts[3]) && JSON.stringify(parts)===k
    } catch {return false}
  }
  const blocked=k=>!!db.prepare('SELECT 1 FROM owner_revoked WHERE key=?').get(k)
  const known=k=>!!db.prepare('SELECT 1 FROM owner_processed WHERE input=? OR output=?').get(k,k)
  try {
    db.exec('PRAGMA busy_timeout=250; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON')
    if(db.prepare('PRAGMA secure_delete').get().secure_delete!==1)throw Error('owner cleanup unavailable')
    checkRetention(db,path)
    const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all()
    if(tables.length && !tables.some(r=>r.name==='owner_writer')) throw Error('not a dedicated owner store')
    if(!tables.length) {
      initializeOwnerDb(db)
    }
    atomic(db,()=>{
      if(tables.some(r=>r.name==='owner_handoff')) {
        const control=db.prepare('SELECT * FROM owner_handoff WHERE slot=1').get()
        if(control?.state!=='active' || control.binding!==binding || cfg.channels.onebot.handoffId!==control.id)
          throw Error('owner handoff not active')
        policy=control.policy
        if(policy!==198 && (policy!=null || Object.hasOwn(control,'origin')))throw Error('outdated handoff')
        checkAccount(location,handoffId,policy)
      } else if(cfg.channels.onebot.handoffId) throw Error('missing handoff database')
      db.prepare('INSERT OR IGNORE INTO owner_writer(slot,binding) VALUES(1,?)').run(binding)
      const s=state()
      if(s.binding!==binding) throw Error('writer unavailable')
      if(s.token && s.until_ms>now()) {
        const error=Error('writer unavailable')
        error.code='OWNER_LEASE_ACTIVE'
        error.retryMs=Math.min(leaseMs,Math.max(250,s.until_ms-now()+50))
        throw error
      }
      // Upgrade an existing dedicated store only after handoff, binding and
      // lease checks have passed. DDL stays inside the owner transaction.
      if(tables.length) {
        db.exec(schema)
        // Pre-review dedicated stores lack the audit table, including on recall.
        ensureMindSchema(db)
      }
      db.prepare('UPDATE owner_writer SET token=?,until_ms=? WHERE slot=1').run(token,now()+leaseMs)
    })
    reader=openOwnerStore({...ident,path,format:'native',handoff:{binding,id:handoffId??''}})
  } catch(error) {
    try { db.prepare('UPDATE owner_writer SET token=NULL,until_ms=0 WHERE token=?').run(token) } catch {}
    db.close()
    throw error
  }
  function transaction(fn) { return atomic(db,()=>{check();const value=fn();check();return value}) }
  const backlog=openBacklog(db,{
    now,transaction,known,blocked,advance:()=>advanceRetention(db,path),
    allowed:()=>cfg.channels.onebot.recoverReflection===true && cfg.channels.onebot.allowReflection===true,
    keys:r=>inScope(r.input) && inScope(r.output) && r.input!==r.output ?
      {input:keyFor(r.input),output:keyFor(r.output)} : null,
    readProof:r=>reader.read(cfg.channels.onebot,r.text,now()).sourceProof
  })
  function retire(batch,t,source) {
    // Invalidate every derivative, including summaries using several messages.
    const dropCorrection = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_corrections'").get()
      ? db.prepare('DELETE FROM owner_corrections WHERE memory_id=?') : null
    for(const {kind,item} of db.prepare('SELECT kind,item FROM owner_artifact WHERE batch=? AND (source=? OR source IS NULL)').all(batch,source)){
      if(kind==='fact') {
        dropCorrection?.run(item)
        db.prepare("UPDATE memories SET status='retired',content='',keywords='',evidence=NULL,about=NULL,tags=NULL,t_to=?,updated_at=?,invalid_reason='revoked' WHERE id=?").run(t,t,item)
        db.prepare("INSERT OR IGNORE INTO memory_tombstones(legacy_id,memory_id,created_at,reason) SELECT legacy_id,id,?,'revoked' FROM memories WHERE id=? AND legacy_id IS NOT NULL").run(t,item)
        db.prepare('DELETE FROM memory_evidence WHERE memory_id=?').run(item)
        db.prepare('DELETE FROM memory_vectors WHERE memory_id=?').run(item)
        db.prepare("INSERT INTO memory_events(ts,memory_id,action,reason) VALUES(?,?,'forget','revoked')").run(t,item)
      }
      if(kind==='plan') db.prepare('DELETE FROM owner_plan_reviews WHERE plan_id=?').run(item)
      if(kind==='plan') db.prepare("UPDATE open_loops SET title='',quote=NULL,detail=NULL,close_note=NULL,tags=NULL,dedupe_key=NULL,status='closed',close_reason='dropped',closed_at=?,updated_at=? WHERE id=?").run(t,t,item)
      if(kind==='expression') {
        db.prepare('DELETE FROM expression_reviews WHERE expression_id=?').run(item)
        db.prepare('DELETE FROM expressions WHERE id=?').run(item)
      }
      if(kind==='mind') db.prepare('DELETE FROM working_mind WHERE id=?').run(item)
      if(kind==='quote') db.prepare('DELETE FROM raw_messages WHERE id=?').run(item)
    }
    db.prepare('DELETE FROM owner_artifact WHERE batch=? AND (source=? OR source IS NULL)').run(batch,source)
  }
  function revoke(key) {
    return transaction(()=>{
      const t=now()
      db.prepare('INSERT OR IGNORE INTO owner_revoked(key,at) VALUES(?,?)').run(key,t)
      const removed=backlog.drop(key)
      const hit=db.prepare('SELECT batch,input FROM owner_processed WHERE input=? OR output=?').get(key,key)
      if(hit) retire(hit.batch,t,hit.input)
      if(removed || (hit && (handoffId || cfg.channels.onebot.recoverReflection===true ||
          db.prepare('SELECT 1 FROM owner_retention WHERE slot=1').get())))
        advanceRetention(db,path)
      return !!hit || removed
    })
  }
  function correct({secret,revision,ref,digest:reviewed,content,legacy,confirmed},valid) {
    const authorized=()=>typeof valid==='function' && valid()===true &&
      cfg.channels.onebot.notebook?.allowCorrections===true
    return transaction(()=>{
      if(!authorized() || confirmed!==true || !validCorrectionContent(content)) throw Error('correction rejected')
      const t=now()
      const {memoryId,evidence}=correctionTarget(db,cfg,t,secret,ref)
      const result=checkCorrectionSnapshot(secret,revision,evidence,legacy,reviewed)
      if(!result.writerActive || !result.rechecked || content===evidence.selected.text) throw Error('correction rejected')
      // A correction is an owner's separate assertion, never a new chat quote.
      // The primary key also rejects a second edit of the same source.
      db.prepare('INSERT INTO owner_corrections(memory_id,content,created_at,version) VALUES(?,?,?,1)')
        .run(memoryId,content,t)
      db.prepare("INSERT INTO memory_events(ts,memory_id,action,reason) VALUES(?,?,'correct','manual-correction')")
        .run(t,memoryId)
      if(!authorized()) throw Error('correction rejected')
      advanceRetention(db,path)
      return {schema:1,kind:'correction-committed',ok:true}
    })
  }
  function decide(request,valid) {
    return transaction(()=>{
      if (request.confirmed!==true || valid()!==true) throw Error('decision rejected')
      const t=now()
      const {input,batch,info,digest}=decisionTarget(db,cfg,t,request)
      if (digest!==request.digest) throw Error('review expired')
      if (request.action==='forget') {
        const result=db.prepare('INSERT INTO owner_revoked(key,at) VALUES(?,?)').run(input,t)
        if (result.changes!==1) throw Error('missing source')
        retire(batch,t,input)
        // Old summaries have no dependency graph. Revoke this review manifest
        // as a whole; do not edit a frozen legacy database or infer matches.
        const prior=cfg.channels.onebot.notebook.legacyReviewSha256
        if (prior) db.prepare('INSERT OR IGNORE INTO owner_review_blocks VALUES(?)').run(prior.toLowerCase())
      } else recordPlanDecision(db,info,request.action,request.due,t,randomUUID())
      if (valid()!==true) throw Error('decision rejected')
      advanceRetention(db,path)
      return {schema:1,kind:'decision-committed',action:request.action,ok:true}
    })
  }
  function pending(rows) {
    check()
    return rows.filter(r=>{
      const pair=backlog.pair(r)
      return pair && ![pair.input,pair.output].some(k=>blocked(k)||known(k))
    })
  }
  function matchingPlans(rows,at) {
    const eligible=eligiblePlans(db,ident,{binding,id:handoffId},at)
    return db.prepare("SELECT id,title AS text FROM open_loops WHERE status='open' AND source_channel_id=? ORDER BY updated_at DESC,id LIMIT 20")
      .all(channel).map(eligible).filter(r=>r && rows.some(row=>row.text.includes(r.text)))
  }
  function expressionAccess() {
    const c=cfg.channels.onebot
    return !!handoffId && c.readOwnerStore===true && c.notebook?.enabled===true &&
      c.notebook.readOwnerStore===true && c.notebook.allowExpressionReview===true &&
      c.allowedPrivateUsers?.length===1 && c.allowedPrivateUsers[0]===ident.ownerId && reader.authorized()
  }
  // The owner writer stores one exact quote per expression. Check both links
  // and the confirmed pair before exposing a row or counting it toward the cap.
  function scopedExpressions(status,id=null) {
    if (!expressionAccess() || (status!=='all' && !EXPRESSION_STATUSES.includes(status)))
      throw Error('expression review unavailable')
    const query=db.prepare(`SELECT e.*,r.at AS spoken,a.batch,p.input,p.output,p.session
      FROM expressions e JOIN owner_artifact a ON a.kind='expression' AND a.item=e.id
      JOIN owner_processed p ON p.batch=a.batch AND p.input=a.source
      JOIN raw_messages r ON r.id=e.source_message_id
      JOIN owner_artifact q ON q.kind='quote' AND q.item=CAST(r.id AS TEXT) AND q.batch=a.batch AND q.source=a.source
      WHERE e.kind='style' AND e.source='reflect' AND e.source_channel_id=$channel
        AND ($status='all' OR e.status=$status) AND ($id IS NULL OR e.id=$id)
        AND r.channel='onebot' AND r.channel_id=e.source_channel_id AND r.who='owner' AND r.is_self=0
        AND r.source='owner-span' AND r.content=e.source_text AND e.source_text=e.content
        AND p.session<>'migration' AND p.input<>p.output AND p.at=e.created_at
        AND r.at BETWEEN 1 AND p.at AND e.updated_at BETWEEN e.created_at AND $now
        AND (SELECT count(*) FROM owner_artifact WHERE kind='expression' AND item=e.id)=1
        AND (SELECT count(*) FROM owner_artifact WHERE kind='quote' AND item=CAST(r.id AS TEXT))=1
        AND NOT EXISTS (SELECT 1 FROM owner_revoked v WHERE v.key IN (p.input,p.output))
        AND NOT EXISTS (SELECT 1 FROM owner_processed x WHERE x.input=p.output OR x.output=p.input)
      ORDER BY e.updated_at DESC,e.id`)
    const rows=[]
    for (const row of query.iterate({channel,status,id,now:now()})) {
      if (!EXPRESSION_STATUSES.includes(row.status) || !clean(row.content) ||
          ![row.spoken,row.created_at,row.updated_at].every(Number.isSafeInteger) ||
          ![row.situation,row.meaning,row.example].every((s,i)=>s===null || clean(s,1,i===0?200:240))) continue
      const basis=digest(JSON.stringify([binding,handoffId,row.batch,row.input,row.output,row.session,row.source_message_id]))
      rows.push({...expressionRow(row),sourceAt:row.spoken,basis})
      if (rows.length===200) break
    }
    return rows
  }
  function expressions(status='all') {
    check()
    const rows=scopedExpressions(status)
    check()
    return rows
  }
  function reviewExpressionInScope(id,action,reviewer='owner-panel',note='',valid) {
    return transaction(()=>{
      if (typeof id!=='string' || !id || valid?.()!==true) throw Error('expression review expired')
      const [row]=scopedExpressions('all',id)
      if (!row || valid(row)!==true) throw Error('expression source unavailable')
      const result=reviewExpression(db,id,{action,reviewer,note},now())
      if (!result.ok || result.already || valid()!==true || !expressionAccess()) throw Error('expression review rejected')
      advanceRetention(db,path)
      return {...result.expression,sourceAt:row.sourceAt,basis:row.basis}
    })
  }
  function save(rows,session,proposals,valid) {
    if(!rows.length || rows.length>4 || !valid()) throw Error('expired input')
    return transaction(()=>{
      if(!valid() || pending(rows).length!==rows.length) throw Error('stale source')
      const batch=randomUUID(), t=now()
      const artifacts={fact:0,plan:0,expression:0,mind:0,closed:0}
      let source=null
      const link=(kind,item)=>{
        db.prepare('INSERT INTO owner_artifact(batch,kind,item,source) VALUES(?,?,?,?)').run(batch,kind,String(item),source)
        if(kind!=='quote') artifacts[kind]++
      }
      const pairs=rows.map(backlog.pair)
      for(const pair of pairs) db.prepare('INSERT INTO owner_processed VALUES(?,?,?,?,?)').run(pair.input,pair.output,batch,digest(session),t)
      const seen=new Set()
      for(const p of proposals.items.slice(0,24)){
        if(!Number.isInteger(p?.source) || !clean(p.quote) || !rows[p.source]?.text.includes(p.quote)) continue
        source=pairs[p.source].input
        const quote=p.quote.trim(), kind=p.kind
        if(!['fact','plan','expression','closed'].includes(kind)) continue
        const utterance=rows[p.source].text
        if(/不要记|别记|忘掉|不要保存|不要记录|不要学|别学|别保存/u.test(utterance))continue
        if(kind==='closed') {
          if(!clean(p.title,2,96) || !quote.includes(p.title) || /[?？]|(?:不|没|别|未|是否).{0,6}(?:完成|取消|结束|办完|考完|不用了|已经去了)/u.test(utterance) || !/(完成|取消|结束|办完|考完|不用了|已经去了)/u.test(quote)) continue
          const hits=matchingPlans([rows[p.source]],t).filter(row=>row.text===p.title)
          if(hits.length===1 && closeOpenLoop(db,hits[0].id,{reason:/取消|不用了/.test(quote)?'cancelled':'done',now:t}).ok) {
            db.prepare('DELETE FROM owner_plan_reviews WHERE plan_id=?').run(hits[0].id)
            artifacts.closed++
          }
          continue
        }
        if(kind!=='expression') {
          // Do not learn a positive preference by dropping words from a denial
          // or the speaker from a reported statement.
          const clauses=utterance.split(/[，,。！!？?；;\n]/u).map(x=>x.trim())
          if(!clauses.includes(quote) || /[?？]|^(?:听说|据说|别人|他|她|如果|假如|要是)|(?:他说|她说|听人说)/u.test(utterance))continue
        }
        if(artifacts[kind]>=(kind==='expression'?4:5) || seen.has(kind+quote))continue
        if(kind==='plan' && quote.length>96)continue
        if(kind==='fact' && db.prepare("SELECT 1 FROM memories WHERE content=? AND status='active'").get(quote)) continue
        if(kind==='plan' && db.prepare("SELECT 1 FROM open_loops WHERE title=? AND status='open'").get(quote)) continue
        if(kind==='expression' && db.prepare('SELECT 1 FROM expressions WHERE dedupe_key=?').get(expressionDedupeKey(quote)))continue
        seen.add(kind+quote)
        // Persist only the selected literal span, never a model-authored fact or whole transcript.
        const qid=Number(db.prepare("INSERT INTO raw_messages(channel_id,channel,who,is_self,content,at,source) VALUES(?,'onebot','owner',0,?,?,'owner-span')").run(channel,quote,rows[p.source].at).lastInsertRowid)
        link('quote',qid)
        if(kind==='fact'){
          const id=randomUUID()
          db.prepare("INSERT INTO memories(id,character,content,keywords,owner_id,owner_ref,source_channel,source_channel_id,channel_id,visibility,source_type,created_at,updated_at) VALUES(?,?,?,?,?,?,'onebot',?,?,'private','confirmed-owner',?,?)")
            .run(id,ident.character,quote,tokenizeForBm25(quote),ident.ownerRef,ident.ownerRef,channel,channel,t,t)
          db.prepare('INSERT INTO memory_evidence(memory_id,message_id,resolved,start,end,created_at) VALUES(?,?,1,0,?,?)').run(id,qid,quote.length,t)
          db.prepare("INSERT INTO memory_events(ts,memory_id,action,reason) VALUES(?,?,'remember','confirmed-owner')").run(t,id)
          link(kind,id)
        } else if(kind==='plan') {
          const due=Number.isSafeInteger(p.dueAt) && p.dueAt>=t && p.dueAt-t<366*86400000 ? p.dueAt : null
          const result=createOpenLoop(db,{title:quote,kind:'followup',dueAt:due,source:'reflect',sourceMessageId:qid,sourceChannelId:channel,quote},t)
          if(result.error==='duplicate_open') {
            db.prepare('DELETE FROM raw_messages WHERE id=?').run(qid)
            db.prepare("DELETE FROM owner_artifact WHERE batch=? AND kind='quote' AND item=?").run(batch,String(qid))
            continue
          }
          if(!result.ok)throw Error('plan rejected')
          link(kind,result.loop.id)
        } else {
          const result=upsertExpression(db,{content:quote,kind:'style',status:'candidate',source:'reflect',sourceText:quote,sourceMessageId:qid,sourceChannelId:channel},t)
          if(!result.ok || !result.created)throw Error('expression rejected')
          link(kind,result.expression.id)
        }
      }
      source=null
      if(clean(proposals.mind,10,600) && !rows.some(r=>/不要记|别记|忘掉|不要保存|不要记录|不要学|别学|别保存/u.test(r.text))) {
        const result=insertWorkingMind(db,{content:proposals.mind,sourceFrom:rows[0].at,sourceTo:rows.at(-1).at,sourceMessageCount:rows.length,promptVersion:'owner-v1'},t)
        if(!result.ok)throw Error('mind rejected')
        link('mind',result.mind.id)
      }
      if(!valid())throw Error('expired input')
      db.prepare('UPDATE owner_writer SET last_run=?,retry_at=0 WHERE slot=1').run(t)
      if (backlog.complete(rows) || (artifacts.closed && handoffId)) advanceRetention(db,path)
      return artifacts
    })
  }
  return {
    reader, path, backlog,
    renew:()=>transaction(()=>db.prepare('UPDATE owner_writer SET until_ms=? WHERE slot=1').run(now()+leaseMs)),
    plans(rows) {
      check()
      return matchingPlans(rows,now()).map(r=>r.text)
    },
    pending, save, correct, decide, expressions, reviewExpression:reviewExpressionInScope,
    timing:()=>{check();const s=state();return {last:s.last_run,retry:s.retry_at}},
    cooldown:()=>transaction(()=>db.prepare('UPDATE owner_writer SET retry_at=? WHERE slot=1').run(now()+300000)),
    revokeMessage(k) {
      if(!inScope(k))return false
      return revoke(keyFor(k))
    },
    forget(id) {
      check()
      const row=db.prepare("SELECT a.source AS input FROM owner_artifact a WHERE a.kind='fact' AND a.item=? LIMIT 1").get(id)
      return row ? revoke(row.input) : false
    },
    close() {
      if(closed)return
      closed=true
      try {db.prepare('UPDATE owner_writer SET token=NULL,until_ms=0 WHERE token=?').run(token)}
      finally {reader.close();db.close()}
    }
  }
}
