// 177. No desktop capture, account, model, display or network access.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { windowFingerprint } from '../packages/autonomy/window.mjs'

const start=1_700_000_000_000
const soulId='synthetic-window'
const main='window-crafts',other='window-inbox'
const paper={windowId:main,app:'synthetic-notes',content:'纸船的左舷多折了一道，放到水面上慢慢转起圈来。'}
const inbox={windowId:other,app:'synthetic-inbox',content:'这句从未共享，不能带进下一轮。'}
const quote='左舷多折了一道'
const active={enabled:true,budget:1},on={enabled:true,limit:20}
const origin='synthetic'
const check=(value,name)=>{assert.equal(value.status,name);return value}
function grant(scope='content',revision=1,source=paper) {
  const {windowId,app}=source
  const g={origin,soulId,windowId,revision,scope,since:start,until:start+60_000}
  if(scope!=='busy')g.fingerprint=windowFingerprint(scope==='content'?source:{windowId,app})
  return g
}
function sample(generation,observedAt=start,source=paper) {
  return {origin,generation,observedAt,availability:'busy',...source}
}
const share=(s,g=grant(),at=start)=>check(s.shareWindow(g,at),'shared').generation
const take=(s,generation,at=start)=>check(s.takeWindow(main,generation,at),'issued')
const note=(s,job,at=start)=>check(s.finishWindow(job.token,{quote},at),'noted').citation
const reset=(s,revision=1,at=start)=>{
  const generation=share(s,grant('content',revision),at)
  check(s.observeWindow(sample(generation,at),at),'observed')
  return generation
}
const presence=(s,availability='unknown',at=start)=>assert.deepEqual(s.windowPresence(at),{status:'ready',availability})
function sql(where,fn,readOnly=true) {
  const db=new DatabaseSync(join(where.directory,'personal.sqlite'),{readOnly})
  try{return fn(db)}finally{db.close()}
}

async function fixture(fn,policy=on) {
  const root=mkdtempSync(join(tmpdir(),'soul-window-'))
  const where={directory:join(root,'room'),soulId}
  const handles=new Set()
  const keep=s=>{handles.add(s);return s}
  const second=()=>keep(openSpace(where))
  const reopen=s=>{s.close();handles.delete(s);return second()}
  const another=()=>keep(createSpace({directory:join(root,'another'),soulId:'synthetic-neighbor',now:start}))
  const s=keep(createSpace({...where,now:start}))
  try {
    if(policy) {
      check(s.configure(active,start),'enabled')
      check(s.setWindow(policy,start),'enabled')
    }
    const report=await fn(s,{where,second,reopen,another})
    sql(where,db=>assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]))
    return report
  } finally {
    for(const handle of handles)handle.close()
    rmSync(root,{recursive:true,force:true})
  }
}

// A repeatable two-window exercise. Only coarse results leave the demo.
export async function runWindowTrial() {
  return fixture(async (s,{second,reopen})=>{
    const original=s.inspect(start)
    const generation=reset(s)
    const ignored=check(s.observeWindow(sample(generation,start,inbox),start),'stale').status
    const reading=take(s,generation)
    assert.deepEqual(reading.request,{text:paper.content})
    const citation=note(s,reading)
    const seen=s.retellWindow(citation,start)
    assert.deepEqual(seen,{status:'ready',quote})
    const before=s.windowPresence(start).availability
    const control=second()
    presence(control)
    check(control.retellWindow(citation,start),'stale')
    assert.deepEqual(s.retellWindow(citation,start),seen)
    check(control.withdrawWindow(main,1,start),'withdrawn')
    const after=check(s.retellWindow(citation,start),'stale').status
    check(s.windowView(start),'unavailable')
    presence(s)
    const next=reset(s,2)
    const pending=take(s,next)
    let complete
    const result=new Promise(resolve=>{complete=resolve})
    const settlement=result.then(reply=>s.finishWindow(pending.token,reply,start+1))
    check(control.withdrawWindow(main,2,start+1),'withdrawn')
    complete({quote})
    const late=check(await settlement,'stale').status
    const again=reopen(s)
    check(again.windowView(start+1),'unavailable')
    presence(again,'unknown',start+1)
    assert.deepEqual(again.inspect(start+1),original)
    return {mode:'synthetic',before,unshared:ignored,read:seen.status,
      afterWithdrawal:after,late,afterRestart:again.windowPresence(start+1).availability}
  })
}

