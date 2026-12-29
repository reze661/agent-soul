// DSH HTTP + real migration, native writer, reader, inbox and guard. All data
// and credentials are synthetic. The model and OneBot endpoints are loopback.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const home=mkdtempSync(join(tmpdir(),'owner-ingress-198-'))
process.env.USERPROFILE=process.env.HOME=home
assert.equal(homedir(),home)
const {createRuntime}=await import('../packages/dsh-plugin/runtime.mjs')
const {readRuntime}=await import('../packages/dsh-plugin/config.mjs')
const {stageOwner,transitionOwner}=await import('../packages/core-memoryd/owner-migration.mjs')
const {initializeLegacy,stopLegacy}=await import('../packages/core-memoryd/legacy-fence.mjs')
const {openWriter}=await import('../packages/core-memoryd/owner-writer.mjs')
const {ensureMemorydSchema}=await import('../packages/core-memoryd/schema.mjs')
const {OwnerContext}=await import('../packages/channels/core-protocol/owner-context.mjs')
const {createOneBotAdapterServer}=await import('../packages/channels/onebot-qq/server.mjs')

const ownerId='9919810', selfId='9919801', quote='我喜欢蓝色风筝'
const image=[{type:'image',data:{file:'red.png'}}]
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
const loop='127.0.0.1', counts={reply:0,reflection:0,media:0,vision:0,private:0,group:0}
let runtime, problem, endpoint
const stub=createServer(async(req,res)=>{
  try {
    assert.equal(req.socket.remoteAddress,loop)
    const chunks=[]
    for await(const chunk of req) chunks.push(chunk)
    const send=data=>res.end(JSON.stringify(data))
    if (req.url==='/v1/brain/stop') return send({stopped:false})
    if (req.url==='/v1/brain/outbound-gate') return send({allowed:true})
    const body=JSON.parse(Buffer.concat(chunks))
    if (req.url==='/v1/chat/completions') {
      const reflection=!!body.response_format
      counts[reflection?'reflection':'reply']++
      const content=reflection?'{"items":[]}':'风筝飞得很高。'
      return send({choices:[{finish_reason:'stop',message:{role:'assistant',content}}]})
    }
    if (req.url==='/get_image') {
      counts.media++
      return send({status:'ok',retcode:0,data:{base64:png}})
    }
    assert(['/send_private_msg','/send_group_msg'].includes(req.url))
    const group=req.url==='/send_group_msg'
    assert.equal(body[group?'group_id':'user_id'],Number(ownerId))
    counts[group?'group':'private']++
    send({status:'ok',retcode:0,data:{message_id:-8000-counts.private-counts.group}})
  } catch(e) {problem=e;res.destroy()}
})
async function listen(server) {
  server.listen(0,loop)
  await once(server,'listening')
  return server.address().port
}
async function close(server) {
  if (!server.listening) return
  const done=once(server,'close')
  server.close();server.closeAllConnections()
  await done
}

function migrate(config) {
  const path=join(home,'old.sqlite'),queuePath=join(home,'queue.jsonl')
  const old={path,queuePath,selfId,ownerId,character:'fixture',ownerRef:'test-owner',bindingVerified:true}
  writeFileSync(queuePath,'',{flag:'wx'})
  const db=new DatabaseSync(path),at=Date.now()-5000,channel='private:'+ownerId
  const scope=createHash('sha256').update('qq/v2/'+channel).digest('hex').slice(0,32)
  try {
    ensureMemorydSchema(db)
    db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at; ALTER TABLE open_loops RENAME TO v2_'+scope+
      '_open_loops; CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT)')
    db.prepare("INSERT INTO memories(id,legacy_id,character,kind,content,owner_ref,source_channel,source_channel_id,created_at,updated_at) VALUES('seed',1,?,'fact',?,?,'qq',?,?,?)")
      .run(old.character,quote,old.ownerRef,channel,at,at)
    db.prepare("INSERT INTO memory_evidence(memory_id,message_id,start,end,resolved,relation) VALUES('seed',1,0,?,1,'quote')").run(quote.length)
    for (const [n,mid] of [[1,'19701'],[2,'-9007199254740993']]) {
      db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(?,'qq',?,0,?,?)").run(n,channel,quote,at)
      db.prepare("INSERT INTO qq_turns VALUES(?,?,?,?,?,'done')").run(String(n),ownerId,mid,at,n)
    }
    for (const mid of ['19702','19703','19704','bad'])
      db.prepare("INSERT INTO qq_turns VALUES(?,?,?, ?,NULL,'done')").run(mid,ownerId,mid,at)
  } finally {db.close()}
  const cfg=structuredClone(config)
  cfg.paths={dataDir:cfg.dataDir}
  Object.assign(cfg.channels.onebot,{paused:true,deliveryEnabled:false})
  initializeLegacy(old)
  stopLegacy(old)
  const stage=stageOwner(cfg,old)
  assert.equal(stage.report.completed,2)
  assert.equal(stage.report.unmappedTurns,4)
  assert.equal(stage.report.facts,1)
  assert.equal(transitionOwner(cfg,old,stage.id,'activate').state,'active')
  config.channels.onebot.handoffId=stage.id
}
function seed(cfg) {
  const writer=openWriter(cfg)
  const key=n=>JSON.stringify([selfId,'private',ownerId,String(n)])
  try {
    const row=n=>({input:key(n),output:key(-n),at:Date.now()-2000,text:quote,proof:''})
    writer.save([row(31)],'fixture',{items:[]},()=>true)
    writer.revokeMessage(key(32))
    const context=new OwnerContext(cfg,writer.reader)
    assert(writer.backlog.stage(row(33),context.reflection(true).scope))
    for (const id of [19701,'-9007199254740993',31,32,33]) assert(writer.reader.seenInput(key(id)))
    for (const id of [-31,-33,34]) assert.equal(writer.reader.seenInput(key(id)),false)
    for (const invalid of [[selfId,'group',ownerId,'31'],['123','private',ownerId,'31'],
      [selfId,'private','234','31'],[selfId,'private',ownerId,'0']])
      assert.throws(()=>writer.reader.seenInput(JSON.stringify(invalid)),/unbound/)
  } finally {writer.close()}
}
const event=(id,message=quote,bot=selfId)=>({post_type:'message',message_type:'private',sub_type:'friend',
  self_id:Number(bot),user_id:Number(ownerId),sender:{user_id:Number(ownerId)},message_id:id,
  time:Math.floor(Date.now()/1000)+2,message})
