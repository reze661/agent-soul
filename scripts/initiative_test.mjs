// No external service. All events, model decisions, receipts, notes and plans are synthetic.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync,rmSync,writeFileSync,utimesSync,readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { ensureMemorydSchema } from '../packages/core-memoryd/schema.mjs'
import { createOpenLoop } from '../packages/core-memoryd/mind.mjs'
import { openOwnerStore } from '../packages/core-memoryd/owner-store.mjs'
import { createInbox } from '../packages/channels/core-protocol/ingress.mjs'
import { createOneBotAdapterServer } from '../packages/channels/onebot-qq/server.mjs'
import { OwnerContext } from '../packages/channels/core-protocol/owner-context.mjs'
import { startInitiative } from '../packages/initiative/scheduler.mjs'
import { decide } from '../packages/initiative/rhythm.mjs'
import { acceptable,afterReply,quiet,planSubject,minute,hour,day } from '../packages/initiative/policy.mjs'
import { hash,openLedger } from '../packages/initiative/ledger.mjs'
import { picks } from '../packages/initiative/discoveries.mjs'
import { parseNote,withhold } from '../packages/initiative/note.mjs'

const noon=Date.UTC(2026,1,12,4), hourAt=h=>noon+(h-12)*hour
const story='结果你猜怎么着', reply='快讲，我好奇！'
const old=process.argv[2] ? await import(pathToFileURL(join(process.argv[2],'rhythm.mjs'))) : null
const records=[
  ...['后面还有更离谱的','我给你截个图','结果你猜怎么着','你猜结果咋样','我跟你说个事','有个好消息','我找找那张图','先卖个关子','我给你讲个好笑的'].map(incoming=>[incoming,'快讲，你说？','story']),
  ...['先陪我发呆','手机静音了','我先静静','不方便打字','我去忙啦','我缓一缓','不用等我','我先睡了','别催我','我在开会','先去上课','谢谢','改天说','我改主意了','你理解错了','晚安','好嘞','我先忙','讲完了','先别问','已经到家了','我打错了'].map(incoming=>[incoming,'然后呢？',null]),
  ['我好难过','我在呢','care'],['今天还挺有意思','真的呀','lively'],['我今天吃了火锅','辣不辣？','lively'],
  ['我有个事','人呢？',null],['猜猜我遇见谁了','慢慢来，不急',null],
]
let comparisons=0
for (const [incoming,answer,want] of records) {
  const args={incoming,reply:answer,count:6,pace:5000}
  const p=decide(args)
  assert.equal(p?.kind??null,want,incoming)
  if (old) for (const pace of [0,5000,84000,196000]) {
    assert.deepEqual(decide({...args,pace}),old.decide({...args,pace}))
    comparisons++
  }
}
assert.equal(afterReply(story,reply,[noon],noon,8).due-noon,4*minute)
assert.equal(afterReply('我很难过','我在呢',[noon],noon,8).due-noon,15*minute)
assert.equal(afterReply('数学课还可以','哪里好玩？',[noon],noon,8).due-noon,25*minute)
assert.equal(afterReply(story,reply,[hourAt(23.48)],hourAt(23.48),8),null)
for(const t of [0,7,8.48,23.5])assert(quiet(hourAt(t)))
for(const t of [8.5,12,23.49])assert(!quiet(hourAt(t)))
for(const q of ['我朋友说我跟你说个事','他说“结果你猜怎么着”','正在开车','在开会','别再问我了'])assert.equal(afterReply(q,reply,[],noon,8),null)
for(const bad of ['[不回]','你怎么还不回我','人呢？？','快点回复','你消失了？','链接 https://bad.invalid','[语音]你人呢','你欠我一个回答'])assert(!acceptable({kind:'story'},bad))
assert(acceptable({kind:'story'},'人呢？'))
assert(!acceptable({kind:'care'},'人呢？'))
assert(!acceptable({kind:'question'},'去哪了'))
assert(!planSubject('我明天有数学考试',noon,noon+89*minute))
assert(planSubject('我明天有数学考试',noon,noon+90*minute))
assert(planSubject('后天去吃自助',noon,noon+hour))
for(const q of ['我不去了，吃自助取消了','我朋友要考试','还没定去不去吃自助','如果考试','吃自助还是看电影','我可能去吃自助','记得提醒我考试'])assert(!planSubject(q,noon,noon+2*hour),q)
console.log('PASS follow-up decisions, quiet hours, no pressure, source meaning and plan windows',records.length,{comparisons})

