// Real adapter, DSH runtime and guard. Only local synthetic endpoints and
// disposable owner IDs are used. No installed plugin or model is contacted.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath,pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
const root=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../',import.meta.url))
const load=name=>import(pathToFileURL(join(root,'packages',name+'.mjs')))
const {createRuntime}=await load('dsh-plugin/runtime')
const {createOneBotAdapterServer}=await load('channels/onebot-qq/server')
const {createInbox,admit}=await load('channels/core-protocol/ingress')
const home=mkdtempSync(join(tmpdir(),'isolated-inbound-'))
process.env.HOME=process.env.USERPROFILE=home
const configPath=join(home,'synthetic.json'),dataDir=join(home,'data')
const token='SYNTHETIC-INPUT-TOKEN',key='SYNTHETIC-MODEL-KEY'
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
const wav=Buffer.concat([Buffer.from('524946466401000057415645666d74201000000001000100401f0000803e0000020010006461746140010000','hex'),Buffer.alloc(320)])
const listen=async s=>{await new Promise((ok,no)=>{s.once('error',no);s.listen(0,'127.0.0.1',ok)});return s.address().port}
const close=async s=>{if(s?.listening)await new Promise(done=>{s.close(done);s.closeAllConnections()})}
const text=text=>({type:'text',data:{text}}), quote=id=>({type:'reply',data:{id}})
const media=(type,file)=>({type,data:{file,url:'https://not-used.invalid/no',path:'ignored',summary:'NEVER-TRUST-THIS'}})
const pic=media('image','RED.png'),audio=media('record','SOUND.amr')
const message=(id,parts,user=10)=>({post_type:'message',message_type:'private',sub_type:'friend',self_id:43,
  user_id:user,sender:{user_id:user},message_id:id,time:Math.floor(Date.now()/1000)+1,message:parts})
const recall=id=>({post_type:'notice',notice_type:'friend_recall',self_id:43,user_id:10,message_id:id})
const settings={quotes:true,images:true,records:true}
const c={enabled:true,ownerId:'10',selfId:'43',allowedPrivateUsers:['10'],allowedGroups:['10'],
  participantsInformed:true,allowModelProcessing:true,allowOwnerContext:true,deliveryEnabled:true,legacyWriterStopped:true,
  sessionId:'unit',revision:'01',backfill:false,paused:false,ownerWriter:'disabled',inbound:settings,
  tokenEnv:'TEST_IN',sendUrlEnv:'TEST_OUT',initiative:{mode:'off'}}
