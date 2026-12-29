// Exercise the real importer, offline approval, owner writer, adapter and scheduler.
// All dates, messages, users and responses are fixtures. No external endpoints.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../',import.meta.url))
const load=name=>import(pathToFileURL(join(root,'packages',name+'.mjs')))
const {ensureMemorydSchema}=await load('core-memoryd/schema')
const {initializeLegacy,stopLegacy}=await load('core-memoryd/legacy-fence')
const {stageOwner,transitionOwner}=await load('core-memoryd/owner-migration')
const {inspectPlans,reviewPlan}=await load('core-memoryd/owner-plan-review')
const {ownerLocation}=await load('core-memoryd/owner-writer')
const {createOneBotAdapterServer}=await load('channels/onebot-qq/server')
const realFetch=globalThis.fetch, realNow=Date.now
const dir=mkdtempSync(join(tmpdir(),'reviewed-followup-'))
const hour=3600000, start=Date.UTC(2026,5,3,2), due=start+24*hour, at=start-hour
const meal='明天上午去吃自助餐', other='明天上午去看电影'
const old={ownerId:'10',selfId:'42',ownerRef:'sample',character:'legacy',bindingVerified:true,
  path:join(dir,'old.db'),queuePath:join(dir,'empty')}
const c={selfId:'42',ownerId:'10',sessionId:'unit',revision:'r1',paused:true,deliveryEnabled:false,
  enabled:true,backfill:false,legacyWriterStopped:true,ownerWriter:'agent-soul',allowOwnerContext:true,
  allowReflection:true,readOwnerStore:true,allowedPrivateUsers:['10'],allowedGroups:[],
  initiative:{mode:'off',plans:true,reviewedPlans:true,follow:false}}
const cfg={paths:{dataDir:dir,logsDir:dir,backupDir:dir},channels:{onebot:c},ports:{memoryd:1,guardProxy:2},
  persona:{ownerId:'owner',characterId:'demo',timezoneOffsetHours:8}}
