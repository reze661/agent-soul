// Offline, one owner per newly reserved native store. Never open old data for writing.
import { DatabaseSync, backup } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, openSync, statSync, lstatSync, realpathSync, mkdtempSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { initializeOwnerDb, ownerLocation } from './owner-writer.mjs'
import { assertLegacyStopped } from './legacy-fence.mjs'
import { lockAccount, checkAccount } from './account-authority.mjs'
import { openInboxJournal } from '../channels/onebot-qq/journal.mjs'
import { checkRetention } from './owner-retention.mjs'
import { factProof } from './owner-notebook.mjs'
import { canProve, planProof, generation } from './owner-plan-proof.mjs'
import { createOpenLoop } from './mind.mjs'
import { tokenizeForBm25 } from './segment.js'

const hash=x=>createHash('sha256').update(x).digest('hex')
const positive=x=>Number.isSafeInteger(x)&&x>0
const need=(x,reason)=>{if(!x)throw Error(reason)}
const has=(db,t)=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(t)
function transaction(db,fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result=fn()
    db.exec('COMMIT')
    return result
  } catch(e) {if(db.isTransaction)db.exec('ROLLBACK');throw e}
}
function healthy(db) {
  need(db.prepare('PRAGMA quick_check').get().quick_check==='ok','sqlite check failed')
  need(!db.prepare('PRAGMA foreign_key_check').get(),'broken reference')
}
function pin(cfg,old) {
  const {identity:i,binding,path}=ownerLocation(cfg)
  const configuredAt=cfg?.channels?.onebot?.handoffAt
  need(configuredAt===undefined || positive(configuredAt),'invalid handoff time')
  const handoffAt=configuredAt ?? 0
  need(old && i.ownerId===old.ownerId && i.selfId===old.selfId && old.ownerRef?.trim() &&
    !reservedOwner(old.ownerRef,i) &&
    old.character?.trim() && old.bindingVerified===true,'source mapping required')
  need(isAbsolute(old.path) && isAbsolute(old.queuePath) && lstatSync(old.path).isFile() &&
    lstatSync(old.queuePath).isFile() && realpathSync(old.path)!==realpathSync(old.queuePath),'invalid source paths')
  const channel='private:'+i.ownerId
  const table='v2_'+hash('qq/v2/'+channel).slice(0,32)+'_open_loops'
  const origin=hash(JSON.stringify([binding,old.character,old.ownerRef,realpathSync(old.path),realpathSync(old.queuePath)]))
  return {binding,path,i,channel,table,origin,old,handoffAt}
}
function checkStopped(cfg,p) {
  const c=cfg.channels.onebot
  need(c.legacyWriterStopped===true && c.ownerWriter==='agent-soul' && c.backfill===false &&
    c.deliveryEnabled===false && c.paused===true,'offline handoff required')
  need(statSync(p.old.queuePath).size===0,'legacy queue not drained')
  need(pin(cfg,p.old).origin===p.origin,'binding changed')
}
function source(p) {
  const db=new DatabaseSync(p.old.path,{readOnly:true,allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=500; BEGIN')
    healthy(db)
    for(const t of ['memories','memory_tombstones','memory_evidence','raw_messages',p.table,'qq_turns'])
      need(has(db,t),'source tables incomplete')
    return db
  } catch(e){db.close();throw e}
}
// Hash logical rows, not file bytes. WAL commits must be visible; no page-level
// copies, chat transcript dumps or model calls are needed to validate a cutover.
function fingerprint(db,tables) {
  const h=createHash('sha256')
  for(const name of tables){
    h.update((typeof name==='string'?name:name[0])+'\n')
    const [sql,args]=typeof name==='string'?['SELECT * FROM '+name+' ORDER BY rowid',[]]:name
    const q=db.prepare(sql)
    q.setReadBigInts(true)
    for(const row of q.iterate(...args))h.update(JSON.stringify(row,(_,v)=>typeof v==='bigint'?['int',String(v)]:v)+'\n')
  }
  return h.digest('hex')
}
function inputHash(db,p){
  // Compare only the pinned owner's sources. A group message must not enter the
  // export or cause an unrelated owner migration to fail.
  const where="character=? AND owner_ref=? AND source_channel='qq' AND source_channel_id=?"
  const args=[p.old.character,p.old.ownerRef,p.channel]
  return fingerprint(db,[
    ['SELECT * FROM memories WHERE '+where+' ORDER BY id',args],
    ['SELECT legacy_id,memory_id,at FROM memory_tombstones WHERE legacy_id IN (SELECT legacy_id FROM memories WHERE '+where+
      ') OR memory_id IN (SELECT id FROM memories WHERE '+where+') ORDER BY legacy_id,memory_id',[...args,...args]],
    ['SELECT * FROM memory_evidence WHERE memory_id IN (SELECT id FROM memories WHERE '+where+') ORDER BY rowid',args],
    ["SELECT id,content,at FROM raw_messages WHERE channel='qq' AND channel_id=? AND is_self=0 ORDER BY id",[p.channel]],
    ['SELECT * FROM '+p.table+' WHERE source_channel_id=? ORDER BY id',[p.channel]],
    ['SELECT turn_key,message_id,user_raw_id,user_at,status FROM qq_turns WHERE user_id=? ORDER BY turn_key',[p.i.ownerId]],
  ])
}
function outputHash(db) {
  const tables=['memories','memory_tombstones','memory_evidence','memory_events','raw_messages',
    'open_loops','working_mind','expressions','owner_processed','owner_revoked','owner_artifact','memory_vectors']
  // Preserve the original digest for older databases and an unused extension.
  // After the last correction is removed, memory_events still covers its audit trail.
  if (has(db,'owner_corrections') && db.prepare('SELECT 1 FROM owner_corrections LIMIT 1').get())
    tables.push(['SELECT * FROM owner_corrections ORDER BY memory_id',[]])
  for (const [name,column] of [['owner_plan_reviews','plan_id'],['owner_retention','slot'],['owner_review_blocks','digest'],['owner_pending','input']]) {
    if (has(db,name) && db.prepare('SELECT 1 FROM '+name+' LIMIT 1').get())
      tables.push(['SELECT * FROM '+name+' ORDER BY '+column,[]])
  }
  return fingerprint(db,tables)
}
function getPending(db,p){
  return db.prepare("SELECT count(*) n FROM qq_turns WHERE user_id=? AND coalesce(status,'')<>'done'").get(p.i.ownerId).n
}
// An owner partition identifies the speaker, not necessarily the subject.
function reservedOwner(value,i) {
  return ['self','assistant','bot','shared','relationship',i.selfId].includes(value.trim().toLowerCase())
}
function ownerStatement(m,{i,old}) {
  const ownerIds=[old.ownerRef,i.ownerId,'user:owner']
  const owner=String(m.owner_id??'').trim()
  if(owner && (reservedOwner(owner,i)||!ownerIds.includes(owner)))return false
  const subjects=[m.about,m.subject].map(x=>String(x??'').trim()).filter(Boolean)
  if(subjects.some(x=>reservedOwner(x,i)||!(x==='owner'||ownerIds.includes(x))))return false
  if(/(?:^|[-_:./\s])(?:shared|relationship|self|assistant|bot)(?:$|[-_:./\s])/iu.test(m.source_type??''))return false
  // A title may contain first-person plural language. Never change the stored quote.
  const text=m.content.trim().replace(/《[^《》\r\n]{1,80}》/gu,'《书名》').replace(/[。！!]$/u,'')
  if(!text || /我们|咱|我俩|你|他|她|一起|共同|小鱼|大肥鱼|[。！？!?；;“”「」『』\r\n]/u.test(text))return false
  // A missing subject requires a direct, single-speaker self-description.
  return subjects.length>0 || /^我(?:最|很|特别|一直|不|也|更|比较|非常|仍然)?(?:喜欢|爱|讨厌|偏爱|想|会|擅长|习惯|收藏|学过|住在)[^，,：:]+$/u.test(text)
}
function ownerQuote(m,rows,raw,channel) {
  if(rows.length!==1)return null
  const [e]=rows
  if(!positive(e.message_id)||e.resolved!==1||e.relation!=='quote'||
     !Number.isSafeInteger(e.start)||e.start<0||!Number.isSafeInteger(e.end)||
     e.end-e.start<2||e.end-e.start>900)return null
  const msg=raw.get(e.message_id,channel)
  if(!msg||typeof msg.content!=='string'||!positive(msg.at)||e.end>msg.content.length||
     msg.content.slice(e.start,e.end)!==m.content||(m.evidence && m.evidence!==m.content))return null
  // Reject a phrase cut out of someone else's statement, a negation or a question.
  const before=msg.content.slice(0,e.start).trimEnd(),after=msg.content.slice(e.end).trimStart()
  if((before&&!/[。！!；;.]$/u.test(before))||(after&&!/^[。！!；;.]/u.test(after)))return null
  return {id:msg.id,at:msg.at,text:m.content}
}
function transfer(src,dst,p) {
  const {i,binding,channel,old}=p
  const handoff=dst.prepare('SELECT id,binding FROM owner_handoff WHERE slot=1').get()
  const target=['onebot',i.selfId,'private',i.ownerId].join(':')
  const stats={facts:0,plans:0,quotes:0,tombstones:0,completed:0,unmappedTurns:0,excludedFacts:0,excludedPlans:0,closed:0}
  const map=new Map(), turns=new Map(), batches=new Map(), retired=new Set(), retiredIds=new Set()
  const newId=(kind,id)=>hash(JSON.stringify([binding,kind,String(id)]))
  const raw=src.prepare("SELECT id,content,at FROM raw_messages WHERE id=? AND channel='qq' AND channel_id=? AND is_self=0")
  const ev=src.prepare("SELECT message_id,start,end,resolved,relation FROM memory_evidence WHERE memory_id=? ORDER BY rowid")
  const all=src.prepare("SELECT * FROM memories WHERE character=? AND owner_ref=? AND source_channel='qq' AND source_channel_id=? ORDER BY id")
  const args=[old.character,old.ownerRef,channel]
  const tomb=dst.prepare("INSERT OR IGNORE INTO memory_tombstones(legacy_id,memory_id,reason,created_at) VALUES(?,?,'legacy',?)")
  const scope=" FROM memories WHERE character=? AND owner_ref=? AND source_channel='qq' AND source_channel_id=?"
  const tombs=src.prepare('SELECT legacy_id,memory_id,at FROM memory_tombstones WHERE legacy_id IN (SELECT legacy_id'+scope+') OR memory_id IN (SELECT id'+scope+')')
  for(const t of tombs.iterate(...args,...args)){
    if(positive(t.legacy_id))retired.add(t.legacy_id)
    if(t.memory_id!=null)retiredIds.add(String(t.memory_id))
  }
  const ids=new Set()
  for(const m of all.iterate(...args)){
    need(typeof m.id==='string' && m.id.length>0 && !ids.has(m.id),'ambiguous source id')
    ids.add(m.id)
    if(['retired','forgotten'].includes(m.status) && positive(m.legacy_id))retired.add(m.legacy_id)
  }
  need(ids.size>0,'no matching owner rows; check mapping')
  for(const m of all.iterate(...args)){
    if(positive(m.legacy_id) && (retired.has(m.legacy_id)||retiredIds.has(m.id))) {
      retired.add(m.legacy_id)
      stats.tombstones+=tomb.run(m.legacy_id,newId('memory',m.id),m.updated_at).changes
    }
  }
  // A source with no scoped memory row cannot prove an orphan tombstone's
  // owner. It stays in the old file; no later merge into this store is allowed.
  function batchFor(rawId,fallback,at) {
    const input=turns.get(rawId) || newId('local',fallback)
    if(!batches.has(input)){
      const batch=newId('batch',input)
      dst.prepare("INSERT INTO owner_processed(input,output,batch,session,at) VALUES(?,?,?,'migration',?)").run(input,newId('output',input),batch,at)
      batches.set(input,batch)
    }
    return {input,batch:batches.get(input)}
  }
  for(const r of src.prepare("SELECT message_id,user_raw_id,user_at FROM qq_turns WHERE user_id=? AND status='done' ORDER BY turn_key").iterate(i.ownerId)){
    if(!/^-?[1-9]\d{0,18}$/.test(String(r.message_id))){
      stats.unmappedTurns++;continue
    }
    const key=hash(binding+'\0'+JSON.stringify([i.selfId,'private',i.ownerId,String(r.message_id)]))
    need(!batches.has(key),'ambiguous turn')
    if(!positive(r.user_raw_id)||!raw.get(r.user_raw_id,channel)){
      // A missing original can never prove a fact, but a known completed
      // platform input still prevents a second reply to that message.
      dst.prepare("INSERT INTO owner_processed(input,output,batch,session,at) VALUES(?,?,?,'migration',?)")
        .run(key,newId('output',key),newId('batch',key),positive(r.user_at)?r.user_at:p.handoffAt)
      batches.set(key,newId('batch',key))
      stats.unmappedTurns++
      continue
    }
    need(!turns.has(r.user_raw_id),'ambiguous turn')
    turns.set(r.user_raw_id,key)
    batchFor(r.user_raw_id,'',r.user_at)
    stats.completed++
  }
  const link=(ref,kind,id)=>dst.prepare('INSERT INTO owner_artifact(batch,kind,item,source) VALUES(?,?,?,?)').run(ref.batch,kind,String(id),ref.input)
  function quote(ref,text,at){
    const q=dst.prepare("INSERT INTO raw_messages(channel_id,channel,who,is_self,content,at,source) VALUES(?,'onebot','owner',0,?,?,'migration-span')").run(target,text,at)
    link(ref,'quote',q.lastInsertRowid)
    stats.quotes++
    return Number(q.lastInsertRowid)
  }
  const sameTime=dst.prepare("SELECT 1 FROM owner_processed WHERE input=? AND session='migration' AND at=?")
  const legacyIds=new Set()
  for(const m of all.iterate(...args)){
    if(m.status!=='active'||m.invalid_reason!=null||m.superseded_by!=null||m.t_to!=null||
       !['normal','private'].includes(m.visibility)||retired.has(m.legacy_id)||retiredIds.has(m.id)||
       (m.legacy_id!=null && !positive(m.legacy_id))||!m.content?.trim()||!positive(m.created_at)||
       m.kind!=='fact'){
      stats.excludedFacts++;continue
    }
    if(m.legacy_id!=null){
      need(!legacyIds.has(m.legacy_id),'ambiguous legacy id')
      legacyIds.add(m.legacy_id)
    }
    const span=ownerStatement(m,p) ? ownerQuote(m,ev.all(m.id),raw,channel) : null
    if(!span){stats.excludedFacts++;continue}
    const id=newId('memory',m.id)
    const ref=batchFor(span.id,'fact:'+m.id,m.created_at)
    dst.prepare("INSERT INTO memories(id,legacy_id,character,kind,content,keywords,owner_id,owner_ref,source_channel,source_channel_id,channel_id,visibility,importance,importance_raw,valence,status,source_type,t_from,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'onebot',?,?,'private',?,?,?,'active','migration',?,?,?)")
      .run(id,m.legacy_id,i.character,m.kind,m.content,tokenizeForBm25(m.content),i.ownerRef,i.ownerRef,target,target,
        m.importance??0.5,m.importance_raw??2,m.valence??0,m.t_from,m.created_at,m.updated_at??m.created_at)
    link(ref,'fact',id)
    // Only the source database can distinguish a completed platform turn
    // from a local fallback batch. Never backfill proof from a sliced quote.
    if(m.visibility==='private' && positive(m.legacy_id) && turns.has(span.id) && sameTime.get(ref.input,span.at)){
      link(ref,'fact-proof',factProof(binding,handoff.id,id,m.content,span.at,ref.input))
    }
    const q=quote(ref,span.text,span.at)
    dst.prepare("INSERT INTO memory_evidence(memory_id,message_id,relation,resolved,start,end,created_at) VALUES(?,?,'quote',1,0,?,?)").run(id,q,span.text.length,span.at)
    map.set(m.id,{id,ref,rawId:span.id})
    stats.facts++
  }
  for(const r of src.prepare('SELECT * FROM '+p.table+' WHERE source_channel_id=? ORDER BY id').iterate(channel)){
    if(r.status==='closed'||r.closed_at!=null){stats.closed++;continue}
    const parent=map.get(r.source_memory_id)
    const msg=r.source_message_id==null?null:raw.get(r.source_message_id,channel)
    if(r.status!=='open'||r.close_reason!=null||!r.title?.trim()||!positive(r.created_at)||
       (r.due_at!=null && (!Number.isSafeInteger(r.due_at) || r.due_at<=p.handoffAt))||
       (r.source_memory_id!=null && !parent) ||
       (r.source_message_id!=null && (!msg||typeof r.quote!=='string'||r.quote.length<2||r.quote.length>900||!msg.content.includes(r.quote))) ||
       (!msg&&!parent&&r.source!=='manual') || (msg&&parent&&parent.rawId!==msg.id)){
      stats.excludedPlans++;continue
    }
    const ref=parent?.ref??batchFor(msg?.id,'plan:'+r.id,r.created_at)
    const q=msg?quote(ref,r.quote,msg.at):null
    const result=createOpenLoop(dst,{title:r.title,kind:r.kind,priority:r.priority,dueAt:r.due_at,
      source:msg||parent?'migration':'manual',sourceChannelId:target,sourceMemoryId:parent?.id,
      sourceMessageId:q,quote:q?r.quote:null},r.created_at)
    need(result.ok,'plan import conflict')
    dst.prepare('UPDATE open_loops SET updated_at=?,last_touched_at=? WHERE id=?').run(r.updated_at,r.last_touched_at,result.loop.id)
    link(ref,'plan',result.loop.id)
    // An unmapped, manual or partial quote remains passive. Never backfill
    // this proof from a previously migrated, already sliced message.
    if (canProve(r,msg,turns.has(msg?.id))) {
      const row=planProof(dst,result.loop.id,handoff,i)
      if (row) link(ref,'plan-proof',row.proof)
    }
    stats.plans++
  }
  return stats
}

function checkReport(db,stats) {
  const count=t=>db.prepare('SELECT count(*) n FROM '+t).get().n
  for(const [field,table] of Object.entries({facts:'memories',plans:'open_loops',quotes:'raw_messages',tombstones:'memory_tombstones'}))
    need(count(table)===stats[field],'incomplete '+field)
  need(!db.prepare("SELECT 1 FROM memories m LEFT JOIN memory_evidence e ON e.memory_id=m.id WHERE e.memory_id IS NULL OR m.visibility<>'private'").get(),'missing evidence')
  need(!db.prepare("SELECT 1 FROM open_loops p LEFT JOIN memories m ON m.id=p.source_memory_id WHERE p.source_memory_id IS NOT NULL AND m.id IS NULL").get(),'orphan plan')
  healthy(db)
}
export function stageOwner(cfg,old) {
  const p=pin(cfg,old)
  p.handoffAt=Math.max(p.handoffAt,Date.now())
  checkStopped(cfg,p)
  const src=source(p)
  let dst
  try {
    need(!getPending(src,p),'unfinished legacy turns')
    need(src.prepare("SELECT 1 FROM memories WHERE character=? AND owner_ref=? AND source_channel='qq' AND source_channel_id=? LIMIT 1")
      .get(old.character,old.ownerRef,p.channel),'no matching owner rows; check mapping')
    const hashBefore=inputHash(src,p)
    const id=randomUUID()
    // New file only. Never overwrite a native database or merge into a running owner.
    closeSync(openSync(p.path,'wx',0o600))
    dst=new DatabaseSync(p.path,{allowExtension:false})
    checkRetention(dst,p.path)
    dst.exec("CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY CHECK(slot=1),id TEXT NOT NULL,binding TEXT NOT NULL,origin TEXT NOT NULL,state TEXT NOT NULL,policy INTEGER NOT NULL,handoff_at INTEGER NOT NULL,source_hash TEXT,target_hash TEXT,report TEXT)")
    dst.prepare("INSERT INTO owner_handoff(slot,id,binding,origin,state,policy,handoff_at) VALUES(1,?,?,?,?,198,?)").run(id,p.binding,p.origin,'building',p.handoffAt)
    initializeOwnerDb(dst)
    return transaction(dst,()=>{
      dst.prepare('INSERT INTO owner_writer(slot,binding) VALUES(1,?)').run(p.binding)
      const report=transfer(src,dst,p)
      checkReport(dst,report)
      // A baseline for pending decisions keeps sibling inspections stable.
      if (dst.prepare("SELECT 1 FROM owner_artifact WHERE kind='plan-proof' LIMIT 1").get())
        generation(cfg.paths.dataDir,{id,binding:p.binding},true)
      checkStopped(cfg,p)
      const targetHash=outputHash(dst)
      dst.prepare("UPDATE owner_handoff SET state='staged',source_hash=?,target_hash=?,report=? WHERE slot=1")
        .run(hashBefore,targetHash,JSON.stringify(report))
      return {id,state:'staged',report}
    })
  } finally {dst?.close();src.close()}
}

// Reopen both files at each transition. Holding a read snapshot alone cannot
// stop a legacy process. The host must stop producers before acknowledging it.
export function transitionOwner(cfg,old,id,action) {
  need(['activate','rollback','inspect'].includes(action),'unsupported transition')
  const p=pin(cfg,old)
  checkStopped(cfg,p)
  need(lstatSync(p.path).isFile(),'missing staged file')
  const db=new DatabaseSync(p.path,{allowExtension:false})
  let src,authority
  const loc=ownerLocation(cfg)
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=250')
    const result=transaction(db,()=>{
      const row=db.prepare('SELECT * FROM owner_handoff WHERE slot=1').get()
      need(row && row.id===id && row.binding===p.binding && row.origin===p.origin && row.report,'wrong stage')
      const writer=db.prepare('SELECT * FROM owner_writer WHERE slot=1').get()
      need(writer.binding===p.binding && writer.token===null,'writer not released')
      const report=JSON.parse(row.report)
      checkRetention(db,p.path)
      const changed=outputHash(db)!==row.target_hash
      if(action==='inspect')return {state:row.state,changed,report}
      need(!changed,'native data changed; preserve and reconcile before switching')
      need(action==='activate' ? row.state==='staged' : ['staged','active'].includes(row.state),'invalid transition')
      checkReport(db,report)
      src=source(p)
      need(!getPending(src,p) && inputHash(src,p)===row.source_hash,'source changed; rebuild in a fresh directory')
      const version=src.prepare('PRAGMA data_version')
      const start=version.get().data_version
      src.exec('ROLLBACK')
      checkStopped(cfg,p)
      need(start===version.get().data_version,'concurrent legacy write')
      if(action==='activate'){
        need(row.policy===198 && positive(row.handoff_at),'outdated stage; rebuild in a fresh directory')
        const freeze=assertLegacyStopped(old)
        authority=lockAccount(p.i.selfId)
        if(authority.current())checkAccount(loc,id,198)
        else openInboxJournal(cfg.paths.dataDir).close()
        const first=db.prepare("SELECT min(due_at) AS due FROM open_loops WHERE status='open'").get().due
        // A fixed staging time may never extend a plan past actual activation.
        const at=Math.max(row.handoff_at,p.handoffAt,Date.now())
        need(first==null||(positive(first)&&first>at),'plan expired before activation; rebuild in a fresh directory')
        need(assertLegacyStopped(old)===freeze,'legacy fence changed')
        need(start===version.get().data_version,'concurrent legacy write')
        authority.bind(loc,id,freeze)
      }else if(row.policy===198){
        authority=lockAccount(p.i.selfId)
        if(row.state==='active'||authority.current()?.batch===id){
          checkAccount(loc,id,198)
          // A platform attempt can outlive a crash even with no new owner
          // facts. Never discard that claim by rolling back to a blank inbox.
          need(authority.unused(),'inbox used; preserve and reconcile before switching')
          const journal=new DatabaseSync(join(cfg.paths.dataDir,'onebot-inbox.sqlite'),{readOnly:true,allowExtension:false})
          try{need(journal.prepare('SELECT seen_ms FROM watermark WHERE slot=1').get()?.seen_ms===0,
            'inbox used; preserve and reconcile before switching')}finally{journal.close()}
        }
      }
      const state=action==='activate'?'active':'rolled-back'
      db.prepare('UPDATE owner_handoff SET state=? WHERE slot=1').run(state)
      return {state,report}
    })
    if(action==='rollback')authority?.release(loc,id)
    return result
  } finally {authority?.close();src?.close();db.close()}
}

