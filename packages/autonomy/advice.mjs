// One deliberately small learning exercise. The caller controls the synthetic
// tutor. It receives a fixed mathematical question, never the local examples.
import { createHash, randomUUID } from 'node:crypto'
import { timestamp } from './choice.mjs'

export const adviceQuestion='几批记录各有一个平均等待时间和一个样本数。各批样本数可以不同。怎样得到所有单次等待时间的平均值？用下列积木给一份通用后缀表达式。means 表示各批平均数列表，counts 表示各批正整数样本数列表，mul 对两列逐项相乘，sum 将一列求和，len 求一列长度，div 用先入栈的标量除以后入栈的标量。最多 9 个积木。只输出 JSON {"program":[积木名字符串,...]}，不要说明。'
const cost=2, source='synthetic-tutor', lease=30_000
const status=status=>({status})
const hash=(...data)=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const keys=(v,names)=>v && typeof v==='object' && !Array.isArray(v) &&
  Object.keys(v).length===names.length && names.every(k=>Object.hasOwn(v,k))
const natural=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max
const array=(v,max)=>Array.isArray(v)&&v.length>0&&v.length<=max&&
  Object.keys(v).length===v.length && Array.from(v).every(x=>x!==undefined)
const sum=v=>v.reduce((a,b)=>a+b,0)
const mean=v=>sum(v)/v.length
function example(v) {
  if (!keys(v,['origin','means','counts'])||v.origin!=='synthetic'||
      !array(v.means,64)||!array(v.counts,64)||v.means.length!==v.counts.length||
      v.means.some(x=>!Number.isFinite(x)||x<0||x>1_000_000)||
      v.counts.some(x=>!natural(x,1_000_000)||!x)) throw Error('invalid synthetic waits')
  return {means:[...v.means],counts:[...v.counts]}
}

// No eval, calls, control flow, arbitrary constants or identifiers. Only two
// arrays, two reductions, elementwise multiplication and scalar division.
function evaluate(program,{means,counts}) {
  const stack=[]
  for (const op of program) {
    if (op==='means'||op==='counts') {stack.push(op==='means'?means:counts);continue}
    const b=stack.pop()
    if (op==='div') {
      const a=stack.pop()
      if (!Number.isFinite(a)||!Number.isFinite(b)||b<=0||!Number.isFinite(a/b)) return null
      stack.push(a/b)
    } else if (op==='sum'||op==='len') {
      if (!Array.isArray(b)) return null
      stack.push(op==='sum'?sum(b):b.length)
    } else if (op==='mul') {
      const a=stack.pop()
      if (!Array.isArray(a)||!Array.isArray(b)) return null
      stack.push(a.map((x,i)=>x*b[i]))
    } else return null
  }
  return stack.length===1&&Number.isFinite(stack[0])?stack[0]:null
}

// These raw waits are reserved for local tests. The expected value uses the
// flat list directly and does not call the proposed method.
function *checks() {
  yield [[2],[8,10,12]]
  yield [[0],[0]]
  yield [[1,2,4],[0],[2,3]]
  yield [[2.5,3.5],[7.25,9.75]]
  yield [[6]]
  for (const x of [0,2,11]) for (const y of [0,3,12])
    for (const a of [1,3,5]) for (const b of [1,2,4])
      yield [Array(a).fill(x),Array(b).fill(y)]
}
export function verifyAdvice(reply) {
  if (!keys(reply,['program'])||!array(reply.program,9)||
      !reply.program.every(op=>['means','counts','len','sum','div','mul'].includes(op))) return status('invalid')
  let checked=0
  for (const raw of checks()) {
    const input={means:raw.map(mean),counts:raw.map(r=>r.length)}
    const expected=mean(raw.flat()),actual=evaluate(reply.program,input)
    if (actual===null) return status('invalid')
    checked++
    if (Math.abs(actual-expected)>1e-10) return {status:'counterexample',raw,actual,expected,checked}
  }
  return {status:'verified',checked}
}

const schema=`
  CREATE TABLE advice_control (
    slot INTEGER PRIMARY KEY CHECK(slot=1), enabled INTEGER NOT NULL,
    max_calls INTEGER NOT NULL, credits INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0,
    spent INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 0, until_ms INTEGER NOT NULL DEFAULT 0, grant_hash TEXT
  ) STRICT;
  INSERT INTO advice_control(slot,enabled,max_calls,credits) VALUES(1,0,0,0);
  CREATE TABLE advice_job (
    slot INTEGER PRIMARY KEY CHECK(slot=1), token TEXT UNIQUE NOT NULL, until_ms INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE advice_method (
    slot INTEGER PRIMARY KEY CHECK(slot=1), recipe TEXT NOT NULL, proof TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER advice_changed AFTER UPDATE OF epoch ON advice_control BEGIN
    DELETE FROM advice_job;
    DELETE FROM advice_method WHERE NEW.grant_hash IS NOT OLD.grant_hash;
  END;
  CREATE TRIGGER advice_stop AFTER UPDATE OF policy ON space BEGIN
    UPDATE advice_control SET epoch=epoch+1,
      enabled=CASE WHEN NEW.enabled=0 THEN 0 ELSE enabled END,
      grant_hash=CASE WHEN NEW.enabled=0 THEN NULL ELSE grant_hash END,
      until_ms=CASE WHEN NEW.enabled=0 THEN 0 ELSE until_ms END;
  END;
`

