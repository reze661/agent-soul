// Source-bound schedule. A manual correction never rewrites evidence or
// grants an imported plan the right to initiate a conversation.
import { createHash, createHmac } from 'node:crypto'
import { unsafe } from './owner-match.mjs'
import { validCorrectionContent } from './owner-correction.mjs'
import { planProof, changedPlan } from './owner-plan-proof.mjs'
import { planSubject, hour, matchesPlanTime } from '../initiative/policy.mjs'
import { closeOpenLoop } from './mind.mjs'

export const agendaSchema = `CREATE TABLE IF NOT EXISTS owner_plan_reviews (
  plan_id TEXT PRIMARY KEY NOT NULL, basis TEXT NOT NULL, decision TEXT NOT NULL,
  next_due INTEGER, reviewed_at INTEGER NOT NULL, nonce TEXT NOT NULL
)`
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const mac=(key,value)=>createHmac('sha256',key).update(JSON.stringify(value)).digest('hex')
const has=(db,t)=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(t)
const pos=n=>Number.isSafeInteger(n) && n>0 && n<8640000000000000-28800000
const safe=t=>typeof t==='string' && t.trim()===t && t.length>=2 && t.length<=96 &&
  t.isWellFormed() && !unsafe.test(t.normalize('NFKC'))
const fail=()=>{throw Error('schedule unavailable')}

// Never infer a source from just a name, a date or similar wording.
export function planInspector(db,identity,handoff,now) {
  const channel=['onebot',identity.selfId,'private',identity.ownerId].join(':')
  const decisions=has(db,'owner_plan_reviews') && db.prepare('SELECT * FROM owner_plan_reviews WHERE plan_id=?')
  const corrections=has(db,'owner_corrections') && has(db,'owner_artifact') && db.prepare(`
    SELECT f.item AS id,m.content AS original,m.created_at AS created,m.status,m.owner_id,m.owner_ref,m.character,m.visibility,m.source_channel_id,c.created_at AS at,c.content AS text,c.version
    FROM owner_artifact a JOIN owner_artifact f ON f.batch=a.batch AND f.source=a.source AND f.kind='fact'
    JOIN owner_corrections c ON c.memory_id=f.item LEFT JOIN memories m ON m.id=f.item
    WHERE a.kind='plan' AND a.item=? ORDER BY f.item`)
  const get=has(db,'owner_artifact') && db.prepare(`
    SELECT p.*,a.batch,a.source AS input,u.output,u.at AS processed,u.session,
      r.at AS spoken,r.content AS original,r.source AS origin
    FROM open_loops p JOIN owner_artifact a ON a.item=p.id AND a.kind='plan'
    JOIN owner_processed u ON u.batch=a.batch AND u.input=a.source
    JOIN raw_messages r ON r.id=p.source_message_id
    JOIN owner_artifact q ON q.kind='quote' AND q.item=CAST(r.id AS TEXT) AND q.batch=a.batch AND q.source=a.source
    WHERE p.id=? AND p.status='open' AND p.closed_at IS NULL AND p.close_reason IS NULL
      AND p.source_channel_id=? AND p.kind='followup' AND p.source IN ('reflect','migration')
      AND r.channel='onebot' AND r.channel_id=p.source_channel_id AND r.who='owner' AND r.is_self=0
      AND p.title=p.quote AND p.quote=r.content AND u.input<>u.output
      AND (SELECT count(*) FROM owner_artifact WHERE kind='plan' AND item=p.id)=1
      AND (SELECT count(*) FROM owner_artifact WHERE kind='quote' AND item=CAST(r.id AS TEXT))=1
      AND NOT EXISTS (SELECT 1 FROM owner_revoked v WHERE v.key IN (u.input,u.output))
      AND NOT EXISTS (SELECT 1 FROM owner_processed x WHERE x.input=u.output OR x.output=u.input)`)
  function inspect(id,always=false) {
    const review=decisions?decisions.get(id):null
    const edits=corrections?corrections.all(id):[]
    if (!always && !review && !edits.length) return undefined
    const row=get && get.get(id,channel)
    if (!row || !safe(row.title) || !pos(row.spoken) || row.spoken>now ||
        !pos(row.created_at) || row.created_at>now || !pos(row.updated_at) || row.updated_at>now ||
        (row.due_at!=null && !pos(row.due_at))) return null
    const native=row.source==='reflect'
    if (native) {
      if (row.origin!=='owner-span' || row.session==='migration' || row.source_memory_id!=null ||
          row.created_at!==row.processed || row.spoken>row.processed) return null
    } else {
      const proof=handoff?.id && planProof(db,id,handoff,identity)
      if (!proof || !db.prepare("SELECT 1 FROM owner_artifact WHERE batch=? AND source=? AND kind='plan-proof' AND item=?")
        .get(row.batch,row.input,proof.proof)) return null
    }
    const basis=hash(['agenda-v1',handoff?.binding,handoff?.id,row,edits])
    const linked=edits.filter(e=>e.original===row.title || e.id===row.source_memory_id)
    const good=edits.every(e=>e.status==='active' && e.owner_id===identity.ownerRef && e.owner_ref===identity.ownerRef &&
      e.character===identity.character && e.visibility==='private' && e.source_channel_id===channel && e.version===1 && pos(e.at) && e.at>=e.created && e.at<=now && validCorrectionContent(e.text))
    const updated=good && linked.length===1 && safe(linked[0].text) ? linked[0].text : ''
    const canMove=native && !!updated && pos(row.due_at) && row.due_at>=row.created_at &&
      !changedPlan(updated) && !!planSubject(updated,now,now+2*hour)
    let state=edits.length?'held':'open', due=row.due_at, text=row.title
    if (review) {
      state='held'
      if (good && review.basis===basis && pos(review.reviewed_at) && review.reviewed_at<=now &&
          review.reviewed_at>=row.created_at && typeof review.nonce==='string' && review.nonce.length===36) {
        if (review.decision==='keep' && review.next_due==null) state='kept'
        else if (review.decision==='move' && canMove && pos(review.next_due) &&
            matchesPlanTime(updated,review.next_due) && review.next_due>review.reviewed_at && review.next_due-review.reviewed_at<366*24*hour) {
          state='moved'; due=review.next_due; text=updated
        }
      }
    }
    return {row,review,basis,state,due,text,updated,canMove,good,native}
  }
  return inspect
}

