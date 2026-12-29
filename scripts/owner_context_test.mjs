// Temporary SQLite and synthetic messages only. No production endpoints.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureMemorydSchema } from '../packages/core-memoryd/schema.mjs'
import { openOwnerStore } from '../packages/core-memoryd/owner-store.mjs'
import { createOneBotAdapterServer } from '../packages/channels/onebot-qq/server.mjs'
import { SoulOrchestrator } from '../packages/channels/core-protocol/index.mjs'
import { createInbox } from '../packages/channels/core-protocol/ingress.mjs'
import { OwnerContext } from '../packages/channels/core-protocol/owner-context.mjs'

const dir=mkdtempSync(join(tmpdir(),'owner-context-')), path=join(dir,'synthetic.db')
process.env.HOME=process.env.USERPROFILE=dir
const writer=new DatabaseSync(path)
let clock=Date.now()
const cfg={enabled:true,allowedPrivateUsers:['10'],allowedGroups:['10'],ownerId:'10',selfId:'2',
  participantsInformed:true,allowModelProcessing:true,paused:false,backfill:false,revision:'a',
  sessionId:'one',allowOwnerContext:true,allowReflection:true,readOwnerStore:true,deliveryEnabled:true}
const appCfg={channels:{onebot:cfg},persona:{ownerId:'local-owner',rolePrompt:'PRIVATE'},ports:{guardProxy:1,memoryd:2}}
const identity={path,format:'native',selfId:'2',ownerId:'10',character:'demo',ownerRef:'local-owner'}
const channel='onebot:2:private:10', other='onebot:2:private:11'
const event=(id,text='数学考试怎么样')=>({post_type:'message',message_type:'private',sub_type:'friend',
  user_id:10,sender:{user_id:10},self_id:2,message_id:id,time:Math.floor(clock/1000),message:text})