async function tests() {
  const originalFetch=globalThis.fetch,originalConnect=Socket.prototype.connect
  let requests=0
  globalThis.fetch=Socket.prototype.connect=()=>{requests++;throw Error('unexpected network')}
  try {
    assert.deepEqual(await runWindowTrial(),{mode:'synthetic',before:'busy',unshared:'stale',
      read:'ready',afterWithdrawal:'stale',late:'stale',afterRestart:'unknown'})
    console.log('PASS only the selected window, cross-handle revocation, delayed result and no disclosure on restart')

    await fixture((s,{where})=>{
      presence(s)
      check(s.setWindow(on,start),'off')
      check(s.configure(active,start),'enabled')
      check(s.shareWindow(grant(),start),'off')
      check(s.windowView(start),'unavailable')
      assert.equal(sql(where,db=>db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name LIKE 'window_%'").get().n),0)
      for(const bad of [null,{}, {enabled:1},{...on,limit:-1},{...on,limit:101},{...on,record:true}])
        assert.throws(()=>s.setWindow(bad,start),/invalid synthetic window policy/)
      check(s.setWindow(on,start),'enabled')
      for(const bad of [null,{},[],new Date(),{...paper,windowId:'screen'},{...paper,app:'plain'},
        {...paper,content:'x\nx'},{...paper,title:'secret'},{...paper,content:'<x>'}])
        assert.throws(()=>windowFingerprint(bad),/invalid synthetic window source/)
      const g=grant()
      for(const patch of [{origin:'real'},{soulId:'synthetic-elsewhere'},{scope:'screen'},{scope:'busy'},
        {windowId:'window-*'},{windowId:'window-123'},{revision:0},{since:start+1},{until:start},
        {until:start+3_600_001},{until:Infinity},{since:'0'},{fingerprint:'wrong'},{screen:true}])
        check(s.shareWindow({...g,...patch},start),'rejected')
      let calls=0
      const getter={...g,get scope(){calls++;return 'content'}}
      check(s.shareWindow(getter,start),'rejected')
      assert.equal(calls,0)
      const generation=share(s)
      check(s.shareWindow(g,start),'stale')
      for(const patch of [{origin:'live'},{availability:'unknown'},{availability:true},{app:inbox.app},
        {content:inbox.content},{app:'synthetic-elsewhere'},{screenshot:'image'},{url:'private'},
        {content:{text:quote}},{content:quote+'\u200b'},{[Symbol()]:true}])
        check(s.observeWindow({...sample(generation),...patch},start),'rejected')
      for(const patch of [{observedAt:start-1},{observedAt:start+1},{generation:'wrong'}])
        check(s.observeWindow({...sample(generation),...patch},start),'stale')
      check(s.observeWindow(sample(generation,start,inbox),start),'stale')
      presence(s)
      check(s.windowView(start),'unavailable')
      check(s.takeWindow(main,generation,start),'stale')
      check(s.observeWindow(sample(generation),start),'observed')
      check(s.observeWindow({...sample(generation),availability:'free'},start),'stale')
      presence(s,'busy')
    },null)
    console.log('PASS lazy setup, exact synthetic grant and sample, matching receipt, scope and monotonic sample time')

    await fixture(s=>{
      let gen=share(s,grant('busy'))
      check(s.observeWindow(sample(gen),start),'rejected')
      check(s.observeWindow(sample(gen,start,{windowId:main}),start),'observed')
      assert.deepEqual(s.windowView(start),{status:'ready',scope:'busy',availability:'busy'})
      check(s.takeWindow(main,gen,start),'outside-scope')
      const old=gen
      gen=share(s,grant('app',2))
      presence(s)
      check(s.observeWindow(sample(old),start),'stale')
      check(s.observeWindow(sample(gen),start),'rejected')
      check(s.observeWindow({...sample(gen,start,{windowId:main,app:paper.app}),availability:'free'},start),'observed')
      presence(s,'free')
      assert.deepEqual(s.windowView(start),{status:'ready',scope:'app',app:paper.app,availability:'free'})
      check(s.takeWindow(main,gen,start),'outside-scope')
      presence(s,'free',start+29_999)
      presence(s,'unknown',start+30_000)
      check(s.windowView(start+30_000),'unavailable')
      check(s.observeWindow(sample(gen,start,{windowId:main,app:paper.app}),start+30_000),'stale')
    })
    console.log('PASS busy-only, app-only, text not inferred, freshness cutoff and unknown availability')

    await fixture((s,{second,another,reopen,where})=>{
      const gen=reset(s)
      const otherHandle=second(),neighbor=another()
      check(neighbor.configure(active,start),'enabled')
      check(neighbor.setWindow(on,start),'enabled')
      check(neighbor.shareWindow(grant(),start),'rejected')
      const neighborGen=share(neighbor,{...grant(),soulId:'synthetic-neighbor'})
      assert.notEqual(neighborGen,gen)
      const job=take(s,gen)
      check(s.takeWindow(main,gen,start),'busy')
      job.request.text=inbox.content
      for(const instance of [otherHandle,neighbor]){
        check(instance.observeWindow(sample(gen),start),'stale')
        check(instance.takeWindow(main,gen,start),'stale')
        check(instance.finishWindow(job.token,{quote},start),'stale')
      }
      const citation=note(s,job)
      check(s.finishWindow(job.token,{quote},start),'stale')
      check(s.takeWindow(main,gen,start),'done')
      const view=s.windowView(start)
      assert.deepEqual(view,{status:'ready',scope:'content',availability:'busy',app:paper.app,citation})
      view.citation='fake'
      assert.deepEqual(s.retellWindow(citation,start),{status:'ready',quote})
      check(s.retellWindow(view.citation,start),'stale')
      assert.deepEqual(s.inspect(start).observations,[])
      const bytes=readFileSync(join(where.directory,'personal.sqlite'))
      for(const sensitive of [main,paper.app,quote,paper.content,inbox.content,gen,job.token,citation])
        assert.equal(bytes.includes(Buffer.from(sensitive)),false)
      const updated={...sample(gen,start+1),availability:'free'}
      check(s.observeWindow(updated,start+1),'observed')
      check(s.retellWindow(citation,start+1),'stale')
      const pending=take(s,gen,start+1)
      const fresh=reopen(s)
      check(fresh.finishWindow(pending.token,{quote},start+1),'stale')
      check(fresh.observeWindow(updated,start+1),'stale')
      check(fresh.shareWindow(grant(),start+1),'stale')
      check(fresh.windowView(start+1),'unavailable')
      const next=reset(fresh,2,start+1)
      assert.notEqual(next,gen)
      check(fresh.finishWindow(pending.token,{quote},start+1),'stale')
      assert.equal(sql(where,db=>db.prepare('SELECT used FROM window_control').get().used),2)
    })
    console.log('PASS distinct handles, separate spaces, consumed tokens, no raw samples on disk and no resumed jobs')

    await fixture((s,{second})=>{
      const otherHandle=second()
      const first=reset(s)
      const job=take(s,first)
      const next=share(otherHandle,grant('content',1,inbox))
      check(otherHandle.observeWindow(sample(next,start,inbox),start),'observed')
      check(s.finishWindow(job.token,{quote},start),'stale')
      check(s.observeWindow(sample(first),start),'stale')
      presence(s)
      presence(otherHandle,'busy')
      check(s.withdrawWindow(main,1,start),'withdrawn')
      presence(otherHandle,'busy')
      const secondJob=check(otherHandle.takeWindow(other,next,start),'issued')
      check(s.setWindow({enabled:false},start),'off')
      check(s.setWindow(on,start),'enabled')
      check(otherHandle.finishWindow(secondJob.token,{quote:inbox.content},start),'stale')
      const third=reset(s,2)
      check(otherHandle.withdrawWindow(main,1,start),'stale')
      const thirdJob=take(s,third)
      check(otherHandle.configure({enabled:false,budget:0},start),'off')
      check(otherHandle.configure(active,start),'enabled')
      check(s.shareWindow(grant('busy',3),start),'off')
      check(s.setWindow(on,start),'enabled')
      check(s.finishWindow(thirdJob.token,{quote},start),'stale')
      const fourth=reset(s,3)
      const fourthJob=take(s,fourth)
      check(s.finishWindow(fourthJob.token,{quote},start-1),'clock-rollback')
      check(otherHandle.withdrawWindow(main,3,start-1),'withdrawn')
      check(s.finishWindow(fourthJob.token,{quote},start),'stale')
      check(s.shareWindow(grant('content',3),start),'stale')
      check(s.withdrawWindow(main,3,start),'withdrawn')
      presence(s)
    })
    console.log('PASS replacement, window pause, space pause, rollback-safe withdrawal and fresh generation required')

    await fixture(s=>{
      const gen=reset(s)
      const job=take(s,gen)
      check(s.finishWindow(job.token,{quote},start+10_000),'stale')
      check(s.takeWindow(main,gen,start+10_000),'done')
      check(s.observeWindow(sample(gen,start+10_001),start+10_001),'observed')
      const citation=note(s,take(s,gen,start+10_001),start+10_001)
      check(s.retellWindow(citation,start+40_000),'ready')
      check(s.retellWindow(citation,start+40_001),'stale')
      check(s.observeWindow(sample(gen,start+59_999),start+59_999),'observed')
      const pending=take(s,gen,start+59_999)
      check(s.finishWindow(pending.token,{quote},start+60_000),'stale')
      check(s.observeWindow(sample(gen,start+60_000),start+60_000),'stale')
      presence(s,'unknown',start+60_000)
    })
    await fixture(s=>{
      const gen=reset(s)
      check(s.takeWindow(main,gen,start),'budget')
    },{enabled:true})
    await fixture(s=>{
      const gen=reset(s)
      const job=take(s,gen)
      check(s.finishWindow(job.token,{decision:'pass'},start),'pass')
      const fresh=reset(s,2)
      check(s.takeWindow(main,fresh,start),'budget')
    },{enabled:true,limit:1})
    console.log('PASS one charge, explicit pass, lease expiry, stale cache, grant expiry and separate budget')

    await fixture((s,{where})=>{
      for(const [i,bad] of [null,{},[],{quote:inbox.content},{quote,action:'send'},{decision:'pass',quote},
        {quote:'伪造的引文'},{quote:''},{quote:' 左舷'},{quote,bookmark:true}].entries()) {
        const gen=reset(s,i+1)
        const job=take(s,gen)
        check(s.finishWindow(job.token,bad,start),'rejected')
        check(s.finishWindow(job.token,{quote},start),'stale')
        assert.equal(s.windowView(start).citation,undefined)
      }
      const gen=reset(s,11)
      const citation=note(s,take(s,gen))
      sql(where,db=>db.exec("UPDATE window_selection SET receipt='altered'"),false)
      check(s.retellWindow(citation,start),'stale')
      presence(s)
      check(s.windowView(start),'unavailable')
    })
    assert.equal(requests,0)
    console.log('PASS rejected invented quotes, extra actions and altered receipt, zero network or real desktop calls')
  } finally {
    globalThis.fetch=originalFetch
    Socket.prototype.connect=originalConnect
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await tests()
