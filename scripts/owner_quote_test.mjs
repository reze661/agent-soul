// Synthetic OneBot events and a temporary profile. No archive, database or network.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root=process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../',import.meta.url))
const load=name=>import(pathToFileURL(join(root,'packages',name+'.mjs')))
const {createInbox}=await load('channels/core-protocol/ingress')
const {OwnerContext}=await load('channels/core-protocol/owner-context')
const {openPendingTurns}=await load('channels/core-protocol/pending-turns')
const {profileBinding}=await load('persona/profile')

function fixture(options={},store=null,expression=null) {
  let clock=Date.UTC(2026,0,1), seq=5000
  const now=()=>clock
  const c={enabled:true,paused:false,backfill:false,deliveryEnabled:true,allowOwnerContext:true,
    selfId:'42',ownerId:'10',allowedPrivateUsers:['10'],revision:'one',sessionId:'demo',
    inbound:{quotes:true},...options}
  const ctx=new OwnerContext({channels:{onebot:c}},store,now,expression)
  const receive=createInbox({now,onRecall:key=>ctx.recall(key)})
  const input=(id,message,signal)=>receive({post_type:'message',message_type:'private',sub_type:'friend',
    self_id:c.selfId,user_id:c.ownerId,sender:{user_id:c.ownerId},message_id:id,time:Math.floor(clock/1000),
    message},()=>c,()=>true,0,signal)
  const recall=id=>receive({post_type:'notice',notice_type:'friend_recall',self_id:c.selfId,
    user_id:c.ownerId,message_id:id},()=>c)
  function confirm(t,receipt,reply='回应'+receipt) {
    ctx.begin(t)
    return ctx.confirm(t,reply,receipt,t.wasRecalled)
  }
  function pair(id=1,receipt=-id,text='问题'+id,reply) {
    const t=input(id,text)
    assert(confirm(t,receipt,reply))
    return t
  }
  function quote(ref,id=++seq,signal) {
    const t=input(id,[{type:'reply',data:{id:ref}},{type:'text',data:{text:'这句呢？'}}],signal)
    assert.equal(t.replyRef,String(ref))
    return t
  }
  return {c,ctx,now,input,recall,confirm,pair,quote,lookup:ref=>ctx.reference(quote(ref)),tick:ms=>{clock+=ms}}
}

{
  const f=fixture({expression:{enabled:true,packDir:'synthetic'}})
  const t=f.input(1,'先看看这行')
  f.ctx.begin(t)
  assert.equal(f.lookup(1),null)
  assert(f.ctx.confirm(t,'已看过',-1,t.wasRecalled))
  const q=f.quote(-1)
  assert.equal(q.correctionRef,'-1')
  for (const [ref,role,text] of [[1,'user','先看看这行'],['-1','assistant','已看过']]) {
    const source=f.lookup(ref)
    assert.deepEqual([source.role,source.text,source.valid()],[role,text,true])
  }
  const self=f.input(-1,[{type:'reply',data:{id:-1}},{type:'text',data:{text:'这句呢？'}}])
  for (const invalid of [null,t,{...q},self]) assert.equal(f.ctx.reference(invalid),null)
  for (const other of [{sessionId:'other'},{revision:'other'},{selfId:'43'},{ownerId:'11',allowedPrivateUsers:['11']}]) {
    const foreign=fixture({...f.c,...other}).quote(-1)
    assert(foreign.valid())
    assert.equal(f.ctx.reference(foreign),null)
  }
  assert.equal(f.lookup(888),null)
  const controller=new AbortController(), turn=f.quote(1,222,controller.signal)
  const held=f.ctx.reference(turn)
  controller.abort()
  assert(!held.valid())
  assert.equal(f.ctx.reference(turn),null)
}
{
  const f=fixture()
  f.pair(1,1)
  assert.equal(f.lookup(1),null)
  f.pair(2,3)
  const held=f.lookup(3)
  f.pair(3,4)
  assert(!held.valid())
  assert.equal(f.lookup(3),null)
  f.pair(5,6)
  const reused=f.lookup(6)
  assert(!f.confirm(f.input(7,'又一条'),6))
  assert(!reused.valid())
  assert.equal(f.lookup(6),null)
  const local=fixture({},null,{plan:()=>({local:'已处理'})})
  local.pair()
  assert.equal(local.lookup(1),null)
  assert.equal(local.lookup(-1),null)
}
{
  const f=fixture({expression:{enabled:true,packDir:'fixture'}})
  const t=f.input(11,'图片发来看看')
  f.ctx.begin(t)
  assert(f.ctx.confirm(t,'（发了表情）',-11,t.wasRecalled,false))
  assert.equal(f.lookup(-11),null)
  assert.equal(f.lookup(11).role,'user')
  const pending=openPendingTurns(f.now), ctl=new AbortController()
  const q=f.quote(11,122,ctl.signal)
  assert(q.correctionRef && q.replyRef)
  assert(pending.start(q,ctl,()=>true,false))
  assert(!pending.start(f.input(123,'别回了'),new AbortController(),()=>true,false))
  assert(ctl.signal.aborted)
}
{
  const f=fixture(), limit='甲'.repeat(900)
  f.pair(1,-1,limit+'乙',limit)
  f.pair(2,-2,limit,limit+'乙')
  for (const ref of [1,-2]) assert.equal(f.lookup(ref),null)
  for (const ref of [2,-1]) assert.equal(f.lookup(ref).text,limit)
}
console.log('PASS confirmed roles, genuine tickets, identity, sticker coexistence, ambiguous IDs, controls and truncation')

