import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createSpace, openSpace, LEASE_MS } from '../packages/autonomy/space.mjs'
import { startClock } from '../packages/autonomy/clock.mjs'
import { addMorning, seed, demonstrate } from './autonomy_clock_demo.mjs'
import { start } from './autonomy_probe.mjs'

const root = mkdtempSync(join(tmpdir(),'soul-clock-test-'))
const intervalMs = 1_000, enabled = {enabled:true,intervalMs}
const soulId = 'synthetic-twilight'
const spaces = new Set()
const track = s => { spaces.add(s); return s }
const close = s => { s.close(); spaces.delete(s) }
const fresh = name => track(seed(join(root,name),start))
const check = (result,status) => assert.equal(result.status,status)
const marker = name => readFileSync(join(root,name,'personal.sqlite.retention'),'utf8')

// Controllable timer queue, including callbacks delivered after cancellation.
function simulated(space, at, onTick) {
  let time = at, error
  const queue = [], events = []
  const timer = startClock(space,{
    now:()=>time,
    setTimer(fn,ms) { const task={fn,ms};queue.push(task);return task },
    clearTimer(task){ task.cancelled=true },
    onTick(event) { events.push(event);onTick?.(timer) },
    onError(err) { error=err }
  })
  return {timer,queue,events,get error(){return error},
    fire(i,now) { time=now;queue[i].fn() } }
}

