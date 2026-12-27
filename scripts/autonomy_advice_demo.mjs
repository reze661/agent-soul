// Offline reproducible lesson. This file never contacts a model or chat account.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adviceQuestion } from '../packages/autonomy/advice.mjs'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'

export const candidateOrigin='independent-chat-replay'
export const candidate={program:['means','counts','mul','sum','counts','sum','div']}
export const blindTrial={origin:'independent-chat-session',program:['means','counts','mul','sum','counts','sum','div']}
const bad={program:['means','sum','means','len','div']}
const start=1_700_000_000_000,day=86_400_000
const soulId='synthetic-waiting'
const self=fileURLToPath(import.meta.url)
const lesson=(means,counts)=>({origin:'synthetic',means,counts})
const tomorrow=lesson([1,4,12],[2,3,1])

function nextProcess(directory) {
  const space=openSpace({directory,soulId})
  try {
    const before=space.adviceState(start+day)
    let asked=0
    const answer=space.takeAdvice(tomorrow,()=>{asked++;return {decision:'ask'}},start+day)
    const after=space.adviceState(start+day)
    assert.equal(asked,0)
    assert.equal(answer.status,'reused')
    assert.equal(answer.value,[1,1,3,4,5,12].reduce((s,n)=>s+n,0)/6)
    assert.deepEqual(before,after)
    return {answer,additionalCalls:after.used-before.used}
  } finally {space.close()}
}

export async function demonstrateAdvice() {
  const root=mkdtempSync(join(tmpdir(),'soul-advice-'))
  const directory=join(root,'space')
  const grant={soulId,origin:'synthetic',source:'synthetic-tutor',scope:'method-only',
    revision:1,until:start+3*day,question:adviceQuestion}
  let space
  try {
    space=createSpace({directory,soulId,now:start})
    assert.equal(space.configure({enabled:true,budget:1},start).status,'enabled')
    assert.equal(space.setAdvice({enabled:true,limit:2,credits:4},start).status,'enabled')
    const easy=lesson([2,8],[3,3]),unequal=lesson([2,8],[3,1])
    const local=space.solveWait(easy,start)
    assert.deepEqual(local,{status:'local',value:5})
    assert.equal(space.solveWait(unequal,start).status,'unavailable')
    assert.equal(space.grantAdvice(grant,start).status,'granted')
    const stop=space.takeAdvice(unequal,()=>({decision:'pass'}),start)
    assert.equal(stop.status,'pass')
    assert.equal(space.adviceState(start).spent,0)
    const calls=[]
    const run=reply=>space.adviceOnce(unequal,{
      now:()=>start,
      decide:context=>{
        assert.equal(context.reason,'unequal-batch-sizes')
        return {decision:'ask'}
      },
      consult:request=>{
        assert.deepEqual(request,{question:adviceQuestion})
        calls.push(request)
        return reply
      }
    })
    const rejected=await run(bad)
    assert.equal(rejected.status,'counterexample')
    assert.equal(space.adviceState(start).learned,false)
    assert.deepEqual(candidate.program,blindTrial.program)
    const accepted=await run({program:blindTrial.program})
    assert.equal(accepted.status,'verified')
    const today=space.solveWait(unequal,start+1)
    assert.equal(today.value,3.5)
    const usage=space.adviceState(start+1)
    assert.equal(calls.length,2)
    assert.equal(usage.spent,4)
    space.close()
    space=null
    const child=spawnSync(process.execPath,['--no-warnings',self,'--verify-readback',directory],{
      encoding:'utf8',windowsHide:true,timeout:15_000
    })
    if (child.status!==0) throw Error('cross-process reuse failed: '+(child.error?.message??child.stderr))
    const reopened=JSON.parse(child.stdout)
    assert.equal(reopened.answer.status,'reused')
    assert.equal(reopened.additionalCalls,0)
    space=openSpace({directory,soulId})
    const withdrawn=space.withdrawAdvice(1,start+day+1)
    const retired=space.solveWait(tomorrow,start+day+2)
    assert.equal(withdrawn.status,'withdrawn')
    assert.equal(retired.status,'unavailable')
    return {mode:'offline-replay',candidateOrigin,easy,local,unequal,stop,
      reason:'unequal-batch-sizes',question:adviceQuestion,scope:'method-only',wrong:bad,rejected,blindTrial,
      candidate,accepted,today,usage,tomorrow,reopened,withdrawn,retired}
  } finally {
    space?.close()
    rmSync(root,{recursive:true,force:true})
  }
}

if (process.argv[1]&&resolve(process.argv[1])===self) {
  if (process.argv[2]==='--verify-readback') {
    console.log(JSON.stringify(nextProcess(process.argv[3])))
  } else {
    const json=JSON.stringify(await demonstrateAdvice(),null,2)+'\n'
    if (process.argv[2]) {
      const out=resolve(process.argv[2])
      mkdirSync(out)
      writeFileSync(join(out,'advice-report.json'),json,{flag:'wx'})
      console.log(join(out,'advice-report.json'))
    } else process.stdout.write(json)
  }
}
