// Synthetic events only. Real loopback adapter, mocked guard, memory and transport.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInbox, admit } from '../packages/channels/core-protocol/ingress.mjs'
import { SoulOrchestrator } from '../packages/channels/core-protocol/index.mjs'
import { createOneBotAdapterServer } from '../packages/channels/onebot-qq/server.mjs'
const home = mkdtempSync(join(tmpdir(), 'soul-ingress-'))
process.env.HOME=process.env.USERPROFILE=home
const conf = { enabled: true, sessionId:'case-one', allowReflection:true, selfId: '2', ownerId: '10', allowedPrivateUsers: ['10'], allowedGroups: ['10','11','12','13','14','15','16','17','18','19','20'],
  participantsInformed: true, allowModelProcessing: true, allowOwnerContext: true, backfill: false,
  paused: false, revision: 'a', deliveryEnabled: true }
const cfg = { paths: { dataDir: home, logsDir: home, backupDir: home }, channels: { onebot: conf },
  persona: { ownerId:'local-owner', rolePrompt: 'PRIVATE-CANARY' }, ports: { onebot: 1 }, p2:{enabled:true} }
const at = { type:'at', data:{qq:'2'} }, say = text => ({type:'text',data:{text}})
const event = (n, extra = {}) => ({post_type:'message', message_type:'group', sub_type:'normal', group_id:10,
  self_id:2, user_id:3, sender:{user_id:3, nickname:'PRIVATE-NAME'}, message_id:n, time:Math.floor(Date.now()/1000),
  message:[at,say('今天天气如何')], ...extra})
const dm = n => event(n, {message_type:'private', sub_type:'friend', group_id:undefined, user_id:10,
  sender:{user_id:10}, message:'我的约定'})
const recall = (n, group=10) => ({post_type:'notice',notice_type:'group_recall', self_id:2,group_id:group,message_id:n})
for (const change of [{allowedGroups:[]},{allowedGroups:null},{enabled:false},{paused:true},{participantsInformed:false},
  {allowModelProcessing:false},{selfId:''},{backfill:true},{revision:''},{selfId:'3'}]) assert(admit(event(1),{...conf,...change}).skipped)
for (const change of [{ownerId:'4'},{allowedPrivateUsers:[]},{allowOwnerContext:false}]) assert(admit(dm(1),{...conf,...change}).skipped)
for (const bad of [{message:[say('@2')]},{message:[at,at]},{message:[at,say('密码')]},{user_id:2},
  {sender:{user_id:4}},{self_id:4},{message:[at,{type:'image'}]},{message_id:0},{message:[at,say('\u200b')]},
  {message:'[CQ:at,qq=2]'},{reply_id:1},{anonymous:{}},{message_type:'unknown'},{sub_type:'notice'},
  {time:0},{time:null},{time:Date.now()},{message:[at,say('x'.repeat(501))]}]) assert(admit(event(1,bad),conf).skipped)
let clock = Date.now()
const inbox = createInbox({now:()=>clock,capacity:2})
const read = () => conf
const ticket = inbox(event(-1),read)
assert(ticket.valid())
assert(inbox(event(-1),read).skipped)
assert(inbox(dm(-1),read).valid())
assert(inbox(event(-2),read).skipped)
inbox(recall(-1,11),read)
assert(ticket.valid())
clock += 35000
assert(!ticket.valid())
console.log('PASS policy defaults, identity, text segments, room/DM separation, stale events, capacity and expiry')

let stopped=false, failStop=false, noReceipt=false, denyGate=false, reply='晴呀', hook=null, sendHook=null
let holdReceipt=null
const realFetch=globalThis.fetch
const calls=[], sends=[], writes=[], history=[], prompts=[], reads=[]
const archive={append:async x=>{writes.push(x);history.push({is_self:x.isSelf,content:x.content})},
  recent:id=>{reads.push(id);return [...history]}}
