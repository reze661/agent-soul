// Characterization of 152, including gaps. Run against the trusted 152 package
// only. Kept out of npm test so it never makes a gap a future requirement.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
const root=process.argv[2]
assert(root && isAbsolute(root),'Pass the trusted unpacked 152 package directory')
assert.equal(JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version,'1.2.0-dev.152')
const load=part=>import(pathToFileURL(join(root,'packages',part)))
const {ensureMemorydSchema}=await load('core-memoryd/schema.mjs')
const {stageOwner,transitionOwner}=await load('core-memoryd/owner-migration.mjs')
const {openWriter}=await load('core-memoryd/owner-writer.mjs')
const {planSubject}=await load('initiative/policy.mjs')
const {createRuntime}=await load('dsh-plugin/runtime.mjs')
const home=mkdtempSync(join(tmpdir(),'audit-152-'))
const directory=name=>{const dir=join(home,name);mkdirSync(dir);return dir}
const result={}
function memory() {
  const old={path:join(home,'legacy.db'),queuePath:join(home,'empty-queue'),
    ownerId:'10',selfId:'42',character:'sample',ownerRef:'fixture',bindingVerified:true}
  const c={enabled:true,selfId:'42',ownerId:'10',sessionId:'fixture',revision:'fixture',
    deliveryEnabled:false,paused:true,backfill:false,ownerWriter:'agent-soul',legacyWriterStopped:true}
  const cfg={paths:{dataDir:directory('handoff')},persona:{characterId:'demo',ownerId:'owner'},channels:{onebot:c}}
  const now=Date.now(), hour=3600000, due=now+hour, later=due+2*hour
  const title='明天晚上去吃自助餐', control='明天中午去吃火锅'
  const tag='v2_'+createHash('sha256').update('qq/v2/private:10').digest('hex').slice(0,32)+'_open_loops'
  writeFileSync(old.queuePath,'')
  const db=new DatabaseSync(old.path)
  try {
    ensureMemorydSchema(db)
    db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at; ALTER TABLE open_loops RENAME TO '+tag+
      '; CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT)')
    const add=db.prepare("INSERT INTO memories(id,legacy_id,character,kind,content,owner_ref,source_channel,source_channel_id,created_at,updated_at) VALUES(?,?,'sample','fact',?,'fixture','qq','private:10',?,?)")
    db.exec('BEGIN')
    for(let i=1;i<=241;i++){
      const content=i===241?'窗外有一架紫藤花':i===240?'池塘边有一片睡莲':'测试素材'+i
      add.run('memory-'+i,i,content,now-i*1000,now-i*1000)
    }
    db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(1,'qq','private:10',0,?,?)").run(title,now)
    db.prepare("INSERT INTO "+tag+" (id,title,kind,source_channel_id,source_message_id,quote,source,status,due_at,created_at,updated_at) VALUES('x',?,'followup','private:10',1,?,'reflect','open',?,?,?)").run(title,title,due,now,now)
    db.exec('COMMIT')
  } finally {db.close()}
  const batch=stageOwner(cfg,old)
  assert.equal(batch.report.facts,241)
  assert.equal(batch.report.plans,1)
  c.handoffId=batch.id
  transitionOwner(cfg,old,batch.id,'activate')
  const writer=openWriter(cfg,()=>now)
  try {
    const read=q=>writer.reader.read(c,q,later)
    assert.deepEqual(read('睡莲').memories,['池塘边有一片睡莲'])
    assert.deepEqual(read('紫藤花').memories,[])
    const inspect=new DatabaseSync(writer.path,{readOnly:true})
    try {
      assert.equal(inspect.prepare("SELECT count(*) n FROM memories WHERE legacy_id=241 AND status='active'").get().n,1)
      const row=inspect.prepare('SELECT source,kind,due_at AS due,quote FROM open_loops').get()
      assert.equal(row.source,'migration')
      assert.equal(row.kind,'followup')
      assert.equal(row.due,due)
      assert.equal(row.quote,title)
    } finally {inspect.close()}
    result.retrieval={migrated:241,rank240:'found',rank241:'stored but not recalled'}
    const key=n=>JSON.stringify(['42','private','10',String(n)])
    assert.equal(writer.save([{input:key(30),output:key(31),text:control,at:now}],'fixture',
      {items:[{source:0,kind:'plan',quote:control,dueAt:due}]},()=>true).plan,1)
    assert(planSubject(title,due,later) && planSubject(control,due,later))
    assert.deepEqual(read('明天自助餐').plans,[title])
    assert.deepEqual(writer.reader.due(c,later).map(row=>row.text),[control])
    result.followup={importedReadable:true,importedEligible:false,nativeControlEligible:true}
  } finally {writer.close()}
}