// A single owner clause may have been stored as both a fact and a follow-up.
// Suppress only that duplicate from recall, never the whole input or a matching
// phrase on a different input. Include old plans outside the topic time window.
export function heldPlanFacts(db,identity,handoff,now) {
  const excluded=new Set()
  if (!has(db,'owner_artifact')) return excluded
  const reviews=has(db,'owner_plan_reviews'), edits=has(db,'owner_corrections')
  const affected=[]
  if (reviews) affected.push('SELECT plan_id FROM owner_plan_reviews')
  if (edits) affected.push(`
    SELECT a.item AS plan_id FROM owner_corrections c
    JOIN owner_artifact f ON f.kind='fact' AND f.item=c.memory_id
    JOIN owner_artifact a ON a.batch=f.batch AND a.source=f.source AND a.kind='plan'`)
  if (!affected.length) return excluded
  // A manual correction has its own evidence, independent of whether an
  // imported plan is provable. Leave validation of that new wording to the
  // fact reader, except when the owner explicitly paused this plan.
  const corrected=edits?'EXISTS (SELECT 1 FROM owner_corrections WHERE memory_id=m.id)':'0'
  const paused=reviews?"EXISTS (SELECT 1 FROM owner_plan_reviews WHERE plan_id=p.id AND decision='pause')":'0'
  const duplicates=db.prepare(`
    WITH affected AS (${affected.join(' UNION ')})
    SELECT p.id AS plan,m.id AS fact
    FROM affected JOIN open_loops p ON p.id=affected.plan_id
    JOIN owner_artifact a ON a.kind='plan' AND a.item=p.id
    JOIN owner_artifact f ON f.batch=a.batch AND f.source=a.source AND f.kind='fact'
    JOIN memories m ON m.id=f.item AND m.content=p.title
    WHERE p.status='open' AND p.closed_at IS NULL AND p.source_channel_id=?
      AND p.kind='followup' AND p.source IN ('migration','reflect')
      AND (NOT ${corrected} OR ${paused})`)
  let inspect
  const channel=['onebot',identity.selfId,'private',identity.ownerId].join(':')
  for (const {plan,fact} of duplicates.iterate(channel)) {
    inspect??=planInspector(db,identity,handoff,now)
    const info=inspect(plan)
    if (!info || info.state==='held') excluded.add(fact)
  }
  return excluded
}

