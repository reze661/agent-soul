// Only temporary SQLite, confirmed synthetic DM receipts and a local model stub.
// The child exits without releasing its writer to exercise real process loss.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { mock } from 'node:test'
const script=fileURLToPath(import.meta.url)
const root=resolve(process.argv[2] || fileURLToPath(new URL('../',import.meta.url)))
const load=file=>import(pathToFileURL(join(root,'packages',file)))
const {createInbox}=await load('channels/core-protocol/ingress.mjs')
const {OwnerContext}=await load('channels/core-protocol/owner-context.mjs')
const {startReflection}=await load('core-memoryd/owner-reflection.mjs')
const {openWriter}=await load('core-memoryd/owner-writer.mjs')
const child=process.argv[3]==='--child'
const base=child ? process.argv[4] : mkdtempSync(join(tmpdir(),'soul-pending-'))
process.env.HOME=process.env.USERPROFILE=base
const start=child ? Number(process.argv[5]) : Date.now()
const minute=60000,hour=60*minute,water='我最近很喜欢画水彩'
let time=start,online=true,running=true,ctx,inbox,session,db,app,cfg,c,calls=[],generate
const now=()=>time
const key=n=>JSON.stringify(['2','private','10',String(n)])
const count=(table='owner_pending')=>db.prepare('SELECT count(*) AS n FROM '+table).get().n
const facts=text=>db.prepare('SELECT count(*) AS n FROM memories WHERE status=\'active\' AND content=?').get(text).n
const propose=input=>({items:input.messages.map(({text},source)=>({source,quote:text,kind:'fact'}))})
function configure(name,recoverReflection=true) {
  const dir=join(base,name)
  mkdirSync(dir,{recursive:true})
  c={enabled:true,ownerId:'10',selfId:'2',sessionId:'one',revision:'r1',allowedPrivateUsers:['10'],
    allowedGroups:[],participantsInformed:true,allowOwnerContext:true,allowModelProcessing:true,
    allowReflection:true,recoverReflection,readOwnerStore:true,ownerWriter:'agent-soul',
    legacyWriterStopped:true,paused:false,backfill:false,deliveryEnabled:true}
  cfg={channels:{onebot:c},paths:{dataDir:dir},persona:{ownerId:'owner',characterId:'demo'}}
  generate=propose;calls=[];online=running=true;time=start
}
function close(){session?.stop();session=null;db?.close();db=null}
function boot(automatic=false){
  ctx=new OwnerContext(cfg,null,now)
  app={cfg,ownerContext:ctx,running:async()=>running}
  inbox=createInbox({now,onRecall:k=>{ctx.recall(k);session.recall(k)}})
  session=startReflection(app,{now,automatic,available:()=>online,generate:async(_,input)=>{
    calls.push(input)
    return generate(input)
  }})
  assert(session?.active())
  db=new DatabaseSync(session.path)
}
function restart(t=time){close();time=t;boot()}
function confirm(id,text,receipt=id+1000) {
  const ticket=inbox({post_type:'message',message_type:'private',sub_type:'friend',sender:{user_id:10},
    user_id:10,self_id:2,message_id:id,time:Math.floor(time/1000),message:text},()=>c)
  assert(ticket.event,ticket.skipped)
  ctx.begin(ticket)
  assert(ctx.confirm(ticket,'ASSISTANT-ONLY',receipt,ticket.wasRecalled))
}
function recall(id){inbox({post_type:'notice',notice_type:'friend_recall',self_id:2,user_id:10,message_id:id},()=>c)}
const status=async expected=>assert.equal((await session.tick()).status,expected)
const seed=()=>db.prepare('UPDATE owner_writer SET last_run=? WHERE slot=1').run(time-30*minute)
if(child) {
  configure('crash');boot();seed();confirm(1,water)
  assert.equal(count(),1)
  process.exit(0)
}
try {
  configure('off',false);boot();seed();confirm(1,water)
  await status('waiting');assert.equal(count(),0);restart(start+6*hour)
  await status('no-input');assert.equal(calls.length,0);close()
  console.log('PASS opt-in off retains no pending text on disk')

  configure('clock')
  mock.timers.enable({apis:['setInterval']})
  try {
    boot(true);seed();confirm(1,water)
    assert.equal(count(),1);assert.equal(count('raw_messages'),0)
    assert.equal(count('owner_processed'),0)
    const row=db.prepare('SELECT * FROM owner_pending').get()
    assert.equal(row.text,water)
    assert(!JSON.stringify(row).includes('ASSISTANT-ONLY'))
    assert(!JSON.stringify(row).includes('private'))
    assert.equal(row.input.length,64)
    await status('waiting')
    for(let i=1;i<=331;i++){
      time=start+i*minute
      mock.timers.tick(minute)
      await new Promise(ok=>setImmediate(ok))
      if(i===19 || i===21 || i===329){
        assert.equal(calls.length,0)
        if(i>20)assert.equal(ctx.reflection(),null)
        await status('waiting')
      }
      if(i===330)assert.equal(facts(water),1)
    }
    assert.deepEqual(calls.map(x=>x.messages),[[{source:0,text:water,at:start}]])
    assert.equal(count(),0)
    assert.equal(count('owner_processed'),1)
    assert.equal(db.prepare('SELECT at FROM raw_messages').get().at,start)
    close()
  } finally { mock.timers.reset() }
  console.log('PASS minute 19/21 pending, 20-minute history expires, 6-hour gate admits exactly one original source')

  const run=spawnSync(process.execPath,['--no-warnings',script,root,'--child',base,String(start)],{encoding:'utf8',timeout:15000})
  assert.equal(run.status,0,run.stderr)
  configure('crash');time=start+4*minute;boot();await status('waiting')
  assert.equal(ctx.reflection(),null)
  restart(start+6*hour);online=false;await status('stopped');online=true
  running=false;await status('stopped');assert.equal(calls.length,0)
  running=true;await status('saved');await status('no-input')
  assert.equal(facts(water),1);assert.equal(count(),0);assert.equal(calls.length,1)
  restart();confirm(1,water);await status('no-input');assert.equal(calls.length,1)
  recall(1001);assert.equal(facts(water),0)
  close()
  console.log('PASS process exit before debounce, expired writer, offline and STOP gates, restart without new DM, no replay, reply recall')

  for(const id of [1,1001]){
    configure('withdraw'+id);boot();seed();confirm(1,water);restart()
    const path=session.path
    close()
    copyFileSync(path,join(base,'prior'+id))
    boot();recall(id);assert.equal(count(),0)
    restart(start+6*hour);await status('no-input');assert.equal(calls.length,0);close()
    copyFileSync(join(base,'prior'+id),path)
    assert.throws(()=>boot(),/retention/)
  }
  console.log('PASS queued input and output withdrawals invalidate older standalone backups')

  for(const change of ['revision','sessionId','role','off','expired','clock']) {
    configure('scope-'+change);boot();seed();confirm(1,water);close()
    if(change==='role')cfg.persona.rolePrompt='changed'
    else if(change==='off')c.recoverReflection=false
    else if(change==='expired')time+=12*hour
    else if(change==='clock')time-=minute
    else c[change]+='-next'
    boot();assert.equal(count(),0,change)
    await status('no-input');assert.equal(calls.length,0);close()
  }
  configure('private');boot()
  for(const [i,text] of ['这句不要记','密码是橙色','口令是松鼠','我不想说 12345678','https://example.invalid/',
      '甲'.repeat(901)+'不要保存','我的验证码是蓝色','别把这句记下来','这条不用记','Ｔｏｋｅｎ abc',
      '这一串 １２３４５６７８９','ＰＡＳＳＷＯＲＤ=fixture'].entries())confirm(i+1,text)
  assert.equal(count(),0);await status('no-input');assert.equal(calls.length,0);close()
  console.log('PASS binding, persona, opt-out, 12-hour expiry, future timestamps, sensitive and truncated inputs')

  for(const [i,request] of ['刚才那句别记了','不要保存我刚才说的事情','请忘记上一条','我刚才说的那句不要保存'].entries()){
    configure('decline-'+i);boot();confirm(1,'我喜欢贝壳');confirm(2,water)
    if(i%2)restart()
    confirm(3,request)
    assert.equal(count(),1,request)
    await status('saved')
    assert.deepEqual(calls[0].messages.map(m=>m.text),['我喜欢贝壳'])
    assert.equal(facts(water),0);assert.equal(count(),0)
    const path=session.path
    close()
    // WAL commits become visible in the main file when the final reader closes.
    assert(!readFileSync(path).includes(Buffer.from(water)))
  }
  console.log('PASS prior opt-out survives restart, keeps unrelated input, absent from checkpointed primary')

  configure('proof');boot();confirm(1,'我喜欢蓝色风筝');await status('saved')
  restart(start+30*minute);confirm(2,'我给蓝色风筝加了尾巴')
  assert(db.prepare('SELECT proof FROM owner_pending').get().proof)
  restart();recall(1);restart(start+7*hour);await status('no-input')
  assert.equal(calls.length,1);assert.equal(count(),0);close()
  console.log('PASS superseded recall evidence invalidates deferred material before generation')

  configure('atomic');boot();confirm(1,water);restart()
  db.exec("CREATE TRIGGER fail166 BEFORE INSERT ON memory_evidence BEGIN SELECT RAISE(ABORT,'fixture'); END")
  await status('unavailable');assert.equal(count(),1);assert.equal(count('owner_processed'),0)
  assert.equal(facts(water),0);db.exec('DROP TRIGGER fail166')
  restart();await status('cooldown');restart(start+6*minute)
  await status('saved');assert.equal(count(),0);assert.equal(facts(water),1);close()
  console.log('PASS rollback preserves pending input, retry after cooldown commits once')

  for(const change of ['recall','late','overlap','permission','wire','stop','switch']) {
    configure('race-'+change);boot();confirm(1,water);restart()
    let enter,release,other
    const entered=new Promise(ok=>{enter=ok}),wait=new Promise(ok=>{release=ok})
    generate=async input=>{enter();await wait;return propose(input)}
    const pending=session.tick()
    await Promise.race([entered,pending.then(r=>assert.fail(r.status))])
    await status('busy')
    if(change==='recall')recall(1)
    if(change==='late'){time+=151000;other=openWriter(cfg,now)}
    if(change==='overlap')confirm(2,'我喜欢蓝色风筝')
    if(change==='permission')c.recoverReflection=false
    if(change==='wire')online=false
    if(change==='stop')running=false
    if(change==='switch')c.sessionId='second'
    release()
    assert(['stale','unavailable'].includes((await pending).status))
    assert.equal(facts(water),0);assert.equal(count('owner_processed'),0)
    other?.close();close()
  }
  console.log('PASS concurrent recall, lease takeover, newer turn, permission, disconnect, STOP and rotation reject late output')

  configure('capacity');boot();seed()
  for(let id=1;id<=35;id++)confirm(id,'我喜欢第'+id+'种颜色')
  assert.equal(count(),32)
  restart()
  await status('saved');assert.equal(count(),28);assert.equal(count('owner_processed'),4)
  assert.deepEqual(calls[0].messages.map(r=>r.text),[1,2,3,4].map(i=>'我喜欢第'+i+'种颜色'))
  assert(!readFileSync(session.path).includes(Buffer.from('ASSISTANT-ONLY')))
  close()
  console.log('PASS bounded queue, oldest four first, no assistant text')
} finally {
  close()
  rmSync(base,{recursive:true,force:true})
}
