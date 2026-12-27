// Optional, local three-day experiment. No provider, timers or delivery channel.
// Facts are projected from the live inquiry relations, never cached as prose.
import { randomUUID, createHash } from 'node:crypto'
import { fingerprint } from './choice.mjs'

const ddl = `
  CREATE TABLE journey_entries (
    day INTEGER PRIMARY KEY CHECK(day IN (1,2)),
    question_id TEXT NOT NULL REFERENCES inquiry_jobs(id) ON DELETE CASCADE,
    review_id TEXT REFERENCES inquiry_reviews(id) ON DELETE CASCADE,
    activity TEXT NOT NULL CHECK(activity IN ('none','collect','measure')),
    sharing TEXT NOT NULL CHECK(sharing IN ('private','asked')),
    policy INTEGER NOT NULL, generation TEXT NOT NULL, result TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER journey_hide AFTER UPDATE OF enabled ON inquiry_control
    WHEN NEW.enabled=0 BEGIN UPDATE journey_entries SET sharing='private'; END;
  CREATE TRIGGER journey_hide_review AFTER UPDATE OF enabled ON inquiry_review_control
    WHEN NEW.enabled=0 BEGIN UPDATE journey_entries SET sharing='private' WHERE day=2; END;
`
const silent = () => ({status:'silent'})
const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const choices = ['none','collect','measure']
const keys = (o,names) => !!o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===names.length && names.every(n=>Object.hasOwn(o,n))

export function validEntry(o) {
  return keys(o,['day','activity','sharing']) && [1,2].includes(o.day) &&
    choices.includes(o.activity) && ['asked','private'].includes(o.sharing)
}

// Parse complete, small measurement clauses, never number-like substrings.
// The host can also supply the original text to reject a clipped quote.
export function activityResult(kind, quotes, originals) {
  if (kind==='none') return {kind}
  if (kind==='collect') return {kind,count:quotes.length}
  const fail=()=>({kind,error:'no-comparable-values'})
  if (kind!=='measure' || !Array.isArray(quotes) || !quotes.length) return fail()
  const numbers=[]
  let unit
  for (const [i,q] of quotes.entries()) {
    if (typeof q!=='string' || !q || q.length>80) return fail()
    if (originals) {
      const source=originals[i]
      const pos=source.indexOf(q)
      if (pos<0 || pos!==source.lastIndexOf(q)) return fail()
      const before=source.slice(0,pos).trimEnd(),after=source.slice(pos+q.length).trimStart()
      if (before && !/[。！？；，：、]$/u.test(before)) return fail()
      // A comma following a digit may be part of a grouped number. A colon
      // can also split a clock value. Never extract the trailing component.
      if (/\p{N}\s*[，：、]$/u.test(before)) return fail()
      if (after && !/^[。！？；，、]/u.test(after)) return fail()
    }
    const body=q.replace(/[。；]$/u,'')
    for (const part of body.split(/[、和与，]/u)) {
      const m=/^(?:长度|用时|计时|时长|数值|两次|分别|记录|距离|高度|耗时|长|高)?(?:为|是|：)?(0|[1-9]\d{0,5})(厘米|毫米|千克|分钟|秒|米|个|次|克|枚|只|天)$/u.exec(part.trim())
      if (!m || (unit && m[2]!==unit)) return fail()
      unit=m[2]
      numbers.push(Number(m[1]))
    }
  }
  if (numbers.length<2) return fail()
  return {kind,unit,numbers,range:Math.max(...numbers)-Math.min(...numbers)}
}

