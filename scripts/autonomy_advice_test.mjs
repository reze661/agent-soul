// All examples, grants and tutors are synthetic. No socket, chat or live budget.
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { adviceQuestion, verifyAdvice } from '../packages/autonomy/advice.mjs'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { demonstrateAdvice } from './autonomy_advice_demo.mjs'

const root=mkdtempSync(join(tmpdir(),'soul-advice-tests-'))
const t=1_700_000_000_000,until=t+100_000,now=()=>t
const local={origin:'synthetic',means:[2,8],counts:[3,3]}
const need={...local,counts:[3,1]}
const good={program:['counts','means','mul','sum','counts','sum','div']}
const wrong={program:['means','sum','counts','len','div']}
const ask=()=>({decision:'ask'}), enabled={enabled:true,budget:1}
const policy={enabled:true,limit:20,credits:40}
const permit=({soulId})=>({soulId,origin:'synthetic',source:'synthetic-tutor',question:adviceQuestion,
  scope:'method-only',revision:1,until})
const expect=(r,status)=>{assert.equal(r.status,status);return r}
const take=(s,at=t)=>expect(s.takeAdvice(need,ask,at),'issued')
const originalFetch=globalThis.fetch,originalConnect=Socket.prototype.connect
let serial=0,connections=0
function block(){connections++;throw Error('offline only')}
async function test(fn,auto=true) {
  const i=++serial,opts={directory:join(root,'case-'+i),soulId:'synthetic-wait-'+i}
  const handles=new Set()
  const keep=x=>{handles.add(x);return x}
  const s=keep(createSpace({...opts,now:t})),open=()=>keep(openSpace(opts)),grant=permit(opts)
  const close=x=>{x.close();handles.delete(x)}
  const dbFile=join(opts.directory,'personal.sqlite')
  try {
    if (auto) {
      expect(s.configure(enabled,t),'enabled')
      expect(s.setAdvice(policy,t),'enabled')
      expect(s.grantAdvice(grant,t),'granted')
    }
    await fn(s,{open,close,grant,dbFile})
  } finally {for(const h of handles)h.close()}
}

