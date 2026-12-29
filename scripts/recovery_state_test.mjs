import assert from 'node:assert/strict'
import test from 'node:test'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { DatabaseSync } from 'node:sqlite'
import { history, start } from './autonomy_probe.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const soulId='synthetic-recovery-state', cfg={enabled:true,intervalMs:100}
function fixture(fn){
  const root=mkdtempSync(join(tmpdir(),'recovery-state-'))
  const space=createSpace({directory:join(root,'space'),soulId,now:start})
  try{fn(space,join(root,'space'))}finally{space.close();rmSync(root,{recursive:true,force:true,maxRetries:3})}
}
test('recovery scheduler is explicit and persists a generation',()=>{
  fixture(space=>{
    assert.deepEqual(space.configure({enabled:true,budget:2},start),{status:'enabled'})
    const plan=space.scheduleRecovery(cfg,start)
    assert.equal(plan.status,'scheduled')
    assert.equal(plan.intervalMs,100)
    assert.equal(typeof plan.generation,'string')
    assert.equal(space.clockState().generation,plan.generation)
    assert.deepEqual(space.scheduleRecovery(cfg,start),plan)
  })
})
test('recovery rejects hidden activity and conflicts with other schedulers',()=>{
  fixture(space=>{
    assert.deepEqual(space.configure({enabled:true,budget:2},start),{status:'enabled'})
    for(const bad of [{enabled:true},{enabled:true,intervalMs:100,topic:'cat'},
      {enabled:true,intervalMs:100,restedAt:start},{enabled:true,intervalMs:100,mode:'cat'},
      {get enabled(){throw Error('getter ran')}, intervalMs:100},
      new Proxy(cfg,{get(){throw Error('proxy ran')}}),
      Object.create({enabled:true,intervalMs:100})])
      assert.throws(()=>space.scheduleRecovery(bad,start),/invalid clock schedule/)
    assert.equal(space.scheduleIdle(cfg,start).status,'scheduled')
    assert.equal(space.scheduleRecovery(cfg,start).status,'busy')
    assert.equal(space.schedule({enabled:false},start).status,'busy')
    assert.equal(space.scheduleIdle({enabled:false},start).status,'off')
    assert.equal(space.scheduleRecovery(cfg,start).status,'scheduled')
  })
})

// Pin the time of each observation independently of the scheduler.
const hour = 3_600_000, morning = start + 14*hour
function stocked(s) {
  s.configure({enabled:true,budget:4}, start)
  function put(ref, value, observedAt, now) {
    const labels = Array.isArray(value)
    const source = { ref, value, observedAt, expiresAt:morning+168*hour, origin:'synthetic',
      actor:'self', scope:'self', revision:1, topic:'cat',
      kind:labels?'sample':'impression', depth:labels?'labels':'reaction' }
    assert.equal(s.observe(source,now).status,'observed')
  }
  history('cat').forEach((x,i)=>put('like-'+i,x.impression,x.at,start))
  put('old-one',['甲','甲','乙'],start,start)
  const opened = s.begin(start)
  assert.equal(opened.status,'opened')
  const settled = start+hour
  put('old-two',['丙','丁'],settled,settled)
  const claim = s.claim(opened.id,settled)
  assert.equal(claim.status,'claimed')
  assert.equal(s.finish(claim.token,settled).after,0)
  put('new-one',['丙','丙','丙'],settled+1,settled+1)
  put('new-two',['丙','丙','丁'],settled+2,settled+2)
  const plan = s.scheduleRecovery({enabled:true,intervalMs:12*hour},start+2*hour)
  assert.equal(plan.nextAt,morning)
  return plan.generation
}
function raw(directory,fn) {
  const db = new DatabaseSync(join(directory,'personal.sqlite'))
  try { return fn(db) } finally { db.close() }
}
function markers(directory) {
  return raw(directory, db=>db.prepare('SELECT since_ms FROM idle_rest').all().map(r=>r.since_ms))
}

test('only a committed rest starts recovery, even across handles',()=>fixture((s,directory)=>{
  const g = stocked(s)
  assert.equal(s.wake(morning-1,g).status,'early')
  assert.equal(s.idleOptions(morning).status,'rest')
  assert.equal(s.wake(morning,'stale-generation').status,'stale')
  assert.deepEqual(markers(directory),[])
  assert.equal(s.wake(morning,g).status,'rest')
  assert.deepEqual(markers(directory),[morning])
  const other = openSpace({directory,soulId})
  const later = morning+12*hour
  try {
    assert.equal(other.wake(later,g).status,'done')
    assert.equal(s.wake(later,g).status,'early')
    assert.equal(s.inspect(later).spent,2)
    assert.deepEqual(s.idleHistory(later).items,[{topic:'cat',before:3,after:2,verified:later}])
    assert.deepEqual(markers(directory),[])
  } finally { other.close() }
}))

test('faults after rest and result writes roll back both the clock and the decision',()=>fixture((s,directory)=>{
  const g=stocked(s)
  for (const [at,outcome,spent,prior] of [[morning,'rest',1,[]],[morning+12*hour,'done',1,[morning]]]) {
    const clock=s.clockState()
    raw(directory,db=>db.exec("CREATE TRIGGER late_fault BEFORE UPDATE OF checks ON wake_clock BEGIN SELECT RAISE(ABORT,'late fault'); END;"))
    assert.throws(()=>s.wake(at,g),/late fault/)
    assert.deepEqual(s.clockState(),clock)
    assert.deepEqual(markers(directory),prior)
    assert.equal(s.inspect(at).spent,spent)
    assert.deepEqual(s.idleHistory(at).items,[])
    raw(directory,db=>db.exec('DROP TRIGGER late_fault'))
    assert.equal(s.wake(at,g).status,outcome)
  }
  assert.equal(s.inspect(morning+12*hour).spent,2)
}))

for (const mode of ['policy','pause','withdraw','other-topic']) {
  test('rest invalidation on '+mode,()=>fixture((s,directory)=>{
    const g=stocked(s), at=morning+12*hour
    assert.equal(s.wake(morning,g).status,'rest')
    assert.deepEqual(markers(directory),[morning])
    if (mode==='policy') s.configure({enabled:true,budget:3},morning+1)
    if (mode==='withdraw') s.withdraw('new-two',1,morning+1)
    if (mode==='pause'||mode==='other-topic')
      assert.equal(s.decideIntent({topic:mode==='pause'?'cat':'art',mode:'pause',until:at},morning+1).status,'recorded')
    assert.deepEqual(markers(directory),mode==='other-topic'?[morning]:[])
    assert.equal(s.wake(at,g).status,({policy:'rest',pause:'blocked',withdraw:'no-material','other-topic':'done'})[mode])
    if (mode==='pause') assert.equal(s.readIntent('cat',at).status,'eligible')
  }))
}
