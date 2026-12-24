// Synthetic, deterministic time. No live model, bridge, private file or credentials.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root=process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../',import.meta.url))
const load=file=>import(pathToFileURL(join(root,'packages',file)))
const {createInbox}=await load('channels/core-protocol/ingress.mjs')
const {openSocial}=await load('channels/onebot-qq/social.mjs')
const {cardDigest}=await load('channels/onebot-qq/social-policy.mjs')
const {startInitiative}=await load('initiative/scheduler.mjs')
const {OwnerContext}=await load('channels/core-protocol/owner-context.mjs')
const minute=60000, hour=60*minute, noon=Date.UTC(2026,1,12,4)
const home=mkdtempSync(join(tmpdir(),'group-consent-')), realFetch=globalThis.fetch
let serial=0
const fixtures=[]
function fixture(mode='deliver',at=noon) {
  let clock=at
  const now=()=>clock
  const dataDir=mkdtempSync(join(home,'data-')), file=join(home,'policy-'+(++serial)+'.json')
  const c={enabled:true,deliveryEnabled:true,legacyWriterStopped:true,paused:false,backfill:false,
    selfId:'82',ownerId:'10',sessionId:'synthetic-session',revision:'1',allowedGroups:['66'],
    participantsInformed:true,allowModelProcessing:true,allowOwnerContext:true,allowedPrivateUsers:['10'],
    socialPolicyPath:file,initiative:{mode,follow:false}}
  const cfg={channels:{onebot:c},persona:{timezoneOffsetHours:8},paths:{dataDir}}
  const flags={context:true,impression:true,share:true,proactive:true}
  const person={id:'11',version:'person-01',...flags,from:clock-hour,until:clock+20*24*hour,approved:[]}
  const group={id:'66',version:'group-01',...flags,ownerIsMember:true,members:[person],cards:[]}
  const policy={schema:1,enabled:true,revision:'policy-01',policyRevision:'1',selfId:'82',ownerId:'10',sessionId:c.sessionId,groups:[group]}
  const save=()=>writeFileSync(file, JSON.stringify(policy))
  save()
  const paused=new Set()
  const s=openSocial(cfg,{now,paused})
  const receive=createInbox({now,onRecall:s.recall})
  const dm=(text,id=++serial)=>receive({self_id:82,user_id:10,sender:{user_id:10},message_id:id,post_type:'message',
    message_type:'private',sub_type:'friend',message:text,time:Math.floor(clock/1000)},()=>c)
  function turn(text,saveReply=true,when=clock) {
    const mid=++serial, out=-(++serial)
    const t=receive({post_type:'message',message_type:'group',sub_type:'normal',self_id:82,user_id:11,sender:{user_id:11},
      group_id:66,message_id:mid,time:Math.floor(when/1000),message:[{type:'at',data:{qq:82}},{type:'text',data:{text}}]},()=>c)
    assert(t.valid())
    const control=s.prepare(t)
    const context=control?null:s.begin(t)
    if (!control && saveReply) s.confirm(t,'合成群回复',out)
    return {t,context,mid,out}
  }
  const recall=mid=>receive({post_type:'notice',notice_type:'group_recall',self_id:82,group_id:66,message_id:mid},()=>c)
  function card(active=true,until=clock+2*hour) {
    const source=turn('纸飞机落进了空花盆')
    const card={id:'paper-'+(++serial).toString().padStart(5,'0'),sources:[{userId:'11',messageId:String(source.mid)}],
      text:'群里的纸飞机最后停在了花盆里。',until,active}
    group.cards.push(card)
    person.approved.push(cardDigest(policy,group,card))
    save()
    return {source,card}
  }
  const context=new OwnerContext(cfg,null,now)
  const sends=[]
  let runHook=null,ack=true
  const app={cfg,guardUrl:'http://fixture.invalid',ownerContext:context,async running(){
    if(runHook){const job=runHook;runHook=null;job()}
    return true
  }}
  const initiative=startInitiative(app,{now,automatic:false,url:()=>'http://fixture.invalid',social:s,
    send:async (action,params)=>{
      sends.push({action,params})
      return ack?{status:'ok',retcode:0,data:{message_id:++serial}}:null
    }})
  function anchor(q='今天午饭吃得很香') {
    const t=dm(q)
    initiative.incoming(t)
    context.begin(t)
    assert(context.confirm(t,'听着就饿了',++serial,t.wasRecalled))
    initiative.confirmed(t)
  }
  const f={paused,now,c,cfg,file,dataDir,person,group,policy,save,s,turn,recall,card,anchor,context,dm,sends,
    jump:ms=>clock+=ms,tick:()=>initiative.tick(),hook:job=>runHook=job,lose:()=>ack=false,
    close:()=>{initiative.stop();s.close();context.reset()}}
  fixtures.push(f)
  return f
}
try {
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'http://fixture.invalid/v1/brain/outbound-gate','no card text may reach a model')
    assert(!JSON.stringify(options.body).includes('纸飞机'))
    return Response.json({allowed:true})
  }
  const a=fixture()
  a.anchor()
  const first=a.card()
  assert(!a.s.story(true),'too early')
  a.jump(46*minute)
  assert.equal(await a.tick(),'sent')
  assert.deepEqual(a.sends,[{action:'send_private_msg',params:{user_id:10,message:first.card.text,auto_escape:true}}])
  assert(!a.s.story(false))
  assert(!JSON.stringify(a.context.begin(a.dm('接着说'))).includes('纸飞机'))
  const raw=readFileSync(join(a.dataDir,'group-social.sqlite'))
  for(const v of ['纸飞机','空花盆','合成群回复','person-01','group-01',a.c.sessionId])assert(!raw.includes(Buffer.from(v)))
  console.log('PASS proactive exact text, separate claim, no model or owner history, no transcript in group DB')

  for (const kind of ['shadow','unknown','owner-left','bot-left','idle','paused','withdrawn','mute','quiet','aged','scope','edited','expiry','no-owner','no-member','no-group']) {
    const x=fixture(kind==='shadow'?'shadow':'deliver',kind==='quiet'?noon+10*hour:noon)
    if (kind==='mute') x.anchor('不要再分享了')
    if (kind!=='idle') x.anchor()
    if (kind==='no-owner') x.group.ownerIsMember=false
    if (kind==='no-member') x.person.proactive=false
    if (kind==='no-group') x.group.proactive=false
    x.save()
    const {source,card}=x.card(kind!=='scope',x.now()+(kind==='expiry'?10*minute:6*hour))
    x.jump(kind==='aged'?4*hour:46*minute)
    if (kind==='unknown') x.lose()
    if (kind==='paused') x.paused.add('group')
    if (kind==='owner-left' || kind==='bot-left') x.s.leave({post_type:'notice',self_id:82,notice_type:'group_decrease',group_id:66,user_id:kind==='owner-left'?10:82})
    if (kind==='withdrawn') x.hook(()=>x.recall(source.out))
    if (kind==='edited') x.hook(()=>{card.text='现在换了一个版本。';x.save()})
    const outcome=await x.tick()
    if (kind==='unknown') {
      assert.equal(outcome,'uncertain')
      assert(!x.s.story(false))
      await x.tick()
      assert.equal(x.sends.length,1)
    } else {
      if (kind==='shadow') {assert.equal(outcome,'shadow-share');assert(x.s.story(false))}
      if (kind==='scope') assert(x.s.story(false))
      assert.equal(x.sends.length,0,kind)
    }
  }
  console.log('PASS shadow, unknown receipt, leave, quiet time, opt-out, approval edit, recall, expiry, independent proactive consent')

  const b=fixture()
  const old=b.turn('云朵像一只小兔子')
  const next=b.turn('那后来呢',false)
  assert(next.context.history.length===2)
  b.recall(old.out)
  assert(!b.s.valid(next.t))
  assert(!b.s.confirm(next.t,'不应记下的答复',-9000))
  const pref=b.turn('我喜欢摄影')
  const tip=b.turn('你还记得我喜欢什么吗',false)
  assert(tip.context.note.includes('摄影'))
  b.recall(pref.mid)
  assert(!b.s.valid(tip.t))
  assert(!b.turn('你还记得我喜欢什么吗').context)
  b.turn('我喜欢火锅')
  b.paused.add('group')
  b.turn('我不喜欢火锅了')
  b.paused.clear()
  assert(!b.turn('你还记得我喜欢什么吗').context)
  b.card()
  const candidate=b.s.story(false)
  b.turn('刚才说错了')
  assert(!candidate.valid() && !candidate.claim())
  b.turn('这是一个新的话题')
  const p=b.turn('那后来呢',false)
  assert(p.context)
  b.person.context=false
  b.save()
  assert(!b.s.valid(p.t))
  b.person.context=true
  b.save()
  assert(!b.s.valid(p.t))
  assert(!b.turn('那后来呢').context)
  b.turn('我喜欢看书')
  b.jump(14*24*hour)
  assert(!b.turn('你还记得我喜欢什么吗').context)
  console.log('PASS recall during generation, paused denial, correction, closed and reopened scope, 14-day expiry')

  const approval=fixture()
  approval.card()
  const pending=approval.s.story(false)
  const signature=approval.person.approved.pop()
  approval.save()
  approval.s.status()
  approval.person.approved.push(signature)
  approval.save()
  assert(!pending.valid() && !pending.claim())
  assert(approval.s.story(false))
  console.log('PASS withdrawing and restoring an approval does not revive a pending delivery')

  const z=fixture()
  z.person.context=false
  z.save()
  const fresh=z.turn('我喜欢猫',false)
  z.person.impression=false
  z.save()
  z.s.status()
  z.person.impression=true
  z.save()
  assert(!z.s.valid(fresh.t))
  assert(!z.s.confirm(fresh.t,'到得太晚的回复',-9999))
  assert(!z.turn('你还记得我喜欢什么吗').context)
  const stranger=fixture()
  stranger.group.members=[]
  stranger.save()
  stranger.turn('我不喜欢猫了')
  stranger.turn('忘掉我的群聊印象')
  const untouched=new DatabaseSync(join(stranger.dataDir,'group-social.sqlite'),{readOnly:true})
  try {
    for (const table of ['blocks','corrections','evidence'])
      assert.equal(untouched.prepare('SELECT count(*) n FROM '+table).get().n,0)
  } finally {untouched.close()}
  console.log('PASS revoked first turn stays invalid, no stored controls for unregistered actors')

  const late=fixture()
  late.turn('我喜欢猫')
  late.jump(7000)
  late.turn('我不喜欢猫了')
  late.turn('我喜欢猫',true,late.now()-5000)
  assert(!late.turn('你还记得我喜欢什么吗').context)
  late.turn('我喜欢篮球')
  writeFileSync(late.file,'{')
  late.turn('我不喜欢篮球了')
  late.save()
  assert(!late.turn('你还记得我喜欢什么吗').context)
  const lateCard=late.card()
  const claimed=late.s.story(false)
  assert(claimed)
  late.jump(1500)
  late.turn('取消分享')
  assert(!claimed.claim())
  assert(!late.s.story(false))
  assert(lateCard.source.mid>0)
  console.log('PASS delayed old message, unreadable grant during denial and explicit share withdrawal')

  const x=fixture()
  const source=x.card().source
  const dbFile=join(x.dataDir,'group-social.sqlite')
  const db=new DatabaseSync(dbFile)
  try {
    db.exec('BEGIN IMMEDIATE')
    x.recall(source.mid)
    assert.equal(x.s.status().state,'unavailable')
    assert(!x.s.story(false))
  } finally {db.close()}
  x.s.close()
  const reopened=openSocial(x.cfg,{now:x.now})
  try {assert(!reopened.story(false))} finally {reopened.close()}
  console.log('PASS a failed withdrawal write cannot resurrect an approved card on reload')
} finally {
  globalThis.fetch=realFetch
  for(const f of fixtures) f.close()
  rmSync(home,{recursive:true,force:true})
}