const prompts=[],sends=[],reads=[],visionCalls=[],hearing=[]
let rt,adapter,base,origin,problem,modelWait,quota=8,hold,holdGate,failMedia=false,nextAnswer='看到了。',stopped=false
function barrier(){
  let go,started
  const wait=new Promise(done=>go=done),entered=new Promise(done=>started=done)
  return {go,started,wait,entered}
}
const waitFor=async b=>{await Promise.race([b.entered,sleep(2500,null,{ref:false}).then(()=>assert.fail('barrier timeout'))])}
const vision=async (instruction,images,{signal})=>{
  visionCalls.push({images,signal})
  if(hold){const b=hold;hold=null;b.started();await b.wait}
  return '红色圆点'
}
const voice={readyFor:k=>k==='stt',quotaLeft:k=>k==='stt'?quota:0,transcribe:async bytes=>{
  hearing.push(Buffer.from(bytes));return '海边风大'
}}
const bridge=createServer(async(req,res)=>{
  try {
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    const body=chunks.length?JSON.parse(Buffer.concat(chunks)):null
    res.setHeader('content-type','application/json')
    const send=data=>res.end(JSON.stringify(data))
    if(req.url==='/v1/brain/stop')return send({stopped})
    if(req.url==='/v1/brain/outbound-gate'){
      if(holdGate){const b=holdGate;holdGate=null;b.started();await b.wait}
      return send({allowed:true})
    }
    if(req.url==='/v1/chat/completions'){
      if(rt)assert.equal(req.headers.authorization,'Bearer '+key)
      prompts.push(body.messages)
      if(modelWait){
        const b=modelWait;modelWait=null
        res.once('close',b.go)
        b.started()
        await b.wait
        return
      }
      return send({choices:[{finish_reason:'stop',message:{role:'assistant',content:nextAnswer}}],
        usage:{prompt_tokens:10,completion_tokens:2,total_tokens:12}})
    }
    assert.equal(req.headers.authorization,undefined)
    if(req.url==='/get_image' || req.url==='/get_record'){
      reads.push([req.url,body])
      if(body.file==='wrong.png')return send({self_id:99,status:'ok',retcode:0,data:{base64:png}})
      if(failMedia)return send({status:'ok',retcode:0,data:{url:'https://not-used.invalid/',file:'local-fixture.png'}})
      const data=req.url==='/get_image'?{base64:png}:{file:'base64://'+wav.toString('base64')}
      return send({status:'ok',retcode:0,data})
    }
    assert.equal(req.url,'/send_private_msg')
    assert.equal(body.user_id,10);assert.equal(body.auto_escape,true)
    sends.push(body.message)
    return send({status:'ok',retcode:0,data:{message_id:9000+sends.length}})
  } catch(e){problem??=e;res.destroy()}
})
async function post(event){
  const res=await fetch(base+'/onebot/event',{method:'POST',headers:{'x-adapter-token':token,connection:'close'},
    body:JSON.stringify(event),signal:AbortSignal.timeout(5000)})
  assert.equal(res.status,200)
  const result=await res.json()
  if(problem)throw problem
  return result.delivered===true
}
const ask=(id,parts,user)=>post(message(id,parts,user))
const parsed=()=>JSON.parse(prompts.at(-1).at(-1).content)
try {
  mkdirSync(dataDir)
  for(const parts of [[pic],[audio],[quote(1),text('追问')]]){
    assert(admit(message(2,parts),{...c,inbound:undefined}).skipped)
    assert(admit(message(2,parts),{...c,sessionId:''}).skipped)
  }
  for(const parts of [[media('image','../RED.png')],[media('record','file:///record')],[media('image','base64://Untrusted')],
    [text('开头'),quote(1)],[quote(1),quote(2),text('重复')],[{type:'reply',data:{id:2,text:'伪造'}}],
    [pic,pic,pic,pic,pic],[audio,audio,audio],[pic,{type:'video',data:{file:'v'}}]])assert(admit(message(8,parts),c).skipped)
  const mutable=message(5,[structuredClone(pic)])
  const ticket=createInbox()(mutable,()=>c)
  assert(ticket.valid());mutable.message[0].data.file='DIFFERENT.png';assert(!ticket.valid())
  console.log('PASS closed defaults, scope, opaque references, segment caps, mutable event and forged replies')

  origin='http://127.0.0.1:'+await listen(bridge)
  const probe=createServer(),port=await listen(probe)
  await close(probe)
  base='http://127.0.0.1:'+port
  const cfg={version:1,dshRuntime:{enabled:true},dataDir,ports:{onebot:port},
    llm:{baseURL:origin+'/v1',model:'fixture',apiKeyEnv:'TEST_KEY'},channels:{onebot:c},
    persona:{ownerId:'demo',characterId:'demo',rolePrompt:'自然交谈'}}
  writeFileSync(configPath,JSON.stringify(cfg))
  const env={TEST_KEY:key,TEST_IN:token,TEST_OUT:origin}
  rt=createRuntime({configPath,env,vision,voice})
  assert.equal((await rt.start()).phase,'running')
  assert.deepEqual(rt.status().inbound,{quotes:true,images:'configured',records:'configured'})
  assert(!await ask(11,[pic],12))
  assert(!await post({...message(12,[{type:'at',data:{qq:'43'}},pic]),message_type:'group',sub_type:'normal',group_id:10}))
  assert(!await ask(13,[quote(555),pic,text('引用不存在')]))
  assert(!await ask(14,[pic,{type:'video',data:{file:'local'}}]))
  assert.equal(reads.length+prompts.length+sends.length,0)
  nextAnswer='我记得这句。'
  assert(await ask(15,'书柜在窗边'))
  nextAnswer='看到了。'
  assert(await ask(16,[quote(15),text('说的是这个吗')]))
  assert.deepEqual(parsed(),{引用:{来源:'对方之前说',原文:'书柜在窗边'},本次消息:[{文字:'说的是这个吗'}]})
  assert(await ask(17,[quote(9001),text('  你说'),pic,text('然后'),audio,text(' 对吗？  ')]))
  assert.deepEqual(parsed(),{引用:{来源:'你之前说',原文:'我记得这句。'},本次消息:[
    {文字:'你说'},{图片描述:'红色圆点'},{文字:'然后'},{语音转写:'海边风大'},{文字:' 对吗？'}]})
  assert.equal(prompts.at(-1).length,2)
  assert.deepEqual(reads,[['/get_image',{file:'RED.png'}],['/get_record',{file:'SOUND.amr',out_format:'mp3'}]])
  assert.equal(visionCalls[0].images[0].data,png);assert.deepEqual(hearing,[wav])
  assert(!await ask(17,[pic]))
  assert(!await ask(18,[quote(17),text('递归引用')]))
  assert.equal(reads.length,2)
  assert(await ask(19,'下一轮只聊风筝'))
  assert(!/红色圆点|海边风大|看到了|说的是这个吗|NEVER-TRUST|not-used/.test(JSON.stringify(prompts.at(-1))))
  assert(!JSON.stringify(prompts).includes('RED.png'))
  assert(!JSON.stringify(prompts).includes('SOUND.amr'))
  console.log('PASS DSH and HTTP bridge, both quote roles, ordered mixed text/image/speech, no recursive input or history carry-over')

  const dup=reads.length
  assert(await ask(40,[pic,pic,audio,audio]))
  assert.deepEqual(parsed().本次消息,[{图片描述:'红色圆点'},{图片描述:'红色圆点'},{语音转写:'海边风大'},{语音转写:'海边风大'}])
  assert.equal(reads.length,dup+2)
  assert.equal(visionCalls.length,2)
  assert.equal(hearing.length,2)
  const gate=modelWait=barrier(),draft=ask(41,[quote(15),text('这句是指哪里？')])
  await waitFor(gate)
  await post(recall(41))
  assert(!await draft)
  await Promise.race([gate.wait,sleep(2000,null,{ref:false}).then(()=>assert.fail('provider still connected'))])
  console.log('PASS repeated segments share one read and charge, recall also disconnects the embedded model request')
  const before=prompts.length
  assert(await ask(42,[media('image','wrong.png')]))
  assert.match(sends.at(-1),/没看清/)
  assert.equal(visionCalls.length,2)
  const preQuota=reads.length
  quota=0
  assert(await ask(20,[audio]))
  assert.match(sends.at(-1),/没听清/)
  assert.equal(rt.status().inbound.records,'missing')
  assert.equal(reads.length,preQuota)
  quota=3;failMedia=true
  assert(await ask(21,[pic]));assert.match(sends.at(-1),/没看清/)
  assert.equal(prompts.length,before)
  assert(await ask(22,[pic,text('顺便聊聊树叶')]))
  assert.deepEqual(parsed().本次消息,[{图片描述:null},{文字:'顺便聊聊树叶'}])
  failMedia=false
  const b=hold=barrier(),pending=ask(23,[quote(15),pic])
  await waitFor(b)
  // Withdrawing the other side of the pair must also stop the provider.
  await post(recall(9001));b.go()
  assert(!await pending)
  assert(!await ask(24,[quote(15),text('被撤回')]))
  assert(!await ask(44,[quote(9001),text('被撤回')]))
  assert.equal(prompts.length,before+1)
  assert(visionCalls.at(-1).signal.aborted)
  console.log('PASS empty quota, location-only result, partial text, source withdrawal during recognition, no late answer')
  await rt.stop()
  await rt.start()
  assert(!await ask(17,[pic]))
  assert(!await ask(25,[quote(19),text('重启前的内容')]))
  const during=hold=barrier(),first=ask(43,[pic,audio])
  await waitFor(during)
  const count=reads.length
  assert(!await ask(26,[pic,text('急停')]))
  during.go()
  assert(!await first)
  assert(visionCalls.at(-1).signal.aborted)
  assert.equal(rt.status().phase,'stopped')
  assert(!await ask(27,[pic]))
  assert.equal(reads.length,count)
  await rt.stop();rt=null
  for(const entry of readdirSync(dataDir,{recursive:true,withFileTypes:true})){
    if(!entry.isFile())continue
    const name=join(entry.parentPath,entry.name)
    const s=readFileSync(name).toString('utf8')
    assert(!/红色圆点|海边风大|RED\.png|SOUND\.amr|NEVER-TRUST|not-used|iVBORw0KGgo/.test(s),name)
  }
  console.log('PASS restart dedup and quote expiry, typed STOP before fetch, no media in runtime files')

  const dir=join(home,'second')
  mkdirSync(dir)
  c.allowReflection=true
  const live={...cfg,paths:{dataDir:dir,backupDir:dir,logsDir:dir},ports:{guardProxy:1,memoryd:1}}
  let source,blocked=false
  const mediaSource=async args=>{source=args;return Buffer.from(png,'base64')}
  adapter=createOneBotAdapterServer(live,{token,guardUrl:origin,sendUrl:origin,mediaSource,vision,voice,
    budgetBlocked:()=>blocked,inboundTimeoutMs:250})
  base='http://127.0.0.1:'+await listen(adapter.server)
  const late=hold=barrier()
  assert(await ask(30,[pic]))
  assert.match(sends.at(-1),/没看清/)
  assert(source.signal.aborted)
  assert.deepEqual(Object.keys(source).sort(),['file','kind','messageId','ownerId','selfId','signal'])
  assert.equal(source.messageId,'30')
  const sent=sends.length, generated=prompts.length
  late.go();await sleep(20)
  assert.equal(sends.length,sent)
  assert.equal(prompts.length,generated)
  blocked=true
  assert(!await ask(31,[pic]));blocked=false
  assert.equal(source.messageId,'30')
  const g=holdGate=barrier(),atGate=ask(32,[pic])
  await waitFor(g)
  await post(recall(32));g.go()
  assert(!await atGate)
  assert.equal(sends.length,sent)
  const r=hold=barrier(),changed=ask(33,[pic])
  await waitFor(r)
  c.revision='02';r.go()
  assert(!await changed)
  assert.equal(sends.length,sent)
  nextAnswer='[CQ:at,qq=all]'
  assert(!await ask(34,[pic]))
  assert.equal(sends.length,sent)
  assert.equal(adapter.orchestrator.ownerContext.reflection(),null)
  assert(!problem)
  console.log('PASS injected source, deadline and late completion, budget, send gate recall, revision changes and CQ rejection')
} finally {
  hold?.go();holdGate?.go()
  await rt?.stop()
  adapter?.dispose();await close(adapter?.server);await close(bridge)
  rmSync(home,{recursive:true,force:true})
}
