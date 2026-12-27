// Three dates on one simulated clock, independent Node processes. The worker
// gets only today's input. Third day has no access to the fixture via the API.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {createSpace,openSpace} from '../packages/autonomy/space.mjs'
import {start} from './autonomy_probe.mjs'

const self=fileURLToPath(import.meta.url), DAY=86400000, soulId='synthetic-three-days'
const options=directory=>({directory,soulId})
const expect=(r,status)=>{assert.equal(r.status,status);return r}
export function addRecord(s,item,time,lifetime=4*DAY) {
  assert.match(item.id,/^[a-z]$/)
  return expect(s.observe({origin:'synthetic',actor:'self',scope:'self',topic:'open',
    kind:'present',depth:'read',ref:'note-'+item.id,revision:1,observedAt:time,
    expiresAt:time+lifetime,value:item.text},time),'observed')
}
export function presence(s,revision,availability,t) {
  const windowId='window-study'
  const {generation}=expect(s.shareWindow({origin:'synthetic',soulId,windowId,revision,
    scope:'busy',since:t,until:t+60000},t),'shared')
  expect(s.observeWindow({origin:'synthetic',windowId,generation,availability,observedAt:t},t),'observed')
}
export function initialize(directory) {
  const s=createSpace({...options(directory),now:start})
  s.configure({enabled:true,budget:4},start)
  s.schedule({enabled:true,intervalMs:1000},start)
  s.setInquiry({enabled:true,limit:3},start)
  s.setReview({enabled:true,limit:3},start)
  s.setWindow({enabled:true,limit:0},start)
  return s
}
export function issue(s,t) {
  const tick=s.wake(t,s.clockState().generation)
  assert.ok(['inquiry-ready','inquiry-review-ready'].includes(tick.status),tick.status)
  const review=tick.status==='inquiry-review-ready'
  const ticket=expect(review?s.takeReview(t):s.takeInquiry(t),'issued')
  return {...ticket,review}
}

export function step(directory,phase,input) {
  const s=phase==='first'?initialize(directory):openSpace(options(directory))
  try {
    if (phase==='first') {
      for(const item of input.items) addRecord(s,item,start)
      const t=start+1000
      presence(s,1,'busy',t)
      const ticket=issue(s,t)
      if(input.check) assert.deepEqual(ticket.request,input.check)
      const saved=s.finishDay(1,ticket.token,input.choice,t)
      assert.ok(['asked','rest'].includes(saved.status),saved.status)
      const busy=expect(s.prepareJourney(true,t),'silent').status
      presence(s,2,'free',t+1)
      const idle=expect(s.prepareJourney(false,t+1),'silent').status
      return {busy,idle}
    }
    if (phase==='second') {
      const t=start+DAY
      expect(s.windowPresence(t),'ready')
      assert.equal(s.windowPresence(t).availability,'unknown')
      const before=s.inquiries(t)
      addRecord(s,input.items[0],t)
      const prior=issue(s,t+100)
      const second=openSpace(options(directory))
      try {expect(second.withdraw('note-'+input.items[0].id,1,t+101),'withdrawn')}
      finally {second.close()}
      const sample=prior.request.records.at(-1)
      const q={n:sample.n,quote:sample.text.slice(0,Math.min(16,sample.text.length)).trim()}
      const late=prior.review ? {decision:'hold',citations:[q]} :
        {decision:'ask',question:'这一次的观察能重复出现吗？',citations:[q]}
      const blocked=expect(s.finishDay(2,prior.token,{reply:late,activity:'collect',sharing:'asked'},t+102),'stale')
      assert.deepEqual(s.inquiries(t+103).questions,before.questions)
      assert.equal(s.inquiries(t+103).reviews.length,0)
      addRecord(s,input.items[1],t+104)
      const next=issue(s,t+1100)
      assert.equal(next.request.records.some(x=>x.text===sample.text),false)
      if(before.questions.length) {
        assert.equal(next.request.question.text,before.questions[0].question)
        assert.deepEqual(next.request.question.citations.map(r=>({...r})),before.questions[0].citations.map(({n,quote})=>({n,quote})))
      }
      return {request:next.request,token:next.token,withdrawn:true,late:blocked.status,
        resumed:!!before.questions.length,priorPresence:'unknown'}
    }
    if (phase==='commit-second') {
      const t=start+DAY+1110
      const pending=s.finishDay(2,input.token,input.choice,t)
      assert.ok(['continue','hold','abandon','rewritten','asked','rest'].includes(pending.status),pending.status)
      return {saved:true}
    }
    if (!['third','peek'].includes(phase)) throw Error('unknown phase')
    const t=start+2*DAY+(phase==='peek'?0:1000)
    const unknown=expect(s.prepareJourney(true,t),'silent').status
    presence(s,phase==='peek'?3:4,'free',t)
    const unsolicited=expect(s.prepareJourney(false,t),'silent').status
    const ticket=s.prepareJourney(true,t)
    const request=ticket.request??{question:'大肥鱼，这两天干嘛去了？',entries:[]}
    if (phase==='peek') return request
    if(input.check) assert.deepEqual(request,input.check)
    const result=s.finishJourney(ticket.token,input.selection,t+1)
    assert.equal(s.finishJourney(ticket.token,input.selection,t+2).status,'silent')
    if (input.selection.length) assert.equal(result.status,'preview')
    else assert.equal(result.status,'silent')
    return {unknown,unsolicited,question:request.question,result}
  } finally {s.close()}
}
export function worker(directory,phase,input) {
  const r=spawnSync(process.execPath,['--no-warnings',self,'--worker',directory,phase],
    {input:JSON.stringify(input),encoding:'utf8',windowsHide:true,timeout:15000})
  if(r.status!==0) throw Error('three-day worker failed: '+phase+' '+(r.error?.code??r.status))
  const {pid,value}=JSON.parse(r.stdout)
  assert.notEqual(pid,process.pid)
  return value
}

export function runTrial({items,one,two,selection}) {
  assert.equal(items.length,6)
  const base=mkdtempSync(join(tmpdir(),'soul-three-')), directory=join(base,'space')
  try {
    const first=worker(directory,'first',{items:items.slice(0,4),choice:one})
    const {token,request,...second}=worker(directory,'second',{items:items.slice(4)})
    worker(directory,'commit-second',{token,choice:two})
    const third=worker(directory,'third',{selection})
    return {mode:'synthetic-replay',dates:3,workerStarts:4,first,second,third}
  } finally {rmSync(base,{recursive:true,force:true})}
}
if (process.argv[1] && resolve(process.argv[1])===self) {
  if (process.argv[2]==='--worker') {
    const value=step(process.argv[3],process.argv[4],JSON.parse(readFileSync(0,'utf8')))
    process.stdout.write(JSON.stringify({pid:process.pid,value}))
  } else {
    const fixture=JSON.parse(readFileSync(new URL('fixtures/three-days.json',import.meta.url),'utf8'))
    const result=runTrial(fixture)
    if (process.argv[2]) writeFileSync(resolve(process.argv[2]),JSON.stringify(result,null,2)+'\n',{flag:'wx'})
    console.log(JSON.stringify(result,null,2))
  }
}