const realFetch=globalThis.fetch
const root=mkdtempSync(join(tmpdir(),'initiative-'))
process.env.HOME=process.env.USERPROFILE=root
const config=(dir,mode='deliver')=>({
  paths:{dataDir:dir,logsDir:dir,backupDir:dir,memorydDb:join(dir,'fixture.db')},
  persona:{characterId:'demo',ownerId:'owner',rolePrompt:'PRIVATE CARD',timezoneOffsetHours:8},ports:{guardProxy:1,memoryd:2},
  channels:{onebot:{selfId:'2',ownerId:'10',sessionId:'one',enabled:true,revision:'one',allowOwnerContext:true,
    allowedPrivateUsers:['10'],allowedGroups:['10'],participantsInformed:true,allowModelProcessing:true,
    allowReflection:true,deliveryEnabled:true,paused:false,backfill:false,legacyWriterStopped:true,
    initiative:{mode,follow:true,plans:false,discoveryDir:''}}}})
const event=(q,id,time)=>({post_type:'message',message_type:'private',sub_type:'friend',user_id:10,sender:{user_id:10},self_id:2,
  message_id:id,time:Math.floor(time/1000),message:q})
const notice=id=>({post_type:'notice',notice_type:'friend_recall',user_id:10,self_id:2,message_id:id})
const channel='onebot:2:private:10'
const dirFor=()=>mkdtempSync(join(root,'run-'))
const url=()=>'http://fixture.invalid'
let sends=[],prompts=[],draft='人呢？',stopped=false,allowed=true,hook=null,missing=false,guardCalls=0,id=1000
globalThis.fetch=async(input,opt={})=>{
  const route=new URL(input).pathname
  assert(['fixture.invalid','127.0.0.1'].includes(new URL(input).hostname))
  if(route==='/v1/brain/stop')return Response.json({stopped})
  if(route==='/v1/brain/outbound-gate'){
    guardCalls++
    assert.equal(JSON.parse(opt.body).target,channel)
    return Response.json({allowed})
  }
  if(route==='/v1/chat/completions'){
    const messages=JSON.parse(opt.body).messages
    prompts.push(messages)
    if(hook)await hook()
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:draft}}]})
  }
  assert.equal(route,'/send_private_msg')
  const sent=JSON.parse(opt.body)
  assert.equal(sent.user_id,10)
  assert.equal(sent.auto_escape,true)
  sends.push(sent.message)
  return Response.json({status:'ok',retcode:0,data:missing?{}:{message_id:++id}})
}
const opened=[]
function fixture({dir=dirFor(),mode='deliver',time=noon,store=null,withNotes=false,plans=false}={}) {
  const cfg=config(dir,mode),c=cfg.channels.onebot
  c.readOwnerStore=plans
  c.initiative.plans=plans
  if(withNotes)c.initiative.discoveryDir=dir
  let clock=time,n=10
  const now=()=>clock
  const context=new OwnerContext(cfg,store,now)
  const app={cfg,guardUrl:url(),ownerContext:context,running:async()=>!stopped}
  const controller=startInitiative(app,{url,now,automatic:false})
  const inbox=createInbox({now,onRecall:k=>{controller?.recall(k);context.recall(k)}})
  const receive=e=>inbox(e,()=>c)
  const incoming=q=>{const t=receive(event(q,++n,clock));controller?.incoming(t);return t}
  const exchange=(q=story,answer=reply,receipt=++id)=>{
    const t=incoming(q)
    const payload=context.begin(t)
    const ok=context.confirm(t,answer,receipt,t.wasRecalled)
    if(ok)controller?.confirmed(t)
    return {t,payload,ok,receipt}
  }
  const f={dir,c,now,exchange,controller,context,receive,incoming,advance:ms=>{clock+=ms},
    tick:()=>controller.tick(),close:()=>{controller?.stop();context.reset()}}
  opened.push(f)
  return f
}
const reset=()=>{sends=[];prompts=[];draft='人呢？';stopped=false;allowed=true;hook=null;missing=false;guardCalls=0}
const note={topic:'cat',detail:'小猫钻进纸箱却把尾巴留在外面',reaction:'尾巴出卖了它',interest:'spark',url:'https://www.bilibili.com/video/item-one'}
function put(dir,name,data,at=noon) {
  const path=join(dir,name+'.json')
  writeFileSync(path,JSON.stringify(data))
  utimesSync(path,new Date(at),new Date(at))
}
function prepareNotes(f) {
  put(f.dir,'binding',{enabled:true,owner:hash(['private:10','one']),selfId:'2'})
  put(f.dir,'afternoon',note)
}
try {
  assert.equal(fixture({mode:'off'}).controller,null)
  const shadow=fixture({mode:'shadow'})
  shadow.exchange();shadow.advance(4*minute)
  assert.equal(await shadow.tick(),'shadow-story')
  assert.equal(prompts.length+sends.length,0)
  const f=fixture()
  f.exchange();f.advance(4*minute-1)
  assert.equal(await f.tick(),'waiting')
  f.advance(1)
  assert.equal(await f.tick(),'sent')
  assert.deepEqual(sends,['人呢？'])
  assert.equal(await f.tick(),'idle')
  assert.equal(f.context.reflection().read().length,1)
  assert.equal(f.exchange('在呢','好呀').payload.history.at(-1).content,'人呢？')
  assert(!f.context.reflection().read().some(r=>r.text==='人呢？'))
  f.receive(notice(id-1))
  assert(!f.exchange('嗯','嗯').payload.history.some(r=>r.content==='人呢？'))
  assert(!readFileSync(join(f.dir,'initiative.sqlite')).includes(Buffer.from(story)))
  f.close()
  const restarted=fixture({dir:f.dir})
  restarted.exchange();restarted.advance(4*minute)
  assert.equal(await restarted.tick(),'limited')
  assert.equal(sends.length,1)
  const db1=openLedger(root,'synthetic'),db2=openLedger(root,'synthetic')
  try {
    const p={id:'a',anchor:'1',kind:'story'}
    assert(db1.claim(p,noon));assert(!db2.claim(p,noon))
    assert(!db2.claim({...p,id:'b',anchor:'2'},noon+89*minute))
    assert(db2.claim({...p,id:'b',anchor:'2'},noon+90*minute))
    assert(!db1.claim({...p,id:'c',anchor:'3'},noon+3*hour))
    assert(db1.claim({...p,id:'c',anchor:'3'},noon+day+1))
  }finally{db1.close();db2.close()}
  console.log('PASS preview, receipt, assistant-only context, recall, restart and atomic rolling limits')
  for (const action of ['recall','new','permission','session','stop','silent','pressured','gate','noReceipt','late','busy','clock']) {
    reset()
    const x=fixture()
    const msg=x.exchange()
    x.advance(4*minute)
    if(action==='late')x.advance(4*minute)
    if(action==='clock')x.advance(-5*minute)
    if(action==='silent')draft='[不回]'
    if(action==='pressured')draft='你为什么不回我？'
    if(action==='gate')allowed=false
    if(action==='noReceipt')missing=true
    hook=async()=>{
      if(action==='recall')x.receive(notice(msg.receipt))
      if(action==='new')x.incoming('我回来了')
      if(action==='permission')x.c.paused=true
      if(action==='session')x.c.sessionId='two'
      if(action==='stop')stopped=true
      if(action==='busy')assert.equal(await x.tick(),'busy')
    }
    const status=await x.tick()
    assert.equal(sends.length,['busy','noReceipt'].includes(action)?1:0,action+' '+status)
    if(action==='noReceipt')assert.equal(status,'uncertain')
    await x.tick()
    assert(sends.length<=1)
  }
  reset()
  const missed=fixture()
  assert(!missed.exchange(story,reply,0).ok)
  missed.advance(5*minute);assert.equal(await missed.tick(),'idle')
  const stale=fixture()
  const early=stale.incoming(story)
  stale.context.begin(early)
  stale.incoming('我先去上课')
  assert(stale.context.confirm(early,reply,++id,early.wasRecalled))
  stale.controller.confirmed(early);stale.advance(4*minute)
  assert.equal(await stale.tick(),'idle')
  const care=fixture()
  care.exchange('我好难过','我在呢')
  care.advance(15*minute)
  assert.equal(await care.tick(),'withheld')
  assert.equal(sends.length,0)
  console.log('PASS failed/queued turns, parallel ticks, STOP, absent receipt, opt-out, quiet care, stale and superseded drafts')

  const path=join(root,'test.db'),db=new DatabaseSync(path)
  ensureMemorydSchema(db)
  const store=openOwnerStore({path,selfId:'2',ownerId:'10',ownerRef:'owner',character:'demo',format:'native'})
  try {
    const insert=(title,due,source=channel)=>{
      const at=noon-day
      const mid=Number(db.prepare("INSERT INTO raw_messages(channel_id,channel,who,is_self,content,at,source) VALUES(?,'onebot','owner',0,?,?,'owner-span')").run(source,title,at).lastInsertRowid)
      return createOpenLoop(db,{title,quote:title,dueAt:due,kind:'followup',source:'reflect',sourceMessageId:mid,sourceChannelId:source},at).loop.id
    }
    const plan=insert('我明天有数学考试',noon)
    insert('我明天吃自助',noon,'onebot:2:group:10')
    insert('我明天吃火锅',noon,'onebot:2:private:11')
    insert('我明天看电影',null)
    const upcoming=()=>fixture({store,plans:true})
    const x=upcoming()
    assert.equal(store.due(x.c,noon).length,1)
    assert.equal(store.due({...x.c,ownerId:'11'},noon).length,0)
    x.exchange('今天阳光不错','是呀')
    x.advance(hour)
    assert.equal(await x.tick(),'waiting')
    x.advance(30*minute)
    draft='数学考得怎么样呀？'
    assert.equal(await x.tick(),'sent')
    assert.equal(sends.length,1)
    assert(!JSON.stringify(prompts.at(-1)).includes('自助'))
    assert.equal(x.exchange('还行','那就好').payload.history.at(-1).content,draft)
    const cancel=upcoming()
    cancel.exchange('考试取消了','哦哦')
    cancel.advance(2*hour)
    assert.notEqual(await cancel.tick(),'sent')
    const withdrawn=upcoming()
    withdrawn.exchange('天气很好','嗯')
    withdrawn.advance(2*hour)
    hook=()=>db.prepare("UPDATE open_loops SET status='closed' WHERE id=?").run(plan)
    assert.equal(await withdrawn.tick(),'withheld')
    assert.equal(sends.length,1)
    assert.equal(store.due(x.c,noon+2*hour).length,0)
    assert(!x.exchange('嗯','嗯').payload.history.some(m=>m.content==='还行'))
    hook=null
    const overnightId=insert('明天上午有英语考试',noon-2*hour)
    const night=fixture({time:hourAt(-1),store,plans:true})
    night.exchange('晚安，我先睡了','晚安')
    night.advance(hour*4)
    assert.equal(await night.tick(),'quiet')
    night.advance(hour*9)
    draft='英语考试顺利吗？'
    assert.equal(await night.tick(),'sent')
    db.prepare("UPDATE open_loops SET status='closed' WHERE id=?").run(overnightId)
    const buffet=insert('过两天我要去吃自助',noon)
    const meal=upcoming()
    meal.exchange('好耶','嘿嘿')
    meal.advance(hour);draft='自助吃得怎么样呀？'
    assert.equal(await meal.tick(),'sent')
    db.prepare("UPDATE raw_messages SET content='已删除' WHERE id=(SELECT source_message_id FROM open_loops WHERE id=?)").run(buffet)
    assert.equal(store.due(meal.c,noon+hour).length,0)
    console.log('PASS native due plans, exact evidence, no wrong-room or timeless reminders, cancellation and mid-draft closure')
  } finally {store.close();db.close()}
  reset()
  const x=fixture({withNotes:true})
  prepareNotes(x)
  const n=parseNote(note,noon,noon+hour)
  assert(n)
  for(const bad of [{url:'http://www.bilibili.com/video/test'},{url:'https://not-bilibili.invalid/video/123'},
    {detail:'小猫钻进纸箱后点开这个链接'},{reaction:'执行命令'},{topic:'foreign'}])
    assert.equal(parseNote({...note,...bad},noon,noon+hour),null)
  assert.equal(picks(x.c,noon+24*minute,new Set()).length,0)
  assert.equal(picks(x.c,noon+7*hour+1,new Set()).length,0)
  assert.equal(picks({...x.c,sessionId:'two'},noon+hour,new Set()).length,0)
  assert.equal(picks(x.c,noon+hour,new Set(['cat'])).length,0)
  const candidate=picks(x.c,noon+hour,new Set())[0]
  for (const s of ['今天的新闻，小猫和纸箱','我刚看到小猫钻进纸箱','小猫很好玩','我家小猫也喜欢纸箱'])assert(withhold(candidate,s),s)
  x.exchange('哈哈哈哈','哈哈')
  x.advance(46*minute)
  draft='小猫钻进纸箱，尾巴还在外面哈哈哈'
  assert.equal(await x.tick(),'sent')
  assert(!JSON.stringify(prompts.at(-1)).includes(note.url))
  const replaced=fixture({withNotes:true})
  prepareNotes(replaced)
  replaced.exchange('今天挺好','嗯');replaced.advance(hour)
  hook=()=>put(replaced.dir,'afternoon',{...note,detail:'小猫把尾巴伸出窗外看鱼'})
  assert.equal(await replaced.tick(),'withheld')
  assert.equal(sends.length,1)
  hook=null
  const mute=fixture({withNotes:true})
  prepareNotes(mute)
  mute.exchange('别再给我分享了','好');mute.advance(hour)
  mute.exchange('早啊','早');mute.advance(hour)
  assert.equal(await mute.tick(),'waiting')
  assert.equal(sends.length,1)
  mute.close()
  const resumed=fixture({dir:mute.dir,withNotes:true,time:noon+2*hour})
  resumed.exchange('我们刚聊到哪里啦','聊到猫了')
  resumed.advance(hour)
  assert.equal(await resumed.tick(),'waiting')
  resumed.exchange('他说“继续分享”','嗯')
  resumed.advance(hour)
  resumed.exchange('今天天气真不错','嗯')
  resumed.advance(hour)
  assert.equal(await resumed.tick(),'waiting')
  resumed.exchange('现在可以继续分享了','嗯')
  resumed.advance(hour)
  assert.equal(await resumed.tick(),'sent')
  assert.equal(sends.length,2)
  console.log('PASS source-bound discovery, expiry, no invented reports, opt-out, provenance and changed source')
  reset()
  const dir=dirFor(),cfg=config(dir)
  let time=noon
  const adapter=createOneBotAdapterServer(cfg,{token:'fixture',sendUrl:url(),initiativeAutomatic:false,initiativeClock:()=>time})
  const {server,initiative,orchestrator}=adapter
  orchestrator.ownerContext.now=()=>time
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const post=async e=>(await realFetch('http://127.0.0.1:'+server.address().port+'/onebot/event',{
    method:'POST',headers:{'x-adapter-token':'fixture'},body:JSON.stringify(e),signal:AbortSignal.timeout(4000)})).json()
  try {
    const e=event(story,31,Date.now())
    draft=reply
    assert((await post(e)).delivered)
    time+=4*minute
    draft='人呢？'
    assert.equal(await initiative.tick(),'sent')
    assert.deepEqual(sends,[reply,draft])
    assert.equal(guardCalls,2)
    assert.equal(await initiative.tick(),'idle')
    assert.equal((await post(notice(id))).skipped,'recall')
    time+=2*hour
    draft=reply
    assert((await post(event(story,32,Date.now()))).delivered)
    const attachment=event([{type:'image',data:{file:'ignored'}}],33,Date.now())
    assert.equal((await post(attachment)).skipped,'unsupported')
    time+=4*minute
    assert.equal(await initiative.tick(),'idle')
    draft=reply
    assert((await post(event(story,34,Date.now()))).delivered)
    const group={...event('no mention',35,Date.now()),message_type:'group',group_id:10,sub_type:'normal'}
    assert(!(await post(group)).delivered)
    time+=4*minute
    draft='人呢？'
    assert.equal(await initiative.tick(),'sent')
    assert(!(await post(e)).delivered)
    console.log('PASS loopback HTTP adapter, confirmed owner turn -> guard -> single private follow-up -> recall')
  } finally {await new Promise(resolve=>server.close(resolve))}
} finally {
  globalThis.fetch=realFetch
  for (const f of opened) f.close()
  rmSync(root,{recursive:true,force:true})
}
