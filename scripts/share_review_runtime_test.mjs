// Only loopback servers, private SQLite fixtures and synthetic OneBot events.
import assert from 'node:assert/strict'
import {createServer,request} from 'node:http'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {shareFixture} from './share_fixture.mjs'
const root=resolve(process.argv[2]||fileURLToPath(new URL('..',import.meta.url)))
const load=name=>import(pathToFileURL(join(root,'packages/dsh-plugin',name+'.mjs')))
const {apply}=await load('index')
const {readRuntime}=await load('config')
const loop='127.0.0.1',tmp=mkdtempSync(join(tmpdir(),'review-boundary-'))
process.env.HOME=process.env.USERPROFILE=tmp
const cfgPath=join(tmp,'runtime.json'),originalNow=Date.now
const start=server=>new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,loop,()=>ok(server.address().port))})
const close=server=>server?.listening?new Promise(ok=>{server.close(ok);server.closeAllConnections()}):Promise.resolve()
const gen=()=>randomBytes(32).toString('hex')
const panel=gen(),notebook=gen(),token=gen(),model=gen()
const outbound=[]
let route,unload,port,web,sink,f,error,offset=0
const ctx={effect(fn){unload=fn()},webServer:{register(spec){route=spec;return()=>{route=null}}}}
async function send(path,body,code=200,headers={}) {
  const response=await new Promise((ok,bad)=>{
    const req=request({hostname:loop,port,path:'/api/agent-soul-runtime/'+path,method:body===null?'GET':'POST',
      headers:{'x-agent-soul':'panel',origin:'http://'+loop+':'+port,'content-type':'application/json',...headers},
      agent:false,signal:AbortSignal.timeout(5000)},ok)
    req.on('error',bad);req.end(body===null?'':typeof body==='string'?body:JSON.stringify(body))
  })
  const chunks=[]
  for await(const chunk of response) chunks.push(chunk)
  const text=Buffer.concat(chunks).toString('utf8')
  assert.equal(response.headers['cache-control'],'no-store')
  for(const secret of [...f.keys,...f.members.map(m=>m.reviewKeyHash),panel,token,notebook,model,tmp,'群内原话','不公开的群内回复','messageId','userId'])
    assert(!text.includes(secret))
  if (path!=='share/list') for (const t of [f.group.label,f.policy.recipient,...f.members.map(m=>m.label),...f.group.cards.map(c=>c.text)]) assert(!text.includes(t))
  const result=JSON.parse(text)
  if (response.statusCode!==200) assert.deepEqual(result,{ok:false})
  if (code===null) return response.statusCode
  assert.equal(response.statusCode,code,path)
  return result
}
try {
  Date.now=()=>originalNow()+offset
  f=await shareFixture(root,tmp)
  f.seed()
  const [a,b,z]=f.keys
  const spare=createServer(),entry=await start(spare)
  await close(spare)
  sink=createServer(async(req,res)=>{
    try {
      assert.equal(req.url,'/send_private_msg','review data must never be sent to a model')
      const chunks=[];for await(const part of req)chunks.push(part)
      const body=JSON.parse(Buffer.concat(chunks))
      assert.equal(body.user_id,Number(f.c.ownerId));assert.equal(body.auto_escape,true)
      outbound.push(body.message)
      res.setHeader('content-type','application/json')
      res.end(JSON.stringify({status:'ok',retcode:0,data:{message_id:9000+outbound.length}}))
    } catch(e){error=e;res.destroy()}
  })
  const endpoint='http://'+loop+':'+await start(sink)
  Object.assign(process.env,{TEST_REVIEW_TOKEN:token,TEST_REVIEW_URL:endpoint,TEST_REVIEW_MODEL:model,
    AGENT_SOUL_NOTEBOOK_KEY:notebook,AGENT_SOUL_PANEL_KEY:panel})
  const config={version:1,dshRuntime:{enabled:true},dataDir:f.dataDir,ports:{onebot:entry},
    llm:{baseURL:endpoint+'/v1',model:'fixture',apiKeyEnv:'TEST_REVIEW_MODEL'},guard:{outboundCooldownMs:0},
    channels:{onebot:{...f.c,tokenEnv:'TEST_REVIEW_TOKEN',sendUrlEnv:'TEST_REVIEW_URL'}}}
  for(const value of ['true',null,1]) {
    const bad=structuredClone(config);bad.channels.onebot.individualReview=value
    writeFileSync(cfgPath,JSON.stringify(bad))
    assert.throws(()=>readRuntime(cfgPath))
  }
  const loadHost=async()=>{
    await unload?.()
    writeFileSync(cfgPath,JSON.stringify(config))
    await apply(ctx,{configPath:cfgPath})
    assert.equal(route.auth,'required')
  }
  await loadHost()
  web=createServer((req,res)=>route.handler(req,res).catch(e=>res.destroy(e)))
  port=await start(web)
  let status=await send('status',null)
  assert(status.shareReview && status.shareApproval && !status.notebook,status.issue)
  const base=key=>({key,revision:status.revision})
  const list=async key=>(await send('share/list',base(key))).cards
  const command=async(key,action='approve')=>({...base(key),action,ref:(await list(key))[0].ref})
  const review=async(key,action='approve')=>{
    const cmd=await command(key,action)
    const result=await send('share/review',cmd)
    assert.equal(result.kind,'share-review')
    assert.equal(result.ref,cmd.ref)
    assert.match(result.ticket,/^[a-f0-9]{64}$/)
    return {...cmd,confirmed:true,ticket:result.ticket}
  }
  const applyVote=(data,code=200,headers)=>send('share/apply',data,code,headers)
  const pause=async paused=>{status=await send('pause',{...base(panel),module:'group',paused})}
  const ask=async(expected=false)=>{
    offset+=3100
    const before=outbound.length
    const response=await fetch('http://'+loop+':'+entry+'/onebot/event',{method:'POST',headers:{'x-adapter-token':token},
      signal:AbortSignal.timeout(6000),body:JSON.stringify({post_type:'message',message_type:'private',sub_type:'friend',
        user_id:926,sender:{user_id:926},self_id:627,message_id:offset+300000,time:Math.floor(Date.now()/1000)+1,message:'群里有什么趣事吗？'})})
    const result=await response.json()
    if(error)throw error
    assert.equal(response.status,200)
    if(expected) {
      assert(result.delivered,JSON.stringify(result))
      assert.deepEqual(outbound.slice(before),[expected])
    } else for(const t of outbound.slice(before)) assert.equal(t,'这会儿没有适合转述的群聊趣事。')
  }
  for (const bad of [panel,notebook,token,model,f.members[0].reviewKeyHash,'asr1_'+gen()]) await send('share/list',base(bad),403)
  await send('share/list',{...base(a),memberId:'610'},400)
  await send('share/list',base(a),404,{origin:'https://example.invalid'})
  await send('share/list',base(a),404,{'sec-fetch-site':'cross-site'})
  await send('share/list',base(a),404,{'x-agent-soul':''})
  await send('share/list',base(a),404,{'content-type':'text/plain'})
  await send('share/list',{key:'X'.repeat(1200),revision:status.revision},413)
  await send('share/list','{"key":"dup",'+JSON.stringify(base(a)).slice(1),400)
  await send('share/list',{...base(a),revision:'old'},409)
  const mine=await list(a),others=await list(z)
  assert.equal(mine.length,1);assert.equal(mine[0].text,f.group.cards[0].text)
  assert.equal(others.length,1);assert.notEqual(others[0].text,mine[0].text)
  assert(!JSON.stringify(mine).includes(f.members[1].label))
  const cmd=await command(a)
  await send('share/review',{...cmd,key:b},409)
  await send('share/review',{...cmd,action:'withdraw'},409)
  await send('share/review',{...cmd,action:'approve-all'},400)
  await send('share/review',{...cmd,text:'不能改稿'},400)
  const ticket=await review(a)
  await applyVote({...ticket,confirmed:false},400)
  await applyVote({...ticket,key:b},409)
  await applyVote({...ticket,action:'decline'},409)
  await applyVote(ticket,409)
  const replaced=await review(a),current=await review(a)
  await list(a)
  await applyVote(replaced,409)
  await applyVote(current,404,{origin:'https://invalid.example'})
  const first=await review(a)
  offset+=120010
  await list(a)
  await applyVote(first,409)
  const interrupted=await review(a)
  const stop=join(f.dataDir,'STOP')
  writeFileSync(stop,'fixture',{flag:'wx'})
  await applyVote(interrupted,404)
  rmSync(stop)
  await applyVote(interrupted,409)
  const edited=await review(a)
  const text=f.group.cards[0].text
  f.group.cards[0].text='纸飞机换了条航线。';f.save()
  await applyVote(edited,409)
  f.group.cards[0].text=text;f.save()
  assert(!((await list(a))[0].approved))
  const ta=await review(a),tb=await review(b)
  await list(a);await list(b)
  assert.deepEqual((await Promise.all([applyVote(ta,null),applyVote(ta,null)])).sort(),[200,409])
  assert((await list(a))[0].approved && !(await list(b))[0].approved)
  assert.equal(outbound.length,0)
  await ask()
  await applyVote(tb)
  assert.equal(outbound.length,1)
  console.log('PASS DSH admission, no-store, no identity selection or hints, exact ticket binding, scope, expiry, STOP, cross-actor and parallel claims')
  await loadHost()
  const previous=base(a);status=await send('status',null)
  await send('share/list',previous,409)
  assert((await list(b))[0].approved)
  await ask(text);await ask()
  assert.equal((await list(a)).length,0)
  assert.equal((await list(b)).length,0)
  assert.equal(outbound.filter(t=>t===text).length,1)
  const prior=await review(z)
  await pause(true)
  assert(status.shareReview && !status.shareApproval)
  await applyVote(prior,409)
  await send('share/review',await command(z),409)
  await pause(false)
  await applyVote(await review(z))
  await pause(true)
  await applyVote(await review(z,'withdraw'))
  assert.equal((await list(z)).length,0)
  await pause(false)
  await loadHost();status=await send('status',null)
  await ask()
  assert(!outbound.includes(others[0].text))
  assert.equal((await list(z)).length,0)
  config.channels.onebot.individualReview=false
  await loadHost();status=await send('status',null)
  assert(!status.shareReview && !status.shareApproval)
  await send('share/list',base(z),404)
  console.log('PASS two submitted decisions produce zero automatic sends, exact one-time owner request, paused withdrawal, restart and disabled downgrade')
} finally {
  await unload?.();await close(web);await close(sink);f?.stop()
  Date.now=originalNow
  rmSync(tmp,{recursive:true,force:true})
}