// Pass unmodified legacy rows through the original eligibility checks.
// Undefined means untouched. Null means affected but no longer provable.
export function eligiblePlans(db,identity,handoff,now) {
  if ((!has(db,'owner_plan_reviews') || !db.prepare('SELECT 1 FROM owner_plan_reviews LIMIT 1').get()) &&
      (!has(db,'owner_corrections') || !db.prepare('SELECT 1 FROM owner_corrections LIMIT 1').get())) return row=>row
  const inspect=planInspector(db,identity,handoff,now)
  return row=>{
    const info=inspect(row.id)
    if (info===undefined) return row
    if (!info || info.state==='held') return null
    return {...row,text:info.text,due:info.due,review:hash(info.review)}
  }
}

export function readAgenda(db,location,c,now,secret,{target=null,source=null}={}) {
  if (!db.isTransaction || c.notebook?.readPlans!==true || !Buffer.isBuffer(secret) || secret.length!==32) fail()
  const {identity,binding}=location
  const inspect=planInspector(db,identity,{binding,id:c.handoffId},now)
  const rows=[], limit=200
  let count=0, truncated=false
  const ids=db.prepare(`SELECT p.id FROM open_loops p WHERE p.status='open' AND p.closed_at IS NULL
    AND p.source_channel_id=? AND p.source IN ('reflect','migration')
    ORDER BY p.due_at IS NULL,p.due_at,p.created_at DESC,p.id`)
  for (const {id} of ids.iterate(['onebot',identity.selfId,'private',identity.ownerId].join(':'))) {
    const info=inspect(id,true)
    if (!info || !info.good || (source && (info.row.batch!==source.batch || info.row.input!==source.input))) continue
    if (++count>limit) {truncated=true;break}
    const ref=mac(secret,['agenda-ref-v1',binding,c.handoffId,c.sessionId,c.revision,info.basis,info.review??null])
    const view={ref,text:info.text,original:info.row.title,at:info.row.spoken,due:info.due,
      source:info.native?'native':'migration',state:info.state,updated:info.updated,canMove:info.canMove}
    if (target===ref) return {info,view}
    rows.push(view)
  }
  if (target) fail()
  return {plans:rows,truncated}
}

export function checkPlanAction(info,action,due,now) {
  if (!info?.good || !['keep','pause','cancel','move'].includes(action)) fail()
  if (action==='move') {
    if (!info.canMove || !pos(due) || due<=now || due-now>=366*24*hour || due%60000 ||
        !matchesPlanTime(info.updated,due) || !planSubject(info.updated,due,due+2*hour)) fail()
  } else if (due!==null || (action==='keep' && info.state!=='held') || (action==='pause' && info.state==='held')) fail()
}

export function recordPlanDecision(db,info,action,due,now,nonce) {
  checkPlanAction(info,action,due,now)
  const id=info.row.id
  if (action==='cancel') {
    if (!closeOpenLoop(db,id,{reason:'cancelled',now}).ok) fail()
    db.prepare('DELETE FROM owner_plan_reviews WHERE plan_id=?').run(id)
  } else {
    db.prepare('INSERT OR REPLACE INTO owner_plan_reviews VALUES(?,?,?,?,?,?)').run(id,info.basis,action,due,now,nonce)
  }
}