export function journeyStore({db,get,all,run,transaction,presence}) {
  let pending = null
  const installed=()=>!!get("SELECT 1 FROM sqlite_schema WHERE name='journey_entries' AND type='table'")
  const clock=()=>get('SELECT * FROM wake_clock WHERE next_at IS NOT NULL')
  // Called inside the same transaction that validates and consumes the ticket.
  function record(entry,question,review=null) {
    if (!installed()) db.exec(ddl)
    const {policy}=get('SELECT policy FROM space WHERE slot=1')
    const {generation}=clock()
    const parent=get('SELECT * FROM journey_entries WHERE day=1')
    if (review && (!parent || parent.question_id!==question ||
        parent.policy!==policy || parent.generation!==generation)) throw Error('wrong journey root')
    const sharing=review && parent.sharing==='private' ? 'private' : entry.sharing
    const work=calculate(entry.activity,evidence({review_id:review,question_id:question}))
    run('INSERT INTO journey_entries VALUES(?,?,?,?,?,?,?,?)',
      entry.day,question,review,entry.activity,sharing,policy,generation,JSON.stringify(work))
  }
  function calculate(kind, citations) {
    return activityResult(kind,citations.map(c=>c.quote),
      citations.map(c=>JSON.parse(get('SELECT content FROM observations WHERE ref=?',c.ref).content)))
  }
  function evidence(entry) {
    const review=entry.review_id
    const inputs=review?'inquiry_review_inputs':'inquiry_inputs'
    const column=review?'review':'job'
    const rows=all(`SELECT o.*,i.n,i.quote,i.fingerprint AS expected FROM ${inputs} i
      JOIN observations o ON o.ref=i.ref WHERE i.${column}=? ORDER BY i.n`,review??entry.question_id)
    if (!rows.length || rows.some((r,i)=>r.n!==i+1 || r.origin!=='synthetic' ||
        r.scope!=='self' || r.actor!=='self' || r.topic!=='open' ||
        r.fingerprint!==r.expected || fingerprint(r)!==r.expected ||
        (r.quote!==null && !JSON.parse(r.content).includes(r.quote)))) throw Error('invalid journey evidence')
    const citations=rows.filter(r=>r.quote!==null).map(r=>({
      ref:r.ref,revision:r.revision,depth:r.depth,quote:r.quote
    }))
    if (!citations.length) throw Error('empty journey evidence')
    return citations
  }
  function visible(state,at) {
    if (!installed() || !state.enabled || presence(state,at)!=='free' ||
        !get('SELECT enabled FROM inquiry_control')?.enabled || !clock()) return []
    const result=[]
    for (const entry of all('SELECT * FROM journey_entries ORDER BY day')) {
      if (entry.sharing!=='asked' || entry.policy!==state.policy || entry.generation!==clock().generation) continue
      if (entry.review_id && (!result.length || !get('SELECT enabled FROM inquiry_review_control')?.enabled)) continue
      const q=get("SELECT * FROM inquiry_jobs WHERE state='asked' AND id=?",entry.question_id)
      const review=entry.review_id && get("SELECT * FROM inquiry_reviews WHERE id=? AND state='settled' AND question_id=?",entry.review_id,entry.question_id)
      if (!q || (entry.review_id && !review)) continue
      const citations=evidence(entry)
      const work=calculate(entry.activity,citations)
      if (JSON.stringify(work)!==entry.result) throw Error('journey result changed')
      result.push({day:entry.day,decision:review?.decision??'ask',
        question:review?.replacement??q.question,citations,work})
    }
    return result
  }
  function prepareJourney(asked,now) {
    pending=null
    return transaction(now,(state,at)=>{
      if (asked!==true) return silent()
      const entries=visible(state,at)
      if (!entries.length) return silent()
      const token=randomUUID(), receipt=get('SELECT receipt FROM window_selection').receipt
      pending={token,receipt,until:at+15000,digest:digest(entries)}
      return {status:'issued',token,request:{question:'大肥鱼，这两天干嘛去了？',entries}}
    })
  }
  // Model may withhold any/all entries. It cannot supply new text or sources.
  function finishJourney(token,selection,now) {
    const p=pending
    pending=null
    let copy
    try {copy=structuredClone(selection)} catch {return silent()}
    return transaction(now,(state,at)=>{
      if (!p || p.token!==token || p.until<=at || !Array.isArray(copy) ||
          !copy.length || copy.length>2 || copy.some((n,i)=>![1,2].includes(n)||i>0&&n<=copy[i-1])) return silent()
      const entries=visible(state,at)
      if (p.digest!==digest(entries) || p.receipt!==get('SELECT receipt FROM window_selection')?.receipt) return silent()
      const selected=entries.filter(e=>copy.includes(e.day))
      if (selected.length!==copy.length) return silent()
      return {status:'preview',entries:selected}
    })
  }
  function hideJourney(now) {
    pending=null
    return transaction(now,()=>{
      if (installed()) run("UPDATE journey_entries SET sharing='private'")
      return {status:'hidden'}
    },true)
  }
  return {record,api:{prepareJourney,finishJourney,hideJourney}}
}