const options={archive, memorydUrl:'http://memory.invalid', guardUrl:'http://guard.invalid'}
const app = new SoulOrchestrator(cfg,options)
const {server} = createOneBotAdapterServer(cfg,{orchestrator:app,token:'fixture',sendUrl:'http://send.invalid'})
const http = async e => {
  const r=await realFetch('http://127.0.0.1:'+server.address().port+'/onebot/event',{
    method:'POST', headers:{'x-adapter-token':'fixture'}, body:JSON.stringify(e),signal:AbortSignal.timeout(5000)})
  assert.equal(r.status,200)
  return r.json()
}
globalThis.fetch=async (url,opt={})=>{
  const u=new URL(url), body=opt.body && JSON.parse(opt.body)
  calls.push(u.pathname)
  if (u.hostname==='memory.invalid') {
    if(u.pathname==='/recall') assert.equal(body.ownerId,'local-owner')
    return Response.json({text:'PRIVATE-HINT',blocks:[{title:'core',content:'PRIVATE-BLOCK'}], hits:[]})
  }
  if (u.hostname==='send.invalid') {
    sends.push(body)
    if(holdReceipt) await holdReceipt()
    return Response.json(noReceipt ? {status:'ok',retcode:0,data:{}} : {status:'ok',retcode:0,data:{message_id:-9}})
  }
  assert.equal(u.hostname,'guard.invalid')
  if (u.pathname==='/v1/brain/stop') return Response.json(failStop ? {} : {stopped})
  if (u.pathname==='/v1/brain/outbound-gate') {
    if(sendHook) await sendHook()
    return Response.json({allowed:!denyGate})
  }
  assert.equal(u.pathname,'/v1/chat/completions')
  prompts.push(body.messages)
  if(hook) await hook()
  return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:reply}}]})
}
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const local = text=>app.handle({channel:'webui',channelId:'webui:local',userId:'local-owner',text})
  stopped=true
  assert.equal((await local('blocked')).mode,'stopped')
  assert(!(await http(event(1,{group_id:19}))).delivered)
  stopped=false;failStop=true
  assert(!(await http(dm(2))).delivered)
  failStop=false
  assert.deepEqual([...new Set(calls)],['/v1/brain/stop'])
  assert.equal(sends.length+reads.length+writes.length,0)
  const forged=await app.handle(admit(dm(3),conf).event)
  assert(!forged.ok)
  const rogue = createInbox()(dm(3),()=>({...conf,ownerId:'10'}))
  conf.ownerId='11'
  assert(!(await app.handle(rogue.event,rogue)).ok)
  conf.ownerId='10'
  calls.length=0
  conf.deliveryEnabled=false
  assert.equal((await http(event(4))).skipped,'preview_only')
  conf.deliveryEnabled=true
  assert.equal(calls.length,0)
  assert((await http(event(-5))).delivered)
  assert.equal(prompts[0].length,2)
  assert(!JSON.stringify(prompts[0]).includes('PRIVATE'))
  assert.deepEqual([...new Set(calls)],['/v1/brain/stop','/v1/chat/completions','/v1/brain/outbound-gate','/send_group_msg'])
  assert.deepEqual(sends[0],{group_id:10,message:'晴呀',auto_escape:true})
  // Keep unrelated gating cases in separate rooms so pacing cannot mask a failed gate.
  assert((await http(event(6,{group_id:11,message:[at]}))).delivered)
  assert.equal(prompts.length,1)
  assert((await http(dm(-5))).delivered)
  assert(JSON.stringify(prompts[1]).includes('PRIVATE-CANARY'))
  assert.equal(sends.at(-1).user_id,10)
  assert.equal(reads.length+writes.length,0)
  const snapshot=app.ownerContext.reflection()
  assert.deepEqual(snapshot.read().map(r=>r.text),['我的约定'])
  assert(!calls.includes('/recall'))
  assert.equal((await http({post_type:'notice',notice_type:'friend_recall',self_id:2,user_id:10,message_id:-9})).skipped,'recall')
  assert(!snapshot.valid());assert.equal(app.ownerContext.reflection(),null)
  console.log('PASS STOP and guard failure, explicit owner, no group reads, no QQ writes, bare mention, separate message keys')
  await http(recall(7))
  assert(!(await http(event(7))).delivered)
  hook=()=>http(recall(8,12))
  assert(!(await http(event(8,{group_id:12}))).delivered)
  hook=()=>{conf.revision='b'}
  assert(!(await http(event(9,{group_id:13}))).delivered)
  hook=()=>{stopped=true}
  assert(!(await http(event(10,{group_id:14}))).delivered)
  hook=null;stopped=false
  sendHook=()=>http(recall(11,15))
  assert(!(await http(event(11,{group_id:15}))).delivered)
  sendHook=null
  denyGate=true
  assert(!(await http(event(12,{group_id:16}))).delivered)
  denyGate=false
  reply='[CQ:at,qq=3]'
  assert(!(await http(event(13,{group_id:17}))).delivered)
  reply='正常回答'
  assert.equal(sends.length,3)
  noReceipt=true
  assert.equal((await http(event(14,{group_id:18}))).delivered,false)
  assert(!(await http(event(14,{group_id:18}))).delivered)
  assert.equal(sends.length,4)
  assert.equal(reads.length+writes.length,0)
  console.log('PASS recall before input, during generation and at send, policy rotation, STOP, invalid reply, missing receipt and no retries')
  noReceipt=false
  let release,entered
  const wait = new Promise(resolve=>{release=resolve})
  const ready = new Promise(resolve=>{entered=resolve})
  holdReceipt=async()=>{entered();await wait}
  const one=http(dm(21))
  await Promise.race([ready,one.then(()=>assert.fail('no first delivery'))])
  const before=prompts.length
  const two=http(dm(22)),three=http(dm(23))
  try {
    // A concurrent recall bypasses the queue. It also supplies a loopback
    // barrier without relying on arbitrary sleeps or synchronous mocks.
    assert.equal((await http({post_type:'notice',notice_type:'friend_recall',user_id:10,self_id:2,message_id:22})).skipped,'recall')
    assert.equal(prompts.length,before)
  } finally {holdReceipt=null;release()}
  const results=await Promise.all([one,two,three])
  assert.deepEqual(results.map(x=>x.delivered),[true,false,true])
  assert.equal(prompts.length,before+1)
  console.log('PASS same-conversation receipt order and cancellation while queued')
  const first=prompts.length
  await Promise.all([local('first'),local('second')])
  assert.deepEqual(prompts.slice(first).map(p=>p.at(-1).content),['first','second'])
  assert.deepEqual(writes.map(x=>x.content),['first',reply,'second',reply])
  assert.deepEqual(prompts.at(-1).slice(1).map(m=>m.content),['first',reply,'second'])
  console.log('PASS overlapping private turns retain current message and ordered history')
} finally {
  globalThis.fetch=realFetch
  server.closeAllConnections()
  await new Promise(resolve=>server.close(resolve))
  rmSync(home,{recursive:true,force:true})
}