try {
  const directory = join(root,'disabled')
  const off = track(createSpace({directory,soulId,now:start}))
  check(off.schedule(enabled,start),'off')
  check(off.clockState(),'off')
  assert.equal(simulated(off,start).queue.length,0)
  off.configure({enabled:true,budget:1},start)
  check(off.clockState(),'off')
  assert.throws(()=>off.schedule({enabled:true,intervalMs:99},start))
  for (const n of [0,-1,NaN,Infinity,100.5,'1000',86400001])
    assert.throws(()=>off.schedule({...enabled,intervalMs:n},start))
  const disabledMarker=marker('disabled')
  check(off.wake(start+1,'guess'),'off')
  assert.equal(marker('disabled'),disabledMarker)
  console.log('PASS opt-in only, no timer on import or disabled space, bounded intervals')

  const space=fresh('timing')
  const plan=space.schedule(enabled,start)
  const before=marker('timing')
  assert.deepEqual(space.schedule(enabled,start),plan)
  check(space.wake(start+999,plan.generation),'early')
  check(space.wake(start+100000,'stale'),'stale')
  assert.equal(marker('timing'),before)
  check(space.wake(start+1000,plan.generation),'opened')
  check(space.wake(start+999,plan.generation),'clock-rollback')
  const quiet=space.wake(start+99_000,plan.generation)
  assert.deepEqual(quiet,{status:'quiet',missed:97,nextAt:start+100_000,reviewed:false})
  assert.equal(space.clockState().reviews,1)
  assert.equal(space.inspect(start+99_000).spent,0)
  addMorning(space,start+99_001)
  check(space.wake(start+100_000,plan.generation),'done')
  assert.equal(space.inspect(start+100_000).results.length,1)
  check(addMorning(space,start+99_001),'clock-rollback')
  check(space.observe({origin:'synthetic',actor:'self',scope:'self',ref:'morning',revision:1,topic:'cat',
    kind:'sample',depth:'labels',observedAt:start+99_001,expiresAt:start+99_001+10*86400000,
    value:['纸箱','椅背','椅背','窗边']},start+100_000),'duplicate')
  check(space.wake(start+101_000,plan.generation),'quiet')
  assert.equal(space.clockState().reviews,2)
  space.configure({enabled:true,budget:3},start+101_000)
  check(space.wake(start+102_000,plan.generation),'rest')
  assert.equal(space.inspect(start+102_000).questions.length,1) // Do not recycle the second sample.
  console.log('PASS coalescing, no changes on early or stale callbacks, no repeat review after duplicate evidence')

  const controlled=fresh('controls')
  const original=controlled.schedule(enabled,start)
  const pending=simulated(controlled,start)
  const updated=controlled.schedule({...enabled,intervalMs:500},start+1)
  assert.notEqual(original.generation,updated.generation)
  const newMarker=marker('controls')
  pending.fire(0,start+5000)
  assert.equal(pending.timer.reason,'stale')
  assert.equal(marker('controls'),newMarker)
  assert.equal(pending.queue.length,1)
  const external=simulated(controlled,start+2)
  check(controlled.schedule({enabled:false},start+3),'off')
  external.fire(0,start+501)
  assert.equal(external.timer.reason,'off')
  assert.deepEqual(external.events,[])
  const restarted=controlled.schedule(enabled,start+10_000)
  assert.equal(restarted.nextAt,start+11_000)
  check(controlled.wake(start+11_000,updated.generation),'stale')
  check(controlled.wake(start+11_000,restarted.generation),'opened')
  controlled.configure({enabled:false,budget:0},start)
  check(controlled.clockState(),'off')
  controlled.configure({enabled:true,budget:2},start+12_000)
  check(controlled.clockState(),'off')
  console.log('PASS pause, explicit restart, reconfiguration, old callbacks fenced and no implicit resumption')

  const driver=fresh('driver')
  const driverPlan=driver.schedule({enabled:true,intervalMs:120000},start)
  const local=simulated(driver,start)
  assert.equal(local.queue[0].ms,60000)
  local.fire(0,start+60000)
  assert.equal(local.queue[1].ms,60000)
  assert.equal(local.events.length,0)
  local.fire(0,start+120000) // Already delivered.
  assert.equal(local.queue.length,2)
  local.fire(1,start+360000)
  assert.deepEqual(local.events,[{status:'opened',reviewed:true,nextAt:start+480000,missed:2}])
  local.timer.stop()
  local.timer.stop()
  assert.equal(local.queue[2].cancelled,true)
  local.fire(2,start+480000)
  assert.equal(local.events.length,1)
  assert.equal(driver.clockState().generation,driverPlan.generation)
  const late=simulated(driver,start+600000,timer=>timer.stop())
  assert.equal(late.queue[0].ms,1)
  late.fire(0,start+600000)
  assert.equal(late.events[0].status,'quiet')
  assert.equal(late.queue.length,1)
  const regressed=simulated(driver,start+600000)
  regressed.fire(0,start-1)
  assert.equal(regressed.queue[1].ms,1000)
  regressed.fire(1,start+1)
  assert.equal(regressed.timer.reason,'clock-rollback')
  const delayed=simulated(driver,start+600000)
  const secondHandle=track(openSpace({directory:join(root,'driver'),soulId}))
  secondHandle.inspect(start+720001)
  delayed.fire(0,start+720000)
  assert.equal(delayed.queue[1].ms,1000)
  assert.equal(delayed.events.length,0)
  delayed.fire(1,start+721000)
  assert.deepEqual(delayed.events.map(x=>x.status),['quiet'])
  delayed.timer.stop()
  close(secondHandle)
  const failed=simulated(driver,start+600000)
  close(driver)
  failed.fire(0,start+720000)
  assert.equal(failed.timer.reason,'error')
  assert(failed.error instanceof Error)
  assert.equal(failed.queue.length,1)
  console.log('PASS actual deadlines, cancelled timer, callback replay, local stop, time rollback and storage error')

  const held=fresh('lease')
  const leasePlan=held.schedule(enabled,start)
  const q = held.begin(start)
  addMorning(held,start+10)
  const lease=held.claim(q.id,start+10)
  check(lease,'claimed')
  check(held.wake(start+intervalMs,leasePlan.generation),'busy')
  check(held.wake(start+2*intervalMs,leasePlan.generation),'quiet')
  check(held.wake(start+10+LEASE_MS,leasePlan.generation),'done')
  check(held.finish(lease.token,start+10+LEASE_MS),'stale')
  assert.equal(held.inspect(start+10+LEASE_MS).spent,1)
  const expire=fresh('expire')
  const e=expire.schedule(enabled,start)
  check(expire.wake(start+1000,e.generation),'opened')
  const end=start+10*86400000
  check(expire.wake(end,e.generation),'rest')
  assert.equal(expire.inspect(end).questions.length,0)
  const limited=fresh('budget')
  const b=limited.schedule(enabled,start)
  limited.configure({enabled:true,budget:0},start)
  check(limited.wake(start+1000,b.generation),'budget')
  limited.configure({enabled:true,budget:2},start+1100)
  check(limited.wake(start+2000,b.generation),'opened')
  console.log('PASS lease expiry, manual worker handoff, evidence expiry, budget gating and recovery')

  const burst=fresh('burst')
  const burstPlan=burst.schedule(enabled,start)
  check(burst.wake(start+1000,burstPlan.generation),'opened')
  addMorning(burst,start+1100)
  const extra = {origin:'synthetic',actor:'self',scope:'self',ref:'third',revision:1,topic:'cat',
    kind:'sample',depth:'labels',observedAt:start+1200,expiresAt:start+86400000,value:['沙发','沙发','门边']}
  check(burst.observe(extra,start+1200),'observed')
  check(burst.wake(start+2000,burstPlan.generation),'done')
  close(burst)
  const remaining=track(openSpace({directory:join(root,'burst'),soulId}))
  check(remaining.wake(start+3000,burstPlan.generation),'opened')
  check(remaining.wake(start+4000,burstPlan.generation),'quiet')
  const snapshot=remaining.inspect(start+4000)
  assert.equal(snapshot.spent,1)
  assert.equal(snapshot.questions.length,2)
  assert(snapshot.questions[1].prompt.includes('沙发'))
  console.log('PASS extra unconsumed sample survives a restart without replaying the completed question')

  const failure=fresh('fault')
  const clock=failure.schedule(enabled,start)
  check(failure.wake(start+intervalMs,clock.generation),'opened')
  addMorning(failure,start+intervalMs+1)
  const file=join(root,'fault','personal.sqlite')
  function inject(sql) {
    const db=new DatabaseSync(file)
    try { db.exec(sql) } finally {db.close()}
  }
  inject("CREATE TRIGGER injected_failure BEFORE INSERT ON results BEGIN SELECT RAISE(ABORT,'fixture fault'); END")
  const checkpoint=failure.clockState()
  assert.throws(()=>failure.wake(start+2000,clock.generation),/fixture fault/)
  assert.deepEqual(failure.clockState(),checkpoint)
  inject('DROP TRIGGER injected_failure')
  close(failure)
  const recovered=track(openSpace({directory:join(root,'fault'),soulId}))
  check(recovered.wake(start+2000,clock.generation),'done')
  assert.equal(recovered.inspect(start+2000).spent,1)
  console.log('PASS failed commit leaves the deadline and reservation unchanged, one clean retry after repair')

  const result=await demonstrate(root)
  const [news,same,paused,withdrawn]=result.nights
  assert.deepEqual(news.timeline.map(x=>x.status),['opened','quiet','done','quiet'])
  assert.equal(news.timeline[2].missed,21)
  assert.deepEqual([news.before,news.after,news.reviews,news.results,news.spent],[3,1,2,1,1])
  assert.deepEqual([same.checks,same.reviews,same.spent],[4,1,0])
  assert.deepEqual(paused.timeline.map(x=>x.status),['opened','quiet','off','scheduled','stale','done'])
  assert.equal(paused.timeline.at(-1).missed,0)
  assert.deepEqual([withdrawn.questions,withdrawn.results,withdrawn.spent],[0,0,0])
  assert.deepEqual(result.live.events.map(x=>x.status),['opened','quiet','done'])
  assert.deepEqual([result.live.checks,result.live.reviews,result.live.spent,result.live.results,result.live.stopped],
    [3,2,1,1,true])
  console.log('PASS four simulated nights and three real timer callbacks, no daemon left running')
} finally {
  for (const space of spaces) space.close()
  rmSync(root,{recursive:true,force:true,maxRetries:3})
}