let adapter, clock=start, serial=400, incoming, during, draftCount=0
const sent=[]
const decisions={sourceChecked:true,timeChecked:true,ownerAgreed:true,changesChecked:true}
function prepare() {
  const db=new DatabaseSync(old.path)
  try {
    ensureMemorydSchema(db)
    const table='v2_'+createHash('sha256').update('qq/v2/private:10').digest('hex').slice(0,32)+'_open_loops'
    db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at; ALTER TABLE open_loops RENAME TO '+table+
      '; CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT)')
    db.prepare("INSERT INTO memories(id,character,content,owner_ref,source_channel,source_channel_id,created_at,updated_at) VALUES('x','legacy','有一架紫藤花','sample','qq','private:10',?,?)").run(at,at)
    for (const [i,text] of [meal,other].entries()) {
      const n=i+1
      db.prepare("INSERT INTO raw_messages(id,channel_id,channel,is_self,content,at) VALUES(?,'private:10','qq',0,?,?)").run(n,text,at)
      db.prepare("INSERT INTO qq_turns VALUES(?,'10',?,?,?,'done')").run('key'+n,String(n+100),at,n)
      db.prepare('INSERT INTO '+table+" (id,title,source_channel_id,source_message_id,quote,source,due_at,created_at,updated_at) VALUES(?,?,'private:10',?,?,'reflect',?,?,?)")
        .run('p'+n,text,n,text,due,at,at)
    }
    // Even well over 80 newer passive plans must not hide a due candidate.
    for (let i=0;i<101;i++) db.prepare('INSERT INTO '+table+" (id,title,source_channel_id,source,created_at,updated_at) VALUES(?,?,'private:10','manual',?,?)")
      .run('other'+i,'整理合成资料'+i,start-1000,start-1000)
  } finally {db.close()}
  writeFileSync(old.queuePath,'')
  initializeLegacy(old)
  stopLegacy(old)
  stage()
}
function stage() {
  process.env.HOME=process.env.USERPROFILE=mkdtempSync(join(dir,'profile-'))
  const batch=stageOwner(cfg,old)
  c.handoffId=batch.id
  transitionOwner(cfg,old,batch.id,'activate')
  cfg.paths.memorydDb=ownerLocation(cfg).path
  // The importer must exclude the unquoted row. Separately emulate a weak
  // row already in an older native store to keep the adapter's uncertainty test.
  const target=new DatabaseSync(cfg.paths.memorydDb)
  try {
    assert.equal(batch.report.excludedFacts,1)
    assert.equal(target.prepare('SELECT count(*) n FROM memories').get().n,0)
    target.prepare("INSERT INTO memories(id,character,content,owner_id,owner_ref,source_channel,source_channel_id,visibility,source_type,created_at,updated_at) VALUES('previous','demo','有一架紫藤花','owner','owner','onebot','onebot:42:private:10','private','migration',?,?)").run(at,at)
    target.prepare("INSERT INTO memory_evidence(memory_id,relation,resolved,created_at) VALUES('previous','derived',0,?)").run(at)
  } finally {target.close()}
}
function review(text,decision='approve') {
  const item=inspectPlans(cfg,start).find(x=>x.text===text)
  assert(item)
  const request={id:item.id,digest:item.digest,decision,...decisions}
  reviewPlan(cfg,request,start)
  return request
}
async function startAdapter(mode='deliver',readOnly=false) {
  Object.assign(c,{paused:false,deliveryEnabled:true,ownerWriter:readOnly?'disabled':'agent-soul',allowReflection:!readOnly})
  c.initiative.mode=mode
  adapter=createOneBotAdapterServer(cfg,{guardUrl:'http://guard.invalid',token:'SYNTHETIC-ADAPTER-ONLY',
    sendUrl:'http://delivery.invalid',initiativeClock:()=>clock,initiativeAutomatic:false})
  await new Promise(done=>adapter.server.listen(0,'127.0.0.1',done))
  incoming=async (text,user=10)=>{
    const response=await realFetch('http://127.0.0.1:'+adapter.server.address().port+'/onebot/event',{
      method:'POST',headers:{'x-adapter-token':'SYNTHETIC-ADAPTER-ONLY',connection:'close'},signal:AbortSignal.timeout(5000),
      body:JSON.stringify({post_type:'message',message_type:'private',sub_type:'friend',self_id:42,user_id:user,
        sender:{user_id:user},message_id:++serial,time:Math.floor(start/1000)+1,message:text})})
    return (await response.json()).delivered
  }
}
async function recall(user) {
  const response=await realFetch('http://127.0.0.1:'+adapter.server.address().port+'/onebot/event',{
    method:'POST',headers:{'x-adapter-token':'SYNTHETIC-ADAPTER-ONLY',connection:'close'},signal:AbortSignal.timeout(5000),
    body:JSON.stringify({post_type:'notice',notice_type:'friend_recall',self_id:42,user_id:user,message_id:++serial})})
  assert.equal(response.status,200)
  await response.json()
}
async function stop() {
  if (!adapter)return
  adapter.dispose()
  await new Promise(done=>adapter.server.close(done))
  adapter=null
  Object.assign(c,{paused:true,deliveryEnabled:false,ownerWriter:'agent-soul',allowReflection:true})
  c.initiative.mode='off'
}
async function opportunity(mode='deliver') {
  clock=due+hour
  await startAdapter(mode)
  try {
    assert(await incoming('今天天气不错'))
    clock+=hour
    return await adapter.initiative.tick()
  } finally {await stop()}
}
try {
  Date.now=()=>start
  globalThis.fetch=async (url,init)=>{
    const route=new URL(url)
    assert(['guard.invalid','delivery.invalid'].includes(route.hostname))
    const data=init.body && JSON.parse(init.body)
    if (route.pathname==='/v1/brain/stop')return Response.json({stopped:false})
    if (route.pathname==='/v1/brain/outbound-gate')return Response.json({allowed:true})
    if (route.pathname==='/send_private_msg') {
      assert.equal(data.user_id,10)
      sent.push(data.message)
      return Response.json({status:'ok',retcode:0,data:{message_id:++serial}})
    }
    assert.equal(route.pathname,'/v1/chat/completions')
    let text='嗯，天气很好。'
    if (data.max_tokens===140) {
      draftCount++
      assert.equal(JSON.parse(data.messages.at(-1).content).原先提过,meal)
      text='自助餐味道怎么样呀？'
      if (during) await during()
    } else if (data.messages.at(-1).content==='紫藤花') {
      assert.match(data.messages[0].content,/待核实/)
      assert.match(data.messages[0].content,/有一架紫藤花/)
    }
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:text}}]})
  }
  prepare()
  assert.equal(await opportunity(),'waiting')
  const approval=review(meal)
  assert.equal(await opportunity('shadow'),'shadow-plan')
  review(other)
  assert.equal(await opportunity(),'waiting')
  review(other,'revoke')
  assert.equal(draftCount,0)
  console.log('PASS unapproved silent, over 80 newer plans, shadow opportunity, conflicting candidates and no draft')

  await startAdapter('off',true)
  assert(!await incoming('聚餐取消了',11))
  await recall(11)
  await stop()
  assert.equal(inspectPlans(cfg,start).find(r=>r.text===meal).approved,true)
  await startAdapter('off',true)
  await recall(10)
  await stop()
  assert(inspectPlans(cfg,start).every(r=>!r.approved))
  review(meal)
  console.log('PASS only the bound private owner recall suspends decisions in read-only mode')

  for (const [text,readOnly] of [['自助餐改到下周了',false],['聚餐取消了',true],['别提自助餐了',true],['不要再跟进这场比赛',false]]) {
    clock=start
    await startAdapter('off',readOnly)
    assert(!await incoming('聚餐取消了',11))
    assert(await incoming('紫藤花'))
    assert(await incoming(text))
    await stop()
    assert(inspectPlans(cfg,start).every(r=>!r.approved))
    assert.equal(await opportunity(),'waiting')
    assert.throws(()=>reviewPlan(cfg,approval,start))
    review(meal)
  }
  const marker=readdirSync(dir).find(x=>x.endsWith('.generation'))
  assert.match(readFileSync(join(dir,marker),'utf8'),/^[0-9a-f-]{36}$/)
  assert.equal(draftCount,0)
  console.log('PASS reschedule or cancellation suspends prior reviews across restarts, initiative off and read-only mode')

  assert.equal(await opportunity(),'sent')
  assert.equal(sent.at(-1),'自助餐味道怎么样呀？')
  assert.equal(draftCount,1)
  assert.equal(await opportunity(),'limited')
  assert.equal(draftCount,1)
  console.log('PASS one approved natural check-in, private recipient, shared claim and no duplicate after restart')

  const fresh=join(dir,'during')
  mkdirSync(fresh)
  cfg.paths={dataDir:fresh,logsDir:fresh,backupDir:fresh}
  stage()
  review(meal)
  during=async()=>{assert(await incoming('自助餐改到星期天了'))}
  assert.equal(await opportunity(),'withheld')
  assert.equal(draftCount,2)
  assert.equal(sent.filter(t=>t==='自助餐味道怎么样呀？').length,1)
  assert(inspectPlans(cfg,start).every(r=>!r.approved))
  assert.equal(await opportunity(),'waiting')
  console.log('PASS owner reschedule during generation suppresses the draft and remains effective after restart')
} finally {
  await stop()
  globalThis.fetch=realFetch
  Date.now=realNow
  rmSync(dir,{recursive:true,force:true})
}
