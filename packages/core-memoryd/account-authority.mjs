// Local account ownership for cooperating processes under one OS user.
// The root is independent of plugin configuration, persona and data directory.
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { existsSync, lstatSync, mkdirSync, realpathSync, openSync, closeSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const hash=x=>createHash('sha256').update(x).digest('hex')
const need=(condition,message='account handoff mismatch')=>{if(!condition)throw Error(message)}
function registry(selfId) {
  need(typeof selfId==='string' && /^[1-9]\d{0,15}$/.test(selfId),'invalid account')
  return join(homedir(),'.agent-soul-qq',hash('onebot:'+selfId)+'.sqlite')
}
function identity(path) {
  const st=lstatSync(path,{bigint:true})
  need(st.isFile() && st.nlink===1n,'account file unavailable')
  return hash(JSON.stringify([realpathSync.native(path),String(st.dev),String(st.ino),String(st.birthtimeNs)]))
}
const journalPath=path=>join(path,'..','onebot-inbox.sqlite')
function read(db) {
  return db.prepare('SELECT * FROM authority WHERE slot=1').get()
}
function check(row,loc,id,policy) {
  if(!row){
    need(policy!==198,'account authority missing')
    return null
  }
  need(row.batch===id && row.binding===loc.binding && row.target===identity(loc.path))
  need(row.journal===identity(journalPath(loc.path)) && lstatSync(journalPath(loc.path)).size>0,'account journal changed')
  return row
}
// This independent ledger survives replacing the plugin's inbox with a stale
// snapshot. A claim is an at-most-once decision, never a delivery receipt.
// It stores only digests: no message body, platform ID, or raw account.
const historyPath=file=>join(dirname(dirname(file)),'.agent-soul-qq-history',basename(file))
const seal=(file,row)=>hash(JSON.stringify([identity(file),row??null]))
function createHistory(file,row){
  const path=historyPath(file)
  mkdirSync(dirname(path),{recursive:true,mode:0o700})
  need(lstatSync(dirname(path)).isDirectory())
  closeSync(openSync(path,'wx',0o600))
  const h=new DatabaseSync(path,{allowExtension:false})
  try{
    h.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE; CREATE TABLE pin(slot INTEGER PRIMARY KEY, stamp TEXT NOT NULL); CREATE TABLE claims(key TEXT PRIMARY KEY) WITHOUT ROWID')
    h.prepare('INSERT INTO pin VALUES(1,?)').run(seal(file,row))
    h.exec('COMMIT')
  }finally{h.close()}
}
function witness(file,row,job){
  const path=historyPath(file)
  need(existsSync(path)&&lstatSync(dirname(path)).isDirectory(),'account history missing')
  identity(path)
  const db=new DatabaseSync(path,{readOnly:!job,allowExtension:false})
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=100')
    if(job)db.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE')
    need(db.prepare('SELECT stamp FROM pin WHERE slot=1').get()?.stamp===seal(file,row),'account registry damaged')
    if(job){
      const result=job(db)
      db.exec('COMMIT')
      return result
    }
  }finally{db.close()}
}
export function checkAccount(loc,id,policy) {
  const file=registry(loc.identity.selfId)
  if(!existsSync(file)){
    need(!existsSync(historyPath(file)),'account registry missing')
    return check(null,loc,id,policy)
  }
  identity(file)
  const db=new DatabaseSync(file,{readOnly:true,allowExtension:false})
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=100; PRAGMA query_only=ON')
    const row=read(db)
    witness(file,row)
    return check(row,loc,id,policy)
  }finally{db.close()}
}

