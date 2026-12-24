// Replay only the two pinned 138 modules. All module dependencies are
// supplied explicitly. Settings, receipts, clock, model and sender are fakes.
import {readFileSync} from 'node:fs'
import {join,basename} from 'node:path'
import {createHash,randomUUID,randomInt} from 'node:crypto'
import assert from 'node:assert/strict'
import vm from 'node:vm'
assert(vm.SourceTextModule && process.argv[2],'Use --experimental-vm-modules and PATCH138/host/lib')
const start=Date.UTC(2026,1,12,4)
let at=start, seq=0, answer='可以呀。'
const files=new Map()
function read(name){
  const key=basename(name)
  assert(files.has(key),'unknown virtual file')
  return files.get(key)
}
const fakeFS={
  readFileSync:read,
  lstatSync(p){return {isFile:()=>true,size:Buffer.byteLength(read(p))}},
  writeFileSync(p,s){files.set(basename(p),s)},
  renameSync(p,d){files.set(basename(d),read(p)); files.delete(basename(p))}
}
const context=vm.createContext({
  Date:class extends Date{static now(){return at}},
  AbortController,AbortSignal,setTimeout,clearTimeout,
  fetch:async path=>{
    if(path.endsWith('/health'))return Response.json({ok:true,stop:{stopped:false},budget:{degraded:false}})
    assert(path.endsWith('/v1/chat/completions'))
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:answer}}]})
  }
})
function virtual(obj) {
  return new vm.SyntheticModule(Object.keys(obj),function(){
    for (const [name,val] of Object.entries(obj))this.setExport(name,val)
  },{context})
}
function pinned(name,expected){
  const source=readFileSync(join(process.argv[2],name))
  assert.equal(createHash('sha256').update(source).digest('hex'),expected,'Only the verified 138 version is supported')
  return new vm.SourceTextModule(source.toString('utf8'),{context,identifier:name})
}
const deps=new Map([
  ['node:fs',virtual(fakeFS)],['node:crypto',virtual({createHash,randomUUID,randomInt})],
  ['node:path',virtual({join})],
  ['./group-policy123.mjs',pinned('group-policy123.mjs','e2ab0902318114262f5bd9411a5f43d3d6baee5e07b94caff73f33cfb854e95e')]
])
const mod=pinned('group-route123.mjs','88098c930ee223854f1d4cedb4acce1e60352f33686625516e1de7c5591f4df6')
await mod.link(name=>{assert(deps.has(name));return deps.get(name)})
await mod.evaluate()
function fixture(quick=false){
  at=start
  files.clear()
  files.set('policy.json',JSON.stringify({schema:1,enabled:true,participantsInformed:true,allowModelProcessing:true,
    group:'71',self:'42',model:'deepseek-v3-flash-1',revision:'audit-01',
    ...(quick?{contextMode:'same-sender-60s-v1',contextConsent:true,quickFollow:true}:{})}))
  files.set('receipts.json',JSON.stringify({schema:1,events:[]}))
  const g={channel:{connected:true,selfId:42,ws:{},send:async()=>++seq},
    isPaused:()=>false,qqConfig:()=>({enabled:true,allGroups:false,groupAllowList:[]})}
  return (seconds,user=11,text='今天有空吗')=>{
    at=start+seconds*1000
    const message=[{type:'at',data:{qq:'42'}}]
    if(text)message.push({type:'text',data:{text}})
    return mod.namespace.routeGroup(g,{post_type:'message',message_type:'group',sub_type:'normal',self_id:42,
      user_id:user,sender:{user_id:user},group_id:71,time:Math.floor(at/1000),message_id:++seq,message},false)
  }
}
const burst=fixture()
for(let i=0;i<9;i++)assert.equal(await burst(i/10),i===0)
console.log('PASS 138: 1 reply to 9 distinct synthetic messages in a burst')
for(const [other,sec,ok] of [[true,14,false],[true,15,true],[false,44,false],[false,45,true]]){
  const send=fixture()
  assert(await send(0))
  assert.equal(await send(sec,other?12:11),ok)
}
const short=fixture(true)
assert(await short(0))
assert(!await short(5,11,'那后来呢'))
assert(await short(6,11,'那后来呢'))
assert(!await short(12,11,'那后来呢'))
const hour=fixture()
for(let i=0;i<8;i++)assert(await hour(i*50))
assert(!await hour(400))
assert(await hour(3600))
const day=fixture()
for(let i=0;i<30;i++)assert(await day(i*600))
assert(!await day(18000))
assert(await day(86400))
const reserve=fixture()
for(let i=0;i<7;i++)assert(await reserve(i*50))
assert(!await reserve(350,11,''))
assert(await reserve(351))
console.log('PASS 138: 15 s group, 45 s actor, optional 6 s exception, 8/h, 30/24h and bare mention reserve')
answer='我已经发送好了。'
assert(!await fixture()(0))
answer='青'.repeat(100)
assert(!await fixture()(0))
assert(await fixture()(0,11,'请详细讲讲'))
console.log('PASS 138: ungrounded send claim and 100-char ordinary reply suppressed, explicit expansion allowed')
