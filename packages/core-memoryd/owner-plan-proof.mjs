// An imported row is never a native reflection. Only the offline importer
// can attest the original, unsliced utterance and a completed, mapped turn.
import { lstatSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { planSubject, hour, boundaries } from '../initiative/policy.mjs'
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const positive = n => Number.isSafeInteger(n) && n>0
const validText = text => typeof text==='string' && text.length>=2 && text.length<=96 &&
  !/[\p{Cc}\p{Cf}]|转述|他[们说]|她[们说]|朋友|同学|似乎|据说|打算改|不去|取消|别记|不要记|不用记|不要保存|忘掉|不要问|叫醒|闹钟|提醒|通知|喊我|催我|记得叫|记得到时/u.test(text)

// Only a non-secret, random generation marker sits outside the store. A
// cancellation can invalidate all old reviews even in a read-only session.
// Missing state does not grant eligibility. Do not restore an old marker.
const marker=(dir,h)=>join(dir,'plan-reviews-'+hash([h.binding,h.id])+'.generation')
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export function generation(dir,h,create=false) {
  const file=marker(dir,h), st=lstatSync(file,{throwIfNoEntry:false})
  if (!st) {
    if (!create) return ''
    const token=randomUUID()
    writeFileSync(file,token,{flag:'wx',mode:0o600,flush:true})
    return token
  }
  if (!st.isFile() || st.size!==36 || st.nlink!==1) throw Error('invalid plan review marker')
  const value=readFileSync(file,'utf8')
  if (!uuid.test(value)) throw Error('invalid plan review generation')
  return value
}
export function suspendReviews(dir,h) {
  if (!h?.id || !h.binding) return
  if (!generation(dir,h)) { generation(dir,h,true); return }
  const file=marker(dir,h), tmp=file+'.'+randomUUID()
  try {
    writeFileSync(tmp,randomUUID(),{flag:'wx',mode:0o600,flush:true})
    renameSync(tmp,file)
  } catch (error) {
    // If a new token cannot be written, quarantine the old token if possible.
    // Never keep using it just because the directory is full.
    renameSync(file,file+'.suspended-'+randomUUID())
    throw error
  }
}
export function changedPlan(text) {
  return boundaries(text).cancel || /改到|改成|改在|往后挪|提前到|改时间|不约了|不吃|不看|不参加|不去|不考|不打算|不想去|(?:别|无需|不要|不用|不必|不想)(?:再)?(?:提|跟进|问|催)|算了吧|已经完成|办完了|已经结束|计划变了|行程变了|作废|撤销/u.test(text)
}

export function canProve(old,msg,mapped) {
  return !!msg && mapped && old.source==='reflect' && old.kind==='followup' &&
    old.status==='open' && old.closed_at==null && old.close_reason==null &&
    positive(msg.at) && positive(old.created_at) && positive(old.due_at) &&
    msg.at<=old.created_at && old.created_at<old.due_at && old.due_at-msg.at<=366*24*hour &&
    old.title===old.quote && old.quote===msg.content && validText(old.title) && !changedPlan(old.title) &&
    !!planSubject(old.title,old.due_at,old.due_at+2*hour)
}

// Reconstruct the same evidence from the new store at staging, review and use.
// Every join is scoped to the original owner input, including the quote artifact.
export function planProof(db,id,handoff,identity) {
  const channel=['onebot',identity.selfId,'private',identity.ownerId].join(':')
  const row=db.prepare(`SELECT p.id,p.title AS text,p.due_at AS due,p.created_at AS created,
    p.updated_at AS updated,p.last_touched_at AS touched,p.source_message_id AS mid,
    p.source_memory_id AS parent,r.at AS spoken,a.batch,a.source,u.output
    FROM open_loops p JOIN raw_messages r ON r.id=p.source_message_id
    JOIN owner_artifact a ON a.kind='plan' AND a.item=p.id
    JOIN owner_artifact q ON q.kind='quote' AND q.item=CAST(r.id AS TEXT) AND q.batch=a.batch AND q.source=a.source
    JOIN owner_processed u ON u.batch=a.batch AND u.input=a.source
    WHERE p.id=? AND p.source_channel_id=? AND p.source='migration' AND p.kind='followup'
    AND p.status='open' AND p.closed_at IS NULL AND p.close_reason IS NULL
    AND r.channel='onebot' AND r.channel_id=p.source_channel_id AND r.is_self=0 AND r.who='owner'
    AND r.source='migration-span' AND r.content=p.quote AND p.quote=p.title
    AND u.session='migration' AND u.at=r.at AND r.at<=p.created_at AND p.created_at<p.due_at
    AND NOT EXISTS(SELECT 1 FROM owner_revoked v WHERE v.key IN (u.input,u.output))`).get(id,channel)
  if (!row || !positive(row.spoken) || !positive(row.created) || !positive(row.due) ||
      !validText(row.text) || changedPlan(row.text) || !planSubject(row.text,row.due,row.due+2*hour)) return null
  if (row.parent!=null) {
    const parent=db.prepare(`SELECT m.content,m.updated_at,m.legacy_id,
      e.message_id,e.relation,e.resolved,e.start,e.end,s.source AS origin,s.who,s.at,s.channel_id,s.content AS quote
      FROM memories m
      JOIN memory_evidence e ON e.memory_id=m.id
      JOIN raw_messages s ON s.id=e.message_id
      JOIN owner_artifact f ON f.kind='fact' AND f.item=m.id AND f.batch=? AND f.source=?
      WHERE m.id=? AND m.character=? AND m.owner_id=? AND m.owner_ref=?
      AND m.source_channel='onebot' AND m.source_channel_id=? AND m.channel_id=?
      AND m.source_type='migration' AND m.status='active' AND m.visibility='private'
      AND m.t_to IS NULL AND m.superseded_by IS NULL AND m.invalid_reason IS NULL
      AND NOT EXISTS(SELECT 1 FROM memory_tombstones t WHERE t.memory_id=m.id OR t.legacy_id=m.legacy_id)
      AND NOT EXISTS(SELECT 1 FROM memories x WHERE x.legacy_id=m.legacy_id AND x.status IN ('retired','forgotten'))
      AND e.resolved=1 AND e.relation='quote' AND e.start=0 AND e.end=?
      AND m.content=s.content AND (m.evidence IS NULL OR m.evidence='' OR m.evidence=s.content)
      AND s.channel_id=m.source_channel_id AND s.channel='onebot' AND s.is_self=0
      AND s.who='owner' AND s.source='migration-span' AND s.at=? AND s.content=? AND s.id<>?
      AND EXISTS(SELECT 1 FROM owner_artifact l WHERE l.kind='quote' AND l.item=CAST(s.id AS TEXT)
        AND l.source=f.source AND l.batch=f.batch) ORDER BY e.message_id LIMIT 2`).all(
      row.batch,row.source,row.parent,identity.character,identity.ownerRef,identity.ownerRef,channel,channel,row.text.length,row.spoken,row.text,row.mid)
    if (parent.length!==1) return null
    row.parentState=hash(parent[0])
  }
  return {...row,proof:hash(['mapped-followup-v1',handoff.binding,handoff.id,row])}
}

export function reviewState(db,id,handoff,identity,c,now,dir) {
  if (!handoff?.id || c.handoffId!==handoff.id || !c.sessionId?.trim() || !c.revision?.trim()) return null
  const row=planProof(db,id,handoff,identity)
  if (!row || row.created>now || !positive(row.updated) || row.updated>now ||
      (row.touched!=null && (!positive(row.touched) || row.touched>now))) return null
  const {batch,source,proof}=row
  const artifact=db.prepare('SELECT item FROM owner_artifact WHERE batch=? AND source=? AND kind=? AND item=?')
  if (!artifact.get(batch,source,'plan-proof',proof)) return null
  const stamp=hash(['owner-review-v1',proof,c.sessionId,c.revision])
  const key='plan-approval:'+id
  const entry=db.prepare('SELECT item FROM owner_artifact WHERE batch=? AND source=? AND kind=?').all(batch,source,key)
  if (entry.length>1) return null
  let approval=null
  const current=generation(dir,handoff)
  const digest=hash(['decision-v1',stamp,entry[0]?.item??'',current])
  if (entry.length) {
    const [recorded,at,nonce,epoch]=JSON.parse(entry[0].item)
    if (recorded===stamp && positive(at) && at>=row.created && at<=now && at<row.due &&
        uuid.test(nonce) && uuid.test(epoch) && epoch===current) approval=hash(entry[0].item)
  }
  return {...row,digest,key,approval,stamp,epoch:current}
}
