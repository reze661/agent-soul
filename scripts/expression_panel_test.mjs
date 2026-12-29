// Loopback DSH routes with a dedicated synthetic owner store. No model calls.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createServer, request } from 'node:http'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root=resolve(process.argv[2] || fileURLToPath(new URL('..',import.meta.url)))
const load=name=>import(pathToFileURL(join(root,'packages',name)))
const {openWriter,ownerLocation}=await load('core-memoryd/owner-writer.mjs')
const {apply}=await load('dsh-plugin/index.mjs')
const home=mkdtempSync(join(tmpdir(),'expression-panel-')), dataDir=join(home,'data'), configPath=join(home,'runtime.json')
process.env.HOME=process.env.USERPROFILE=home
const loop='127.0.0.1', selfId='1682', ownerId='1681', handoffId='expression-panel-handoff'
const persona={ownerId:'panel-owner',characterId:'panel-character',timezoneOffsetHours:8}
const owner={selfId,ownerId,sessionId:'panel-session',revision:'panel-revision',allowedPrivateUsers:[ownerId],allowedGroups:[],
  ownerWriter:'agent-soul',legacyWriterStopped:true,enabled:true,allowOwnerContext:true,allowReflection:true,
  readOwnerStore:true,paused:false,backfill:false,deliveryEnabled:true}
const fixture={paths:{dataDir},persona,channels:{onebot:{...owner,handoffId:''}}}
const location=ownerLocation(fixture), at=Date.now()-5000
const key=n=>JSON.stringify([selfId,'private',ownerId,String(n)])
const samples=['慢慢来呀','明天见啦','等我一下']
const token='PANEL-EXPRESSION-ADAPTER'.padEnd(48,'T'), panel='PANEL-EXPRESSION-CONTROL'.padEnd(48,'P')
const notebook='PANEL-EXPRESSION-READ'.padEnd(128,'N'), correctionKey='PANEL-EXPRESSION-WRITE'.padEnd(128,'C')
const modelKey='PANEL-EXPRESSION-MODEL'.padEnd(48,'M')
const env={TEST_EXPRESSION_TOKEN:token,TEST_EXPRESSION_MODEL:modelKey,TEST_EXPRESSION_SEND:'http://127.0.0.1:9',
  AGENT_SOUL_PANEL_KEY:panel,AGENT_SOUL_NOTEBOOK_KEY:notebook,AGENT_SOUL_CORRECTION_KEY:correctionKey}
