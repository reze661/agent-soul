// Synthetic inbox, scoped context and outbound gate. No socket or production data.
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root=process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../',import.meta.url))
const load=name=>import(pathToFileURL(join(root,'packages/channels/core-protocol',name+'.mjs')))
const {createInbox}=await load('ingress')
const {openPendingTurns,joinedInput}=await load('pending-turns')
const {SoulOrchestrator}=await load('index')
const c={enabled:true,deliveryEnabled:true,paused:false,backfill:false,revision:'one',sessionId:'demo',
  ownerId:'10',selfId:'42',allowedPrivateUsers:['10'],allowedGroups:['71'],allowOwnerContext:true,
  allowReflection:true,participantsInformed:true,allowModelProcessing:true}
const app=new SoulOrchestrator({channels:{onebot:c},ports:{},persona:{rolePrompt:'自然接话。'}},
  {guardUrl:'http://guard.invalid',memorydUrl:'http://store.invalid'})
const owner=app.ownerContext
let clock=Date.now(), serial=0
const now=()=>clock, pending=openPendingTurns(now)
const receive=createInbox({now,onRecall:key=>{pending.recall(key);owner.recall(key)}})
function input(text,{age=0,user=10,room=0,allow=true,expect=true}={}) {
  const controller=new AbortController()
  const e={post_type:'message',self_id:42,user_id:user,sender:{user_id:user},message_id:++serial,
    time:Math.floor((clock-age)/1000),message_type:'private',sub_type:'friend',message:text}
  if (room) Object.assign(e,{message_type:'group',sub_type:'normal',group_id:room,
    message:[{type:'at',data:{qq:42}},{type:'text',data:{text}}]})
  const t=receive(e,()=>c,()=>true,0,controller.signal)
  assert(t.valid())
  assert.equal(pending.start(t,controller,()=>allow),expect)
  return t
}
const recall=t=>receive({post_type:'notice',self_id:42,user_id:10,notice_type:'friend_recall',
  message_id:JSON.parse(t.key)[3]},()=>c)
const realFetch=globalThis.fetch
try {
  const prefix=input('我觉得，'), waiting=pending.settle(prefix)
  const complete=input('下雨天很舒服')
  await waiting
  assert(!prefix.valid() && complete.valid())
  assert.deepEqual(owner.begin(complete).history,[{role:'user',content:'我觉得，'}])
  pending.submit(complete)
  assert(owner.confirm(complete,'听雨声就很放松。',-1,complete.wasRecalled))
  pending.finish(complete)
  assert.deepEqual(owner.reflection().read().map(row=>row.text),['下雨天很舒服'])
  recall(prefix)
  assert.equal(owner.reflection(),null)
  const start=input('我跟你说'), tail=input('窗外有只小鸟')
  recall(start)
  assert(!tail.valid())
  const happy=input('好耶！')
  clock+=6000
  const icon=input('😄')
  assert(!happy.valid() && joinedInput(icon).text==='好耶！')
  pending.reset()
  const late=input('好耶！')
  clock+=6001
  const other=input('😄')
  assert(late.valid() && other.valid() && !joinedInput(other))
  pending.reset()
  console.log('PASS fragment and reaction joins, expiry, original-only reflection and recall of a prefix before or after delivery')

  for (const meta of ['不要发了是什么意思？','先别发了用英语怎么说？']) {
    const original=input('第一道问题')
    input(meta)
    assert(original.valid())
    pending.reset()
  }
  const withdrawn=input('第二道问题')
  input('先别发了，我想问猫奴是什么意思？')
  assert(!withdrawn.valid())
  pending.reset()
  const newer=input('这轮先聊春天')
  input('刚才说错了，改成冬天',{age:3000})
  assert(newer.valid(),'late event must not undo a newer draft')
  const group=input('先别发了',{room:71})
  assert(newer.valid() && group.valid())
  pending.submit(newer)
  input('我问的是夏天')
  assert(newer.valid() && group.valid(),'a submitted payload or another room cannot be cancelled')
  pending.reset()
  const old=input('旧会话里的一句')
  c.sessionId='new-session'
  input('更正一下，新会话的问题')
  assert(!old.valid() && !old.signal.aborted)
  pending.reset()
  const long=input('慢慢想')
  clock+=34000
  input('不用发了',{expect:false})
  assert(long.signal.aborted,'a late cancellation still matters before the 35s delivery deadline')
  const opening=input('其实我')
  const fixed=input('我刚才说错了，问点别的')
  assert(!opening.valid() && !joinedInput(fixed))
  pending.reset()
  console.log('PASS ordering, account scope, submitted payload, old session, late cancellation and no correction prefix')

  const greeting=input('',{room:71})
  input('你好',{room:71,user:11,expect:false})
  input('刚才说错了',{room:71,allow:false,expect:false})
  assert(greeting.valid())
  const question=input('最近怎么样',{room:71})
  assert(!greeting.valid() && question.valid())
  input('再问一句',{room:71,expect:false})
  pending.reset()
  const sent=input('',{room:71})
  pending.submit(sent)
  const real=input('想问你的正事',{room:71})
  assert(sent.valid() && real.valid())
  pending.reset()
  console.log('PASS only an admitted same-sender real question may replace a pending bare greeting')

  const draft=input('下午去看海')
  owner.begin(draft)
  const entered=Promise.withResolvers()
  let gateSignal
  globalThis.fetch=async(url,init)=>{
    if (url==='http://guard.invalid/v1/brain/stop') return Response.json({stopped:false})
    assert.equal(url,'http://guard.invalid/v1/brain/outbound-gate')
    gateSignal=init.signal
    entered.resolve()
    return new Promise(resolve=>gateSignal.addEventListener('abort',()=>resolve(Response.json({allowed:true})),{once:true}))
  }
  const check=app.permitDelivery(draft)
  await Promise.race([entered.promise,check.then(()=>assert.fail('gate not reached'))])
  const next=input('不是，下午去爬山')
  assert(gateSignal.aborted && !draft.valid() && next.valid())
  assert.equal(await check,false)
  assert(!owner.valid(draft) && !owner.reflection())
  assert.deepEqual(owner.begin(next).history,[])
  console.log('PASS correction during the asynchronous outbound gate invalidates the result, owner window and evidence')
} finally {
  globalThis.fetch=realFetch
  pending.reset()
  app.close()
}
