// Explicit opt-in for a development copy of a legacy SQLite store.
// The new migration reader only calls assertLegacyStopped. It never provisions a fence.
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const control='legacy_fence_198', jobs='legacy_jobs_198'
const sha=value=>createHash('sha256').update(value).digest('hex')
function requireThat(test,message) { if(!test)throw Error(message) }
function file(path) {
  requireThat(isAbsolute(path),'absolute legacy path required')
  const stat=lstatSync(path,{bigint:true})
  requireThat(stat.isFile() && stat.nlink===1n,'regular independent legacy file required')
  return [realpathSync(path),String(stat.dev),String(stat.ino),String(stat.birthtimeNs)]
}
function binding(old) {
  const source=file(old.path), queue=file(old.queuePath)
  requireThat(source[0]!==queue[0],'separate legacy queue required')
  const identity=[old.selfId,old.ownerId,old.character,old.ownerRef]
  requireThat(identity.every(x=>typeof x==='string' && x.trim()),'legacy identity required')
  return sha(JSON.stringify([source,queue[0],identity]))
}
function queueInfo(old) {
  const fileId=file(old.queuePath)
  const data=readFileSync(old.queuePath)
  const digest=sha(JSON.stringify([fileId,sha(data)]))
  return {digest,bytes:data.length,items:data.length ? Math.max(1,data.toString('utf8').split('\n').filter(x=>x.trim()).length) : 0}
}
function transaction(old,write,fn) {
  const key=binding(old)
  const db=new DatabaseSync(old.path,{readOnly:!write,allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000')
    db.exec(write ? 'PRAGMA synchronous=FULL; BEGIN IMMEDIATE' : 'PRAGMA query_only=ON; BEGIN')
    const result=fn(db,key)
    requireThat(binding(old)===key,'legacy binding changed')
    db.exec('COMMIT')
    return result
  } finally { db.close() } // An interrupted transaction is rolled back.
}
function state(db,key) {
  const row=db.prepare('SELECT * FROM '+control+' WHERE slot=1').get()
  requireThat(row?.binding===key,'legacy binding mismatch')
  return row
}
function backlog(db) {
  const {pending,failed}=db.prepare('SELECT count(*) pending, count(*) FILTER (WHERE failed=1) failed FROM '+jobs).get()
  return {pending,failed}
}
function checkedQueue(old,row) {
  const q=queueInfo(old)
  requireThat(q.digest===row.queue_digest,'legacy queue changed outside protocol')
  return q
}

// Admission, completion, and queue replacement use the same SQLite writer lock.
// A crash leaves an unresolved row. There is no timer that converts it to success.
export function beginLegacyJob(old,kind) {
  const id=randomUUID()
  requireThat(['mirror','replay','repair'].includes(kind),'invalid legacy job')
  transaction(old,true,(db,key)=>{
    const row=state(db,key)
    requireThat(row.phase===(kind==='repair'?'draining':'open'),'legacy admission closed')
    const q=checkedQueue(old,row)
    const {pending,failed}=backlog(db)
    requireThat(!failed,'legacy job needs reconciliation')
    if(kind==='repair')requireThat(!pending && q.bytes>0,'legacy repair unavailable')
    if(kind!=='mirror')
      requireThat(!db.prepare("SELECT 1 FROM "+jobs+" WHERE kind<>'mirror'").get(),'legacy replay busy')
    db.prepare('INSERT INTO '+jobs+'(id,kind) VALUES(?,?)').run(id,kind)
  })
  return {
    updateQueue(change) {
      return transaction(old,true,(db,key)=>{
        const row=state(db,key)
        requireThat(db.prepare('SELECT 1 FROM '+jobs+' WHERE id=? AND failed=0').get(id),'stale legacy job')
        checkedQueue(old,row)
        const result=change()
        requireThat(!result?.then,'synchronous queue change required')
        db.prepare('UPDATE '+control+' SET queue_digest=? WHERE slot=1').run(queueInfo(old).digest)
        return result
      })
    },
    finish(ok) {
      transaction(old,true,(db,key)=>{
        state(db,key)
        const prefix=ok===true?'DELETE FROM '+jobs:'UPDATE '+jobs+' SET failed=1'
        requireThat(db.prepare(prefix+' WHERE id=? AND failed=0').run(id).changes===1,'stale legacy job')
      })
    }
  }
}
export function legacyStatus(old) {
  return transaction(old,false,(db,key)=>{
    const row=state(db,key), q=checkedQueue(old,row)
    return {phase:row.phase,...backlog(db),queueBytes:q.bytes,queueItems:q.items}
  })
}
export function initializeLegacy(old) {
  transaction(old,true,(db,key)=>{
    requireThat(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='memories'").get(),'legacy memories required')
    // Never reuse, reset, or replace an earlier ledger.
    db.exec('CREATE TABLE '+control+"(slot INTEGER PRIMARY KEY CHECK(slot=1), binding TEXT NOT NULL, phase TEXT NOT NULL CHECK(phase IN ('open','draining','frozen')), queue_digest TEXT NOT NULL, freeze_id TEXT, schema_digest TEXT)")
    db.exec('CREATE TABLE '+jobs+'(id TEXT PRIMARY KEY,kind TEXT NOT NULL,failed INTEGER NOT NULL DEFAULT 0)')
    db.prepare('INSERT INTO '+control+"(slot,binding,phase,queue_digest) VALUES(1,?,'open',?)").run(key,queueInfo(old).digest)
  })
}
function guards(db) {
  const tables=db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name").all()
  requireThat(tables.some(t=>t.name==='memories'),'missing legacy memories')
  const triggers=[]
  for(const {name,sql} of tables) {
    requireThat(!/^CREATE\s+VIRTUAL\s+TABLE\b/i.test(sql),'unsupported legacy virtual table')
    const table='"'+name.replaceAll('"','""')+'"'
    for(const action of ['INSERT','UPDATE','DELETE']) {
      const trigger='legacy_block_198_'+sha(name)+'_'+action
      triggers.push([trigger,'CREATE TRIGGER '+trigger+' BEFORE '+action+' ON '+table+" BEGIN SELECT RAISE(ABORT,'legacy writes frozen'); END"])
    }
  }
  return {triggers,digest:sha(JSON.stringify(tables))}
}
function requireDrained(old,db,row) {
  requireThat(!backlog(db).pending,'legacy jobs unresolved')
  requireThat(!checkedQueue(old,row).bytes,'legacy queue not drained')
}
function verify(old,db,row) {
  requireThat(row.phase==='frozen' && /^[a-f0-9-]{36}$/.test(row.freeze_id),'legacy source not frozen')
  requireDrained(old,db,row)
  const {triggers,digest}=guards(db)
  requireThat(row.schema_digest===digest,'legacy schema changed')
  const actual=db.prepare("SELECT sql FROM sqlite_schema WHERE type='trigger' AND name=?")
  for(const [name,sql] of triggers)requireThat(actual.get(name)?.sql===sql,'legacy write guard missing or changed')
  return row.freeze_id
}
export function stopLegacy(old) {
  // Commit closed admission even when outstanding sends or queued items block the next step.
  transaction(old,true,(db,key)=>{
    if(state(db,key).phase==='open')db.exec("UPDATE "+control+" SET phase='draining' WHERE slot=1")
  })
  return transaction(old,true,(db,key)=>{
    const row=state(db,key)
    if(row.phase==='frozen')return verify(old,db,row)
    requireThat(row.phase==='draining','invalid legacy phase')
    requireDrained(old,db,row)
    const {triggers,digest}=guards(db)
    db.prepare('UPDATE '+control+" SET phase='frozen',freeze_id=?,schema_digest=? WHERE slot=1").run(randomUUID(),digest)
    // Include the ledger itself. No SQL write to any ordinary table is needed after this point.
    for(const [,sql] of triggers)db.exec(sql)
    return verify(old,db,state(db,key))
  })
}
export function assertLegacyStopped(old) {
  return transaction(old,false,(db,key)=>verify(old,db,state(db,key)))
}
