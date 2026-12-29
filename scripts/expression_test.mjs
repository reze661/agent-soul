// Local adapter, temporary synthetic pack, fake outbound transport and opaque
// mock bytes. No voice generation, private data, QQ or external network.
import assert from 'node:assert/strict'
import { mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOneBotAdapterServer } from '../packages/channels/onebot-qq/server.mjs'
import { createInbox } from '../packages/channels/core-protocol/ingress.mjs'
import { profileBinding } from '../packages/persona/profile.mjs'
import { readPack,imageOf,digest } from '../packages/expression/pack.mjs'
import { OwnerExpression } from '../packages/expression/owner.mjs'
import { intent,interpret,stripForSpeech,rank } from '../packages/expression/rules.mjs'
import { reviewSticker } from '../packages/expression/review.mjs'
import { stagePack } from '../packages/expression/stage.mjs'
import { styleHint } from '../packages/expression/style.mjs'

const dir=mkdtempSync(join(tmpdir(),'expression-'))
process.env.HOME=process.env.USERPROFILE=dir
const c={enabled:true,ownerId:'10',selfId:'2',sessionId:'one',revision:'1',allowOwnerContext:true,allowReflection:true,
  paused:false,backfill:false,deliveryEnabled:true,participantsInformed:true,allowModelProcessing:true,
  allowedPrivateUsers:['10'],allowedGroups:['10','11'],expression:{enabled:true,packDir:dir,voice:'sometimes'}}
const cfg={channels:{onebot:c},ports:{guardProxy:1,memoryd:2},persona:{rolePrompt:'PRIVATE',publicPrompt:'PUBLIC'},
  paths:{logsDir:dir,dataDir:dir,backupDir:dir,memorydDb:join(dir,'empty.db')}}
const realFetch=globalThis.fetch, sent=[], prompts=[], spoken=[]
let stopped=false, allowed=true, missing=false, answer='', hook=null, seq=0, next=500, clock=Date.now()
const privateEvent=(message,id=++seq)=>({post_type:'message',message_type:'private',sub_type:'friend',self_id:2,user_id:10,
  sender:{user_id:10},message_id:id,time:Math.floor(clock/1000),message})
const groupEvent=q=>({...privateEvent([{type:'at',data:{qq:2}},{type:'text',data:{text:q}}]),message_type:'group',group_id:10,sub_type:'normal'})
const recall=id=>({post_type:'notice',notice_type:'friend_recall',self_id:2,user_id:10,message_id:id})
const blob=Buffer.from('opaque test fixture')
const voice={readyFor:k=>k==='tts',getConfig:()=>({speak:'sometimes'}),quotaLeft:()=>1,
  synthesize:async s=>{spoken.push(s);return hook?hook():blob}}
