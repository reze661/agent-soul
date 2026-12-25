import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createServer, request } from 'node:http'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root=resolve(process.argv[2] || fileURLToPath(new URL('..',import.meta.url)))
const load=name=>import(pathToFileURL(join(root,'packages',name)))
const {openWriter,ownerLocation}=await load('core-memoryd/owner-writer.mjs')
const {openOwnerStore}=await load('core-memoryd/owner-store.mjs')
const {apply}=await load('dsh-plugin/index.mjs')

const loop='127.0.0.1', home=mkdtempSync(join(tmpdir(),'owner-correction-runtime-')), dataDir=join(home,'data')
const configPath=join(home,'runtime.json'), selfId='52', ownerId='10', handoffId='runtime-correction-handoff'
const persona={ownerId:'runtime-owner',characterId:'runtime-character',timezoneOffsetHours:8}
const sessionId='runtime-correction-session', revision='runtime-correction-revision'
const token='RUNTIME-ADAPTER-TOKEN-abcdefghijklmnopqrstuvwxyz'
const panel='RUNTIME-PANEL-KEY-abcdefghijklmnopqrstuvwxyz'
const notebook='RUNTIME-NOTEBOOK-KEY'.padEnd(128,'N')
const correctionKey='RUNTIME-CORRECTION-KEY'.padEnd(128,'C')
const modelKey='RUNTIME-MODEL-KEY-abcdefghijklmnopqrstuvwxyz'
const sendUrl='http://127.0.0.1:9'
const env={TEST_CORRECTION_TOKEN:token,TEST_CORRECTION_MODEL:modelKey,TEST_CORRECTION_SEND:sendUrl,
  AGENT_SOUL_PANEL_KEY:panel,AGENT_SOUL_NOTEBOOK_KEY:notebook,AGENT_SOUL_CORRECTION_KEY:correctionKey}
const fact='今天午饭吃了青团', replacement='午饭是青团和茶 🍵，配料写着 "薄荷": 新鲜。'.padEnd(240,'修')
const at=Date.now()-5000, key=n=>JSON.stringify([selfId,'private',ownerId,String(n)])
const fixture={paths:{dataDir},persona,channels:{onebot:{selfId,ownerId,ownerWriter:'agent-soul',legacyWriterStopped:true,
  handoffId:'',enabled:true,allowOwnerContext:true,allowReflection:true,readOwnerStore:true,paused:false,backfill:false,
  deliveryEnabled:true,sessionId,revision,allowedPrivateUsers:[ownerId],allowedGroups:[],notebook:{enabled:true,readOwnerStore:true,allowCorrections:true}}}}
