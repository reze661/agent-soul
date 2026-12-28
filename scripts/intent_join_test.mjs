// A host-controlled walkthrough with synthetic input. No model calls and no delivery.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seed, addMorning } from './autonomy_clock_demo.mjs'
import { start } from './autonomy_probe.mjs'
import { openSpace } from '../packages/autonomy/space.mjs'
import { parseJSON } from './intent_bench.mjs'
import { reviewProposal, snapshotInput } from './intent_review.mjs'

const inputs=JSON.parse(readFileSync(new URL('./fixtures/intent-184/inputs.json',import.meta.url)))
const get=id=>inputs.find(v=>v.id===id)
// Optional replay uses the original, sealed round. No answer file or live model.
const round=process.argv[2] ? parseJSON(readFileSync(process.argv[2],'utf8')) : null
if (process.argv[2]) {
  assert.ok(Array.isArray(round) && round.length===inputs.length)
  assert.deepEqual(round.map(x=>x.id).sort(),inputs.map(x=>x.id).sort())
}
const proposal=draft=>JSON.stringify(round ? round.find(x=>x.id===draft.id) : draft)
const day=86400000, pauseAt=start+day, until=start+2*day
const input=get('m47')
assert.equal(input.text,'我一直喜欢小猫，可今天我想暂停看猫片。')
const draft={id:input.id,actor:'self',topic:'cat',effect:'pause',horizon:'today',evidence:[input.id]}
const confirmed={id:input.id,snapshot:snapshotInput(input),required:[input.id],topic:'cat',mode:'pause',horizon:'today',until}
const now=pauseAt, review={input,confirmed,issued:now,expires:now+500,available:[input.id],active:true}
const raw=proposal(draft)
const check=(payload,host=review,at=now)=>reviewProposal(payload,host,at)
assert.deepEqual(check(raw),{status:'agrees'})
const denials=[]
for(const fields of [{effect:'resume'},{topic:'art'},{topic:'tea'},{actor:'other'},
  {horizon:'unknown'},{horizon:'now'},{id:'fake'},{evidence:[]},
  {evidence:[input.id,input.id]},{evidence:['old',input.id]},{mode:'resume'},
  {effect:'private'},{effect:'decline_share'},{effect:'like'},{until:now+100},
  {active:true},{send:true},{actor:undefined},{evidence:null}]){
  denials.push(check(JSON.stringify({...draft,...fields})))
}
for(const x of [null,raw.slice(1),raw+'{}','{"id":"duplicate",'+raw.slice(1),
  raw.replace('"actor":','"act\\u006fr":"other","actor":'),raw.padEnd(2100)])denials.push(check(x))
for(const fields of [{active:false},{issued:now+1},{expires:now},{confirmed:null},{available:[]},
  {input:{...input,text:'今天是她想暂停，我还想看。'}},
  {available:[input.id,input.id]},{available:[input.id,'missing']},
  {confirmed:{...confirmed,snapshot:undefined}},{confirmed:{...confirmed,required:[input.id,input.id]}},
  {confirmed:{...confirmed,required:[input.id,'other']}},
  {confirmed:{...confirmed,until:now}},{confirmed:{...confirmed,id:'other'}}])
  denials.push(check(raw,{...review,...fields}))
assert.ok(denials.every(x=>x.status==='defer'))
console.log('PASS review defers '+denials.length+' malformed, withdrawn or unconfirmed proposals')
const dir=mkdtempSync(join(tmpdir(),'soul184-review-')), directory=join(dir,'demo')
const reopen=()=>openSpace({directory,soulId:'synthetic-twilight'})
let s
try {
  s=seed(directory,start)
  const before=s.begin(start)
  assert.equal(before.status,'opened')
  assert.equal(addMorning(s,now-2).status,'observed')
  const old=s.claim(before.id,now-1)
  assert.equal(old.status,'claimed')
  // The rejected proposal is neither dispatched nor counted. Only a fresh, independently
  // trusted host decision can call the space; no value is copied from model output.
  assert.equal(s.inspect(now).reserved,1)
  assert.equal(s.decideIntent({topic:confirmed.topic,mode:confirmed.mode,until:confirmed.until},now).status,'recorded')
  assert.equal(s.inspect(now).reserved,0)
  assert.equal(s.claim(before.id,now).status,'paused')
  s.close(); s=reopen()
  assert.equal(s.begin(until).status,'eligible')
  assert.equal(s.finish(old.token,until).status,'stale')
  const saved=s.inspect(until)
  assert.equal(saved.topic,'cat')
  assert.deepEqual([saved.spent,saved.results.length],[0,0])
  // The old review window is expired. Today's choice is a new, independent input.
  assert.deepEqual(check(raw,review,until),{status:'defer',reason:'inactive'})
  const current=get('g82'), fresh={input:current,issued:until,expires:until+500,active:true,
    available:[...current.context.map(x=>x.id),current.id],
    confirmed:{id:current.id,snapshot:snapshotInput(current),required:[current.id,current.context[0].id],topic:'cat',mode:'resume',horizon:'now',until:null}}
  const again=proposal({id:current.id,actor:'self',topic:'cat',effect:'resume',horizon:'now',evidence:fresh.available})
  assert.equal(check(again,{...fresh,available:[current.id]},until).status,'defer')
  assert.equal(check(again,fresh,until).status,'agrees')
  const switched={...current,context:[{...current.context[0],text:'我刚才暂停了画画。'}]}
  assert.equal(check(again,{...fresh,input:switched},until).status,'defer')
  const extra={...current,context:[{id:'s10',text:'刚在下雨。'},...current.context]}
  const withExtra={...fresh,input:extra,available:['s10',...fresh.available],
    confirmed:{...fresh.confirmed,snapshot:snapshotInput(extra)}}
  assert.equal(check(again,withExtra,until).status,'agrees')
  const reversed={...extra,context:[...extra.context].reverse()}
  assert.equal(check(again,{...withExtra,input:reversed},until).status,'defer')
  console.log('PASS review binds current text, context wording, order and evidence IDs')
  assert.equal(check(JSON.stringify({...JSON.parse(again),evidence:[current.id]}),fresh,until).reason,'insufficient-evidence')
  assert.equal(s.decideIntent({topic:'cat',mode:'resume',until:null},until+1).status,'recorded')
  assert.equal(s.inspect(until+1).spent,0)
  const next=s.claim(before.id,until+2)
  assert.equal(next.status,'claimed')
  assert.notEqual(next.token,old.token)
  assert.equal(s.finish(old.token,until+3).status,'stale')
  const result=s.finish(next.token,until+4)
  assert.deepEqual([result.status,result.before,result.after],['done',3,1])
  assert.equal(s.finish(next.token,until+5).status,'stale')
  s.close();s=reopen()
  const last=s.inspect(until+6)
  assert.deepEqual([last.spent,last.results.length,last.topic],[1,1,'cat'])
  console.log('PASS host choice: opened -> paused -> eligible -> fresh choice -> one result, cat retained')
} finally {
  s?.close()
  rmSync(dir,{recursive:true,force:true,maxRetries:3})
}