const asset=(mood,tag)=>{
  const bytes=Buffer.from('GIF89a'+mood)
  const id=digest(bytes), file=id+'.gif'
  writeFileSync(join(dir,file),bytes)
  return {id,file,mood,tags:[tag],avoid:[]}
}
const happy=asset('happy','开心'),smile=asset('ironic','假笑'),laugh=asset('laugh','笑哭'),sad=asset('sad','委屈')
const items=[happy,smile,laugh,sad]
const path=join(dir,'reviewed.json'), edits=join(dir,'corrections.json')
const save=list=>writeFileSync(path,JSON.stringify({schema:1,binding:profileBinding(c),items:list}))
const adapter=createOneBotAdapterServer(cfg,{token:'fixture',sendUrl:'http://fixture.invalid',voice})
const {server,orchestrator}=adapter
try {
  save(items)
  const pack=readPack(c)
  assert.equal(pack.items.length,4)
  const review=join(dir,'labels.json'), stage=join(dir,'candidate')
  writeFileSync(join(dir,'pack.json'),JSON.stringify({items:[...items,{...happy,id:digest('miss'),file:'missing.gif'}]}))
  const labels=Object.fromEntries(items.map(i=>[i.id,{...i,hold:i===sad}]))
  labels[digest('miss')]=happy
  writeFileSync(review,JSON.stringify({version:1,labels}))
  assert.deepEqual(stagePack(c,dir,review,stage),{total:5,reviewed:4,staged:3,skipped:2})
  assert.throws(()=>stagePack(c,dir,review,stage))
  assert.throws(()=>stagePack(c,dir,review,join(process.cwd(),'never-stage-here')))
  assert.equal(readPack({...c,expression:{packDir:stage}}).items.length,3)
  assert.throws(()=>readPack({...c,ownerId:'11'}))
  assert.throws(()=>readPack({...c,selfId:'3'}))
  save([{...happy,file:'../outside.gif'}])
  assert.throws(()=>readPack(c))
  save(items)
  for(const [s,mood] of [['真心开心','happy'],['假笑','ironic'],['笑到飙泪','laugh'],['委屈','sad']])
    assert.equal(rank(items,'来张'+s+'表情包',[],true)[0]?.mood,mood)
  const mock=Buffer.from('89504e470d0a1a0a','hex')
  const vision=async()=>JSON.stringify({confidence:0.95,ambiguous:false,intent:'笑哭',emotion:'好笑',direction:'自身',visual:'DO NOT STORE'})
  assert.equal((await reviewSticker(mock,{vision})).status,'unavailable')
  const candidate=await reviewSticker(mock,{vision,allowVision:true})
  assert.equal(candidate.status,'candidate')
  assert(!JSON.stringify(candidate).includes('DO NOT STORE'))
  assert.equal((await reviewSticker(mock,{allowVision:true,vision:()=>new Promise(()=>{}),timeoutMs:5})).status,'hold')
  assert.equal((await reviewSticker(mock,{allowVision:true,vision:async()=>'{bad'})).status,'hold')
  assert.equal((await reviewSticker(Buffer.from('GIF89a'),{vision,allowVision:true})).status,'hold')
  const parse=x=>interpret(JSON.stringify({confidence:0.93,ambiguous:false,intent:'假笑',emotion:'反讽',...x}))
  assert(parse({}))
  for(const v of [{emotion:'开心'},{ambiguous:true},{confidence:0.79},{intent:'敲头',emotion:'调皮'},
     {direction:'不确定'},{intent:'大笑',emotion:'伤心'},{intent:'拥抱',emotion:'嘲笑'},{avoid:['反讽']}])assert.equal(parse(v),null)
  assert.equal(stripForSpeech('晚安[比心] [图片] [1] [注]').text,'晚安 [1] [注]')
  assert.equal(styleHint('我好难过',null,[]),'')
  assert.match(styleHint('哈哈哈',null,[{assistant:'那你呢？'},{assistant:'然后呢？'}]),/连问/)
  assert.match(styleHint('我跟你说',null,[]),/没说完/)
  assert.equal(intent('我想听听你的意见').voiceAsked,false)
  console.log('PASS verified pack, path and identity checks, meaning conflicts, speech cleanup, style hints')

  const now=()=>clock, inbox=createInbox({now}), state=new OwnerExpression(cfg,voice,now)
  const turn=q=>inbox(privateEvent(q),()=>c)
  const plan=q=>state.plan(turn(q))
  assert(!plan('我在开会，先别发语音').voice)
  assert(!plan('来条语音').voice)
  assert(!plan('他说“下课了”').voice)
  assert(!plan('想听你的声音').voice)
  plan('我下课了')
  assert(plan('来条语音').voice)
  plan('我在图书馆')
  clock+=30*60000
  assert(plan('来条语音').voice)
  for (const q of ['我朋友说来条语音','我在上自习，来条语音','手机没法外放','只是想听听你的观点','语音功能怎么设置'])
    assert(!plan(q).voice)
  assert(!plan('我很难过，想看个表情包').pick)
  assert(!plan('只发文字，来个表情包').pick)
  assert(!plan('我朋友说来个假笑表情包').pick)
  const capability=plan('你有新表情包吗')
  assert.match(capability.hint,/4 张/)
  assert(!capability.pick)
  const ts=turn('来个笑哭的表情包')
  const pick=state.plan(ts)
  assert(pick.pick)
  const planned=await state.render(ts,'[贴图]')
  const img=join(dir,laugh.file), original=readFileSync(img)
  writeFileSync(img,'changed')
  assert(!imageOf(pack,laugh))
  assert.equal(state.finish(ts,planned).kind,'text')
  writeFileSync(img,original)
  state.confirmed(ts,planned,301)
  assert(!plan('哈哈哈哈').pick)
  plan('可以发语音了')
  const tv=turn('想听你的声音')
  assert(state.plan(tv).voice)
  state.confirmed(tv,{kind:'voice'},302)
  clock+=3*60000
  assert(!plan('我终于拿到驾照了').voice)
  assert(plan('来条语音').voice)
  clock+=13*60000
  assert(plan('我终于拿到驾照了').voice)
  console.log('PASS quiet window, explicit release, opt-outs, cooldowns, reported speech and changed image')

  clock=Date.now()
  globalThis.fetch=async(url,opt={})=>{
    const route=new URL(url).pathname
    if(route==='/v1/brain/stop')return Response.json({stopped})
    if(route==='/v1/brain/outbound-gate')return Response.json({allowed})
    if(route==='/v1/chat/completions'){
      prompts.push(JSON.parse(opt.body).messages)
      return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:answer}}]})
    }
    assert(['/send_private_msg','/send_group_msg'].includes(route))
    sent.push(JSON.parse(opt.body))
    return Response.json({status:'ok',retcode:0,data:missing?{}:{message_id:next++}})
  }
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const post=async e=>{
    const r=await realFetch('http://127.0.0.1:'+server.address().port+'/onebot/event',{
      method:'POST',headers:{'x-adapter-token':'fixture'},body:JSON.stringify(e),signal:AbortSignal.timeout(4000)})
    return r.json()
  }
  const send=async(q,a)=>{answer=a;return post(privateEvent(q))}
  const last=()=>sent.at(-1).message
  assert((await send('发张假笑的表情包','嘿嘿[贴图]')).delivered)
  const stickerReceipt=next-1
  assert.equal(last()[0].data.text,'嘿嘿')
  assert.equal(last()[1].type,'image')
  assert.equal(last()[1].data.file,imageOf(pack,smile).data.file)
  assert(!JSON.stringify(prompts.at(-1)).includes('base64://'))
  const before=prompts.length
  assert((await send('这张图是笑哭','unused')).delivered)
  assert.equal(prompts.length,before)
  assert.equal(readPack(c).items.find(x=>x.id===smile.id).mood,'laugh')
  assert.equal(orchestrator.ownerContext.reflection().read().length,1)
  assert(!readFileSync(edits,'utf8').includes('这张图'))
  const correctionReceipt=next-1
  await post(recall(correctionReceipt))
  assert.equal(readPack(c).items.find(x=>x.id===smile.id).mood,'ironic')
  assert((await send('这张图别再用了','unused')).delivered)
  assert(!readPack(c).items.find(x=>x.id===smile.id))
  assert((await send('这张图恢复默认','unused')).delivered)
  assert.equal(readPack(c).items.length,4)
  await post(recall(stickerReceipt))
  assert.equal(readPack(c).edits.length,0)
  assert((await send('这张图是笑哭','unused')).delivered)
  assert.match(last(),/没认准/)
  missing=true
  const n=sent.length
  assert(!(await send('来张假笑表情包','[贴图]')).delivered)
  assert.equal(sent.length,n+1)
  missing=false
  assert((await send('这张图是开心','unused')).delivered)
  assert.match(last(),/没认准/)
  console.log('PASS OneBot image payload, label correction, hold, restore, recall, missing receipt and no retry')

  const quoted=(id,text)=>privateEvent([{type:'reply',data:{id}},{type:'text',data:{text}}])
  assert((await send('来张假笑表情包','[贴图]')).delivered)
  const older=next-1
  assert((await send('来张开心表情包','[贴图]')).delivered)
  const newer=next-1
  const modelCount=prompts.length
  assert(!(await post(quoted(older,'请发语音'))).delivered)
  assert(!(await post(quoted(8888,'这张是委屈'))).delivered)
  assert((await post(quoted(older,'这张是委屈'))).delivered)
  const mood=id=>readPack(c).items.find(x=>x.id===id).mood
  assert.equal(mood(smile.id),'sad')
  assert.equal(mood(happy.id),'happy')
  await post(recall(older))
  assert.equal(mood(smile.id),'ironic')
  assert(!(await post(quoted(older,'这张是开心'))).delivered)
  assert((await post(quoted(newer,'这张是笑哭'))).delivered)
  assert.equal(mood(happy.id),'laugh')
  assert.equal(prompts.length,modelCount)
  c.sessionId='second'
  assert(!(await post(quoted(newer,'这张是委屈'))).delivered)
  await post(recall(newer))
  assert.equal(mood(happy.id),'happy')
  console.log('PASS quoted edits only for a confirmed, unrecalled image within this owner session')
  assert((await send('发条语音','[语音]加油呀[比心]')).delivered)
  assert.equal(spoken.at(-1),'加油呀')
  assert.equal(last()[0].type,'record')
  assert.equal(last()[0].data.file,'base64://'+blob.toString('base64'))
  hook=()=>null
  assert((await send('想听你的声音','[语音]好哦')).delivered)
  assert.equal(last(),'好哦')
  hook=null
  const count=spoken.length
  assert((await send('在开会，先别发语音','[语音]知道啦')).delivered)
  assert.equal(last(),'知道啦')
  assert((await send('发条语音','[语音]嗯')).delivered)
  assert.equal(last(),'嗯')
  assert.equal(spoken.length,count)
  await send('散会了','好')
  assert((await send('想听你的声音','[语音]你好[贴图]')).delivered)
  assert.equal(last(),'你好')
  assert.equal(spoken.length,count)
  answer='[语音]不该发'
  assert(!(await post({...groupEvent('来条语音'),group_id:11})).delivered)
  assert(!JSON.stringify(prompts.at(-1)).includes('PRIVATE'))
  assert.equal(spoken.length,count)
  answer='好呀'
  assert((await post(groupEvent('你好'))).delivered)
  assert.equal(sent.at(-1).group_id,10)
  assert.equal(last(),'好呀')
  assert(!JSON.stringify(prompts.at(-1)).includes('贴图'))
  console.log('PASS opaque voice transport, fallback, mixed markers, group isolation and text-only delivery')

  const pause=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
  const pending=pause(), resumed=pause()
  hook=async()=>{pending.resolve();await resumed.promise;return blob}
  const first=send('来条语音','[语音]好呀')
  await pending.promise
  const muted=privateEvent('先别发语音，我在开会')
  answer='好的'
  const observed=pause(), coordinator=orchestrator.ownerContext.expression
  const observe=coordinator.observe.bind(coordinator)
  coordinator.observe=t=>{observe(t);if (t.event.text===muted.message) observed.resolve()}
  const second=post(muted)
  await observed.promise
  resumed.resolve()
  assert((await first).delivered)
  assert((await second).delivered)
  assert.deepEqual(sent.slice(-2).map(x=>x.message),['好呀','好的'])
  hook=null
  await send('散会了','嗯')
  const beforeCancel=sent.length
  // A media opt-out above preserves text. A cancellation during synthesis
  // retires the entire unsent draft even when the provider returns late.
  const delayed=pause(), started=pause()
  hook=async()=>{started.resolve();await delayed.promise;return blob}
  const retired=send('来条语音','[语音]现在出发')
  await Promise.race([started.promise,retired.then(()=>assert.fail('no voice preparation'))])
  try {
    assert(!(await post(privateEvent('先别发了'))).delivered)
    assert(!(await retired).delivered)
    assert.equal(sent.length,beforeCancel)
  } finally {delayed.resolve()}
  hook=async()=>{await post(recall(seq));return blob}
  assert(!(await send('发条语音','[语音]好呀')).delivered)
  assert.equal(sent.length,beforeCancel)
  hook=async()=>{c.sessionId='rotated';return blob}
  assert(!(await send('来条语音','[语音]好呀')).delivered)
  assert.equal(sent.length,beforeCancel)
  hook=async()=>{stopped=true;return blob}
  assert(!(await send('来条语音','[语音]好呀')).delivered)
  assert.equal(sent.length,beforeCancel)
  stopped=false
  hook=null
  c.expression.enabled=false
  assert((await send('发张表情包','普通文字[贴图]')).delivered)
  assert.equal(last(),'普通文字')
  allowed=false
  assert(!(await send('再发一张','文字')).delivered)
  assert.equal(last(),'普通文字')
  assert(existsSync(edits))
  console.log('PASS later mute during preparation, recall, session rotation, STOP, disabled routing, closed outbound gate')
} finally {
  globalThis.fetch=realFetch
  if (server.listening) await new Promise(resolve=>server.close(resolve))
  rmSync(dir,{recursive:true,force:true})
}