for (const id of [1,-1,2,-2]) {
  const f=fixture()
  f.pair(); f.pair(2)
  const held=f.lookup(-2)
  f.recall(id)
  assert(!held.valid())
  assert.equal(f.lookup(-2),null)
}
{
  const f=fixture(), pending=openPendingTurns(f.now)
  const first=f.input(1,'我觉得，'), last=f.input(2,'天气很不错')
  for (const t of [first,last]) assert(pending.start(t,new AbortController(),()=>true))
  assert(f.confirm(last,-2))
  assert.equal(f.lookup(1),null)
  const held=f.lookup(-2)
  f.recall(1)
  assert(!held.valid())
  pending.reset()
}
{
  let retained=true, reads=0
  const f=fixture({readOwnerStore:true},{read:()=>{
    reads++
    return {memories:[],plans:[],valid:()=>true,retained:()=>retained}
  }})
  f.pair()
  const held=f.lookup(-1)
  retained=false
  assert(!held.valid())
  assert.equal(f.lookup(1),null)
  assert.equal(reads,1)
}
{
  const f=fixture()
  f.pair()
  const held=f.lookup(-1)
  const source=f.ctx.initiativeSource(f.pair(2))
  assert(source.remember('临时跟进',-1,()=>true))
  assert(!held.valid())
  assert.equal(f.lookup(-1),null)
  f.pair(3)
  const dependent=f.lookup(-3)
  f.recall(-1)
  assert(!dependent.valid())
}
console.log('PASS recalls on either side, ancestors, joined inputs and revoked evidence without new retrieval')

{
  const f=fixture()
  f.pair()
  const held=f.lookup(1)
  for (let i=2;i<=4;i++) f.pair(i)
  assert(held.valid())
  f.pair(5)
  assert(!held.valid())
  assert.equal(f.lookup(1),null)
  assert(f.lookup(2).valid())
}
{
  const f=fixture()
  f.pair()
  f.tick(20*60*1000-1)
  const held=f.lookup(-1)
  assert(held.valid())
  f.tick(1)
  assert(!held.valid())
  assert.equal(f.lookup(-1),null)
}
for (const delta of [-1,35000]) {
  const f=fixture()
  f.pair()
  const held=f.lookup(-1)
  f.tick(delta)
  assert(!held.valid())
}
for (const change of [{sessionId:'next'},{revision:'next'},{ownerId:'11'},{selfId:'43'},
    {paused:true},{allowOwnerContext:false},{allowedPrivateUsers:[]},{deliveryEnabled:false},
    {inbound:{quotes:false}},{inbound:{quotes:true,images:true}}]) {
  const f=fixture(), before=structuredClone(f.c)
  f.pair()
  const held=f.lookup(1)
  Object.assign(f.c,change)
  assert(!held.valid())
  Object.assign(f.c,before)
  assert(!held.valid())
  assert.equal(f.lookup(1),null)
}
const dir=mkdtempSync(join(tmpdir(),'owner-quote-'))
try {
  const path=join(dir,'synthetic.json'), f=fixture({ownerProfilePath:path})
  const save=ownerCard=>writeFileSync(path,JSON.stringify({schema:1,binding:profileBinding(f.c),ownerCard}))
  save('临时角色一')
  f.pair()
  const held=f.lookup(1)
  save('临时角色二')
  assert(!held.valid())
  assert.equal(f.lookup(1),null)
  f.ctx.reset()
} finally { rmSync(dir,{recursive:true,force:true}) }
console.log('PASS four-turn and twenty-minute windows, identity, permissions, inbound settings and profile rotation')
