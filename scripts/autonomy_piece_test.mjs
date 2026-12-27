import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createSpace,openSpace} from '../packages/autonomy/space.mjs'
import {start as t,day,soulId,refs,scenario,seed,grant,demonstratePiece,records} from './autonomy_piece_demo.mjs'

const root=mkdtempSync(join(tmpdir(),'piece-test-'))
let serial=0
const expect=(result,status)=>{assert.equal(result.status,status);return result}
function fixture(fn,data,limit){
  const where={directory:join(root,'space-'+(++serial)),soulId}
  const s=createSpace({...where,now:t})
  const other=openSpace(where)
  try {
    expect(s.setPieces({enabled:true,limit:5},t),'off')
    seed(s,data,limit)
    fn(s,other,where)
  } finally {s.close();other.close()}
}
function work(s,choice='later',method='median'){
  const job=expect(s.startPiece(refs,t),'issued')
  const draft=expect(s.attemptPiece(job.token,method,t),'draft')
  expect(s.finishPiece(draft.token,choice,t),'kept')
  return job.id
}
const idle=scenario('free'),ask=scenario('free','asked')
try{
  const r=demonstratePiece()
  assert.equal(r.next.sources[0].quote,records[0])
  assert.equal(r.next.sources[1].quote,records[1])
  assert.deepEqual(r.next.steps,[{method:'paired',error:'different-counts',counts:[3,4]},
    {method:'mean',left:7,right:6,lower:'right'}])
  assert.deepEqual(demonstratePiece(),r)
  fixture((s,other)=>{
    for (const bad of [null,[],[refs[0],refs[0]],new Array(2),[{...refs[0],send:true},refs[1]]])
      expect(s.startPiece(bad,t),'invalid')
    expect(s.startPiece([{...refs[0],revision:99},refs[1]],t),'incomplete')
    const job=expect(s.startPiece(refs,t),'issued')
    expect(other.startPiece([...refs].reverse(),t),'already-considered')
    expect(s.attemptPiece(job.token,'send',t),'invalid')
    const trial=expect(other.attemptPiece(job.token,'paired',t),'retry')
    expect(s.attemptPiece(job.token,'mean',t),'stale')
    expect(s.attemptPiece(trial.token,'paired',t),'duplicate')
    expect(s.finishPiece(trial.token,'asked',t),'stale')
    const draft=expect(s.attemptPiece(trial.token,'median',t),'draft')
    assert.deepEqual(draft.result,{method:'median',left:8,right:6,lower:'right'})
    expect(s.finishPiece(draft.token,{choice:'asked',send:true},t),'invalid')
    expect(s.finishPiece(draft.token,'later',t),'kept')
    expect(s.finishPiece(draft.token,'later',t),'stale')
    const id=job.id,g=grant(s,id,t)
    expect(s.presentPiece(id,ask,t),'silent')
    for (const patch of [{digest:'wrong'},{soulId:'synthetic-else'},{audience:'group'},{until:t},{forward:true}])
      expect(s.permitPiece(id,{...g,...patch},t),'denied')
    expect(s.permitPiece(id,g,t),'permitted')
    for(const context of [null,{...idle,origin:'real'},{...idle,audience:'group'},scenario('busy'),
      scenario('unknown'),scenario('window'),scenario('busy','asked'),{...ask,share:true}])
      assert.deepEqual(s.presentPiece(id,context,t),{status:'silent'})
    expect(s.presentPiece(id,idle,t+12*3600000),'silent') // 23:00 in the fixture
    expect(s.presentPiece(id,idle,t+day),'preview')
    expect(other.presentPiece(id,idle,t+day),'silent')
    expect(other.presentPiece(id,ask,t+day),'preview')
    expect(other.permitPiece(id,null,t),'revoked')
    expect(s.presentPiece(id,ask,t+day),'silent')
    expect(s.permitPiece(id,g,t+day),'denied')
    expect(s.permitPiece(id,grant(s,id,t+day),t+day),'permitted')
    expect(s.presentPiece(id,ask,t+2*day),'silent')
    expect(s.ownPiece(id,t+3*day),'missing')
  })
  fixture(s=>{
    const id=work(s,'private')
    expect(s.permitPiece(id,grant(s,id,t),t),'denied')
    expect(s.presentPiece(id,ask,t),'silent')
    expect(s.ownPiece(id,t),'ready')
  })
  fixture(s=>{
    const job=s.startPiece(refs,t)
    expect(s.attemptPiece(job.token,'pass',t),'pass')
    expect(s.ownPiece(job.id,t),'missing')
    expect(s.attemptPiece(job.token,'mean',t),'stale')
  })
  fixture(s=>{
    const job=s.startPiece(refs,t)
    const draft=s.attemptPiece(job.token,'paired',t)
    assert.deepEqual(draft.result.differences,[1,-2,-2])
    expect(s.finishPiece(draft.token,'discard',t),'discarded')
    expect(s.ownPiece(job.id,t),'missing')
  },[records[0],'橘帆船|秒|5,6,7'])
  for(const invalid of ['外面有一只船。','白帆船|秒|1,2','橘帆船|米|4','橘帆船|秒|01','橘帆船|秒|5,,6'])
    fixture(s=>expect(s.startPiece(refs,t),'incomplete'),[records[0],invalid])
  fixture(s=>expect(s.startPiece(refs,t),'budget'),records,0)
  for(const change of ['off','pause','expire','withdraw','new','stopClock']){
    fixture((s,b)=>{
      const {id,token}=s.startPiece(refs,t),draft=s.attemptPiece(token,'range',t)
      assert.equal(draft.result.left,5)
      if(change==='off'){b.setPieces({enabled:false},t);b.setPieces({enabled:true,limit:4},t)}
      if(change==='pause'){b.setInquiry({enabled:false},t);b.setInquiry({enabled:true,limit:3},t)}
      if(change==='withdraw')b.withdraw(refs[0].ref,1,t)
      if(change==='new')b.observe({...refs[0],origin:'synthetic',scope:'self',actor:'self',revision:2,
        kind:'present',depth:'read',topic:'open',value:'白帆船|秒|2,2',observedAt:t,expiresAt:t+day},t)
      if(change==='stopClock'){b.schedule({enabled:false},t);b.schedule({enabled:true,intervalMs:1000},t);b.setInquiry({enabled:true,limit:3},t)}
      expect(s.finishPiece(draft.token,'later',t+(change==='expire'?120000:0)),'stale')
      expect(s.ownPiece(id,t+120000),'missing')
    })
  }
  fixture((s,b,where)=>{
    const id=work(s)
    s.permitPiece(id,grant(s,id,t),t)
    b.configure({enabled:false,budget:0},t)
    b.configure({enabled:true,budget:3},t)
    b.schedule({enabled:true,intervalMs:1000},t)
    b.setInquiry({enabled:true,limit:3},t)
    b.setPieces({enabled:true,limit:4},t)
    expect(s.presentPiece(id,ask,t),'silent')
    const db=new DatabaseSync(join(where.directory,'personal.sqlite'))
    try {db.exec("UPDATE pieces SET history='[]'")}finally{db.close()}
    assert.throws(()=>s.ownPiece(id,t),/invalid comparison record/)
  })
  console.log('PASS paired failure, independent retry, quiet owner preview, restart, withdrawal, duplicate and stale work')
}finally{rmSync(root,{recursive:true,force:true})}