const notice=id=>({post_type:'notice',notice_type:'friend_recall',self_id:2,user_id:10,message_id:id})
const realFetch=globalThis.fetch
let store,app
try {
  ensureMemorydSchema(writer)
  const add=(id,text,owner='local-owner',source=channel,status='active')=>writer.prepare(
    'INSERT INTO memories(id,legacy_id,character,content,owner_id,owner_ref,source_channel,source_channel_id,status,created_at,updated_at) VALUES(?,?,?, ?,?,?,?,?,?,?,?)'
  ).run(String(id),id,'demo',text,owner,owner,'onebot',source,status,clock-1000,clock-1000)
  add(1,'数学考试在学校东楼')
  add(2,'数学考试 OTHER','other')
  add(3,'数学考试 ROOM','local-owner','onebot:2:group:10')
  add(4,'数学考试 RETIRED','local-owner',channel,'retired')
  add(5,'数学考试 TOMBSTONE')
  add(6,'数学考试 EXPIRED')
  add(7,'数学考试 SUPERSEDED')
  add(8,'英语考试换了教室')
  writer.exec("INSERT INTO memory_tombstones(legacy_id,memory_id) VALUES(5,'5');UPDATE memories SET t_to=1 WHERE id='6';UPDATE memories SET superseded_by='1' WHERE id='7'")
  const plan=(id,title,source=channel,ref=null,age=2000,due=null)=>writer.prepare(
    'INSERT INTO open_loops(id,title,source_channel_id,source_memory_id,created_at,updated_at,due_at) VALUES(?,?,?,?,?,?,?)'
  ).run(id,title,source,ref,clock-age,clock-age,due)
  plan('a','数学考试带好铅笔',channel,'1')
  plan('b','英语考试带好橡皮')
  plan('c','数学考试 FOREIGN',other)
  plan('d','数学考试 OLD',channel,null,15*86400000)
  plan('e','数学考试 FORGOTTEN',channel,'5')
  plan('f','数学考试 UNVERIFIED',channel,'missing')
  plan('g','电影开场前去取票',channel,null,1000,clock+86400000)
  store=openOwnerStore(identity)
  const read=q=>store.read(cfg,q,clock)
  const before=writer.prepare('pragma data_version').get().data_version
  const first=read('数学考试怎么样')
  assert.deepEqual(first.memories,['数学考试在学校东楼'])
  assert.deepEqual(first.plans,['数学考试带好铅笔'])
  assert.deepEqual(read('考试怎么样').plans,[])
  const corrected=read('不是数学考试，是英语考试')
  assert.deepEqual(corrected.plans,['英语考试带好橡皮'])
  assert.deepEqual(corrected.memories,['英语考试换了教室'])
  assert.deepEqual(read('不是数学，是英语').plans,['英语考试带好橡皮'])
  assert.deepEqual(read('电影好看吗').plans,[])
  assert.deepEqual(read('明天的电影').plans,['电影开场前去取票'])
  for(const q of ['嗯','数学考试取消了','她说数学考试','不用提醒数学考试','第一句话讲数学考试\n晚安']){
    assert.deepEqual(read(q).plans,[])
    assert.deepEqual(read(q).memories,[])
  }
  assert.throws(()=>store.read({...cfg,selfId:'3'},'数学考试',clock))
  assert.throws(()=>store.read({...cfg,ownerId:'11'},'数学考试',clock))
  assert.equal(writer.prepare('pragma data_version').get().data_version,before)
  assert.equal(writer.prepare('SELECT sum(recall_count+hit_count) AS n FROM memories').get().n,0)
  console.log('PASS native read-only SQLite, ownership, deleted/expired/superseded facts, evidence, subject ties, topic changes, counters')

  const ctx=new OwnerContext(appCfg,store,()=>clock)
  const inbox=createInbox({now:()=>clock,onRecall:k=>ctx.recall(k)})
  const receive=e=>inbox(e,()=>cfg)
  const turn=n=>receive(event(n,'消息'+n))
  const commit=(t,id)=>ctx.confirm(t,'回复'+id,id,t.wasRecalled)
  const t1=turn(1)
  assert.equal(ctx.begin(t1).history.length,0)
  assert.equal(ctx.reflection(),null)
  assert(commit(t1,101))
  assert(!commit(t1,101))
  const snap=ctx.reflection()
  assert.deepEqual(snap.read().map(r=>r.text),['消息1'])
  const t2=turn(2)
  assert.deepEqual(ctx.begin(t2).history.map(m=>m.content),['消息1','回复101'])
  receive(notice(101))
  assert(!snap.valid());assert.deepEqual(snap.read(),[])
  assert(!commit(t2,102))
  assert.equal(ctx.begin(turn(3)).history.length,0)
  const t4=turn(4);ctx.begin(t4);receive(notice(104));assert(!commit(t4,104))
  const t5=turn(5);ctx.begin(t5);assert(commit(t5,105))
  const old=ctx.reflection(), queued=turn(6)
  cfg.sessionId='two'
  assert(!queued.valid());assert(!old.valid())
  assert.equal(ctx.begin(turn(7)).history.length,0)
  assert.equal(ctx.reflection(),null)
  for(let i=8;i<14;i++){const t=turn(i);ctx.begin(t);assert(commit(t,100+i))}
  assert.deepEqual(ctx.reflection().read().map(r=>r.text),['消息10','消息11','消息12','消息13'])
  const former=ctx.reflection()
  const next=receive(event(15,'换个话题吧'))
  assert.equal(ctx.begin(next).history.length,0)
  assert(!former.valid());assert(commit(next,115))
  const r=ctx.reflection()
  cfg.allowReflection=false
  assert(!r.valid());assert.equal(ctx.reflection(),null)
  cfg.allowReflection=true
  const last=turn(14);ctx.begin(last);assert(commit(last,114))
  clock+=20*60*1000
  assert.equal(ctx.reflection(),null)
  console.log('PASS explicit topic reset, corrected subject, confirmed pairs only, recall of either side, queued turn invalidation, session rotation, scope and reflection expiry')

  const prompts=[], calls=[], sends=[]
  let receipt=501, missing=false
  let hook=null
  globalThis.fetch=async (url,opt={})=>{
    const route=new URL(url).pathname
    calls.push(route)
    if(route==='/v1/brain/stop')return Response.json({stopped:false})
    if(route==='/v1/brain/outbound-gate')return Response.json({allowed:true})
    if(route==='/send_private_msg'){
      sends.push(JSON.parse(opt.body))
      return Response.json({status:'ok',retcode:0,data:missing?{}:{message_id:receipt++}})
    }
    assert.equal(route,'/v1/chat/completions')
    prompts.push(JSON.parse(opt.body).messages)
    hook?.()
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'收到'}}]})
  }
  clock=Date.now()
  appCfg.paths={memorydDb:path,logsDir:dir,dataDir:dir,backupDir:dir}
  appCfg.persona.characterId='demo'
  const {server,orchestrator}=createOneBotAdapterServer(appCfg,{token:'synthetic',sendUrl:'http://fixture.invalid'})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const post=async e=>{
    const r=await realFetch('http://127.0.0.1:'+server.address().port+'/onebot/event',{
      method:'POST',headers:{'x-adapter-token':'synthetic'},body:JSON.stringify(e),signal:AbortSignal.timeout(5000)})
    return r.json()
  }
  try{
    assert((await post(event(41))).delivered)
    assert(JSON.stringify(prompts.at(-1)).includes('铅笔'))
    assert((await post(event(42,'接着呢'))).delivered)
    assert.equal(prompts.at(-1).length,4)
    assert.equal(orchestrator.ownerContext.reflection().read().length,2)
    assert.equal((await post(notice(501))).skipped,'recall')
    assert.equal(orchestrator.ownerContext.reflection(),null)
    missing=true
    assert(!(await post(event(43))).delivered)
    assert.equal(orchestrator.ownerContext.reflection(),null)
    missing=false
    assert((await post(event(44))).delivered)
    assert.equal(prompts.at(-1).length,2)
    const lease=orchestrator.ownerContext.reflection()
    cfg.sessionId='http-rotated'
    assert(!lease.valid())
    assert((await post(event(45))).delivered)
    assert.equal(prompts.at(-1).length,2)
    assert.equal(sends.length,5)
    assert.equal(orchestrator._archive,null)
    console.log('PASS HTTP receive -> native store -> receipt -> history, dependent recall, missing receipt and session rotation')
  } finally {
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
  }
  app=new SoulOrchestrator(appCfg,{ownerStore:store})
  const input=createInbox({onRecall:k=>app.ownerContext.recall(k)})
  const take=e=>input(e,()=>cfg)
  const step=t=>app.handle(t.event,t)
  const a=take(event(21))
  const reply=await step(a)
  assert(reply.ok);assert.equal(reply.context.memoryHits,1);assert.equal(reply.context.plans,1)
  assert(await app.permitDelivery(a))
  assert(app.ownerContext.confirm(a,reply.reply,121,a.wasRecalled))
  const b=take(event(22,'真的吗'))
  assert((await step(b)).ok)
  assert.deepEqual(prompts.at(-1).slice(1).map(m=>m.content),['数学考试怎么样','收到','真的吗'])
  const group=take({...event(23),user_id:3,sender:{user_id:3},message_type:'group',group_id:10,sub_type:'normal',message:[{type:'at',data:{qq:2}},{type:'text',data:{text:'数学考试'}}]})
  assert((await step(group)).ok)
  assert.equal(prompts.at(-1).length,2)
  assert(!JSON.stringify(prompts.at(-1)).includes('PRIVATE'))
  assert(!JSON.stringify(prompts.at(-1)).includes('铅笔'))
  cfg.sessionId='three'
  const c=take(event(24))
  assert((await step(c)).ok);assert.equal(prompts.at(-1).length,2)
  assert(JSON.stringify(prompts.at(-1)).includes('铅笔'))
  assert(app.ownerContext.confirm(c,'带好铅笔',124,c.wasRecalled))
  const pinned=app.ownerContext.reflection()
  writer.exec("INSERT INTO raw_messages(channel_id,channel,content,at) VALUES('other','local','unrelated',1)")
  assert(pinned.valid());assert(first.valid())
  assert.equal((await step(take(event(26,'那就这么说')))).context.recentTurns,1)
  hook=()=>writer.exec("INSERT INTO memory_tombstones(legacy_id,memory_id) VALUES(1,'1')")
  assert(!(await step(take(event(25)))).ok)
  assert(!pinned.valid());assert.equal(app.ownerContext.reflection(),null)
  assert(!first.valid());assert(!await app.permitDelivery(c))
  hook=null
  assert.deepEqual(read('数学考试').plans,[]);assert.deepEqual(read('数学考试').memories,[])
  assert.deepEqual([...new Set(calls)].sort(),['/send_private_msg','/v1/brain/outbound-gate','/v1/brain/stop','/v1/chat/completions'])
  assert.equal(app._archive,null)
  console.log('PASS real orchestrator: same-session history, no group/private mixing, long-term across sessions, concurrent forgetting cancels result, no generic recall')
} finally {
  globalThis.fetch=realFetch
  app?.close();store?.close();writer.close()
  rmSync(dir,{recursive:true,force:true})
}
