import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createServer, request } from 'node:http'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openWriter, ownerLocation } from '../packages/core-memoryd/owner-writer.mjs'
import { openOwnerStore } from '../packages/core-memoryd/owner-store.mjs'
import { createRuntime } from '../packages/dsh-plugin/runtime.mjs'
import { apply } from '../packages/dsh-plugin/index.mjs'

const loop='127.0.0.1', home=mkdtempSync(join(tmpdir(),'owner-correction-runtime-')), dataDir=join(home,'data')
const configPath=join(home,'runtime.json'), selfId='52', ownerId='10', handoffId='runtime-correction-handoff'
const persona={ownerId:'runtime-owner',characterId:'runtime-character',timezoneOffsetHours:8}
const sessionId='runtime-correction-session', revision='runtime-correction-revision'
const token='RUNTIME-ADAPTER-TOKEN-abcdefghijklmnopqrstuvwxyz'
const panel='RUNTIME-PANEL-KEY-abcdefghijklmnopqrstuvwxyz'
const notebook='RUNTIME-NOTEBOOK-KEY-abcdefghijklmnopqrstuvwxyz'
const correctionKey='RUNTIME-CORRECTION-KEY-abcdefghijklmnopqrstuvwxyz'
const modelKey='RUNTIME-MODEL-KEY-abcdefghijklmnopqrstuvwxyz'
const sendUrl='http://127.0.0.1:9'
const env={TEST_CORRECTION_TOKEN:token,TEST_CORRECTION_MODEL:modelKey,TEST_CORRECTION_SEND:sendUrl,
  AGENT_SOUL_PANEL_KEY:panel,AGENT_SOUL_NOTEBOOK_KEY:notebook,AGENT_SOUL_CORRECTION_KEY:correctionKey}
const fact='今天午饭吃了青团', replacement='今天午饭吃了青团，'+'修'.repeat(231)
const at=Date.now()-5000, key=n=>JSON.stringify([selfId,'private',ownerId,String(n)])
const fixture={paths:{dataDir},persona,channels:{onebot:{selfId,ownerId,ownerWriter:'agent-soul',legacyWriterStopped:true,
  handoffId:'',enabled:true,allowOwnerContext:true,allowReflection:true,readOwnerStore:true,paused:false,backfill:false,
  deliveryEnabled:true,sessionId,revision,allowedPrivateUsers:[ownerId],allowedGroups:[],notebook:{enabled:true,readOwnerStore:true,allowCorrections:true}}}}
const location=ownerLocation(fixture)
let seed, runtime, route, web, webPort, cleanup
const listen=server=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,loop,()=>{server.off('error',reject);resolve(server.address().port)})})
const close=server=>server?.listening?new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections()}):Promise.resolve()
async function api(method,path,body,status) {
  const res=await new Promise((resolve,reject)=>{
    const req=request({hostname:loop,port:webPort,path:'/api/agent-soul-runtime'+path,method,headers:{host:loop+':'+webPort,
      origin:'http://'+loop+':'+webPort,'x-agent-soul':'panel','content-type':'application/json'},agent:false},resolve)
    req.on('error',reject);req.end(body===undefined?'':typeof body==='string'?body:JSON.stringify(body))
  })
  const chunks=[];for await(const chunk of res)chunks.push(chunk)
  assert.equal(res.statusCode,status,method+' '+path)
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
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
  runtime=createRuntime({configPath})
  await apply(ctx,{configPath})
  web=createServer((req,res)=>route?.handler(req,res) ?? (res.writeHead(404).end('{"ok":false}')))
  webPort=await listen(web)
  const status=await api('GET','/status',undefined,200)
  assert.equal(status.notebookApply,true)
  const read=await api('POST','/notebook',{key:notebook,revision:status.revision,schema:2},200)
  const ref=read.memories[0].ref
  const draft=await api('POST','/notebook/correction',{key:notebook,revision:status.revision,ref},200)
  assert.equal(draft.writerActive,true)
  await api('POST','/notebook/correction/apply',{key:notebook,correctionKey,revision:status.revision,ref,
    digest:draft.digest,replacement,confirmed:true},409)
  const checked=await api('POST','/notebook/correction',{key:notebook,revision:status.revision,ref,digest:draft.digest},200)
  assert.equal(checked.rechecked,true)
  await api('POST','/notebook/correction/apply',{key:panel,correctionKey,revision:status.revision,ref,
    digest:checked.digest,replacement,confirmed:true},403)
  const applied=await api('POST','/notebook/correction/apply',{key:notebook,correctionKey,revision:status.revision,ref,
    digest:checked.digest,replacement,confirmed:true},200)
  assert.deepEqual(applied,{schema:1,kind:'correction-committed',ok:true})
  const after=await api('POST','/notebook',{key:notebook,revision:status.revision,schema:2},200)
  assert.equal(after.memories[0].correction.text,replacement)
  await api('POST','/notebook/correction/apply',{key:notebook,correctionKey,revision:status.revision,ref,
    digest:checked.digest,replacement:'第二次修正',confirmed:true},409)
  const reader=openOwnerStore({path:location.path,format:'native',handoff:{binding:location.binding,id:handoffId},selfId,ownerId,
    character:persona.characterId,ownerRef:persona.ownerId})
  try { assert.deepEqual(reader.read(fixture.channels.onebot,'青团',at+10000).memories,[replacement]) } finally { reader.close() }
  console.log('PASS live loopback apply requires an independent key, commits once, exposes a correction overlay and updates recall')
} finally {
  if (cleanup) await cleanup()
  await close(web)
  seed?.close();runtime?.stop()
  rmSync(home,{recursive:true,force:true})
}
