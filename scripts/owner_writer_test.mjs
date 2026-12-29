import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createInbox} from '../packages/channels/core-protocol/ingress.mjs'
import {SoulOrchestrator} from '../packages/channels/core-protocol/index.mjs'
import {createOneBotAdapterServer} from '../packages/channels/onebot-qq/server.mjs'
import {startReflection,gate} from '../packages/core-memoryd/owner-reflection.mjs'
import {openWriter} from '../packages/core-memoryd/owner-writer.mjs'

const dir=mkdtempSync(join(tmpdir(),'owner-writes-'))
process.env.HOME=process.env.USERPROFILE=dir
const c={enabled:true,ownerId:'10',selfId:'2',sessionId:'A',revision:'r1',allowedPrivateUsers:['10'],allowedGroups:['10'],
  participantsInformed:true,allowOwnerContext:true,allowModelProcessing:true,allowReflection:true,readOwnerStore:true,
  ownerWriter:'disabled',legacyWriterStopped:false,paused:false,backfill:false,deliveryEnabled:true}
const cfg={channels:{onebot:c},ports:{guardProxy:1,memoryd:2,onebot:3},paths:{dataDir:dir,logsDir:dir,backupDir:dir},persona:{ownerId:'owner',characterId:'demo'}}
const dm=(n,text)=>({post_type:'message',message_type:'private',sub_type:'friend',sender:{user_id:10},user_id:10,
  self_id:2,message_id:n,time:Math.floor(Date.now()/1000),message:text})