async function check(ev,expected,delta={}) {
  const before={...counts}
  const res=await fetch(endpoint+'/onebot/event',{method:'POST',headers:{'x-adapter-token':'SYNTHETIC-ADAPTER-198',connection:'close'},
    redirect:'error',body:JSON.stringify(ev),signal:AbortSignal.timeout(10000)})
  assert.equal(res.status,200)
  const result=await res.json()
  if (problem) throw problem
  assert.equal(result.delivered,expected==='delivered',JSON.stringify(result))
  if (!result.delivered) assert.equal(result.skipped,expected)
  for (const k in counts) assert.equal(counts[k]-before[k],delta[k]??0,k+' on '+ev.message_id)
}
try {
  const origin='http://'+loop+':'+await listen(stub)
  const env={TEST_MODEL:'SYNTHETIC-MODEL',TEST_TOKEN:'SYNTHETIC-ADAPTER-198',TEST_SEND:origin}
  const boot=async(bot,prepare)=>{
    const dataDir=join(home,bot),configPath=join(home,bot+'.json')
    mkdirSync(dataDir)
    const probe=createServer(),port=await listen(probe)
    await close(probe)
    const config={version:1,dshRuntime:{enabled:true},dataDir,ports:{onebot:port},guard:{outboundCooldownMs:0},
      persona:{characterId:'fixture',ownerId:'user:owner'},llm:{baseURL:origin+'/v1',apiKeyEnv:'TEST_MODEL',model:'synthetic'},
      channels:{onebot:{enabled:true,allowOwnerContext:true,allowedPrivateUsers:[ownerId],allowedGroups:[ownerId],
        participantsInformed:true,allowModelProcessing:true,selfId:bot,ownerId,sessionId:'fixture',revision:'v1',
        deliveryEnabled:true,paused:false,backfill:false,tokenEnv:'TEST_TOKEN',sendUrlEnv:'TEST_SEND',
        inbound:{images:true,records:false,quotes:false},legacyWriterStopped:true,readOwnerStore:true,
        ownerWriter:'agent-soul',allowReflection:true,recoverReflection:true}}}
    if (prepare) migrate(config)
    writeFileSync(configPath,JSON.stringify(config))
    const {cfg}=readRuntime(configPath,env)
    if (prepare) seed(cfg)
    const inbox=join(dataDir,'onebot-inbox.sqlite')
    if (existsSync(inbox)) {
      const db=new DatabaseSync(inbox,{readOnly:true})
      try {assert.equal(db.prepare('SELECT count(*) n FROM inbox').get().n,0)}
      finally {db.close()}
    }
    endpoint='http://'+loop+':'+port
    runtime=createRuntime({configPath,env,vision:async()=>{counts.vision++;return '红色圆点'}})
    const started=await runtime.start()
    assert.equal(started.phase,'running',started.issue)
    assert.equal(started.checks.memory,'writer')
    return cfg.paths.memorydDb
  }
  const path=await boot(selfId,true)
  const db=new DatabaseSync(path)
  try {
    const rows=()=>['owner_processed','owner_revoked','owner_pending','memories','raw_messages','memory_evidence']
      .map(table=>db.prepare('SELECT count(*) n FROM '+table).get().n)
    assert.deepEqual(rows(),[6,1,1,1,1,1])
    for (const [id,message] of [[19701,quote],['-9007199254740993',image],[19702,image],[31,'正文改变'],[32,image],[33,quote]])
      await check(event(id,message),'duplicate_or_capacity')
    assert.deepEqual(rows(),[6,1,1,1,1,1])
    for (const invalid of [undefined,0,'001',Number.MAX_SAFE_INTEGER+1]) await check(event(invalid),'identity')
    await check(event(34,quote,'9919802'),'identity')
    console.log('PASS migrated, native, revoked, pending and invalid IDs, zero media/model/delivery',JSON.stringify(counts))

    const group={...event(19701),message_type:'group',sub_type:'normal',group_id:Number(ownerId),
      message:[{type:'at',data:{qq:selfId}},{type:'text',data:{text:'风筝飞多高？'}}]}
    await check(group,'delivered',{reply:1,group:1})
    await check(event(34),'delivered',{reply:1,private:1})
    await check(event(-31,image),'delivered',{media:1,vision:1,reply:1,private:1})
    // A failed lookup must not be interpreted as an unseen attachment.
    db.exec('ALTER TABLE owner_revoked RENAME TO test_unreadable')
    try {await check(event(35,image),'unavailable')}
    finally {db.exec('ALTER TABLE test_unreadable RENAME TO owner_revoked')}
    await check(event(36),'delivered',{reply:1,private:1})
    console.log('PASS group, new ID, same text, output-only ID and media, broken query suppressed, then recovered')
  } finally {db.close()}
  await runtime.stop()
  const configPath=join(home,selfId+'.json')
  const config=JSON.parse(readFileSync(configPath,'utf8'))
  Object.assign(config.channels.onebot,{ownerWriter:'disabled',allowReflection:false,recoverReflection:false})
  writeFileSync(configPath,JSON.stringify(config))
  runtime=createRuntime({configPath,env})
  const restarted=await runtime.start()
  assert.equal(restarted.phase,'running',restarted.issue)
  await check(event(19703),'duplicate_or_capacity')
  await check(event(37),'delivered',{reply:1,private:1})
  console.log('PASS read-only migrated store, known ID without original and fresh input')
  const standalone=file=>createOneBotAdapterServer(readRuntime(file,env).cfg,
    {token:env.TEST_TOKEN,sendUrl:origin,guardUrl:origin})
  assert.throws(()=>standalone(configPath),/account sender busy/)
  await runtime.stop()
  const wrong=readRuntime(configPath,env).cfg
  wrong.paths.memorydDb=join(home,'different.sqlite')
  assert.throws(()=>createOneBotAdapterServer(wrong),/bound owner history required/)
  const adapter=standalone(configPath)
  try {
    endpoint='http://'+loop+':'+await listen(adapter.server)
    await check(event(19704),'duplicate_or_capacity')
    await check(event(37),'duplicate_or_capacity')
    await check(event(38),'delivered',{reply:1,private:1})
  } finally {await close(adapter.server);adapter.dispose()}
  console.log('PASS standalone refused while DSH live, then shares inbox and migrated input history')
  const native=await boot('9919802',false)
  await check(event(19701,quote,'9919802'),'delivered',{reply:1,private:1})
  console.log('PASS same owner and message ID, independent bot',JSON.stringify(counts))
  await runtime.stop()
  const other=join(home,'9919802.json')
  const plain=JSON.parse(readFileSync(other,'utf8'))
  const writer=openWriter(readRuntime(other,env).cfg)
  try {writer.revokeMessage(JSON.stringify(['9919802','private',ownerId,'40']))}
  finally {writer.close()}
  Object.assign(plain.channels.onebot,{ownerWriter:'disabled',allowReflection:false,recoverReflection:false})
  writeFileSync(other,JSON.stringify(plain))
  const unbound=standalone(other)
  try {
    endpoint='http://'+loop+':'+await listen(unbound.server)
    await check(event(40,quote,'9919802'),'duplicate_or_capacity')
    await check(event(39,quote,'9919802'),'delivered',{reply:1,private:1})
  } finally {await close(unbound.server);unbound.dispose()}
  console.log('PASS non-migrated standalone reader accepts new input',JSON.stringify(counts))
  const ordinary=join(home,'ordinary.sqlite')
  const dbOrdinary=new DatabaseSync(ordinary)
  try {ensureMemorydSchema(dbOrdinary)} finally {dbOrdinary.close()}
  const {cfg}=readRuntime(other,env)
  assert.equal(cfg.paths.memorydDb,native)
  cfg.paths.memorydDb=ordinary
  const generic=createOneBotAdapterServer(cfg,{token:env.TEST_TOKEN,sendUrl:origin,guardUrl:origin})
  try {
    endpoint='http://'+loop+':'+await listen(generic.server)
    await check(event(41,quote,'9919802'),'delivered',{reply:1,private:1})
  } finally {await close(generic.server);generic.dispose()}
  console.log('PASS ordinary memoryd schema remains usable without owner ledger',JSON.stringify(counts))
} finally {
  await runtime?.stop()
  await close(stub)
  rmSync(home,{recursive:true,force:true})
}
