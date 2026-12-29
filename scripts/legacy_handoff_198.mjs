// Developer-side adapter. The pinned upstream files are never installed or distributed here.
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { beginLegacyJob, legacyStatus } from '../packages/core-memoryd/legacy-fence.mjs'

export const mirrorSHA198='a5eafe303c59e3047dd12c6db5e7be42f1a234f96d8dc0aea2c5b692859ada78'
export const ingestSHA198='6fc6ea09ec1bd3b825a8004f47376331661a06f2339bc966a11f663659200892'

export function bindMirror198(old,queuePath) {
  if(realpathSync(queuePath)!==realpathSync(old.queuePath))throw Error('unexpected legacy queue')
  const status=()=>legacyStatus(old)
  status() // Refuse to load before explicit provisioning.
  function held() {
    try {
      const {queueItems,pending,failed}=status()
      return {flushed:0,left:queueItems || (pending ? null : 0),pending,failed,held:true}
    } catch { return {flushed:0,left:null,held:true} }
  }
  function admit(enabled) {
    if(!enabled)throw Error('legacy mirror disabled')
    return beginLegacyJob(old,'mirror')
  }
  async function track(job,work) {
    // A failed or interrupted completion leaves a durable blocker, even without a JSONL row.
    try {
      const result=await work(job)
      job.finish(true)
      return result
    } catch {
      try {job.finish(false)} catch { /* unresolved job remains on disk */ }
      return held()
    }
  }
  async function replay(enabled,limit,repair,run) {
    if(!enabled || !Number.isSafeInteger(limit) || limit<1)return held()
    let job
    try {
      if(!status().queueBytes)return held()
      job=beginLegacyJob(old,repair?'repair':'replay')
    } catch { return held() }
    const result=await track(job,t=>run(limit,t))
    const current=held()
    if(result.held || current.left===null || result.left!==current.left)
      return {...current,flushed:result.flushed}
    return result
  }
  return {status,admit,track,replay}
}

// Generate text only. The caller owns the new, isolated ESM fixture directory.
// Line numbers refer to the exact bytes checked below. Never patch a near match.
export function legacyMirrorSource(bytes,old) {
  if(!Buffer.isBuffer(bytes) || createHash('sha256').update(bytes).digest('hex')!==mirrorSHA198)
    throw Error('unexpected legacy mirror bytes')
  const lines=bytes.toString('utf8').split(/\r?\n/)
  const put=(n,value)=>{ lines[n-1]=value }
  const slice=(a,b,value)=>{ for(let i=a;i<=b;i++)put(i,i===a?value:'') }
  const fields=['path','queuePath','selfId','ownerId','character','ownerRef']
  const binding=Object.fromEntries(fields.map(k=>[k,old[k]]))
  const cfg=lines.findIndex(line=>line.startsWith('export const writeEnabled ='))
  if(cfg<0)throw Error('legacy mirror switch missing')
  lines[cfg]=lines[cfg].replace('export const writeEnabled','const configured198')+
    '\nimport { bindMirror198 } from '+JSON.stringify(import.meta.url)+
    '\nconst gate198=bindMirror198('+JSON.stringify(binding)+',QFILE)'+
    "\nexport const writeEnabled=()=>configured198() && gate198.status().phase==='open'"
  slice(79,81,'function sendMirror(m,now,job) { if(!m)return')
  put(101,'return '+lines[100].trim())
  put(106,'job.updateQueue(()=>enqueue([item]))')
  put(108,'})')
  slice(115,117,'function readMirror198(db,id,now,job) {')
  put(119,"if(!row)throw Error('missing legacy mirror row')")
  put(120,'return sendMirror({')
  put(125,'},now ?? (Number(row.created_at) || Date.now()),job)')
  put(126,'')
  slice(129,132,`export function mirrorRow(db,id,now) {
  return gate198.track(gate198.admit(configured198()),job=>readMirror198(db,id,now,job))
}
export function mirrorMemory(m,now) {
  return gate198.track(gate198.admit(configured198()),job=>sendMirror(m,now,job))
}`)
  slice(139,140,"if(!db || db[HOOKED])throw Error('legacy hook unavailable')")
  // Reserve BEFORE running the synchronous host statement. A stop in the same
  // event-loop turn must see the reservation, well before setImmediate fires.
  slice(147,152,`const job=gate198.admit(configured198())
let r
try { r=origRun(...args) } catch(e) {job.finish(true);throw e}
if(!r.changes){job.finish(true);return r}
setImmediate(()=>gate198.track(job,t=>readMirror198(db,Number(r.lastInsertRowid),undefined,t)))
return r`)
  put(158,'')
  put(162,'')
  put(165,lines[164].trimEnd().slice(0,-1)+',{flush:true})')
  // Unknown replies must not silently schedule a second send. A trusted
  // operator may invoke replay explicitly after checking the old record.
  put(166,'')
  put(167,'')
  slice(245,246,'')
  // Keep the original parser, acknowledgement rules and compare-before-rename.
  // Both appending and committing the remaining suffix hold the SQLite writer lock.
  slice(209,211,`export const flushQueue=async(limit=20)=>gate198.replay(configured198(),limit,false,replay198)
export const repairLegacyQueue=async(limit=20)=>gate198.replay(configured198(),limit,true,replay198)
async function replay198(limit,job) {`)
  put(235,"const left=job.updateQueue(()=>commit135(snapshot,kept.join('')))")
  return lines.join('\n')
}
