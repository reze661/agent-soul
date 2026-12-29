// Disposable DSH lifecycle, real loopback HTTP and native SQLite. All identities,
// model responses and OneBot endpoints are fixtures. No production configuration.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { copyFileSync,mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,mkdirSync,readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import vm from 'node:vm'
import { buildDsh, isOutsideSourceTree } from './build_dsh.mjs'

const root=mkdtempSync(join(tmpdir(),'plugin-'))
process.env.HOME=process.env.USERPROFILE=root
const servers=[],runtimes=[],timers=[]
const listen=async(server,port=0)=>{
  servers.push(server)
  await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok)})
  return server.address().port
}
async function release(server) {
  if(server.listening)await new Promise(done=>{server.close(done);server.closeAllConnections()})
}
const getFree=async()=>{const s=createServer(),p=await listen(s);await release(s);return p}
const json=p=>JSON.parse(readFileSync(p,'utf8'))
const sha=b=>createHash('sha256').update(b).digest('hex')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const token='SYNTHETIC-ADAPTER-TOKEN',key='SYNTHETIC-LLM-KEY'
const sends=[],prompts=[]
let answer='晚上好',onDraft=null
try {
  const source=join(root,'source')
  assert.equal(isOutsideSourceTree(source,root),true)
  assert.equal(isOutsideSourceTree(source,join(root,'another')),true)
  assert.equal(isOutsideSourceTree(source,source),false)
  assert.equal(isOutsideSourceTree(source,join(source,'subdir')),false)
  assert.equal(isOutsideSourceTree(source,join(source,'..cache')),false)
  const dist=join(root,'dist')
  const built=buildDsh(dist)
  assert.throws(()=>buildDsh(dist))
  const unpack=join(root,'unpacked')
  mkdirSync(unpack)
  const archive=process.argv[2] || join(dist,built.archive)
  if (process.argv[2]) {
    const sums=readFileSync(join(process.argv[2],'..','SHA256SUMS'),'utf8').trim()
    assert.equal(sums,sha(readFileSync(archive))+'  '+built.archive)
    const names=spawnSync('tar',['-tzf',archive],{encoding:'utf8',windowsHide:true})
    assert.equal(names.status,0)
    assert(names.stdout.trim().split(/\r?\n/).every(n=>/^package\/[\w.\-/]*$/.test(n)&&!n.includes('..')))
  }
  const tar=spawnSync('tar',['-xzf',archive],{cwd:unpack,windowsHide:true})
  assert.equal(tar.status,0)
  const pkg=join(unpack,'package')
  const list=json(join(dist,'contents.json'))
  for(const [name,digest] of Object.entries(list)) {
    assert.equal(sha(readFileSync(join(pkg,name))),digest,name)
    assert(!/\.env|\.db|\.sqlite|owner-profile|reviewed.json|\.log|node_modules/.test(name))
  }
  const meta=json(join(pkg,'package.json'))
  assert.equal(meta.dsh.client.platform,'web')
  assert(meta.dsh.client.external.includes('react'))
  assert(meta.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'))
  assert(readFileSync(join(pkg,meta.dsh.bundle.patch),'utf8').includes("name: '"+meta.name+"'"))
  const imp=p=>import(pathToFileURL(join(pkg,p)))
  const plugin=await imp(meta.main)
  const {createRuntime}=await imp('packages/dsh-plugin/runtime.mjs')
  const {readRuntime}=await imp('packages/dsh-plugin/config.mjs')
  const {profileBinding}=await imp('packages/persona/profile.mjs')
  const {createGuardProxyServer}=await imp('packages/guard-proxy/server.mjs')
  assert.equal(plugin.name,meta.name)
  assert.deepEqual(plugin.inject,['webServer'])
  let ui,slot
  const uiCode=readFileSync(join(pkg,meta.exports['./client']),'utf8')
  vm.runInNewContext(uiCode,{window:{__ModuleLoader__:{load:def=>{ui=def}}}})
  assert.equal(ui.id,meta.name)
  ui.factory(()=>({createElement(){}})).apply({slots:{inject:(k,f)=>f(),register:(m,view)=>{slot={m,view}}}})
  assert.equal(slot.m.id,'agent-soul-runtime')
  assert.equal(typeof slot.view,'function')
  console.log('PASS unpacked allowlisted DSH artifact, SHA-256, backend, web client and settings slot',built.files)
  const slots=[],disposers=[]
  let closedPage=false
  ui.factory(()=>({createElement(){}})).apply({
    get:()=>({panelInfo:{getSnapshot:()=>({activePanelId:meta.name})},selectPanel:v=>{closedPage=v===null}}),
    effect:fn=>fn(),slots:{register:m=>{slots.push(m.name);return ()=>{}},inject:(key,fn)=>{
      const result=fn()
      if(result?.next)disposers.push(...result)
      return ()=>{}
    }}})
  assert.deepEqual(slots,['settings.section','main','sidebar.panellist'])
  for(const fn of disposers.reverse())fn()
  assert(closedPage)
  const fake=createServer(async(req,res)=>{
    const body=[]
    for await(const chunk of req)body.push(chunk)
    const payload=JSON.parse(Buffer.concat(body))
    res.setHeader('content-type','application/json')
    if(req.url==='/v1/chat/completions'){
      assert.equal(req.headers.authorization,'Bearer '+key)
      prompts.push(payload.messages)
      const text=answer
      if(onDraft)await onDraft()
      if(res.destroyed)return
      const content=payload.response_format?JSON.stringify({items:[{source:0,kind:'fact',quote:'我喜欢蓝色风筝'}]}):text
      return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content}}],usage:{prompt_tokens:10,completion_tokens:2,total_tokens:12}}))
    }
    assert(['/send_private_msg','/send_group_msg'].includes(req.url))
    assert(!req.headers.authorization)
    sends.push(payload)
    res.end(JSON.stringify({status:'ok',retcode:0,data:{message_id:500+sends.length}}))
  })
  const upstream='http://127.0.0.1:'+await listen(fake)
  const port=await getFree(),base='http://127.0.0.1:'+port
  const env={TEST_ADAPTER:token,TEST_KEY:key,TEST_SEND:upstream,SOUL_HOME:'never',SOUL_ONEBOT_PORT:'80'}
  const location=join(root,'runtime.json'),dataDir=join(root,'data')
  mkdirSync(dataDir)
  const cfg={version:1,dshRuntime:{enabled:true},dataDir,ports:{onebot:port},llm:{baseURL:upstream+'/v1',model:'fixture',apiKeyEnv:'TEST_KEY'},
    persona:{ownerId:'demo',characterId:'demo',publicPrompt:'PUBLIC RULE'},
    channels:{onebot:{enabled:true,selfId:'2',ownerId:'10',allowOwnerContext:true,revision:'1',sessionId:'test',
      allowedPrivateUsers:['10'],allowedGroups:['10','11','12'],participantsInformed:true,allowModelProcessing:true,
      tokenEnv:'TEST_ADAPTER',sendUrlEnv:'TEST_SEND',deliveryEnabled:true,legacyWriterStopped:true,
      readOwnerStore:true,allowReflection:true,ownerWriter:'agent-soul',ownerProfilePath:join(root,'card.json'),
      expression:{enabled:true,voice:'requested',packDir:join(root,'pack')},initiative:{mode:'shadow',follow:true,plans:true}}}}
  const c=cfg.channels.onebot
  const binding=profileBinding(c)
  const put=(file,obj)=>writeFileSync(file,JSON.stringify(obj))
  const save=(obj=cfg)=>put(location,obj)
  mkdirSync(c.expression.packDir)
  const image=Buffer.from('GIF89a synthetic'),pic=sha(image),file=pic+'.gif'
  writeFileSync(join(c.expression.packDir,file),image)
  put(join(c.expression.packDir,'reviewed.json'),{schema:1,binding,items:[{id:pic,file,tags:['假笑'],mood:'ironic'}]})
  put(c.ownerProfilePath,{schema:1,binding,ownerCard:'SYNTHETIC PRIVATE CARD'})
  save()
  const spin=(path=location,opts={})=>{const rt=createRuntime({configPath:path,env,...opts});runtimes.push(rt);return rt}
  const example=json(join(pkg,'dsh.runtime.example.json'))
  assert.equal(example.channels.onebot.recoverReflection,false)
  save(example)
  assert.equal((await spin().start()).issue,'not_enabled')
  Object.assign(example,{dataDir,dshRuntime:{enabled:true},ports:{onebot:port}})
  Object.assign(example.channels.onebot,{enabled:true,selfId:'2',ownerId:'10',allowedPrivateUsers:['10'],sessionId:'trial'})
  save(example)
  assert.equal(readRuntime(location,{ONEBOT_ADAPTER_TOKEN:token}).cfg.channels.onebot.deliveryEnabled,false)
  for(const invalid of [true,'false',1]) {
    example.channels.onebot.recoverReflection=invalid
    save(example)
    assert.throws(()=>readRuntime(location,{ONEBOT_ADAPTER_TOKEN:token}),/reflection_recovery/)
  }
  delete example.channels.onebot.recoverReflection
  save(example)
  assert.equal(readRuntime(location,{ONEBOT_ADAPTER_TOKEN:token}).cfg.channels.onebot.recoverReflection,false)
  save()
  const off=spin('')
  assert.equal((await off.start()).phase,'off')
  const broken=spin()
  for(const [change,issue] of [
    [v=>v.inbound={images:'false'},'inbound'],[v=>v.inbound={records:1},'inbound'],
    [v=>v.inbound={quotes:null},'inbound'],[v=>v.inbound={unknown:true},'inbound'],
    [v=>v.initiative.reviewedPlans=true,'initiative'],[v=>v.initiative.reviewedPlans='false','initiative'],
    [v=>v.quickFollow='true','group_consent'],[v=>v.legacyWriterStopped=false,'handoff'],[v=>v.participantsInformed=false,'group_consent'],
    [v=>v.allowedPrivateUsers=['99'],'owner_binding'],[v=>v.ownerProfilePath=join(root,'missing'),'profile'],
    [v=>v.host='0.0.0.0','listener'],[v=>v.expression.packDir=dataDir,'pack'],
  ]){
    const v=structuredClone(cfg)
    change(v.channels.onebot);save(v)
    assert.equal((await broken.start()).issue,issue)
  }
  save()
  assert.equal((await spin(location,{env:{...env,TEST_SEND:'https://example.invalid'}}).start()).issue,'send_url')
  assert.equal((await spin(location,{env:{}}).start()).issue,'adapter_token')
  assert.deepEqual(readdirSync(dataDir),[])
  const raw=readRuntime(location,env).cfg
  assert.equal(raw.paths.dataDir,dataDir)
  const shutdown=new AbortController()
  const gate=createGuardProxyServer(raw,{prefix:'/local-only',key,signal:shutdown.signal}).server
  const local='http://127.0.0.1:'+await listen(gate)
  assert.equal((await fetch(local+'/v1/brain/stop')).status,404)
  assert.equal((await fetch(local+'/local-only/v1/brain/stop',{headers:{origin:'https://example.invalid'}})).status,404)
  assert.equal((await fetch(local+'/local-only/v1/brain/stop')).status,200)
  await release(gate)
  console.log('PASS disabled default, private config checks, no accidental CLI environment and isolated loopback guard')

  const occupied=createServer()
  await listen(occupied,port)
  assert.equal((await broken.start()).issue,'port_busy')
  await release(occupied)
  const rt=spin()
  const [first,second]=await Promise.all([rt.start(),rt.start()])
  assert.deepEqual(first,second)
  assert.equal(first.phase,'running')
  for(const k of ['listener','guard','ownerMemory','reflection','persona','expression','stickers','group'])assert(first.modules[k],k)
  assert.equal(first.version,161)
  assert.deepEqual(first.checks,{configuration:'loaded',ingress:'listening',model:'configured',memory:'writer',voice:'missing',budget:'available',delivery:'permitted'})
  assert.equal(first.control,false)
  assert.equal(rt.change({revision:first.revision,module:'group',paused:true}),false)
  assert.equal(first.modules.voice,false)
  assert.equal(first.modules.initiative,'shadow')
  assert(!JSON.stringify(first).includes(root))
  assert(!JSON.stringify(first).includes(token))
  const conflict=spin()
  assert.equal((await conflict.start()).issue,'already_running')
  const otherPort=structuredClone(cfg)
  otherPort.ports.onebot=await getFree()
  save(otherPort)
  assert.equal((await conflict.start()).issue,'already_running')
  save()
  assert.equal(rt.status().phase,'running')
  let seq=0
  const event=(text,group=false)=>({post_type:'message',message_type:group?'group':'private',sub_type:group?'normal':'friend',
    user_id:10,sender:{user_id:10},self_id:2,message_id:++seq,time:Math.floor(Date.now()/1000)+1,
    ...(group?{group_id:group===true?10:group}:{}),message:group?[{type:'at',data:{qq:2}},{type:'text',data:{text}}]:text})
  const post=async(e,auth=token)=>{
    const response=await fetch(base+'/onebot/event',{method:'POST',headers:{'x-adapter-token':auth},body:JSON.stringify(e),signal:AbortSignal.timeout(6000)})
    return response.json()
  }
  assert(!(await post(event('abc'),'wrong')).ok)
  assert.equal(prompts.length,0)
  const send=async(q,a,group=false)=>{answer=a;return post(event(q,group))}
  assert((await send('我喜欢蓝色风筝','那我们去放风筝呀')).delivered)
  assert(prompts.at(-1)[0].content.includes('SYNTHETIC PRIVATE CARD'))
  assert((await send('哈哈哈','哈哈哈哈')).delivered)
  assert.equal(prompts.at(-1).length,4)
  assert((await send('你好','你好呀',true)).delivered)
  assert.equal(prompts.at(-1).length,2)
  assert(!JSON.stringify(prompts.at(-1)).includes('PRIVATE'))
  assert.equal(sends.at(-1).group_id,10)
  assert((await send('发张假笑表情包','[贴图]')).delivered)
  assert.equal(sends.at(-1).message[0].type,'image')
  assert.equal(sends.at(-1).message[0].data.file,'base64://'+image.toString('base64'))
  assert((await send('想听你的声音','[语音]好呀')).delivered)
  assert.equal(sends.at(-1).message,'好呀')
  const ownerDb=()=>new DatabaseSync(raw.paths.memorydDb,{readOnly:true,allowExtension:false})
  const query=sql=>{const db=ownerDb();try{return db.prepare(sql).get()}finally{db.close()}}
  let found=false
  for(let i=0;i<80;i++){
    found=!!query("SELECT 1 FROM memories WHERE content='我喜欢蓝色风筝'")
    if (found)break
    await sleep(50)
  }
  assert(found,'automatic reflection must write a verified owner quote')
  assert(!existsSync(join(dataDir,'chat-archive.db')))
  assert(!existsSync(join(dataDir,'memoryd.db')))
  console.log('PASS rollback on occupied port, duplicate start, writer exclusion, quick replies, private card, group isolation, real store and automatic reflection')
  const count=sends.length,modelCalls=prompts.length
  assert(!(await send('急停','不要投递')).delivered)
  assert.equal(rt.status().phase,'stopped')
  assert.equal(rt.status().checks.delivery,'stopped')
  assert.equal(prompts.length,modelCalls)
  assert.equal(sends.length,count)
  await Promise.all([rt.stop(),rt.stop()])
  assert.equal(query('SELECT token FROM owner_writer').token,null)
  await assert.rejects(fetch(base+'/health',{signal:AbortSignal.timeout(1000)}))
  assert.equal((await rt.start()).phase,'stopped')
  await rt.stop()
  // Only the STOP marker created by this test in its fresh sandbox.
  rmSync(join(dataDir,'STOP'))
  const preview=structuredClone(cfg)
  Object.assign(preview.channels.onebot,{deliveryEnabled:false,legacyWriterStopped:false,ownerWriter:'disabled',allowReflection:false,initiative:{mode:'off'}})
  save(preview)
  const readOnly=spin()
  assert.equal((await readOnly.start()).delivery,false)
  assert.equal(readOnly.status().checks.memory,'reader')
  assert.equal(readOnly.status().checks.delivery,'preview')
  assert.equal(readOnly.status().checks.model,'skipped')
  assert.equal((await post(event('仅检查'))).skipped,'preview_only')
  assert.equal(prompts.length,modelCalls)
  await readOnly.stop()
  const staged=structuredClone(preview)
  staged.dataDir=join(root,'staged')
  mkdirSync(staged.dataDir)
  const copy=join(staged.dataDir,raw.paths.memorydDb.slice(dataDir.length+1))
  copyFileSync(raw.paths.memorydDb,copy)
  const ctl=new DatabaseSync(copy)
  try {
    ctl.exec("CREATE TABLE owner_handoff AS SELECT slot,binding,'demo' AS id,'staged' AS state FROM owner_writer")
    staged.channels.onebot.handoffId='demo'
    save(staged)
    assert.equal((await readOnly.start()).issue,'store_inactive')
    ctl.exec("UPDATE owner_handoff SET state='active'")
    staged.channels.onebot.handoffId='other'
    save(staged)
    assert.equal((await readOnly.start()).issue,'store_inactive')
    staged.channels.onebot.handoffId='demo'
    save(staged)
    assert.equal((await readOnly.start()).phase,'running')
    ctl.exec("UPDATE owner_handoff SET state='rolled-back'")
    assert.equal(readOnly.status().issue,'store_inactive')
    assert.equal(readOnly.status().modules.ownerMemory,false)
    await readOnly.stop()
    assert.equal((await readOnly.start()).issue,'store_inactive')
  } finally {ctl.close()}
  console.log('PASS dedicated reader rejects staged, wrong handoff and rollback during operation')
  save()
  assert.equal((await rt.start()).phase,'running')
  let unblock,notify
  const latched=new Promise(resolve=>{notify=resolve})
  const barrier=new Promise(resolve=>{unblock=resolve})
  onDraft=async()=>{notify();await barrier}
  const pending=send('临时测试','不用投递').catch(()=>null)
  await Promise.race([latched,new Promise((_,reject)=>timers.push(setTimeout(()=>reject(Error('no draft')),4000)))])
  await rt.stop()
  unblock()
  await pending
  onDraft=null
  assert.equal(sends.length,count)
  assert.equal(query('SELECT token FROM owner_writer').token,null)
  console.log('PASS emergency STOP, preview, restart, release of owner lease and unload during pending model call')
  const voiceProbe=spin(location,{env:{...env,AGENT_SOUL_PANEL_KEY:'SYNTHETIC-VOICE-CONTROL-KEY-LOCAL-147'},voice:{
    readyFor:()=>true,getConfig:()=>({speak:'requested'}),synthesize(){throw Error('paused voice service called')},
  }})
  const vs=await voiceProbe.start()
  assert(vs.modules.voice && vs.control)
  assert(voiceProbe.change({revision:vs.revision,module:'voice',paused:true}))
  assert((await send('想听你的声音','[语音]知道啦')).delivered)
  assert.equal(sends.at(-1).message,'知道啦')
  assert(!prompts.at(-1)[0].content.includes('用[语音]开头'))
  await voiceProbe.stop()
  const limited=structuredClone(cfg)
  limited.guard={dailyTokenCap:1}
  save(limited)
  const low=spin()
  const capped=await low.start()
  assert.equal(capped.checks.budget,'exhausted')
  assert.equal(capped.checks.delivery,'blocked')
  assert.equal(capped.delivery,false)
  await low.stop()
  save()
  const routes=[],cleanups=[]
  const ctx={webServer:{register:r=>{assert(!routes.some(old=>old.path===r.path));routes.push(r);return ()=>{assert.equal(routes.pop(),r)}}},effect:f=>cleanups.push(f())}
  const panelKey='SYNTHETIC-ONLY-PANEL-CONTROL-KEY-ALPHA'
  const previous={AGENT_SOUL_PANEL_KEY:process.env.AGENT_SOUL_PANEL_KEY}
  process.env.AGENT_SOUL_PANEL_KEY=panelKey
  for(const [k,v] of Object.entries(env))if(k.startsWith('TEST_')){previous[k]=process.env[k];process.env[k]=v}
  try {
    await Promise.all([plugin.apply(ctx,{configPath:location}),plugin.apply(ctx,{configPath:location})])
    assert.equal(routes.length,1);assert.equal(cleanups.length,1)
    const route=routes[0],api=async(method,path)=>{
      let status,body
      await route.handler({method,url:route.path+path},{setHeader(){},writeHead:s=>{status=s},end:s=>{body=JSON.parse(s)}})
      return {status,body}
    }
    const info=await api('GET','/status')
    assert.equal(info.body.phase,'running')
    assert.equal(info.body.modules.reflection,true)
    assert.equal((await api('POST','/status')).status,404)
    assert.equal((await api('GET','/memories')).status,404)
    for(const s of [token,key,location,'SYNTHETIC PRIVATE CARD','蓝色风筝',upstream,'ownerId','sessionId']) assert(!JSON.stringify(info).includes(s))
    assert((await send('你还记得蓝色风筝吗','记得呀')).delivered)
    assert(prompts.at(-1)[0].content.includes('蓝色风筝'))
    const origin='http://127.0.0.1:8999'
    const toggle=async(module,paused,opts={})=>{
      const revision=opts.revision??(await api('GET','/status')).body.revision
      const req={method:'POST',url:route.path+'/pause',socket:{remoteAddress:opts.remote??'127.0.0.1'},
        headers:{'content-type':'application/json','x-agent-soul':'panel',host:'127.0.0.1:8999',origin:opts.origin??origin},
        async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({revision,module,paused,key:opts.key??panelKey,...opts.extra}))}}
      let status,body
      await route.handler(req,{setHeader(){},writeHead:s=>{status=s},end:s=>{body=JSON.parse(s)}})
      assert(!JSON.stringify(body).includes(panelKey))
      return {status,body}
    }
    assert.deepEqual(info.body.paused,[])
    assert.equal(info.body.control,true)
    assert(!JSON.stringify(info).includes(panelKey))
    assert.equal((await toggle('group',true,{key:'wrong'})).status,403)
    assert.equal((await toggle('group',true,{origin:'https://example.invalid'})).status,403)
    assert.equal((await toggle('group',true,{remote:'192.0.2.1'})).status,403)
    assert.equal((await toggle('group',true,{extra:{ownerId:'11'}})).status,400)
    assert.equal((await toggle('guard',true)).status,409)
    assert.equal((await toggle('voice',false)).status,409)
    assert.equal((await toggle('initiative',true)).status,200)
    assert.equal((await toggle('initiative',false,{revision:info.body.revision})).status,409)
    assert.deepEqual((await api('GET','/status')).body.paused,['initiative'])
    assert.equal((await toggle('initiative',false)).status,200)
    assert.equal((await api('GET','/status')).body.modules.initiative,'shadow')
    const beforeGroup=sends.length
    let changed=false
    onDraft=async()=>{
      onDraft=null
      assert.equal((await toggle('group',true)).status,200)
      assert.equal((await toggle('group',false)).status,200)
      changed=true
    }
    assert(!(await send('你在吗','在呀',11)).delivered)
    assert(changed)
    assert.equal(sends.length,beforeGroup)
    assert.equal((await toggle('group',true)).status,200)
    const beforePause=prompts.length
    assert.equal((await send('你在吗','在呀',true)).skipped,'group_paused')
    assert.equal(prompts.length,beforePause)
    assert((await send('聊点别的','嗯嗯')).delivered)
    assert.equal((await toggle('group',false)).status,200)
    assert((await send('你好呀','你好',12)).delivered)
    assert.equal((await toggle('stickers',true)).status,200)
    assert((await send('发张假笑表情包','先文字聊吧[贴图]')).delivered)
    assert.equal(typeof sends.at(-1).message,'string')
    assert.equal((await toggle('stickers',false)).status,200)
    console.log('PASS authenticated local controls, stale view, no widening, in-flight group cancellation, private continuity and paused images')
    const lost=new DatabaseSync(raw.paths.memorydDb)
    try {lost.exec('UPDATE owner_writer SET token=NULL,until_ms=0')}finally{lost.close()}
    const num=sends.length
    assert.equal((await api('GET','/status')).body.issue,'writer_lost')
    assert.equal((await send('在吗','在呀')).skipped,'writer_unavailable')
    assert.equal(sends.length,num)
    await cleanups[0]()
    assert.equal(routes.length,0)
    await plugin.apply(ctx,{configPath:''})
    assert.equal(routes.length,1)
    assert.equal(routes[0].auth,'required')
    await cleanups[1]()
    assert.equal(routes.length,0)
    assert.equal((await api('GET','/status')).status,404)
    assert.equal(query('SELECT token FROM owner_writer').token,null)
    console.log('PASS DSH apply, settings status, no private payload, memory survives reload and effect cleanup')
  } finally {
    for(const fn of cleanups)await fn()
    for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v
  }
} finally {
  timers.forEach(clearTimeout)
  for(const rt of runtimes)await rt.stop()
  for(const s of servers)await release(s)
  rmSync(root,{recursive:true,force:true})
}
