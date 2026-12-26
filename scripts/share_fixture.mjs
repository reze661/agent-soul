// Synthetic account bindings and confirmed receipts for isolated tests only.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

export async function shareFixture(root,folder,now=Date.now) {
  const load=file=>import(pathToFileURL(join(root,'packages',file)))
  const {createInbox}=await load('channels/core-protocol/ingress.mjs')
  const {openSocial}=await load('channels/onebot-qq/social.mjs')
  const {personalKeyHash,cardDigest,readPolicy,readDraft}=await load('channels/onebot-qq/social-policy.mjs')
  const dataDir=join(folder,'review-data'), file=join(folder,'social-fixture.json')
  mkdirSync(dataDir)
  const c={enabled:true,selfId:'627',ownerId:'926',sessionId:'isolated-shares',revision:'share-v1',
    deliveryEnabled:true,legacyWriterStopped:true,allowOwnerContext:true,participantsInformed:true,allowModelProcessing:true,
    backfill:false,paused:false,allowedPrivateUsers:['926'],allowedGroups:['710'],socialPolicyPath:file,
    individualReview:true,initiative:{mode:'off'},ownerWriter:'disabled',allowReflection:false,readOwnerStore:false}
  const cfg={channels:{onebot:c},paths:{dataDir},persona:{timezoneOffsetHours:8}}
  const keys=[0,1,2].map(()=>'asr1_'+randomBytes(32).toString('hex'))
  const rights={context:false,impression:false,share:true,proactive:true}
  const members=keys.map((k,i)=>({id:String(610+i),version:'member-0'+i,from:now()-3600000,until:now()+86400000,
    label:['小满','栗子','山雀'][i],...rights,reviewKeyHash:personalKeyHash(k)}))
  const group={id:'710',label:'周末手作社',version:'group-01',ownerIsMember:true,...rights,members,cards:[]}
  const policy={schema:2,enabled:true,revision:'policy-01',selfId:c.selfId,ownerId:c.ownerId,sessionId:c.sessionId,
    policyRevision:c.revision,recipient:'小禾',groups:[group]}
  const save=()=>writeFileSync(file,JSON.stringify(policy))
  save()
  const paused=new Set()
  let s,receive
  const stop=()=>{s?.close();s=null}
  const start=()=>{
    stop()
    s=openSocial(cfg,{now,paused})
    receive=createInbox({now,onRecall:s.recall})
    return s
  }
  function source(member,id,ack=true) {
    const user=Number(members[member].id)
    const t=receive({post_type:'message',message_type:'group',sub_type:'normal',self_id:Number(c.selfId),group_id:710,
      user_id:user,sender:{user_id:user,nickname:'不会出现在复核页'},message_id:id,time:Math.floor(now()/1000),
      message:[{type:'at',data:{qq:c.selfId}},{type:'text',data:{text:'这句群内原话不得出现在复核页'+id}}]},()=>c)
    assert(t.valid())
    assert.equal(s.prepare(t),null)
    s.begin(t)
    if (ack) assert(s.confirm(t,'不公开的群内回复',id+10000))
    return {userId:String(user),messageId:String(id)}
  }
  function add(sources,text='纸飞机绕了半圈，落在了窗台的花盆里。',active=true,life=3600000) {
    const card={id:'draft-'+String(group.cards.length+1).padStart(4,'0'),text,active,until:now()+life,sources}
    group.cards.push(card)
    save()
    return card
  }
  function seed(){
    start()
    add([source(0,101),source(1,102)])
    add([source(2,103)],'折纸鲸鱼穿过了小桥。',false)
    stop()
  }
  return {cfg,c,dataDir,file,policy,group,members,keys,paused,start,stop,source,add,save,seed,
    personalKeyHash,cardDigest,readPolicy,readDraft}
}