// Freeze before backup. A verified copy is intentionally not a second sender.
function freezeState(cfg,id,from,to,expected) {
  const {binding,path}=ownerLocation(cfg)
  const c=cfg.channels.onebot
  need(c.paused===true && c.deliveryEnabled===false && c.legacyWriterStopped===true &&
       c.handoffId===id && c.ownerWriter==='agent-soul' && lstatSync(path).isFile(),'offline recovery required')
  const db=new DatabaseSync(path,{allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=250')
    return transaction(db,()=>{
      const row=db.prepare('SELECT * FROM owner_handoff WHERE slot=1').get()
      const writer=db.prepare('SELECT * FROM owner_writer WHERE slot=1').get()
      need(row?.binding===binding && row.id===id && from.includes(row.state),'invalid recovery state')
      need(writer.binding===binding && writer.token===null,'writer not released')
      healthy(db)
      checkRetention(db,path)
      need(!has(db,'owner_pending') || !db.prepare('SELECT 1 FROM owner_pending LIMIT 1').get(),
        'pending reflection must be drained or disabled before backup')
      const digest=outputHash(db)
      if(expected)need(digest===expected,'primary changed after backup')
      db.prepare('UPDATE owner_handoff SET state=? WHERE slot=1').run(to)
      return {binding,path,digest,changed:digest!==row.target_hash}
    })
  } finally {db.close()}
}

export async function preserveOwner(cfg,id,root) {
  need(isAbsolute(root) && lstatSync(root).isDirectory(),'recovery directory required')
  const frozen=freezeState(cfg,id,['active','frozen'],'frozen')
  const folder=mkdtempSync(join(root,'owner-recovery-'))
  const file=join(folder,'owner-copy.sqlite')
  const db=new DatabaseSync(frozen.path,{readOnly:true,allowExtension:false})
  try {await backup(db,file)} finally {db.close()}
  const info=verifyOwnerCopy(cfg,id,file,frozen.digest)
  writeFileSync(join(folder,'verification.json'),JSON.stringify({version:1,id,digest:frozen.digest,counts:info}),{flag:'wx',mode:0o600})
  return {folder,file,digest:frozen.digest,changed:frozen.changed,counts:info}
}

export function verifyOwnerCopy(cfg,id,file,digest) {
  const {binding}=ownerLocation(cfg)
  need(isAbsolute(file) && lstatSync(file).isFile(),'invalid copy')
  const db=new DatabaseSync(file,{readOnly:true,allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
    const row=db.prepare('SELECT * FROM owner_handoff WHERE slot=1').get()
    const writer=db.prepare('SELECT * FROM owner_writer WHERE slot=1').get()
    need(row?.state==='frozen' && row.binding===binding && row.id===id && writer.binding===binding &&
      writer.token===null && outputHash(db)===digest,'copy verification failed')
    healthy(db)
    const count=sql=>db.prepare('SELECT count(*) n FROM '+sql).get().n
    return {
      addedFacts:count("memories WHERE source_type='confirmed-owner' AND status='active'"),
      retiredFacts:count("memories WHERE status='retired'"),
      openPlans:count("open_loops WHERE status='open'"),
      tombstones:count('memory_tombstones'),
      revocations:count('owner_revoked'),
      processed:count('owner_processed')
    }
  } finally {db.close()}
}

// Resume only the exact frozen primary with a matching, independently readable copy.
export function resumeOwner(cfg,id,copy) {
  const {path}=ownerLocation(cfg)
  const a=statSync(path,{bigint:true}), b=statSync(copy.file,{bigint:true})
  need(realpathSync(copy.file)!==realpathSync(path) && (a.dev!==b.dev || a.ino!==b.ino),'independent copy required')
  verifyOwnerCopy(cfg,id,copy.file,copy.digest)
  return freezeState(cfg,id,['frozen'],'active',copy.digest)
}