async function transport() {
  const loop='127.0.0.1', actions=[], inputs=[]
  const listen=async s=>{s.listen(0,loop);await once(s,'listening');return s.address().port}
  const close=async s=>{if(s.listening){const ended=once(s,'close');s.close();s.closeAllConnections();await ended}}
  let entered,release,runtime,problem
  const held=new Promise(done=>{entered=done}), resume=new Promise(done=>{release=done})
  const first='我周六去公园', second='刚才说错了，我周日去公园'
  const local=createServer(async(req,res)=>{
    try {
      const parts=[]
      for await (const b of req) parts.push(b)
      const body=JSON.parse(Buffer.concat(parts))
      res.setHeader('Content-Type','application/json')
      if(req.url==='/v1/chat/completions'){
        const q=body.messages.at(-1).content
        inputs.push(q)
        if(q===first){entered();await resume}
        const content=q==='试验甲'?'我已经发送好了。':q==='试验乙'?'青'.repeat(100):q===first?'周六见。':q===second?'周日见。':'可以呀。'
        res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content}}]}))
      } else {
        assert(['/send_private_msg','/send_group_msg'].includes(req.url))
        actions.push({message:body.message,url:req.url,at:Date.now()})
        res.end(JSON.stringify({status:'ok',retcode:0,data:{message_id:500+actions.length}}))
      }
    } catch(e) {problem=e;res.destroy()}
  })
  const probe=createServer()
  try {
    const endpoint='http://'+loop+':'+await listen(local)
    const port=await listen(probe)
    await close(probe)
    const configPath=join(home,'runtime.json')
    const env={KEY:'TEST-KEY',SEND:endpoint,ADAPTER:'ISOLATED-AUDIT-152-TOKEN'}
    writeFileSync(configPath,JSON.stringify({version:1,dshRuntime:{enabled:true},dataDir:directory('bridge'),
      ports:{onebot:port},llm:{model:'fixture',apiKeyEnv:'KEY',baseURL:endpoint+'/v1'},
      channels:{onebot:{enabled:true,selfId:'42',ownerId:'10',allowedGroups:['71'],allowedPrivateUsers:['10'],
        allowOwnerContext:true,participantsInformed:true,allowModelProcessing:true,legacyWriterStopped:true,
        deliveryEnabled:true,sessionId:'sample',revision:'fixture',tokenEnv:'ADAPTER',sendUrlEnv:'SEND'}}}))
    runtime=createRuntime({configPath,env})
    assert.equal((await runtime.start()).phase,'running')
    const dm=(id,message)=>({post_type:'message',message_type:'private',sub_type:'friend',user_id:10,
      self_id:42,sender:{user_id:10},time:Math.floor(Date.now()/1000)+1,message_id:id,message})
    const post=async event=>{
      const res=await fetch('http://'+loop+':'+port+'/onebot/event',{method:'POST',redirect:'error',
        signal:AbortSignal.timeout(8000),headers:{'x-adapter-token':env.ADAPTER,connection:'close'},body:JSON.stringify(event)})
      if(problem) throw problem
      assert.equal(res.status,200)
      return res.json()
    }
    for(const [idx,type] of ['image','record','video','reply'].entries()){
      const r=await post(dm(1+idx,[{type,data:{id:'9'}},{type:'text',data:{text:'看这个'}}]))
      assert.equal(r.delivered,false)
      assert.equal(r.skipped,'unsupported')
    }
    assert.equal(inputs.length+actions.length,0)
    result.inbound={image:'unsupported',record:'unsupported',video:'unsupported',ordinaryReply:'unsupported'}
    for (let i=0;i<9;i++) {
      const e={...dm(10+i,[{type:'at',data:{qq:'42'}},{type:'text',data:{text:'今天有空吗'}}]),
        message_type:'group',sub_type:'normal',group_id:71,user_id:11,sender:{user_id:11}}
      assert((await post(e)).delivered)
      if (!i) assert.equal((await post(e)).delivered,false)
    }
    const elapsed=actions.at(-1).at-actions[0].at
    assert.equal(actions.length,9)
    assert(actions.every(a=>a.url==='/send_group_msg'))
    assert(elapsed<15000,'inconclusive run, fixture too slow')
    result.group={differentIds:9,confirmed:9,extraDuplicate:0,elapsedMs:elapsed}
    // The duplicate must be rejected while the first model call is still held.
    // This proves the correction was already reserved before the old response.
    const a=post(dm(45,first))
    await Promise.race([held,a.then(()=>{throw Error('first turn never reached model')})])
    const correction=dm(46,second)
    const b=post(correction), duplicate=post(correction)
    assert.equal((await Promise.race([b,duplicate])).skipped,'duplicate_or_capacity')
    release()
    const all=await Promise.all([a,b,duplicate])
    assert.equal(all.filter(x=>x.delivered).length,2)
    assert.deepEqual(actions.slice(9).map(x=>x.message),['周六见。','周日见。'])
    result.correction={arrivedWhileFirstPending:true,oldAndNewRepliesSent:true}
    for(const [id,text] of [[81,'试验甲'],[82,'试验乙']]){
      const event={...dm(id,[{type:'at',data:{qq:'42'}},{type:'text',data:{text}}]),
        message_type:'group',sub_type:'normal',group_id:71,user_id:11,sender:{user_id:11}}
      assert((await post(event)).delivered)
    }
    assert.deepEqual(actions.slice(11).map(x=>x.message),['我已经发送好了。','青'.repeat(100)])
    result.output={ungroundedSendClaim:'passed',ordinary100Chars:'passed'}
  } finally {release();await runtime?.stop();await close(probe);await close(local)}
}
try {
  memory()
  await transport()
  console.log(JSON.stringify(result,null,2))
} finally {rmSync(home,{recursive:true,force:true})}
