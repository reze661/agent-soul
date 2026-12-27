// One synthetic space, two tools, no inbox or outbox. The main exercise and
// the recorded independent choice run in separate disposable spaces.
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {createSpace,openSpace} from '../packages/autonomy/space.mjs'
import {stageStudio,studioFingerprint,verifyStudio} from '../packages/autonomy/studio.mjs'
import {adviceQuestion} from '../packages/autonomy/advice.mjs'
import {seed,refs,start as t,soulId,scenario,grant,day} from './autonomy_piece_demo.mjs'
import {blindTrial} from './autonomy_advice_demo.mjs'
import {runWindowTrial} from './autonomy_window_test.mjs'

const expect=(r,status)=>{assert.equal(r.status,status);return r}
const record={method:'range',choice:'private'} // independently chosen, no private narrative exported
async function dayTrial(){
  const root=mkdtempSync(join(tmpdir(),'soul-day-'))
  const options={directory:join(root,'paper'),soulId}
  const directory=join(root,'tool')
  let s,other
  try{
    s=createSpace({...options,now:t})
    seed(s)
    expect(s.setWindow({enabled:true,limit:0},t),'enabled')
    const windowId='window-harbour'
    const share={origin:'synthetic',soulId,windowId,revision:1,scope:'busy',since:t,until:t+120000}
    const {generation}=expect(s.shareWindow(share,t),'shared')
    const observe=(availability,at)=>expect(s.observeWindow({origin:'synthetic',windowId,generation,
      observedAt:at,availability},at),'observed')
    observe('busy',t)
    const begun=expect(s.startPiece(refs,t),'issued')
    const first=expect(s.attemptPiece(begun.token,'paired',t),'retry')
    assert.equal(first.result.error,'different-counts')
    const draft=expect(s.attemptPiece(first.token,'mean',t),'draft')
    const {id}=expect(s.finishPiece(draft.token,'asked',t),'kept')
    const permit=grant(s,id,t)
    expect(s.permitPiece(id,permit,t),'permitted')
    const ask=scenario('window','asked')
    const busy=expect(s.presentPiece(id,ask,t),'silent').status
    expect(s.presentPiece(id,scenario('free','asked'),t),'silent')
    observe('free',t+1)
    const free=expect(s.presentPiece(id,scenario('window'),t+1),'silent').status
    other=openSpace(options)
    expect(other.presentPiece(id,ask,t+1),'silent')
    expect(other.withdrawWindow(windowId,1,t+1),'withdrawn')
    const stopped=expect(s.presentPiece(id,ask,t+1),'silent').status
    s.close();s=openSpace(options)
    const at=t+day
    expect(s.presentPiece(id,ask,at),'silent')
    const active=expect(s.shareWindow({...share,revision:2,since:at,until:at+60000},at),'shared')
    expect(s.observeWindow({origin:'synthetic',windowId,generation:active.generation,
      availability:'free',observedAt:at},at),'observed')
    const next=expect(s.presentPiece(id,ask,at),'preview')
    assert.deepEqual(next.steps.map(r=>r.method),['paired','mean'])
    const [left,right]=next.sources.map(source=>source.samples)
    const job={origin:'synthetic',soulId,tool:'compare-durations',left,right}
    const auth={enabled:true,soulId,directory,fingerprint:studioFingerprint(job),since:at,until:at+30000}
    const stage=stageStudio(job,auth,at)
    stage.finish(at+1)
    const result=verifyStudio(directory,job).report
    const means=[next.steps[1].left,next.steps[1].right],counts=[left.length,right.length]
    assert.deepEqual(means,[7,6])
    const problem={origin:'synthetic',means,counts}
    expect(s.setAdvice({enabled:true,limit:1,credits:2},at+2),'enabled')
    expect(s.solveWait(problem,at+2),'unavailable')
    expect(s.grantAdvice({soulId,origin:'synthetic',source:'synthetic-tutor',scope:'method-only',
      revision:1,until:at+60000,question:adviceQuestion},at+2),'granted')
    const answer=await s.adviceOnce(problem,{
      now:()=>at+2,decide:()=>({decision:'ask'}),
      consult:question=>{
        assert.deepEqual(question,{question:adviceQuestion})
        return {program:blindTrial.program}
      }
    })
    expect(answer,'verified')
    const overall=s.solveWait(problem,at+3).value
    assert.equal(overall,[...left,...right].reduce((a,b)=>a+b,0)/(left.length+right.length))
    expect(s.permitPiece(id,null,at+3),'revoked')
    expect(s.permitPiece(id,permit,at+3),'denied')
    expect(s.presentPiece(id,ask,at+3),'silent')
    expect(s.permitPiece(id,grant(s,id,at+3),at+3),'permitted')
    expect(s.presentPiece(id,ask,at+3),'preview')
    other.withdraw(refs[1].ref,1,at+4)
    assert.deepEqual(s.presentPiece(id,ask,at+4),{status:'silent'})
    expect(s.ownPiece(id,at+4),'missing')
    expect(s.withdrawAdvice(1,at+5),'withdrawn')
    expect(s.solveWait(problem,at+5),'unavailable')
    s.close();s=createSpace({directory:join(root,'unprompted'),soulId,now:t})
    seed(s)
    const independent=expect(s.startPiece(refs,t),'issued')
    const trial=expect(s.attemptPiece(independent.token,record.method,t),'draft')
    const hidden=expect(s.finishPiece(trial.token,record.choice,t),'kept').id
    expect(s.permitPiece(hidden,grant(s,hidden,t),t),'denied')
    assert.deepEqual(s.presentPiece(hidden,scenario('free','asked'),t),{status:'silent'})
    return {mode:'synthetic-day',window:await runWindowTrial(),busy,free,stopped,
      next:next.status,steps:next.steps,tool:result.page,counts,means,overall,
      method:'recorded independent response, offline replay',sourceRemoved:true,
      privateControl:'silent',oldPermit:'denied',retiredMethod:'unavailable'}
  } finally{
    other?.close()
    s?.close()
    rmSync(root,{recursive:true,force:true})
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const report=await dayTrial()
  if(process.argv[2])writeFileSync(resolve(process.argv[2]),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  console.log('PASS shared availability, revoked grant, private selection, replayed advice and combined seven-run mean')
}