// All managed and standalone live transports hold this lock until disposal.
// A crash releases the process lock but leaves the committed directory binding.
export function lockAccount(selfId) {
  const file=registry(selfId),root=join(file,'..')
  mkdirSync(root,{recursive:true,mode:0o700})
  need(lstatSync(root).isDirectory())
  const fresh=!existsSync(file)
  if(fresh){
    need(!existsSync(historyPath(file)),'account registry missing')
    closeSync(openSync(file,'wx',0o600))
  }
  identity(file)
  const db=new DatabaseSync(file,{allowExtension:false})
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=0; PRAGMA synchronous=FULL; BEGIN IMMEDIATE')
    db.exec('CREATE TABLE IF NOT EXISTS authority (slot INTEGER PRIMARY KEY CHECK(slot=1),batch TEXT NOT NULL,binding TEXT NOT NULL,target TEXT NOT NULL,journal TEXT NOT NULL,freeze TEXT NOT NULL)')
    // Initialize before taking a long-lived read reservation. Other connections
    // can now inspect the binding while this sender holds the writer lock.
    if(fresh){createHistory(file,null);db.exec('COMMIT; BEGIN IMMEDIATE')}
    witness(file,read(db))
    const stamp=identity(file)
    let closed=false
    const live=()=>{
      try{if(closed||!db.isTransaction||stamp!==identity(file))return false;witness(file,read(db));return true}catch{return false}
    }
    return {
      live,
      current:()=>read(db),
      claim(key){
        need(live())
        const row=read(db)
        return witness(file,row,h=>h.prepare('INSERT OR IGNORE INTO claims VALUES(?)').run(hash(key)).changes===1)
      },
      unused(){
        const row=read(db)
        return !row || witness(file,row,h=>!h.prepare('SELECT 1 FROM claims LIMIT 1').get())
      },
      // Reserve first. A failure committing the target leaves a non-runnable
      // reservation. Only this exact prepared batch can retry or release it.
      bind(loc,id,freeze) {
        need(live())
        const existing=read(db)
        if(existing){
          check(existing,loc,id,198)
          need(existing.freeze===freeze)
          return
        }
        db.prepare('INSERT INTO authority VALUES(1,?,?,?,?,?)').run(id,loc.binding,identity(loc.path),identity(journalPath(loc.path)),freeze)
        witness(file,null,h=>h.prepare('UPDATE pin SET stamp=? WHERE slot=1').run(seal(file,read(db))))
        db.exec('COMMIT')
      },
      release(loc,id) {
        need(live())
        const existing=read(db)
        if(existing?.batch!==id)return
        need(this.unused(),'account has processed inputs')
        check(existing,loc,id,198)
        witness(file,existing,h=>h.prepare('UPDATE pin SET stamp=? WHERE slot=1').run(seal(file,null)))
        db.exec('DELETE FROM authority WHERE slot=1; COMMIT')
      },
      close(){if(!closed){closed=true;db.close()}}
    }
  }catch(e){
    db.close()
    if(e.errcode===5||e.errcode===6)throw Error('account sender busy')
    throw e
  }
}

export function checkTransport(cfg,loc,lock) {
  const c=cfg.channels.onebot
  const row=lock.current()
  if(!row && !c.handoffId && !existsSync(loc.path))return false
  if(row)check(row,loc,c.handoffId,198)
  if(!existsSync(loc.path)){
    need(!c.handoffId,'missing handoff database')
    return false
  }
  const db=new DatabaseSync(loc.path,{readOnly:true,allowExtension:false})
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    const has=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_handoff'").get()
    if(!has){need(!row && !c.handoffId);return false}
    const active=db.prepare('SELECT * FROM owner_handoff WHERE slot=1').get()
    need(active?.state==='active' && active.id===c.handoffId && active.binding===loc.binding,'owner handoff not active')
    need(active.policy===198 || (active.policy==null && !Object.hasOwn(active,'origin')),'outdated handoff')
    check(row,loc,c.handoffId,active.policy)
    if(row){
      need(c.enabled===true && c.sessionId?.trim() && c.readOwnerStore===true &&
        c.legacyWriterStopped===true && c.allowOwnerContext===true,'owner history required')
      need(c.ownerWriter==='agent-soul' || cfg.paths.memorydDb===loc.path,'bound owner history required')
    }
    return !!row
  }finally{db.close()}
}
