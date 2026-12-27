import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openSpace} from '../packages/autonomy/space.mjs'
import {activityResult,validEntry} from '../packages/autonomy/three-days.mjs'
import {addRecord,initialize,issue,presence,runTrial} from './three_days_demo.mjs'
import {start} from './autonomy_probe.mjs'

const fixture=JSON.parse(readFileSync(new URL('fixtures/three-days.json',import.meta.url),'utf8'))
const {one,two,items}=fixture
const root=mkdtempSync(join(tmpdir(),'soul-days-test-'))
const time=start+1000
let count=0
function scenario(fn,{choice=one,lifetime}={}) {
  const directory=join(root,String(count++))
  const s=initialize(directory)
  let b
  try {
    for (const item of items.slice(0,4)) addRecord(s,item,start,lifetime)
    const issued=issue(s,time)
    if(choice) assert.equal(s.finishDay(1,issued.token,choice,time).status,'asked')
    b=openSpace({directory,soulId:'synthetic-three-days'})
    assert.throws(()=>openSpace({directory,soulId:'synthetic-wrong'}))
    return fn(s,b,issued)
  } finally {s.close();b?.close()}
}
const silent=x=>assert.deepEqual(x,{status:'silent'})
const prepare=(s,t=time)=>{
  presence(s,1,'free',t)
  const ticket=s.prepareJourney(true,t)
  assert.equal(ticket.status,'issued')
  return ticket
}
const review=(s,change=two)=>{
  addRecord(s,items[5],time+50)
  const job=issue(s,time+1000)
  assert.equal(s.finishDay(2,job.token,change,time+1000).status,'rewritten')
}
try {
  for (const day of [0,-1,1.5,3,'1',null]) assert.equal(validEntry({activity:'none',day,sharing:'asked'}),false)
  assert.equal(validEntry({day:1,sharing:'asked',activity:'collect',extra:true}),false)
  assert.deepEqual(activityResult('measure',['两段都只有3秒','下一段为12厘米']),{kind:'measure',error:'no-comparable-values'})
  assert.deepEqual(activityResult('measure',['两次为10秒、25秒']),{kind:'measure',range:15,numbers:[10,25],unit:'秒'})
  assert.equal(activityResult('measure',['数值为-5秒和2秒']).error,'no-comparable-values')
  assert.equal(activityResult('measure',['一圈1分30秒，另一圈2分10秒']).error,'no-comparable-values')
  assert.equal(activityResult('measure',['计时1,500秒和700秒']).error,'no-comparable-values')
  for (const clause of ['5秒和－2秒','负5秒和2秒','零下5秒和2秒','一5秒和2秒','5米/秒和7米/秒',
    '1分钟30秒和2分钟10秒','2米高和3米远','5秒和2秒半','1，500秒和700秒','5秒和0.5秒','5秒和2秒-3秒']) {
    assert.equal(activityResult('measure',[clause]).error,'no-comparable-values',clause)
  }
  for (const source of ['计时1,500秒','计时1，500秒','计时１ ，500秒','1：500秒','负500秒','500秒/次','1500秒','500秒和500秒']) {
    assert.equal(activityResult('measure',['500秒','2秒'],[source,'2秒']).error,'no-comparable-values')
  }
  assert.deepEqual(activityResult('measure',['0米','3米']),{kind:'measure',unit:'米',numbers:[0,3],range:3})
  scenario((s,b,ticket)=>{
    assert.equal(s.finishDay(1,ticket.token,{...one,sharing:'public'},time).status,'rejected')
    const invalid=structuredClone(one)
    invalid.reply.citations[0].quote='不存在的原文'
    assert.equal(s.finishDay(1,ticket.token,invalid,time).status,'rejected')
    assert.equal(s.finishDay(1,ticket.token,one,time).status,'stale')
    presence(s,1,'free',time)
    silent(s.prepareJourney(true,time))
  },{choice:null})
  scenario((s,b,ticket)=>{
    assert.equal(s.finishDay(1,ticket.token,one,time).status,'stale')
    silent(s.prepareJourney(true,time))
    presence(s,1,'busy',time);silent(s.prepareJourney(true,time))
    presence(s,2,'free',time)
    for (const ask of [undefined,false,'yes',{},1]) silent(s.prepareJourney(ask,time))
    const t=s.prepareJourney(true,time)
    assert.equal(t.request.entries[0].question,one.reply.question)
    t.request.entries[0].question='untrusted change'
    assert.equal(s.finishJourney(t.token,[1],time).entries[0].question,one.reply.question)
    silent(s.finishJourney(t.token,[1],time))
    for (const bad of [[],[2],[1,1],[2,1],[1,2,3],['1'],[0],[-1],[1.5],true,{text:'forged'}]) {
      silent(s.finishJourney(s.prepareJourney(true,time).token,bad,time))
    }
    const pending=s.prepareJourney(true,time)
    silent(s.finishJourney(pending.token,[1],time+15000))
    silent(s.prepareJourney(true,time+30000))
  })
  scenario((s,b)=>{
    review(s)
    const t=prepare(s,time+1000)
    assert.equal(t.request.entries.length,2)
    b.withdraw('note-f',1,time+1001)
    silent(s.finishJourney(t.token,[1,2],time+1001))
    const after=s.prepareJourney(true,time+1002)
    assert.deepEqual(after.request.entries.map(x=>x.day),[1])
    assert.equal(s.inquiries(time+1002).reviews.length,0)
    b.withdraw('note-a',1,time+1003)
    silent(s.finishJourney(after.token,[1],time+1003))
    silent(s.prepareJourney(true,time+1003))
    assert.equal(s.inquiries(time+1003).questions.length,0)
  })
  scenario((s,b)=>{
    review(s)
    const t=prepare(s,time+1000)
    b.withdraw('note-d',1,time+1001)
    silent(s.finishJourney(t.token,[1],time+1002))
    assert.equal(s.inquiries(time+1002).questions.length,0)
  })
  scenario((s,b)=>{
    review(s)
    presence(s,1,'free',time+1200)
    silent(s.prepareJourney(true,time+1200))
  },{choice:{...one,sharing:'private'}})
  scenario(s=>{
    review(s,{...two,sharing:'private'})
    const t=prepare(s,time+1000)
    assert.deepEqual(t.request.entries.map(e=>e.day),[1])
    assert.ok(!JSON.stringify(t.request).includes('14厘米'))
    silent(s.finishJourney(t.token,[2],time+1001))
  })
  for (const invalidate of [
    (s,b)=>b.hideJourney(time+1),
    (s,b)=>b.withdrawWindow('window-study',1,time+1),
    s=>presence(s,2,'free',time+1),
    (s,b)=>b.configure({enabled:false,budget:0},time+1),
    (s,b)=>b.schedule({enabled:false},time+1),
    (s,b)=>b.setInquiry({enabled:false},time+1),
    (s,b)=>b.observe({origin:'synthetic',actor:'self',scope:'self',topic:'open',kind:'present',
      depth:'read',ref:'note-a',revision:2,observedAt:time+1,expiresAt:time+99999,value:'现在换成一条新的记录。'},time+1)
  ]) scenario((s,b)=>{
    const t=prepare(s)
    invalidate(s,b)
    silent(s.finishJourney(t.token,[1],time+2))
  })
  scenario(s=>{
    const t=prepare(s)
    silent(s.finishJourney(t.token,[1],time+100))
  },{lifetime:1100})
  const replay=runTrial(fixture)
  assert.equal(replay.second.late,'stale')
  assert.equal(replay.second.resumed,true)
  assert.equal(replay.third.result.entries[0].work.range,7)
  assert.equal(replay.third.result.entries[1].work.error,'no-comparable-values')
  assert.ok(!JSON.stringify(replay).includes('71厘米'))
  const rest={reply:{decision:'rest'},sharing:'private',activity:'none'}
  silent(runTrial({...fixture,one:rest,two:rest,selection:[]}).third.result)
  silent(runTrial({...fixture,one:{...one,sharing:'private'},selection:[]}).third.result)
  console.log('PASS three days: independent rest, real restart, provenance, sharing, withdrawn and delayed results')
} finally {rmSync(root,{recursive:true,force:true})}
