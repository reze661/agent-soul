import { initializeLegacy, stopLegacy } from '../packages/core-memoryd/legacy-fence.mjs'
// Isolated migration harness. Optional argument selects the existing v2 writer source directory.
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {ensureMemorydSchema} from '../packages/core-memoryd/schema.mjs'
import {stageOwner,transitionOwner,preserveOwner,resumeOwner,verifyOwnerCopy} from '../packages/core-memoryd/owner-migration.mjs'
import {ownerLocation,openWriter} from '../packages/core-memoryd/owner-writer.mjs'
import {readNotebookIndex,readOwnerImpact} from '../packages/core-memoryd/owner-notebook.mjs'

const base=mkdtempSync(join(tmpdir(),'migrate-owner-'))
process.env.HOME=process.env.USERPROFILE=base
const path=join(base,'old.db'), queuePath=join(base,'write-queue.jsonl')
const old={path,queuePath,ownerId:'10',selfId:'2',character:'legacy',ownerRef:'sample',bindingVerified:true}
const db=new DatabaseSync(path)
const now=Date.now(),at=now-60000,channel='private:10'
const tag='v2_'+createHash('sha256').update('qq/v2/'+channel).digest('hex').slice(0,32)+'_open_loops'
const legacyRoot=process.argv[2]
const load=n=>import(pathToFileURL(join(legacyRoot,n)))
const file=cfg=>ownerLocation(cfg).path
function config(name) {
  const dataDir=join(base,name)
  mkdirSync(dataDir)
  return {paths:{dataDir},persona:{characterId:'demo',ownerId:'owner'},channels:{onebot:{
    selfId:'2',ownerId:'10',enabled:true,paused:true,deliveryEnabled:false,backfill:false,
    legacyWriterStopped:true,ownerWriter:'agent-soul',sessionId:'one',revision:'r1'}}}
}
const key=n=>JSON.stringify(['2','private','10',String(n)])
const rawText='保密前缀。我喜欢蓝色风筝。明天去公园放风筝。其余不搬。'
const facts=[
  {legacyId:1,content:'我喜欢蓝色风筝',quote:'我喜欢蓝色风筝',messageId:1},
  {legacyId:2,content:'我以前住在松树旁边'},
  {legacyId:3,content:'我喜欢吃橘子',quote:'我喜欢吃橘子',messageId:3},
  {legacyId:4,content:'群里的话不该搬',sourceChannelId:'group:10'},
  {legacyId:5,content:'另一个账号的资料',sourceChannelId:'private:11'},
  {legacyId:6,content:'这是其他人的话',quote:'其他人的话',messageId:2},
  {legacyId:7,content:'另一个主人的记忆',ownerId:'another-owner'},
]
let writer,current
const insertRaw=()=>{
  db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(1,'qq','private:10',0,?,?)").run(rawText,at)
  db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(2,'qq','private:11',0,'这是其他人的话',?)").run(at)
  db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(3,'qq','private:10',0,'我喜欢吃橘子',?)").run(at)
}
try {
  writeFileSync(queuePath,'')
  db.exec('PRAGMA journal_mode=WAL')
  if(legacyRoot){
    const src=readFileSync(join(legacyRoot,'ingest.js'),'utf8')
    db.exec('CREATE TABLE vector_index_meta(id);CREATE TABLE raw_messages(id INTEGER PRIMARY KEY,channel,channel_id,is_self,content,at);CREATE TABLE memory_tombstones(legacy_id UNIQUE,memory_id,at,reason);CREATE TABLE memory_vectors(memory_id,blob)')
    for(const name of ['memories','memory_evidence']){
      const cols=src.split('INSERT INTO '+name+' (')[1].split(')')[0]
      assert(/^[a-z_,\s]+$/.test(cols));db.exec('CREATE TABLE '+name+' ('+cols+')')
    }
    const {ensureQqMemorySchema}=await load('qq_memory.mjs')
    ensureQqMemorySchema(db)
    const {ingest,forget}=await load('ingest.js')
    const {scopedMind}=await load('scope.mjs')
    const {ensureMindSchema}=await load('mind.mjs')
    ensureMindSchema(scopedMind(db,channel))
    insertRaw()
    const result=await ingest(db,{items:facts.map(f=>({kind:'fact',sourceChannel:'qq',sourceChannelId:channel,...f})),now:at})
    assert.equal(result.inserted,facts.length)
    assert(forget(db,2).tombstone)
    const meta=db.prepare('SELECT character,owner_ref FROM memories WHERE legacy_id=1').get()
    old.character=meta.character;old.ownerRef=meta.owner_ref
  } else {
    ensureMemorydSchema(db)
    db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at')
    db.exec('ALTER TABLE open_loops RENAME TO '+tag)
    db.exec('CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT,assistant_at INTEGER,created_at INTEGER,updated_at INTEGER)')
    insertRaw()
    for(const f of facts){
      const id='mem'+f.legacyId
      db.prepare("INSERT INTO memories(id,legacy_id,character,kind,content,owner_ref,source_channel,source_channel_id,created_at,updated_at) VALUES(?,?,'legacy','fact',?,?,'qq',?,?,?)").run(id,f.legacyId,f.content,f.ownerId??'sample',f.sourceChannelId??channel,at,at)
      if(f.quote){
        const start=f.messageId===1?rawText.indexOf(f.quote):f.messageId===2?2:0
        db.prepare("INSERT INTO memory_evidence(memory_id,message_id,start,end,resolved,relation) VALUES(?,?,?,?,1,'quote')").run(id,f.messageId,start,start+f.quote.length)
      }
    }
    db.prepare("INSERT INTO memory_tombstones(legacy_id,memory_id,at) VALUES(2,'mem2',?)").run(now)
  }
  const id=n=>db.prepare('SELECT id FROM memories WHERE legacy_id=?').get(n).id
  db.prepare("INSERT INTO qq_turns(turn_key,user_id,message_id,user_at,user_raw_id,status,assistant_at,created_at,updated_at) VALUES('fixture','10','77',?,1,'done',?,?,?)").run(at,at,at,at)
  const plan=(k,title,mem,msg,q,status='open')=>db.prepare('INSERT INTO '+tag+' (id,title,source_channel_id,source_memory_id,source_message_id,quote,source,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(k,title,channel,mem,msg,q,msg||mem?'reflect':'manual',status,at,at)
  plan('1','明天去公园放风筝',id(1),1,'明天去公园放风筝')
  plan('2','明天去看电影',null,null,null)
  plan('3','不该重现的约定',id(2),null,null)
  plan('4','不该搬的外部消息',null,2,'其他人的话')
  plan('5','已经完成的事情',null,null,null,'closed')
  const stopped=config('blocked')
  const before=file(stopped)
  assert.throws(()=>stageOwner(stopped,{...old,selfId:'9'}),/mapping/)
  assert.throws(()=>stageOwner(stopped,{...old,bindingVerified:false}),/mapping/)
  stopped.channels.onebot.legacyWriterStopped=false
  assert.throws(()=>stageOwner(stopped,old),/offline/)
  stopped.channels.onebot.legacyWriterStopped=true
  writeFileSync(queuePath,'pending\n')
  assert.throws(()=>stageOwner(stopped,old),/queue/)
  writeFileSync(queuePath,'')
  db.exec("UPDATE qq_turns SET status='extracting'")
  assert.throws(()=>stageOwner(stopped,old),/unfinished/)
  db.exec("UPDATE qq_turns SET status='done'")
  assert(!existsSync(before))
  console.log('PASS wrong identity, missing stop declaration, pending mirror queue and unfinished extraction fail before creation')
  assert.throws(()=>stageOwner(stopped,{...old,ownerRef:'unknown-user'}),/no matching owner/)
  assert(!existsSync(before))
  const interrupted=config('interrupted')
  plan('bad','明天去看电影',null,null,null)
  assert.throws(()=>stageOwner(interrupted,old),/plan import conflict/)
  const failed=new DatabaseSync(file(interrupted),{readOnly:true})
  assert.equal(failed.prepare('SELECT count(*) n FROM memories').get().n,0)
  assert.equal(failed.prepare('SELECT state FROM owner_handoff').get().state,'building')
  failed.close()
  assert.throws(()=>openWriter(interrupted),/not active/)
  db.exec("DELETE FROM "+tag+" WHERE id='bad'")
  console.log('PASS no matching owner rejected; partial import rolled back and failed candidate remains locked')
  const drift=config('drift')
  const v=stageOwner(drift,old)
  assert.throws(()=>stageOwner(drift,old),/EEXIST/)
  assert.throws(()=>openWriter(drift),/not active/)
  assert.throws(()=>transitionOwner(drift,old,'other','activate'),/wrong stage/)
  writeFileSync(queuePath,'pending')
  assert.throws(()=>transitionOwner(drift,old,v.id,'activate'),/queue/)
  writeFileSync(queuePath,'')
  db.exec('UPDATE memories SET updated_at=updated_at+1 WHERE legacy_id=1')
  assert.throws(()=>transitionOwner(drift,old,v.id,'activate'),/source changed/)
  const tamper=config('changed')
  const damaged=stageOwner(tamper,old)
  const tdb=new DatabaseSync(file(tamper))
  tdb.exec("UPDATE memories SET content='edited' WHERE legacy_id=1");tdb.close()
  assert.throws(()=>transitionOwner(tamper,old,damaged.id,'activate'),/native data changed/)
  console.log('PASS exclusive staging, changed queue, source WAL drift and target mismatch blocked')
  const clean=config('clean')
  const first=stageOwner(clean,old)
  assert.deepEqual(first.report,{facts:2,plans:2,quotes:3,tombstones:1,completed:1,unmappedTurns:0,excludedFacts:2,excludedPlans:2,closed:1})
  db.exec("UPDATE raw_messages SET content='changed foreign row' WHERE id=2")
  assert.throws(()=>transitionOwner(clean,old,first.id,'activate'),/legacy_fence_198|not frozen/)
  initializeLegacy(old)
  stopLegacy(old)
  const version=db.prepare('PRAGMA data_version').get().data_version
  // An empty correction table must not invalidate a staged database from before the extension.
  const correctionSchema='CREATE TABLE IF NOT EXISTS owner_corrections(memory_id TEXT PRIMARY KEY, content TEXT NOT NULL, created_at INTEGER NOT NULL, version INTEGER NOT NULL)'
  const unused=new DatabaseSync(file(clean))
  try { unused.exec(correctionSchema) } finally { unused.close() }
  assert.equal(transitionOwner(clean,old,first.id,'activate').state,'active')
  assert.throws(()=>openWriter(clean),/not active|account handoff mismatch/)
  clean.channels.onebot.handoffId=first.id
  writer=openWriter(clean)
  assert.throws(()=>transitionOwner(clean,old,first.id,'rollback'),/not released/)
  writer.close()
  assert.equal(transitionOwner(clean,old,first.id,'rollback').state,'rolled-back')
  assert.throws(()=>openWriter(clean),/not active/)
  assert.throws(()=>transitionOwner(clean,old,first.id,'activate'),/invalid transition/)
  console.log('PASS staged -> active -> released -> rolled back; stale clients cannot reopen')
  const use=config('used'), batch=stageOwner(use,old)
  use.channels.onebot.handoffId=batch.id
  transitionOwner(use,old,batch.id,'activate')
  writer=openWriter(use)
  const read=q=>writer.reader.read(use.channels.onebot,q,Date.now())
  const migrated=read('明天去公园放风筝')
  assert.deepEqual(migrated.memories,['我喜欢蓝色风筝'])
  assert.deepEqual(migrated.plans,['明天去公园放风筝'])
  assert.deepEqual(read('明天看电影').plans,['明天去看电影'])
  assert.deepEqual(read('我以前住在哪里').memories,[])
  assert.deepEqual(writer.pending([{input:key(77),output:key(88)}]),[])
  current=new DatabaseSync(file(use),{readOnly:true})
  assert.equal(current.prepare("SELECT count(*) n FROM raw_messages WHERE content LIKE '%保密前缀%' OR content LIKE '%其他人%'").get().n,0)
  assert.equal(current.prepare('SELECT count(*) n FROM memory_evidence WHERE resolved=0').get().n,0)
  assert.equal(current.prepare('SELECT count(*) n FROM memory_tombstones').get().n,1)
  // A valid older backup must not authorize the frozen primary after any revocation.
  // These two facts share a batch and timestamp, but have different input/output pairs.
  const rows=['我喜欢画海鸥','我喜欢画灯塔'].map((text,i)=>({
    input:key(99+2*i),output:key(100+2*i),text,at:now,
  }))
  const items=rows.map(({text},source)=>({source,kind:'fact',quote:text}))
  assert.equal(writer.save(rows,'one',{items},()=>true).fact,2)
  writer.close()
  const preview={...use,channels:{onebot:{...use.channels.onebot,paused:false,ownerWriter:'disabled',
    allowReflection:false,allowOwnerContext:true,readOwnerStore:true,allowedPrivateUsers:['10'],
    notebook:{enabled:true,readOwnerStore:true}}}}
  const secret=Buffer.alloc(32,1)
  const notes=()=>readNotebookIndex(preview,Date.now(),secret).memories
  const check=ref=>readOwnerImpact(preview,Date.now(),secret,ref)
  const native=notes().filter(m=>m.source==='native')
  const [kept,revoked]=rows.map(r=>native.find(m=>m.text===r.text).ref)
  assert.deepEqual(check(revoked).related,[])
  // No temporary owner text, including deleted slots, in a frozen handoff.
  const temporary='等待整理的虚构云杉手账'
  use.channels.onebot.allowReflection=true
  use.channels.onebot.recoverReflection=true
  writer=openWriter(use)
  assert(writer.backlog.stage({input:key(771),output:key(772),at:now,text:temporary,proof:''},'a'.repeat(64)))
  writer.close()
  await assert.rejects(preserveOwner(use,batch.id,base),/pending reflection/)
  writer=openWriter(use);writer.backlog.clear();writer.close()
  delete use.channels.onebot.recoverReflection
  delete use.channels.onebot.allowReflection
  const prior=await preserveOwner(use,batch.id,base)
  assert(!readFileSync(prior.file).includes(Buffer.from(temporary)))
  console.log('PASS pending handoff backup blocked, cleared private input absent from verified copy')
  assert.equal(prior.counts.addedFacts,2)
  assert.throws(()=>check(revoked),/owner notebook unavailable/)
  resumeOwner(use,batch.id,prior)
  // Model one owner edit directly in the disposable fixture. No credential, live
  // adapter or private message is needed to exercise the recovery boundary.
  const revised='我喜欢画港口的白塔'
  const target=current.prepare('SELECT id FROM memories WHERE content=?').get(rows[1].text).id
  function mutate(fn) {
    const store=new DatabaseSync(file(use))
    try { fn(store) } finally { store.close() }
  }
  mutate(store=>{
    store.exec(correctionSchema)
    store.prepare('INSERT INTO owner_corrections(memory_id,content,created_at,version) VALUES(?,?,?,1)')
      .run(target,revised,now)
    store.prepare("INSERT INTO memory_events(ts,memory_id,action,reason) VALUES(?,?,'correct','owner-correction')")
      .run(now,target)
  })
  const corrected=await preserveOwner(use,batch.id,base)
  const checkReceipt=receipt=>{
    const report=readFileSync(join(receipt.folder,'verification.json'),'utf8')
    assert.deepEqual(JSON.parse(report),{version:1,id:batch.id,digest:receipt.digest,counts:receipt.counts})
    for(const value of [revised,rows[1].text,target]) {
      assert(!report.includes(value))
      assert(!JSON.stringify(receipt).includes(value))
    }
  }
  checkReceipt(corrected)
  // Edit only the correction body. Counts, original quote, audit and version stay the same.
  const setText=text=>mutate(store=>{
    assert.equal(store.prepare('UPDATE owner_corrections SET content=? WHERE memory_id=?').run(text,target).changes,1)
  })
  setText('合成修改仅用于验证摘要')
  assert.throws(()=>resumeOwner(use,batch.id,corrected),/primary changed after backup/)
  assert.equal(current.prepare('SELECT state FROM owner_handoff').get().state,'frozen')
  setText(revised)
  resumeOwner(use,batch.id,corrected)
  assert.equal(current.prepare('SELECT content FROM owner_corrections WHERE memory_id=?').get(target).content,revised)
  writer=openWriter(use)
  assert(writer.revokeMessage(rows[1].output))
  assert.throws(()=>check(revoked),/owner notebook unavailable/)
  assert.equal(check(kept).counts.facts,1)
  assert(writer.revokeMessage(key(77)))
  assert.deepEqual(read('明天去公园放风筝').plans,[])
  assert.deepEqual(read('蓝色风筝').memories,[])
  const fruit=current.prepare('SELECT id FROM memories WHERE legacy_id=3').get().id
  assert(writer.forget(fruit))
  assert.equal(current.prepare('SELECT count(*) n FROM memory_tombstones').get().n,3)
  const checkMarkers=store=>{
    assert.equal(store.prepare('SELECT count(*) n FROM owner_corrections').get().n,0)
    const events=store.prepare('SELECT action,reason,meta FROM memory_events WHERE memory_id=?').all(target)
    assert(events.some(row=>row.action==='correct'))
    assert(!JSON.stringify(events).includes(revised))
    const markers=store.prepare('SELECT legacy_id,reason FROM memory_tombstones ORDER BY legacy_id').all()
    assert.deepEqual(markers.map(r=>[r.legacy_id,r.reason]),[[1,'revoked'],[2,'legacy'],[3,'revoked']])
    assert.equal(store.prepare('SELECT count(*) n FROM owner_revoked').get().n,3)
    assert.equal(store.prepare("SELECT count(*) n FROM memories WHERE status='retired' AND content=''").get().n,3)
    assert.equal(store.prepare('SELECT count(*) n FROM raw_messages WHERE content=?').get(rows[1].text).n,0)
  }
  checkMarkers(current)
  assert.deepEqual(read('画海鸥').memories,['我喜欢画海鸥'])
  writer.close()
  assert(transitionOwner(use,old,batch.id,'inspect').changed)
  assert.throws(()=>transitionOwner(use,old,batch.id,'rollback'),/preserve and reconcile/)
  assert.equal(current.prepare("SELECT count(*) n FROM memories WHERE status='active' AND content='我喜欢画海鸥'").get().n,1)
  const copy=await preserveOwner(use,batch.id,base)
  assert(copy.changed)
  assert.equal(copy.counts.addedFacts,1)
  assert.equal(copy.counts.tombstones,3)
  assert.equal(copy.counts.retiredFacts,3)
  assert.equal(copy.counts.revocations,3)
  assert.notEqual(copy.digest,prior.digest)
  checkReceipt(copy)
  assert.deepEqual(verifyOwnerCopy(use,batch.id,corrected.file,corrected.digest),corrected.counts)
  assert.throws(()=>resumeOwner(use,batch.id,corrected),/primary changed after backup/)
  assert.deepEqual(verifyOwnerCopy(use,batch.id,prior.file,prior.digest),prior.counts)
  assert.throws(()=>resumeOwner(use,batch.id,prior),/primary changed after backup/)
  assert.equal(current.prepare('SELECT state FROM owner_handoff').get().state,'frozen')
  assert.throws(()=>check(kept),/owner notebook unavailable/)
  checkMarkers(current)
  assert.throws(()=>openWriter(use),/not active/)
  assert.throws(()=>verifyOwnerCopy(use,batch.id,copy.file,'wrong'),/verification/)
  assert.throws(()=>resumeOwner(use,batch.id,{...copy,file:file(use)}),/independent/)
  const recovered=new DatabaseSync(copy.file,{readOnly:true})
  assert.equal(recovered.prepare("SELECT count(*) n FROM memories WHERE status='active' AND content='我喜欢画海鸥'").get().n,1)
  assert.equal(recovered.prepare("SELECT count(*) n FROM memories WHERE status='active' AND content LIKE '%风筝%'").get().n,0)
  checkMarkers(recovered)
  recovered.close()
  resumeOwner(use,batch.id,copy)
  checkMarkers(current)
  assert.deepEqual(notes().filter(m=>m.source==='native'),native.filter(m=>m.ref===kept))
  assert.throws(()=>check(revoked),/owner notebook unavailable/)
  assert.equal(check(kept).counts.facts,1)
  writer=openWriter(use)
  assert.deepEqual(writer.pending(rows),[])
  assert.deepEqual(read('画灯塔').memories,[])
  assert.deepEqual(read('港口的白塔').memories,[])
  console.log('PASS correction recovery binds content, keeps receipts text-free and rejects pre-revocation backups')
  assert.deepEqual(read('蓝色风筝').memories,[])
  assert.deepEqual(read('喜欢吃橘子').memories,[])
  console.log('PASS stale verified backup rejected, revocation and tombstones survive resume, sibling source preserved')
  assert.deepEqual(read('画海鸥').memories,['我喜欢画海鸥'])
  writer.close()
  console.log('PASS frozen native backup reopened and verified, independent snapshot required, original resumed without losing new facts or revocations')
  assert.equal(db.prepare('PRAGMA data_version').get().data_version,version)
  assert.equal(db.prepare('SELECT count(*) n FROM memories').get().n,7)
  assert.equal(db.prepare("SELECT count(*) n FROM memories WHERE content='我喜欢蓝色风筝'").get().n,1)
  console.log('PASS legacy facts, literal spans, native retrieval, linked plans, tombstones, recall, replay and preservation after new writes')
  console.log('PASS unchanged source, mode:',legacyRoot?'existing legacy modules':'standalone fixture')
} finally {
  current?.close();writer?.close();db.close()
  rmSync(base,{recursive:true,force:true})
}
