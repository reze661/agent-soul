// Synthetic, isolated owner store. No model/bridge, outgoing calls or app profiles.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync,rmSync,readFileSync,renameSync,copyFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL,fileURLToPath } from 'node:url'
const root=resolve(process.argv[2] || fileURLToPath(new URL('..',import.meta.url)))
const load=name=>import(pathToFileURL(join(root,'packages',name+'.mjs')))
const {openWriter,ownerLocation}=await load('core-memoryd/owner-writer')
const {openOwnerStore}=await load('core-memoryd/owner-store')
const {readNotebookIndex,readOwnerImpact,readOwnerAgenda,readDecisionSnapshot,readCorrectionSnapshot}=await load('core-memoryd/owner-notebook')
const {checkCorrectionSnapshot}=await load('core-memoryd/owner-correction')
const {preserveOwner,resumeOwner}=await load('core-memoryd/owner-migration')
const {startInitiative}=await load('initiative/scheduler')
const {OwnerContext}=await load('channels/core-protocol/owner-context')
const {createInbox}=await load('channels/core-protocol/ingress')
const dir=mkdtempSync(join(tmpdir(),'owner-agenda-')), hour=3600000
process.env.HOME=process.env.USERPROFILE=dir
const now=Date.UTC(2026,11,26,1), secret=randomBytes(32), revision='review'
const c={enabled:true,ownerId:'10',selfId:'42',sessionId:'fixture',revision,allowedPrivateUsers:['10'],allowedGroups:[],
  allowOwnerContext:true,allowModelProcessing:true,allowReflection:true,readOwnerStore:true,ownerWriter:'agent-soul',
  legacyWriterStopped:true,paused:false,backfill:false,deliveryEnabled:true,handoffId:'',
  initiative:{mode:'shadow',follow:false,plans:true,reviewedPlans:false},
  notebook:{enabled:true,readOwnerStore:true,allowCorrections:true,readPlans:true,allowPlanReview:true,allowForgetting:true}}