export function adviceStore({db,get,run,transaction,soulId}) {
  const installed=()=>Boolean(get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='advice_control'"))
  const policy=()=>installed()?get('SELECT * FROM advice_control WHERE slot=1'):null
  const grantHash=(revision,until)=>hash(soulId,source,revision,until,adviceQuestion)
  function current(state) {
    const p=state.enabled&&policy()
    if (!p?.enabled) return null
    if (p.grant_hash!==null&&p.grant_hash!==grantHash(p.revision,p.until_ms)) throw Error('invalid advice grant')
    return p
  }
  function expire(at) {
    if (!installed()) return
    run('DELETE FROM advice_job WHERE until_ms<=?',at)
    run(`UPDATE advice_control SET until_ms=0,grant_hash=NULL,epoch=epoch+1
         WHERE grant_hash IS NOT NULL AND until_ms<=?`,at)
  }
  function setAdvice({enabled,limit=0,credits=0},now) {
    if (typeof enabled!=='boolean'||!natural(limit,100)||!natural(credits,1000)) throw Error('invalid advice policy')
    return transaction(now,state=>{
      if (enabled&&!state.enabled) return status('off')
      if (!installed()) {
        if (!enabled) return status('off')
        db.exec(schema)
      }
      const p=policy()
      if (p.enabled!==Number(enabled)||p.max_calls!==limit||p.credits!==credits)
        run(`UPDATE advice_control SET enabled=?,max_calls=?,credits=?,epoch=epoch+1,
           grant_hash=CASE WHEN ? THEN grant_hash ELSE NULL END,
           until_ms=CASE WHEN ? THEN until_ms ELSE 0 END`,Number(enabled),limit,credits,Number(enabled),Number(enabled))
      return status(enabled?'enabled':'off')
    },!enabled)
  }
  function grantAdvice(grant,now) {
    try {grant=structuredClone(grant)} catch {return status('rejected')}
    if (!keys(grant,['soulId','source','origin','revision','scope','question','until'])||
        grant.soulId!==soulId||grant.source!==source||grant.origin!=='synthetic'||grant.scope!=='method-only'||
        grant.question!==adviceQuestion||!natural(grant.revision,1_000_000_000)||grant.revision<1)
      return status('rejected')
    const {revision,until}=grant
    timestamp(until)
    return transaction(now,(state,at)=>{
      const p=current(state)
      if (!p) return status('off')
      if (until<=at) return status('rejected')
      if (revision<p.revision||revision===p.revision&&!p.grant_hash) return status('withdrawn')
      // An extension needs a new revision. Tightening a grant discards both
      // the existing method and any unresolved request before it takes effect.
      if (revision===p.revision&&p.until_ms<=until) return status(p.until_ms===until?'duplicate':'conflict')
      run('UPDATE advice_control SET revision=?,until_ms=?,grant_hash=?,epoch=epoch+1',
        revision,until,grantHash(revision,until))
      return status('granted')
    })
  }
  function withdrawAdvice(revision,now) {
    if (!natural(revision,1_000_000_000)||!revision) return status('rejected')
    return transaction(now,()=>{
      const p=policy()
      if (!p) return status('off')
      if (revision<p.revision) return status('stale')
      run('UPDATE advice_control SET revision=?,until_ms=0,grant_hash=NULL,epoch=epoch+1',revision)
      return status('withdrawn')
    },true)
  }
  function known(p) {
    const row=get('SELECT * FROM advice_method WHERE slot=1')
    if (!row) return null
    if (!p.grant_hash||row.proof!==hash(p.grant_hash,row.recipe)) throw Error('invalid advice record')
    const answer=JSON.parse(row.recipe)
    if (verifyAdvice(answer).status!=='verified') throw Error('unverified advice record')
    return answer.program
  }
  function adviceState(now) {
    return transaction(now,state=>{
      const p=current(state)
      if (!p) return status('off')
      return {status:'ready',revision:p.revision,granted:Boolean(p.grant_hash),learned:Boolean(known(p)),
        issued:Boolean(get('SELECT 1 FROM advice_job')),limit:p.max_calls,credits:p.credits,used:p.used,spent:p.spent}
    })
  }
  function plan(input,now,claim) {
    return transaction(now,(state,at)=>{
      const p=current(state)
      if (!p) return status('off')
      if (claim && (p.epoch!==claim.epoch||p.used!==claim.used)) return status('stale')
      if (input.counts.every(n=>n===input.counts[0])) return {status:'local',value:mean(input.means)}
      if (!p.grant_hash) return status('unavailable')
      const method=known(p)
      if (method) {
        const value=evaluate(method,input)
        if (value===null) return status('invalid')
        return {status:'reused',value,source,revision:p.revision}
      }
      if (get('SELECT 1 FROM advice_job')) return status('busy')
      if (!state.budget||p.used>=p.max_calls||p.spent+cost>p.credits) return status('budget')
      if (!claim) return {status:'needs-method',epoch:p.epoch,used:p.used}
      const token=randomUUID()
      run('INSERT INTO advice_job VALUES(1,?,?)',token,Math.min(at+lease,p.until_ms))
      run('UPDATE advice_control SET used=used+1,spent=spent+?',cost)
      return {status:'issued',token,request:Object.freeze({question:adviceQuestion})}
    })
  }
  const solveWait=(task,now)=>{
    const {status:outcome,...rest}=plan(example(task),now)
    return outcome==='needs-method'?status(outcome):{status:outcome,...rest}
  }
  function release(token,now) {
    return transaction(now,()=>{
      if (!installed()||typeof token!=='string') return status('stale')
      return status(run('DELETE FROM advice_job WHERE token=?',token).changes?'cancelled':'stale')
    },true)
  }
  function finishAdvice(token,reply,now) {
    try {reply=structuredClone(reply)} catch {reply=null}
    return transaction(now,state=>{
      const p=current(state)
      if (!p?.grant_hash||typeof token!=='string'||!run('DELETE FROM advice_job WHERE token=?',token).changes)
        return status('stale')
      const result=verifyAdvice(reply)
      if (result.status!=='verified') return result
      const recipe=JSON.stringify({program:reply.program})
      run('INSERT INTO advice_method VALUES(1,?,?)',recipe,hash(p.grant_hash,recipe))
      return {...result,source,revision:p.revision}
    })
  }
  // Decide locally before spending a credit. The explicit synchronous choice
  // is rechecked against the original permission epoch and request count.
  function takeAdvice(task,decide,now) {
    const clock=typeof now==='function'?now:()=>now
    const input=example(task),before=plan(input,clock())
    if (before.status!=='needs-method') return before
    if (typeof decide!=='function') return status('pass')
    const choice=decide(Object.freeze({reason:'unequal-batch-sizes',source,cost,scope:'method-only'}))
    if (!keys(choice,['decision'])||!['ask','pass'].includes(choice.decision)) return status('rejected')
    return choice.decision==='pass'?status('pass'):plan(input,clock(),before)
  }
  async function adviceOnce(task,{decide,consult,now=Date.now,signal,timeoutMs=10_000}={}) {
    if (!natural(timeoutMs,lease)||timeoutMs===0||typeof now!=='function') throw Error('invalid advice options')
    if (signal?.aborted) return status('cancelled')
    const issued=takeAdvice(task,ctx=>{
      const choice=decide?.(ctx)??{decision:'pass'}
      if (signal?.aborted) return {decision:'pass'}
      if (choice.decision==='ask'&&typeof consult!=='function') throw Error('synthetic tutor required')
      return choice
    },now)
    if (issued.status!=='issued') return signal?.aborted?status('cancelled'):issued
    const {token,request}=issued
    let timer,abort
    try {
      const cancelled=new Promise(resolve=>{
        abort=()=>resolve(status('cancelled'))
        signal?.addEventListener('abort',abort,{once:true})
        timer=setTimeout(()=>resolve(status('timeout')),timeoutMs)
      })
      const answer=Promise.resolve(consult(request)).then(reply=>({status:'reply',reply}),()=>status('failed'))
      const outcome=await Promise.race([cancelled,answer])
      if (signal?.aborted||outcome.status!=='reply') {
        release(token,now())
        return signal?.aborted?status('cancelled'):outcome
      }
      const result=finishAdvice(token,outcome.reply,now())
      if (result.status==='clock-rollback') release(token,now())
      return result
    } catch {
      release(token,now())
      return status('failed')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort',abort)
    }
  }
  return {expire,api:{setAdvice,grantAdvice,withdrawAdvice,adviceState,solveWait,takeAdvice,
    finishAdvice,cancelAdvice:release,adviceOnce}}
}