try {
  globalThis.fetch=Socket.prototype.connect=block
  assert.deepEqual(verifyAdvice(good),{status:'verified',checked:86})
  const challenge=expect(verifyAdvice(wrong),'counterexample')
  assert.deepEqual(challenge.raw,[[2],[8,10,12]])
  assert.equal(challenge.actual,6)
  assert.equal(challenge.expected,8)
  for(const program of [[],Array(10).fill('means'),['means'],['counts','sum','div'],
    ['means','len','counts','mul'],['means','sum','means','sum','sum'],['means','sum','counts'],
    ['means','sum','console.log'],['__proto__'],[null],Array(3),['div']])
    expect(verifyAdvice({program}),'invalid')
  for(const reply of [null,42,'',{},good.program,{...good,send:true},{...good,answer:3.5}])
    expect(verifyAdvice(reply),'invalid')
  console.log('PASS closed expression vocabulary, independent raw samples and an unequal-batch counterexample')

  await test(async(s,{grant})=>{
    expect(s.setAdvice(policy,t),'off')
    expect(s.solveWait(local,t),'off')
    expect(s.configure(enabled,t),'enabled')
    expect(s.grantAdvice(grant,t),'off')
    expect(s.setAdvice(policy,t),'enabled')
    for (const patch of [{enabled:1},{limit:-1},{credits:1.2},{limit:101},{credits:1001}])
      assert.throws(()=>s.setAdvice({...policy,...patch},t),/invalid advice policy/)
    for (const patch of [{origin:'private'},{soulId:'synthetic-other'},{source:'other'},{revision:0},
      {scope:'all'},{until:t},{question:adviceQuestion+' private'},{title:'unrequested'}])
      expect(s.grantAdvice({...grant,...patch},t),'rejected')
    for (const patch of [{means:[]},{origin:'private'},{counts:[1]},{counts:[0,1]},{counts:[1,2.5]},
      {means:[-1,0]},{means:[null,2]},{means:[Infinity,0]},{counts:[1,1_000_001]},
      {counts:Array(2)},{chat:'omit'},{means:Array(65).fill(2),counts:Array(65).fill(1)}])
      assert.throws(()=>s.solveWait({...need,...patch},t),/invalid synthetic waits/)
    let decisions=0,calls=0
    const options={now,decide:()=>{decisions++;return ask()},consult:()=>{calls++;return good}}
    assert.deepEqual(await s.adviceOnce(local,options),{status:'local',value:5})
    expect(await s.adviceOnce(need,options),'unavailable')
    assert.deepEqual([decisions,calls],[0,0])
    expect(s.grantAdvice(grant,t),'granted')
    expect(s.grantAdvice(grant,t),'duplicate')
    expect(s.grantAdvice({...grant,until:until+1},t),'conflict')
    expect(s.takeAdvice(need,null,t),'pass')
    expect(await s.adviceOnce(need,{now,decide:()=>({decision:'pass'})}),'pass')
    expect(s.takeAdvice(need,()=>({...ask(),share:true}),t),'rejected')
    assert.equal(s.adviceState(t).used,0)
    expect(s.solveWait(need,t),'needs-method')
    assert.throws(()=>s.takeAdvice(need,()=>{throw Error('no decision')},t),/no decision/)
    assert.equal(s.adviceState(t).spent,0)
    const baseline=s.inspect(t)
    expect(await s.adviceOnce(need,{now,decide:ctx=>{
      assert.deepEqual(ctx,{reason:'unequal-batch-sizes',source:'synthetic-tutor',cost:2,scope:'method-only'})
      assert(Object.isFrozen(ctx))
      return ask()
    },consult:(...args)=>{
      assert.deepEqual(args,[{question:adviceQuestion}])
      assert(Object.isFrozen(args[0]))
      return good
    }}),'verified')
    assert.equal((await s.adviceOnce(need,options)).value,3.5)
    assert.deepEqual([decisions,calls],[0,0])
    assert.deepEqual(s.inspect(t),baseline)
  },false)
  console.log('PASS local solution and opt-out spend nothing, one fixed question, no transfer of observations')

  await test(async(s,{open,close,grant})=>{
    const other=open(),first=take(s)
    assert.deepEqual(first.request,{question:adviceQuestion})
    expect(other.takeAdvice(need,ask,t),'busy')
    await test(unrelated=>{
      expect(unrelated.finishAdvice(first.token,good,t),'stale')
      expect(unrelated.cancelAdvice(first.token,t),'stale')
    })
    expect(s.finishAdvice(first.token,wrong,t),'counterexample')
    expect(other.finishAdvice(first.token,good,t),'stale')
    assert.equal(s.adviceState(t).learned,false)
    assert.equal(s.adviceState(t).used,1)
    const second=take(other)
    expect(s.finishAdvice(second.token,good,t),'verified')
    expect(other.cancelAdvice(second.token,t),'stale')
    close(s);close(other)
    const reopened=open()
    assert.equal(reopened.adviceState(t).spent,4)
    assert.equal(reopened.solveWait({...need,means:[6,3,0.5],counts:[2,3,2]},t).value,22/7)
    assert.equal(reopened.adviceState(t).used,2)
    expect(reopened.withdrawAdvice(1,t-2),'withdrawn')
    expect(reopened.solveWait(need,t),'unavailable')
    expect(reopened.grantAdvice(grant,t),'withdrawn')
    expect(reopened.grantAdvice({...grant,revision:2},t),'granted')
    expect(reopened.withdrawAdvice(1,t),'stale')
    expect(reopened.solveWait(need,t),'needs-method')
  })
  console.log('PASS one ticket across two connections, space separation, one charge, restart and source withdrawal')

  await test(async(s,{grant})=>{
    const one=take(s)
    expect(s.grantAdvice({...grant,until:t+100},t),'granted')
    expect(s.finishAdvice(one.token,good,t),'stale')
    expect(s.grantAdvice(grant,t),'conflict')
    expect(s.finishAdvice(take(s).token,good,t),'verified')
    expect(s.solveWait(need,t+99),'reused')
    expect(s.solveWait(need,t+100),'unavailable')
    expect(s.grantAdvice(grant,t+100),'withdrawn')
    expect(s.grantAdvice({...grant,revision:2},t+100),'granted')
    const job=take(s,t+100)
    expect(s.grantAdvice({...grant,revision:3},t+100),'granted')
    expect(s.finishAdvice(job.token,good,t+100),'stale')
    const old=take(s,t+100)
    expect(s.finishAdvice(old.token,good,t+99),'clock-rollback')
    expect(s.finishAdvice(old.token,good,t+30_100),'stale')
    const next=take(s,t+30_100)
    expect(s.configure({enabled:false,budget:0},t+30_100),'off')
    expect(s.configure(enabled,t+30_100),'enabled')
    expect(s.adviceState(t+30_100),'off')
    expect(s.setAdvice(policy,t+30_100),'enabled')
    expect(s.finishAdvice(next.token,good,t+30_100),'stale')
    expect(s.grantAdvice({...grant,revision:3},t+30_100),'withdrawn')
    expect(s.grantAdvice({...grant,revision:4},t+30_100),'granted')
    expect(s.finishAdvice(take(s,t+30_100).token,good,t+30_100),'verified')
    expect(s.setAdvice({enabled:false},t+30_100),'off')
    expect(s.setAdvice(policy,t+30_100),'enabled')
    expect(s.solveWait(need,t+30_100),'unavailable')
    assert.equal(s.adviceState(t+30_100).used,6)
  })
  console.log('PASS expiry, tighter grant, policy revisions, lease, pause and rollback do not revive a method')

  await test(async(s,{open})=>{
    const other=open()
    expect(s.setAdvice({...policy,credits:1},t),'enabled')
    expect(s.takeAdvice(need,ask,t),'budget')
    expect(s.setAdvice({...policy,limit:0},t),'enabled')
    expect(s.takeAdvice(need,ask,t),'budget')
    expect(s.setAdvice({...policy,limit:1},t),'enabled')
    expect(s.configure({...enabled,budget:0},t),'enabled')
    expect(s.takeAdvice(need,ask,t),'budget')
    expect(s.configure(enabled,t),'enabled')
    const first=take(s)
    expect(other.cancelAdvice(first.token,t-1),'cancelled')
    expect(s.finishAdvice(first.token,good,t),'stale')
    expect(s.takeAdvice(need,ask,t),'budget')
    expect(s.setAdvice({...policy,credits:3},t),'enabled')
    expect(s.takeAdvice(need,ask,t),'budget')
    expect(s.setAdvice(policy,t),'enabled')
    const changed=s.takeAdvice(need,()=>{other.withdrawAdvice(1,t);return ask()},t)
    expect(changed,'stale')
    assert.equal(s.adviceState(t).used,1)
    assert.equal(s.adviceState(t).spent,2)
  })

  await test(async(s,{open})=>{
    const other=open(),controller=new AbortController()
    let release,callbacks=0
    const pending=()=>new Promise(resolve=>{release=resolve;callbacks++})
    const options={now,decide:ask,consult:pending}
    const work=s.adviceOnce(need,{...options,signal:controller.signal})
    expect(await other.adviceOnce(need,options),'busy')
    controller.abort()
    expect(await work,'cancelled')
    release(good)
    expect(await s.adviceOnce(need,{...options,signal:controller.signal}),'cancelled')
    assert.equal(callbacks,1)
    expect(await s.adviceOnce(need,{...options,timeoutMs:5}),'timeout')
    release(good)
    assert.equal(s.adviceState(t).learned,false)
    expect(await s.adviceOnce(need,{...options,consult:()=>{throw Error('offline failure')}}),'failed')
    expect(await s.adviceOnce(need,{...options,consult:async()=>{throw Error('offline failure')}}),'failed')
    expect(await s.adviceOnce(need,{...options,consult:()=>({...good,publish:true})}),'invalid')
    const wait=s.adviceOnce(need,options)
    expect(other.withdrawAdvice(1,t),'withdrawn')
    release(good)
    expect(await wait,'stale')
    assert.equal(other.adviceState(t).learned,false)
    assert.equal(other.adviceState(t).used,6)
    assert.equal(other.adviceState(t).spent,12)
    assert.equal(other.adviceState(t).issued,false)
  })
  await test(async s=>{
    let clock=t,calls=0
    const result=await s.adviceOnce(need,{now:()=>clock,
      decide:()=>{clock=until;return ask()},consult:()=>{calls++;return good}})
    expect(result,'stale')
    assert.equal(calls,0)
    assert.equal(s.adviceState(until).used,0)
  })
  console.log('PASS separate call and cost ceilings, cancelled, delayed and malformed replies never become reusable')

  for (const sql of ["UPDATE advice_method SET recipe='{}'","UPDATE advice_control SET until_ms=until_ms+1"]) {
    await test((s,{dbFile})=>{
      expect(s.finishAdvice(take(s).token,good,t),'verified')
      const db=new DatabaseSync(dbFile)
      try {db.exec(sql)} finally {db.close()}
      assert.throws(()=>s.solveWait(need,t),/invalid advice/)
    })
  }
  await test((s,{open,close,dbFile})=>{
    expect(s.finishAdvice(take(s).token,good,t),'verified')
    close(s)
    const backup=join(root,'before-withdrawal.sqlite')
    copyFileSync(dbFile,backup)
    const current=open()
    expect(current.withdrawAdvice(1,t),'withdrawn')
    close(current)
    copyFileSync(backup,dbFile)
    assert.throws(open,/retention mismatch/)
  })
  const demo=await demonstrateAdvice()
  assert.equal(demo.reopened.additionalCalls,0)
  assert.equal(demo.reopened.answer.value,26/6)
  assert.equal(demo.retired.status,'unavailable')
  assert.equal(connections,0)
  console.log('PASS altered grant or recipe and old database rejected, verified method applied to a new case in a new process')
} finally {
  globalThis.fetch=originalFetch
  Socket.prototype.connect=originalConnect
  rmSync(root,{recursive:true,force:true})
}