const key=n=>JSON.stringify(['2','private','10',String(n)])
const notice=n=>({post_type:'notice',notice_type:'friend_recall',self_id:2,user_id:10,message_id:n})
const make=()=>new SoulOrchestrator(cfg,{guardUrl:'http://guard.invalid'})
const app=make(), nativeFetch=globalThis.fetch
let session,db,running=true,adapter,held=0
const count=(table,where='1')=>db.prepare('SELECT count(*) n FROM '+table+' WHERE '+where).get().n
let time=Date.now()+10000,now=()=>time
app.running=async()=>running
let propose=()=>({items:[]})
const generate=async(_,input)=>{held++;return propose(input)}
const start=()=>startReflection(app,{generate,automatic:false,now})
const attach=(target=app)=>createInbox({onRecall:k=>{target.ownerContext.recall(k);session.recall(k)}})
let inbox=attach()
function confirm(n,text,receipt=n+100){
  const ticket=inbox(dm(n,text),()=>c)
  assert(ticket.event)
  targetBegin(ticket)
  assert(app.ownerContext.confirm(ticket,'ASSISTANT-ONLY',receipt,ticket.wasRecalled))
}
function targetBegin(t){return app.ownerContext.begin(t)}
const advance=()=>{time+=7*3600000;session.stop();session=start();inbox=attach()}
try {
  assert.equal(start(),null)
  c.ownerWriter='agent-soul'
  assert.equal(start(),null)
  assert.deepEqual(readdirSync(dir),[])
  c.legacyWriterStopped=true
  session=start()
  assert.throws(()=>openWriter(cfg,now),/unavailable/)
  db=new DatabaseSync(session.path)
  assert.equal((await session.tick()).status,'no-input')
  assert.equal(gate({last:1,retry:0},4,3000),'interval')
  assert.equal(gate({last:1,retry:0},3,16*60000),'waiting')
  assert.equal(gate({last:1,retry:0},4,16*60000),'ready')
  console.log('PASS disabled by default, explicit handoff, second writer rejected, original scheduling thresholds')
  confirm(1,'我喜欢蓝色风筝，明天去公园放风筝')
  confirm(2,'我喜欢吃橘子，真不错呀')
  let modelInput
  propose=input=>{
    modelInput=input
    return {items:[
      {kind:'fact',source:0,quote:'我喜欢蓝色风筝',content:'invented'},
      {kind:'fact',source:0,quote:'我喜欢蓝色风筝'},
      {kind:'plan',source:0,quote:'明天去公园放风筝'},
      {kind:'fact',source:1,quote:'我喜欢吃橘子'},
      {kind:'expression',source:1,quote:'真不错呀'},
      {kind:'fact',source:2,quote:'我喜欢吃橘子'},
      {kind:'fact',source:0,quote:'ASSISTANT-ONLY'},
      {kind:'fact',source:1,quote:'编造的事实'},
    ],mind:'本轮有两件有意思的事，先等对方继续讲。'}
  }
  const saved=await session.tick()
  assert.deepEqual(saved,{status:'saved',counts:{fact:2,plan:1,expression:1,mind:1,closed:0}})
  assert(!JSON.stringify(modelInput).includes('ASSISTANT-ONLY'))
  assert.deepEqual(Object.keys(modelInput.messages[0]).sort(),['at','source','text'])
  assert.equal(count('memory_evidence'),2)
  assert.equal(count('expressions',"status='candidate'"),1)
  assert.equal(count('memories',"visibility='private' AND source_channel_id='onebot:2:private:10'"),2)
  assert.deepEqual(app.ownerContext.store.read(c,'明天去公园放风筝',time).plans,['明天去公园放风筝'])
  assert.equal(app.ownerContext.reflection().read().length,2)
  assert.equal((await session.tick()).status,'no-input')
  assert.equal(held,1)
  console.log('PASS current owner quotes only, fact, plan, candidate style and working mind committed with evidence; self-write keeps history')
  advance()
  confirm(51,'我不喜欢巧克力')
  confirm(52,'她说，喜欢巧克力')
  confirm(53,'不要记这句话，明天去看球')
  propose=input=>{
    assert.deepEqual(input.open,[])
    assert(!JSON.stringify(input).includes('明天去看球'))
    return {items:[{kind:'fact',source:0,quote:'喜欢巧克力'},{kind:'fact',source:1,quote:'喜欢巧克力'},
      {kind:'plan',source:2,quote:'明天去看球'}]}
  }
  assert.equal((await session.tick()).status,'saved')
  assert.equal(count('working_mind'),1)
  assert.equal(count('memories'),2)
  assert.equal(count('open_loops'),1)
  advance()
  confirm(54,'明天去公园放风筝还没有取消')
  propose=input=>{
    assert.deepEqual(input.open,['明天去公园放风筝'])
    return {items:[{kind:'closed',source:0,title:'明天去公园放风筝',quote:'明天去公园放风筝还没有取消'}]}
  }
  assert.equal((await session.tick()).counts.closed,0)
  assert.equal(count('open_loops',"status='open'"),1)
  console.log('PASS unrelated plans withheld, dropped negation, reported speech, explicit opt-out and false closure blocked')
  const id=db.prepare("SELECT id FROM memories WHERE content LIKE '%蓝色%'").get().id
  assert(session.forget(id));assert(!session.forget(id))
  assert.equal(count('memories',"status='active'"),1)
  assert.equal(count('working_mind'),0)
  assert.equal(count('open_loops',"status='open'"),0)
  assert.equal(count('raw_messages',"content LIKE '%风筝%'"),0)
  assert.equal(count('memory_evidence'),1)
  assert.equal(count('expressions'),1)
  advance()
  confirm(1,'我喜欢蓝色风筝，明天去公园放风筝')
  assert.equal((await session.tick()).status,'no-input')
  assert.equal(held,3)
  assert(!session.recall(JSON.stringify(['2','group','10','102'])))
  assert(session.recall(key(102)))
  assert.equal(count('expressions'),0)
  assert.equal(count('raw_messages'),0)
  assert.equal(count('memories',"status='active'"),0)
  console.log('PASS selective forgetting, dependent plan/mind withdrawal, delayed replay and reply recall after restart')
  advance()
  confirm(3,'我学会了折纸')
  const prior=count('owner_processed')
  db.exec("CREATE TRIGGER fail141 BEFORE INSERT ON memory_evidence BEGIN SELECT RAISE(ABORT,'fixture'); END")
  propose=()=>({items:[{kind:'fact',source:0,quote:'我学会了折纸'}]})
  assert.equal((await session.tick()).status,'unavailable')
  assert.equal(count('owner_processed'),prior)
  assert.equal(count('raw_messages'),0)
  assert.equal(count('memories',"status='active'"),0)
  assert.equal((await session.tick()).status,'cooldown')
  db.exec('DROP TRIGGER fail141')
  advance(); confirm(3,'我学会了折纸')
  assert.equal((await session.tick()).status,'saved')
  assert.equal(count('owner_processed'),prior+1)
  console.log('PASS interrupted transaction rolls back quote, evidence, memory and progress; cooldown then one successful retry')
  advance()
  confirm(61,'本周去海边')
  propose=()=>({items:[{kind:'plan',source:0,quote:'本周去海边'}]})
  assert.equal((await session.tick()).counts.plan,1)
  advance()
  confirm(62,'本周去海边已经取消了')
  propose=()=>({items:[{kind:'closed',source:0,quote:'本周去海边已经取消了',title:'本周去海边'}]})
  assert.equal((await session.tick()).counts.closed,1)
  assert.deepEqual(app.ownerContext.store.read(c,'本周去海边',time).plans,[])
  console.log('PASS explicitly confirmed cancellation closes only the matching plan')
  advance();confirm(63,'不要保存我刚才说的事情')
  assert.equal((await session.tick()).status,'no-input')
  advance();confirm(64,'我爱打乒乓球')
  running=false
  assert.equal((await session.tick()).status,'stopped')
  running=true
  const wrong=make()
  assert.throws(()=>startReflection(wrong,{automatic:false,now}),/writer unavailable/)
  wrong.close()
  const bad=()=>({items:null})
  propose=bad
  assert.equal((await session.tick()).status,'unavailable')
  assert.equal((await session.tick()).status,'cooldown')
  console.log('PASS opt-out removed before model, preflight STOP, parallel scheduler and malformed output')
  for(const change of ['rotate','recall','stop','consent','overlap','writer']){
    advance()
    const id=10+['rotate','recall','stop','consent','overlap','writer'].indexOf(change)
    confirm(id,'我喜欢看白云')
    const before=count('owner_processed')
    let release,entered
    const wait=new Promise(resolve=>{release=resolve})
    const ready=new Promise(resolve=>{entered=resolve})
    propose=async()=>{entered();await wait;return {items:[{kind:'fact',source:0,quote:'我喜欢看白云'}]}}
    const active=session.tick()
    await Promise.race([ready,active.then(x=>assert.fail(x.status))])
    assert.equal((await session.tick()).status,'busy')
    if(change==='rotate')c.sessionId+='Z'
    if(change==='recall')inbox(notice(id),()=>c)
    if(change==='stop')running=false
    if(change==='consent')c.allowReflection=false
    if(change==='overlap')confirm(80,'另一个话题')
    let takeover
    if(change==='writer'){time+=151000;takeover=openWriter(cfg,now)}
    release()
    const result=await active
    assert(['stale','unavailable'].includes(result.status),change)
    if(takeover){takeover.renew();takeover.close()}
    running=true;c.allowReflection=true
    assert.equal(count('owner_processed'),before)
    assert.equal(count('memories',"content='我喜欢看白云'"),0)
  }
  console.log('PASS stale results blocked after session, recall, STOP, permission change, new turn or writer takeover')
  session.stop()
  const calls=[]
  let sequence=600
  globalThis.fetch=async(url,options={})=>{
    const u=new URL(url),body=options.body && JSON.parse(options.body)
    calls.push(u.pathname)
    if(u.pathname==='/v1/brain/stop')return Response.json({stopped:false})
    if(u.pathname==='/v1/brain/outbound-gate')return Response.json({allowed:true})
    if(u.pathname==='/send_private_msg')return Response.json({status:'ok',retcode:0,data:{message_id:sequence++}})
    assert.equal(u.pathname,'/v1/chat/completions')
    const result=body.response_format ? JSON.stringify({items:[{kind:'fact',source:0,quote:'我喜欢看星星'}]}) : '好呀'
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:result}}]})
  }
  db.exec('UPDATE owner_writer SET last_run=NULL,retry_at=0')
  adapter=createOneBotAdapterServer(cfg,{token:'test-only',sendUrl:'http://fixture.invalid',guardUrl:'http://guard.invalid'})
  await new Promise(resolve=>adapter.server.listen(0,'127.0.0.1',resolve))
  const post=async e=>(await nativeFetch('http://127.0.0.1:'+adapter.server.address().port+'/onebot/event',{
    method:'POST',headers:{'x-adapter-token':'test-only'},body:JSON.stringify(e),signal:AbortSignal.timeout(5000)})).json()
  assert((await post(dm(91,'我喜欢看星星'))).delivered)
  for(let i=0;i<50 && !count('memories',"content='我喜欢看星星'");i++)await new Promise(resolve=>setTimeout(resolve,100))
  assert.equal(count('memories',"content='我喜欢看星星'"),1)
  assert.equal(calls.filter(x=>x==='/v1/chat/completions').length,2)
  assert.equal(calls.filter(x=>x==='/send_private_msg').length,1)
  assert.equal((await post(notice(91))).skipped,'recall')
  assert.equal(count('memories',"content='我喜欢看星星'"),0)
  assert.equal(adapter.orchestrator.ownerContext.reflection(),null)
  console.log('PASS loopback HTTP to automatic guard reflection, one simulated reply, and post-commit cancellation')
} finally {
  if(adapter){adapter.server.closeAllConnections();await new Promise(resolve=>adapter.server.close(resolve))}
  session?.stop();app.close();db?.close();globalThis.fetch=nativeFetch
  rmSync(dir,{recursive:true,force:true})
}