const location=ownerLocation(fixture)
let seed, route, web, webPort, cleanup, observer
const listen=server=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,loop,()=>{server.off('error',reject);resolve(server.address().port)})})
const close=server=>server?.listening?new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections()}):Promise.resolve()
async function api(method,path,body,status,overrides={}) {
  const res=await new Promise((resolve,reject)=>{
    const req=request({hostname:loop,port:webPort,path:'/api/agent-soul-runtime'+path,method,headers:{host:loop+':'+webPort,
      origin:'http://'+loop+':'+webPort,'x-agent-soul':'panel','content-type':'application/json',...overrides},
      agent:false,signal:AbortSignal.timeout(5000)},resolve)
    req.on('error',reject);req.end(body===undefined?'':typeof body==='string'?body:JSON.stringify(body))
  })
  const chunks=[];for await(const chunk of res)chunks.push(chunk)
  assert.equal(res.headers['cache-control'],'no-store')
  const text=Buffer.concat(chunks).toString('utf8')
  for (const secret of [notebook,correctionKey,panel,token,modelKey,location.binding,home]) assert(!text.includes(secret))
  if (path!=='/notebook') assert(!text.includes(fact) && !text.includes('薄荷'))
  const result=JSON.parse(text)
  if (res.statusCode!==200) assert.deepEqual(result,{ok:false})
  if (status===null) return {code:res.statusCode,result}
  assert.equal(res.statusCode,status,method+' '+path)
  return result
}
try {
  mkdirSync(dataDir)
  seed=openWriter(fixture,()=>Date.now()-1000)
  seed.save([{input:key(1),output:key(2),text:fact,at}],sessionId,{items:[{source:0,kind:'fact',quote:fact}]},()=>true)
  seed.close();seed=null
  const db=new DatabaseSync(location.path)
  db.exec('CREATE TABLE owner_handoff (slot INTEGER PRIMARY KEY, binding TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL)')
  db.prepare("INSERT INTO owner_handoff VALUES(1,?,'runtime-correction-handoff','active')").run(location.binding)
  db.close()
  const probe=createServer(), port=await listen(probe)
  await close(probe)
  const config={version:1,dshRuntime:{enabled:true},dataDir,ports:{onebot:port},persona,
    llm:{baseURL:'http://127.0.0.1:9',model:'fixture',apiKeyEnv:'TEST_CORRECTION_MODEL'},channels:{onebot:{enabled:true,host:loop,transport:'http',selfId,ownerId,
      sessionId,revision,allowOwnerContext:true,allowedPrivateUsers:[ownerId],allowedGroups:[],participantsInformed:true,
      allowModelProcessing:true,ownerWriter:'agent-soul',deliveryEnabled:true,allowReflection:true,readOwnerStore:true,
      legacyWriterStopped:true,handoffId,tokenEnv:'TEST_CORRECTION_TOKEN',sendUrlEnv:'TEST_CORRECTION_SEND',
      inbound:{quotes:true,images:false,records:false},notebook:{enabled:true,readOwnerStore:true,allowCorrections:true,
        legacyDbPath:'',legacyReviewPath:'',legacyReviewSha256:''}}}}
  writeFileSync(configPath,JSON.stringify(config)+'\n')
  Object.assign(process.env,env)
  const ctx={effect(fn){cleanup=fn()},webServer:{register(spec){route=spec;return()=>{route=undefined}}}}
  await apply(ctx,{configPath})
  web=createServer((req,res)=>route.handler(req,res).catch(error=>res.destroy(error)))
  webPort=await listen(web)
  const status=await api('GET','/status',undefined,200)
  assert.equal(status.version,161)
  assert.equal(status.notebookApply,true)
  assert.equal(status.notebookConfirm,true)
  const read=await api('POST','/notebook',{key:notebook,revision:status.revision,schema:2},200)
  const ref=read.memories[0].ref
  const correction='/notebook/correction', commit=correction+'/apply'
  const selected={key:notebook,revision:status.revision,ref}
  const draft=await api('POST',correction,selected,200)
  assert.equal(draft.writerActive,true)
  assert(!('ticket' in draft))
  const poll={...selected,digest:draft.digest}
  const draftHash=createHash('sha256').update(replacement,'utf8').digest('hex')
  const manual={...poll,draftHash}
  const checked=await api('POST',correction,poll,200)
  assert.deepEqual(checked,{...draft,rechecked:true})
  const payload={...poll,correctionKey,replacement,confirmed:true}
  const fake='0'.repeat(64)
  const review=async()=>{
    const {ticket,...verified}=await api('POST',correction,manual,200)
    assert.match(ticket,/^[0-9a-f]{64}$/)
    assert.deepEqual(verified,checked)
    return {...payload,ticket}
  }
  const submit=(body,code=409,headers)=>api('POST',commit,body,code,headers)
  await submit(payload,400)
  await submit({...payload,ticket:fake})
  for (const bad of [{...selected,draftHash},{...manual,draftHash:null},{...manual,draftHash:fake.slice(1)},
    {...manual,draftHash:'A'.repeat(64)}]) await api('POST',correction,bad,400)
  for (const bad of [{...manual,replacement},{...manual,confirmed:true}]) {
    const result=await api('POST',correction,bad,null)
    assert([400,413].includes(result.code))
  }
  await api('POST',correction,{...manual,key:panel},403)
  await api('POST',correction,{...manual,digest:fake},409)
  const first=await review()
  assert(Buffer.byteLength(JSON.stringify(first))>1024)
  await submit({...first,key:panel},403)
  await submit({...first,correctionKey:notebook},403)
  await submit(first,404,{origin:'http://example.invalid'})
  await submit(first,404,{'sec-fetch-site':'cross-site'})
  await submit({...first,ticket:'oops'},400)
  await submit({...first,confirmed:false},400)
  await submit({...first,extra:true},400)
  await submit('{"t\\u0069cket":"'+fake+'",'+JSON.stringify(first).slice(1),400)
  await submit(JSON.stringify(first).padEnd(4097),413,{'transfer-encoding':'chunked'})
  await submit({...first,ticket:fake})
  assert(!JSON.stringify(await api('GET','/status',undefined,200)).includes(first.ticket))
  await submit({...first,replacement:replacement.slice(0,-1)+'改'})
  await submit(first)
  for (const bad of [{ref:fake},{digest:fake},{revision:'stale'},{replacement:' '+replacement}]) await submit({...await review(),...bad})
  console.log('PASS explicit review only, exact UTF-8 text, double credentials, local origin, strict fields and replay rejection')

  observer=new DatabaseSync(location.path,{allowExtension:false})
  const count=()=>observer.prepare("SELECT count(*) n FROM memory_events WHERE action='correct'").get().n
  const realNow=Date.now
  for (const delta of [-5000,120001]) {
    const reviewed=await review()
    try {
      if (delta>0) {
        Date.now=()=>realNow()+110000
        assert.deepEqual(await api('POST',correction,poll,200),checked)
      }
      Date.now=()=>realNow()+delta
      await submit(reviewed)
    } finally {Date.now=realNow}
    await submit(reviewed)
  }
  const halted=await review(), stop=join(dataDir,'STOP')
  writeFileSync(stop,'fixture',{flag:'wx'})
  try {
    await submit(halted,404)
    assert.equal((await api('GET','/status',undefined,200)).notebookConfirm,false)
  } finally {rmSync(stop)}
  await submit(halted)
  const changed=await review()
  observer.exec('UPDATE memories SET updated_at=updated_at+1')
  await submit(changed)
  observer.exec('UPDATE memories SET updated_at=updated_at-1')
  await submit(changed)
  const previous=await review(), ready=await review()
  assert.notEqual(previous.ticket,ready.ticket)
  await submit(previous)
  assert.equal(count(),0)
  assert.deepEqual(await api('POST',correction,selected,200),draft)
  assert.deepEqual(await api('POST',correction,poll,200),checked)
  const results=await Promise.all([submit(ready,null),submit(ready,null)])
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409])
  assert.deepEqual(results.find(r=>r.code===200).result,{schema:1,kind:'correction-committed',ok:true})
  assert.equal(count(),1)
  await submit(ready)
  await api('POST',correction,manual,409)
  console.log('PASS clock rollback, expiry without poll renewal, STOP, changed evidence and exactly one concurrent commit')
  const after=await api('POST','/notebook',{key:notebook,revision:status.revision,schema:2},200)
  assert.equal(after.memories[0].correction.text,replacement)
  assert.notEqual(after.memories[0].ref,ref)
  assert.equal(after.memories[0].text,fact)
  const reader=openOwnerStore({path:location.path,format:'native',handoff:{binding:location.binding,id:handoffId},selfId,ownerId,
    character:persona.characterId,ownerRef:persona.ownerId})
  try { assert.deepEqual(reader.read(fixture.channels.onebot,'青团',Date.now()).memories,[replacement]) } finally { reader.close() }
  console.log('PASS live loopback apply requires an independent key, commits once, exposes a correction overlay and updates recall')
} finally {
  if (cleanup) await cleanup()
  await close(web)
  seed?.close();observer?.close()
  rmSync(home,{recursive:true,force:true})
}
