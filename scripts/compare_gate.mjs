import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {admit} from '../packages/channels/core-protocol/ingress.mjs'
const {gate,eligible}=await import(pathToFileURL(join(process.argv[2],'group-policy123.mjs')))
const now=1700000000000
const a={type:'at',data:{qq:'2'}},say=text=>({type:'text',data:{text}})
const conf={selfId:'2',allowedGroups:['10'],enabled:true,paused:false,revision:'a',participantsInformed:true,allowModelProcessing:true,backfill:false}
const base={post_type:'message',message_type:'group',sub_type:'normal',time:now/1000,message_id:-2,user_id:3,group_id:10,self_id:2,sender:{user_id:3},message:[a,say('今天天气如何')]}
const cases=[{}, {time:base.time-90},{time:base.time-91},{time:base.time+5},{time:base.time+6},
{self_id:3},{user_id:2},{sender:{user_id:2}},{group_id:9},{group_id:'10'},{message_id:'-1'},{message_id:0},{message_id:1.5},
{post_type:'message_sent'},{message_type:'private'},{reply:{}},{reply_id:3},{anonymous:{}},{sub_type:'anonymous'},
{message:[a]},{message:[say(' @2 ')]},{message:[a,a]},{message:[a,{type:'image'}]},{message:'[CQ:at,qq=2]'},
{message:[a,say('   ')]},{message:[a,say('\u200b')]},{message:[a,say('x'.repeat(500))]},{message:[a,say('x'.repeat(501))]},
{message:[a,say('天'.repeat(500))]},{message:[a,say('天'.repeat(501))]},{message:[a,say('详细讲讲')]}]
for(const s of ['[CQ:reply,id=3]','验证码','私聊记录','/命令','https://example.com','密码','请介绍一下你自己','今天画画了','\t','\u3000','我爱吃火锅'])cases.push({message:[a,say(s)]})
const totals={ignore:0,local:0,single:0}
for(const [i,c] of cases.entries()){
 const e={...base,...c},prev=gate(e,{enabled:true,self:'2',group:'10',backfill:false},now),next=admit(e,conf,now)
 const mode=prev.allow?(prev.bare?'local':eligible(prev.text)?'single':'ignore'):'ignore'
 assert.equal(next.skipped?'ignore':next.bare?'local':'single',mode,'case '+i)
 if(mode!=='ignore')assert.equal(next.event.text,prev.text)
 totals[mode]++
}
console.log('PASS differential set',cases.length,totals)