const cfg={channels:{onebot:c},paths:{dataDir:dir},persona:{ownerId:'fixture-owner',characterId:'fixture-character'}}
const location=ownerLocation(cfg),file=location.path
const key=n=>JSON.stringify(['42','private','10',String(n)])
const input=(n,text)=>({input:key(n),output:key(n+1),text,at:now-1000})
const fact=(quote,source=0)=>({kind:'fact',quote,source})
const plan=(quote,source=0,dueAt=now+3*hour)=>({kind:'plan',quote,source,dueAt})
const refs=()=>readNotebookIndex(cfg,now,secret,true).memories
const refFor=text=>refs().find(r=>r.text===text).ref
const agenda=()=>readOwnerAgenda(cfg,now,secret)
const find=text=>agenda().plans.find(r=>r.original===text)
const impact=text=>readOwnerImpact(cfg,now,secret,refFor(text))
let writer,db
const legacy={diary:[],people:[]}
function correct(old,content) {
  const ref=refFor(old), evidence=readCorrectionSnapshot(cfg,now,secret,ref)
  const {digest}=checkCorrectionSnapshot(secret,revision,evidence,legacy)
  return writer.correct({secret,revision,ref,digest,content,legacy,confirmed:true},()=>true)
}
function request(action,text,due=null) {
  const forget=action==='forget'
  const ref=forget?refFor(text):find(text).ref
  const req={action,ref,due,revision,guard:forget?impact(text).guard:ref,secret,legacy}
  return {...req,...readDecisionSnapshot(cfg,now,req),confirmed:true}
}
function commit(req,valid=()=>true) {
  return writer.decide(req,valid)
}
function start(){writer=openWriter(cfg,()=>now)}
function end(){writer?.close();writer=null}
const sat='我周六中午去吃火锅', sun='我周日中午去吃火锅', other='我喜欢蓝风筝', later='下周去看电影'
const send=()=>{throw Error('no outbound')}
async function opportunity(time=now+5*hour,msg='今天天气不错') {
  let clock=time-hour
  const testClock=()=>clock
  const context=new OwnerContext(cfg,writer.reader,testClock)
  const app={cfg,ownerContext:context,running:async()=>true}
  const scheduler=startInitiative(app,{url:()=>'synthetic',now:testClock,automatic:false,send})
  try {
    const inbox=createInbox({now:testClock})
    const t=inbox({post_type:'message',message_type:'private',sub_type:'friend',self_id:42,user_id:10,
      sender:{user_id:10},message_id:9001,time:clock/1000,message:msg},()=>c)
    assert(!t.skipped)
    scheduler.incoming(t)
    context.begin(t)
    assert(context.confirm(t,'嗯，阳光很好。',9002,t.wasRecalled))
    scheduler.confirmed(t)
    clock=time
    return await scheduler.tick()
  } finally {scheduler.stop();context.reset()}
}
function chat(query) {
  // Inspect what would actually be sent, with no recent turns or model call.
  const clock=()=>now+5*hour
  const context=new OwnerContext(cfg,writer.reader,clock)
  try {
    const t=createInbox({now:clock})({post_type:'message',message_type:'private',sub_type:'friend',
      self_id:42,user_id:10,sender:{user_id:10},message_id:9123,time:clock()/1000,message:query},()=>c)
    const turn=context.begin(t)
    assert.equal(turn.summary.recentTurns,0)
    return turn
  } finally {context.reset()}
}
function offline(value){c.paused=value;c.deliveryEnabled=!value}
const read=(q,t=now+5*hour)=>writer.reader.read(c,q,t)
try {
  start()
  const rows=[input(1,sat),input(3,other+'。'+later)]
  const items=[fact(sat),plan(sat),fact(other,1),plan(later,1,now+72*hour)]
  writer.save(rows,c.sessionId,{items,mind:'这是测试数据里的一段短暂心情。'},()=>true)
  end()
  c.handoffId='agenda-test'
  db=new DatabaseSync(file)
  db.exec('CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY,id TEXT,binding TEXT,state TEXT,target_hash TEXT)')
  db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active','baseline')").run(c.handoffId,location.binding)
  offline(true)
  const before=await preserveOwner(cfg,c.handoffId,dir)
  resumeOwner(cfg,c.handoffId,before);offline(false)
  start()
  assert.equal(await opportunity(),'shadow-plan')
  assert.deepEqual(read('火锅').plans,[sat])
  assert.equal(impact(sat).agenda.plans[0].text,sat)
  const pendingRecall=read('火锅')
  assert(chat('你还记得火锅吗').systemPrompt.includes(sat))
  assert(commit(request('pause',sat)).ok)
  assert(!pendingRecall.valid() && !pendingRecall.retained())
  const paused=chat('你还记得火锅吗')
  assert.equal(paused.summary.plans,0)
  assert.equal(paused.summary.memoryHits,0)
  assert(!paused.systemPrompt.includes(sat))
  assert.equal(await opportunity(),'waiting')
  assert(refs().some(r=>r.text===sat))
  end();start()
  assert.deepEqual(read('火锅').memories,[])
  assert.deepEqual(read('火锅',now+21*24*hour).memories,[])
  assert(commit(request('keep',sat)).ok)
  assert.deepEqual(read('火锅').memories,[sat])
  // Two inputs in one batch. A different clause must stay readable and an
  // identical statement on another input must not inherit this plan's pause.
  const picnic='周末去野餐', trip='我周三去旅行', color='我喜欢蓝围巾', pet='我养了金鱼'
  writer.save([input(31,[trip,color,pet,picnic].join('，')),input(33,picnic)],c.sessionId,
    {items:[fact(trip),plan(trip),fact(color),fact(pet),fact(picnic),plan(picnic,1)]},()=>true)
  assert(commit(request('pause',picnic)).ok)
  assert.deepEqual(read('野餐').memories,[picnic])
  assert(correct(color,'我喜欢紫围巾').ok)
  assert.equal(find(trip).state,'held')
  assert.deepEqual(read('旅行').memories,[])
  assert.deepEqual(read('金鱼').memories,[pet])
  assert.deepEqual(read('野餐').memories,[picnic])
  assert.deepEqual(read('紫围巾').memories,['我喜欢紫围巾'])
  assert(commit(request('keep',trip)).ok)
  assert.deepEqual(read('旅行').memories,[trip])
  const revisedTrip='我周四去旅行'
  assert(correct(trip,revisedTrip).ok)
  assert.deepEqual(read('旅行').memories,[revisedTrip])
  assert(commit(request('move',trip,now+5*24*hour)).ok)
  assert(commit(request('pause',trip)).ok)
  assert.deepEqual(read('旅行').memories,[])
  assert(correct(pet,'我养了锦鲤').ok)
  assert.deepEqual(read('旅行').memories,[])
  assert.deepEqual(read('锦鲤').memories,['我养了锦鲤'])
  assert(writer.revokeMessage(key(31)));assert(writer.revokeMessage(key(33)))
  console.log('PASS paused plan cannot re-enter a new owner prompt as a fact, across restart, unrelated correction and exact-source isolation')
  const stale=request('pause',sat)
  const beforeRead=read('火锅')
  assert.equal(correct(sat,sun).ok,true)
  assert(!beforeRead.valid())
  assert.throws(()=>commit(stale))
  assert.deepEqual(read('火锅').memories,[sun])
  assert.deepEqual(read('火锅').plans,[])
  assert.deepEqual(writer.reader.due(c,now+5*hour),[])
  assert.deepEqual(writer.plans([{text:sat}]),[])
  assert.equal(find(sat).state,'held')
  assert.equal(find(later).state,'open')
  assert.equal(await opportunity(),'waiting')
  end();start()
  assert.equal(await opportunity(),'waiting')
  assert.equal(find(sat).updated,sun)
  assert.equal(find(sat).canMove,true)
  console.log('PASS Sat → Sun correction suppresses stale recall and shadow follow-up after a fresh turn and restart, sibling input intact')
  const pending=request('move',sat,now+27*hour)
  assert.throws(()=>commit({...pending,due:now+28*hour}))
  assert.throws(()=>commit({...pending,confirmed:false}))
  assert.throws(()=>commit(pending,()=>false))
  assert.throws(()=>request('move',sat,now-hour))
  assert.throws(()=>request('move',sat,now+27*hour+1))
  assert.throws(()=>request('move',sat,now+51*hour))
  assert.throws(()=>request('move',sat,now+32*hour))
  assert.equal(commit(pending).ok,true)
  assert.throws(()=>commit(pending))
  assert.deepEqual(read('火锅',now+29*hour).plans,[sun])
  assert.equal(await opportunity(),'waiting')
  assert.equal(await opportunity(now+29*hour),'shadow-plan')
  assert.equal(await opportunity(now+29*hour,'我先去开会'),'idle')
  assert.equal(find(sat).state,'moved')
  assert.deepEqual(writer.plans([{text:sat}]),[])
  assert.deepEqual(writer.plans([{text:sun}]),[sun])
  const staleClose=sat+'取消了'
  assert.equal(writer.save([input(90,staleClose)],c.sessionId,{items:[
    {source:0,kind:'closed',title:sat,quote:staleClose}]},()=>true).closed,0)
  assert.equal(find(sat).state,'moved')
  assert.equal(db.prepare("SELECT title FROM open_loops WHERE title=?").get(sat).title,sat)
  assert.equal(commit(request('pause',sat)).ok,true)
  assert.equal(await opportunity(now+29*hour),'waiting')
  assert.deepEqual(read('火锅',now+29*hour).memories,[])
  assert.equal(commit(request('keep',sat)).ok,true)
  assert.equal(await opportunity(),'shadow-plan')
  assert.equal(commit(request('cancel',sat)).ok,true)
  assert(!find(sat))
  assert.equal(await opportunity(),'waiting')
  assert.equal(impact(sat).counts.closedPlans,1)
  console.log('PASS explicit rescheduling from verified corrected text, quiet time, single-plan pause, retain, cancel, stale and replay guards')
  const only='我下周日去看展'
  writer.save([input(7,only)],c.sessionId,{items:[plan(only,0,now+6*24*hour)]},()=>true)
  assert(find(only));assert(!refs().some(r=>r.text===only))
  const reused=request('cancel',only)
  db.prepare("UPDATE open_loops SET due_at=due_at+60000 WHERE title=?").run(only)
  assert.throws(()=>commit(reused))
  assert.equal(find(only).state,'open')
  c.notebook.readPlans=false
  assert.throws(agenda);assert.equal(impact(other).guard,undefined)
  c.notebook.readPlans=true
  assert.equal(commit(request('pause',only)).ok,true)
  const old=request('forget',other)
  assert.equal(commit(request('pause',later)).ok,true)
  assert.throws(()=>commit(old))
  const forget=request('forget',sat)
  assert.throws(()=>commit({...forget,action:'keep'}))
  c.notebook.allowForgetting=false
  assert.throws(()=>commit(forget));c.notebook.allowForgetting=true
  assert.equal(commit(forget).ok,true)
  assert.throws(()=>commit(forget))
  assert.deepEqual(read('火锅').memories,[])
  assert.deepEqual(read('蓝风筝').memories,[other])
  assert.equal(find(later).state,'held')
  assert.equal(db.prepare('SELECT count(*) AS n FROM owner_corrections').get().n,0)
  assert.equal(db.prepare("SELECT count(*) AS n FROM raw_messages WHERE content=?").get(sat).n,0)
  assert.equal(db.prepare("SELECT count(*) AS n FROM working_mind").get().n,0)
  assert.equal(writer.pending([rows[0]]).length,0)
  assert.equal(commit(request('forget',other)).ok,true)
  assert(!find(later));assert(find(only))
  assert.equal(db.prepare('SELECT count(*) n FROM owner_plan_reviews').get().n,1)
  assert.deepEqual(refs(),[])
  console.log('PASS standalone plan, guarded source-level forgetting, changed linked review, no replay and same-batch isolation')
  end();db.close();db=null;offline(true)
  const after=await preserveOwner(cfg,c.handoffId,dir)
  assert.throws(()=>resumeOwner(cfg,c.handoffId,before))
  const marker=file+'.retention'
  const stamp=readFileSync(marker,'utf8')
  assert.match(stamp,/^[0-9a-f-]{36}$/)
  renameSync(marker,marker+'.missing')
  assert.throws(()=>resumeOwner(cfg,c.handoffId,after),/retention/)
  renameSync(marker+'.missing',marker)
  assert(!readFileSync(join(after.folder,'verification.json'),'utf8').includes(sat))
  // Model a matched old primary+copy pair without touching any live file.
  renameSync(file,file+'.current')
  copyFileSync(before.file,file)
  assert.throws(()=>resumeOwner(cfg,c.handoffId,before),/retention/)
  assert.throws(()=>openOwnerStore({...location.identity,path:file,format:'native'}))
  renameSync(file,file+'.stale')
  renameSync(file+'.current',file)
  resumeOwner(cfg,c.handoffId,after);offline(false)
  start()
  assert.deepEqual(refs(),[]);assert.equal(find(only).state,'held')
  assert.equal(writer.pending(rows).length,0)
  console.log('PASS matching stale primary+backup and missing generation blocked, current verified recovery preserves withdrawal and paused plan')
} finally {end();db?.close();rmSync(dir,{recursive:true,force:true})}
