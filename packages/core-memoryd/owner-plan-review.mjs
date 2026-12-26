// Local maintenance API. No chat route, model, timer or automatic approval.
import { checkRetention } from './owner-retention.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { ownerLocation } from './owner-writer.mjs'
import { reviewState, generation } from './owner-plan-proof.mjs'

function offline(cfg,now,write,job) {
  const {binding,identity,path}=ownerLocation(cfg), c=cfg.channels.onebot
  if (c.ownerWriter!=='agent-soul' || c.paused!==true || c.deliveryEnabled!==false ||
      c.legacyWriterStopped!==true || c.backfill!==false || !c.handoffId?.trim() ||
      !c.sessionId?.trim() || !c.revision?.trim() || !Number.isSafeInteger(now) || !lstatSync(path).isFile())
    throw Error('offline plan review required')
  const db=new DatabaseSync(path,{readOnly:!write,allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=250')
    db.exec(write?'BEGIN IMMEDIATE':'PRAGMA query_only=ON; BEGIN')
    checkRetention(db,path)
    const h=db.prepare("SELECT id,binding FROM owner_handoff WHERE slot=1 AND state='active'").get()
    const writer=db.prepare('SELECT binding,token FROM owner_writer WHERE slot=1').get()
    if (h?.id!==c.handoffId || h.binding!==binding || writer?.binding!==binding || writer.token!==null)
      throw Error('review binding inactive or writer busy')
    const result=job(db,id=>reviewState(db,id,h,identity,c,now,cfg.paths.dataDir),h)
    db.exec('COMMIT')
    return result
  } finally {db.close()}
}
export function inspectPlans(cfg,now=Date.now()) {
  return offline(cfg,now,false,(db,read)=>{
    const rows=[]
    for (const {id} of db.prepare("SELECT id FROM open_loops WHERE status='open' AND source='migration' AND kind='followup' ORDER BY due_at,id").iterate()) {
      const r=read(id)
      if (r && (r.approval || r.due>now)) rows.push({id,text:r.text,due:r.due,digest:r.digest,approved:!!r.approval})
    }
    return rows
  })
}
export function reviewPlan(cfg,request,now=Date.now()) {
  const {id,digest,decision}=request??{}
  if (typeof id!=='string' || !['approve','revoke'].includes(decision)) throw Error('one explicit decision required')
  return offline(cfg,now,true,(db,read,h)=>{
    const r=read(id)
    if (!r || digest!==r.digest) throw Error('missing or changed plan')
    const approve=decision==='approve'
    if (generation(cfg.paths.dataDir,h)!==r.epoch) throw Error('review generation changed')
    if (approve && (r.due<=now || r.approval || !['sourceChecked','timeChecked','ownerAgreed','changesChecked']
        .every(k=>request[k]===true))) throw Error('review incomplete, duplicate or too late')
    db.prepare('DELETE FROM owner_artifact WHERE batch=? AND kind=? AND source=?').run(r.batch,r.key,r.source)
    // A denial also rotates the single-use review digest.
    db.prepare('INSERT INTO owner_artifact(batch,kind,item,source) VALUES(?,?,?,?)')
      .run(r.batch,r.key,JSON.stringify([approve?r.stamp:null,now,randomUUID(),approve?(r.epoch||generation(cfg.paths.dataDir,h,true)):null]),r.source)
    return {id,approved:approve}
  })
}