const previous=Object.fromEntries(Object.keys(env).map(name=>[name,process.env[name]]))
const listen=server=>new Promise((resolve,reject)=>{
  server.once('error',reject)
  server.listen(0,loop,()=>{server.off('error',reject);resolve(server.address().port)})
})
const close=server=>server?.listening?new Promise((resolve,reject)=>{
  server.close(e=>e?reject(e):resolve());server.closeAllConnections()
}):Promise.resolve()
let seed,db,route,cleanup,web,webPort
const path='/expressions', commit=path+'/apply', hex=/^[a-f0-9]{64}$/
async function api(url,body,expected=200,headers={}) {
  const res=await new Promise((resolve,reject)=>{
    const req=request({hostname:loop,port:webPort,path:'/api/agent-soul-runtime'+url,method:body===undefined?'GET':'POST',
      headers:{origin:'http://'+loop+':'+webPort,'x-agent-soul':'panel','content-type':'application/json',...headers},
      agent:false,signal:AbortSignal.timeout(5000)},resolve)
    req.on('error',reject)
    req.end(body===undefined?'':typeof body==='string'?body:JSON.stringify(body))
  })
  const chunks=[]
  for await(const chunk of res) chunks.push(chunk)
  assert.equal(res.headers['cache-control'],'no-store')
  const text=Buffer.concat(chunks).toString('utf8'), value=JSON.parse(text)
  for(const privateValue of [notebook,correctionKey,panel,token,modelKey,location.binding,home,owner.sessionId,
    'onebot:'+selfId+':private:'+ownerId,'sourceChannelId','sourceMessageId','sourceText','expressionId']) {
    assert(!text.includes(privateValue))
  }
  if (url==='/status') {
    assert(samples.every(sample=>!text.includes(sample)))
    assert(!text.includes('"ticket"') && !text.includes('"digest"'))
  }
  if (res.statusCode!==200) assert.deepEqual(value,{ok:false})
  if (expected===null) return res.statusCode
  assert.equal(res.statusCode,expected,url)
  return value
}
try {
  mkdirSync(dataDir)
  seed=openWriter(fixture,()=>Date.now()-1000)
  const rows=samples.map((text,i)=>({input:key(i+1),output:key(i+101),text,at}))
  const items=samples.map((quote,source)=>({kind:'expression',source,quote}))
  assert.equal(seed.save(rows,owner.sessionId,{items},()=>true).expression,3)
  seed.close();seed=null
  db=new DatabaseSync(location.path,{allowExtension:false})
  db.exec('CREATE TABLE owner_handoff (slot INTEGER PRIMARY KEY, binding TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL)')
  db.prepare("INSERT INTO owner_handoff VALUES (1,?,?,'active')").run(location.binding,handoffId)
  const probe=createServer(), port=await listen(probe)
  await close(probe)
  const options={enabled:true,readOwnerStore:true,allowCorrections:true,legacyDbPath:'',legacyReviewPath:'',legacyReviewSha256:''}
  const config={version:1,dshRuntime:{enabled:true},dataDir,ports:{onebot:port},persona,
    llm:{baseURL:'http://127.0.0.1:9',model:'fixture',apiKeyEnv:'TEST_EXPRESSION_MODEL'},
    channels:{onebot:{...owner,host:loop,transport:'http',participantsInformed:true,allowModelProcessing:true,
      handoffId,tokenEnv:'TEST_EXPRESSION_TOKEN',sendUrlEnv:'TEST_EXPRESSION_SEND',notebook:options}}}
  Object.assign(process.env,env)
  web=createServer((req,res)=>route.handler(req,res).catch(error=>res.destroy(error)))
  webPort=await listen(web)
  async function start() {
    if(cleanup) await cleanup()
    writeFileSync(configPath,JSON.stringify(config))
    const ctx={effect(fn){cleanup=fn()},webServer:{register(spec){route=spec;return()=>{route=null}}}}
    await apply(ctx,{configPath})
    assert.equal(route.auth,'required')
    const state=await api('/status')
    assert.equal(state.phase,'running',state.issue)
    assert.equal(state.version,161)
    return state
  }
  const old=await start()
  assert.equal(old.notebookConfirm,true)
  assert.equal(old.expressionReview,false)
  await api(path,{key:notebook,revision:old.revision,status:'all'},403)
  options.allowExpressionReview=true
  options.allowCorrections=false
  process.env.AGENT_SOUL_CORRECTION_KEY=notebook
  const shared=await start()
  assert.equal(shared.notebook,true)
  assert.equal(shared.expressionReview,false)
  await api(path,{key:notebook,revision:shared.revision,status:'all'},403)
  process.env.AGENT_SOUL_CORRECTION_KEY=correctionKey
  const state=await start()
  assert.equal(state.expressionReview,true)
  assert.equal(state.notebookConfirm,false)
  const gate={key:notebook,revision:state.revision}, read={...gate,status:'all'}
  const fake='0'.repeat(64)
  await api(path,undefined,404)
  await api(path,{...read,key:panel},403)
  await api(path,{...read,revision:old.revision},409)
  await api(path,read,403,{origin:'https://example.invalid'})
  await api(path,read,403,{'sec-fetch-site':'cross-site'})
  await api(path,{...read,status:'unknown'},400)
  await api(path,{...read,id:1},400)
  await api(path,'{"k\\u0065y":"duplicate",'+JSON.stringify(read).slice(1),400)
  await api(path,JSON.stringify(read).padEnd(2049),413,{'transfer-encoding':'chunked'})
  const list=async(status='all')=>{
    const data=await api(path,{...gate,status})
    assert.deepEqual(Object.keys(data).sort(),['items','schema'])
    assert.equal(data.schema,1)
    for(const row of data.items) {
      assert.match(row.ref,hex)
      assert.equal(row.sourceAt,at)
      assert.equal(row.hits,0)
      for(const name of ['id','ticket','digest','source','reviewer','note','basis','batch','input','output']) assert(!Object.hasOwn(row,name))
    }
    return data.items
  }
  const all=await list()
  assert.deepEqual(all.map(r=>r.content).sort(),[...samples].sort())
  assert.deepEqual(await list('candidate'),all)
  assert.deepEqual(await list('active'),[])
  const [first,second,third]=samples.map(text=>all.find(row=>row.content===text))
  const proposal=(row,action)=>({...gate,ref:row.ref,action})
  const review=async(row=first,action='approve')=>{
    const selected=proposal(row,action)
    const proof=await api(path,selected)
    assert.equal(proof.kind,'expression-review')
    assert.equal(proof.action,action)
    assert.equal(proof.ref,row.ref)
    assert.deepEqual(proof.expression,row)
    assert.match(proof.ticket,hex);assert.match(proof.digest,hex)
    return {...selected,digest:proof.digest,ticket:proof.ticket,confirmed:true,correctionKey}
  }
  const submit=(body,code=409)=>api(commit,body,code)
  const audit=()=>db.prepare('SELECT action FROM expression_reviews ORDER BY id').all().map(r=>r.action)
  await api(path,proposal(first,'retire'),409)
  await api(path,proposal(first,'archive'),400)
  await api(path,{...proposal(first,'approve'),ref:fake},409)
  await api(path,{...proposal(first,'approve'),key:correctionKey},403)
  const prepared=await review()
  await submit({...prepared,confirmed:false},400)
  await submit({...prepared,extra:true},400)
  await submit({...prepared,correctionKey:notebook},403)
  await submit({...prepared,key:panel},403)
  await api(commit,prepared,403,{origin:'https://example.invalid'})
  await submit({...prepared,ticket:fake})
  for(const invalid of [{action:'reject'},{ref:second.ref},{digest:fake}]) {
    const proof=await review()
    await submit({...proof,...invalid})
    await submit(proof)
  }
  assert.deepEqual(audit(),[])
  console.log('PASS explicit expression opt-in, strict local requests, redacted lists, independent credentials and bound proofs')

  const realNow=Date.now
  for(const delta of [-5000,120001]) {
    const proof=await review()
    try {
      if(delta>0){Date.now=()=>realNow()+110000;await list();await api('/status')}
      Date.now=()=>realNow()+delta
      await submit(proof)
    } finally {Date.now=realNow}
    await submit(proof)
  }
  const stopped=await review(), stopFile=join(dataDir,'STOP')
  writeFileSync(stopFile,'test',{flag:'wx'})
  try {
    assert.equal((await api('/status')).expressionReview,false)
    await submit(stopped,403)
  } finally {rmSync(stopFile)}
  await submit(stopped)
  const changed=await review()
  db.prepare('UPDATE expressions SET situation=? WHERE content=?').run('场合变化',first.content)
  await submit(changed)
  db.prepare('UPDATE expressions SET situation=? WHERE content=?').run(first.situation,first.content)
  await submit(changed)
  const earlier=await review(), latest=await review()
  assert.notEqual(earlier.ticket,latest.ticket)
  await submit(earlier)
  assert.deepEqual(audit(),[])
  await list();await api('/status')
  const codes=await Promise.all([submit(latest,null),submit(latest,null)])
  assert.deepEqual(codes.sort(),[200,409])
  await submit(latest)
  assert.deepEqual(audit(),['approve'])
  const [active]=await list('active')
  assert.equal(active.content,first.content)
  await api(path,proposal(active,'reject'),409)
  const retired=await submit(await review(active,'retire'),200)
  assert.equal(retired.kind,'expression-review-committed')
  assert.equal(retired.ok,true)
  assert.equal(retired.expression.status,'retired')
  assert.deepEqual(await list('retired'),[retired.expression])
  const rejected=await submit(await review(second,'reject'),200)
  assert.equal(rejected.expression.status,'rejected')
  assert.deepEqual(await list('rejected'),[rejected.expression])
  assert.deepEqual(audit(),['approve','retire','reject'])
  console.log('PASS expiry, clock rollback, STOP, changed snapshot, non-renewing reads, concurrent submit and review transitions')

  async function recall(id) {
    const res=await fetch('http://'+loop+':'+port+'/onebot/event',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{'content-type':'application/json','x-adapter-token':token},
      body:JSON.stringify({post_type:'notice',notice_type:'friend_recall',self_id:Number(selfId),user_id:Number(ownerId),message_id:id})})
    assert.equal(res.status,200)
    assert.equal((await res.json()).skipped,'recall')
  }
  const withdrawn=await review(third)
  await recall(3)
  await submit(withdrawn)
  assert.deepEqual(await list('candidate'),[])
  await recall(101)
  assert.deepEqual(await list('retired'),[])
  assert.deepEqual(audit(),['reject'])
  assert.deepEqual((await list()).map(r=>r.content),[second.content])
  console.log('PASS synthetic OneBot recall invalidates a pending approval and removes only the withdrawn source and audit')
} finally {
  if(cleanup) await cleanup()
  await close(web)
  seed?.close();db?.close()
  for(const [name,value] of Object.entries(previous)) {
    if(value===undefined) delete process.env[name]
    else process.env[name]=value
  }
  rmSync(home,{recursive:true,force:true})
}
