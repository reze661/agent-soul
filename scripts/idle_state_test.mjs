// Integration and failure injection. All files belong to disposable synthetic spaces.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { seed, addMorning } from './autonomy_clock_demo.mjs'
import { start } from './autonomy_probe.mjs'
import { openSpace } from '../packages/autonomy/space.mjs'
import { startClock } from '../packages/autonomy/clock.mjs'

const config = { enabled:true, intervalMs:100 }
const check = (r, expected) => assert.equal(r.status, expected)
const day = 86_400_000
const second = ['纸箱','椅背','椅背','窗边']
const frame = (ref, at, value, revision = 1) => ({
  ref, revision, value, observedAt:at, expiresAt:start + 10*day,
  topic:'cat', origin:'synthetic', scope:'self', actor:'self', kind:'sample', depth:'labels'
})
function fixture(name, fn) {
  test(name, () => {
    const root = mkdtempSync(join(tmpdir(), 'idle-state-'))
    const directory = join(root, 'space')
    const s = seed(directory, start)
    const reopen = () => openSpace({ directory, soulId:'synthetic-twilight' })
    const raw = action => {
      const db = new DatabaseSync(join(directory, 'personal.sqlite'))
      try { return action(db) } finally { db.close() }
    }
    const marker = () => readFileSync(join(directory, 'personal.sqlite.retention'), 'utf8')
    try { fn({ s, reopen, raw, marker }) }
    finally { s.close(); rmSync(root, { recursive:true, force:true, maxRetries:3 }) }
  })
}
function original(s) {
  const opened = s.begin(start)
  check(opened, 'opened')
  check(addMorning(s,start+1), 'observed')
  const lease = s.claim(opened.id,start+1)
  check(lease,'claimed')
  check(s.finish(lease.token,start+1),'done')
}
function future(s) {
  check(s.observe(frame('future-one', start+2, ['甲','甲','甲','乙']), start+3), 'observed')
  check(s.observe(frame('future-two', start+3, ['甲','甲','乙']), start+3), 'observed')
}

for (const legacy of [false,true]) {
  fixture('a corrected source cannot displace the next intact pair, legacy=' + legacy, ({s,reopen}) => {
    // The old second sample itself has a valid repeated focus. Replaying it
    // would yield 2 -> 0 and consume the first half of the future pair.
    if (legacy) original(s)
    else check(addMorning(s,start+1), 'observed')
    future(s)
    if (!legacy) {
      const clock = s.scheduleIdle(config,start+3)
      check(s.wake(start+103, clock.generation),'done')
      assert.equal(s.idleHistory(start+103).items.length,1)
    }
    check(s.observe(frame('morning',start+1,second,2),start+104),'observed')
    assert.equal(s.inspect(start+104).results.length,0)
    assert.equal(s.inspect(start+104).spent,1)
    assert.deepEqual(s.idleHistory(start+104).items,[])
    if (legacy) check(s.scheduleIdle(config,start+104),'scheduled')
    const reader = reopen()
    try {
      const {generation,nextAt} = reader.clockState()
      check(reader.wake(nextAt,generation),'done')
      assert.deepEqual(reader.idleHistory(nextAt).items,[
        {topic:'cat',before:3,after:2,verified:nextAt}
      ])
      assert.equal(reader.inspect(nextAt).spent,2)
      check(reader.configure({enabled:true,budget:3},nextAt),'enabled')
      check(reader.wake(nextAt+100,generation),'no-material')
      check(reader.scheduleIdle({enabled:false},nextAt+100),'off')
      check(reader.begin(nextAt+100),'rest')
    } finally { reader.close() }
  })
}

fixture('a non-result, in-flight legacy work, and a mismatched generation cannot earn credit', ({s}) => {
  const question = s.begin(start)
  check(question,'opened')
  check(s.scheduleIdle(config,start+day),'busy')
  check(addMorning(s,start+1),'observed')
  const claim = s.claim(question.id,start+1)
  check(claim,'claimed')
  check(s.scheduleIdle(config,start+1),'busy')
  check(s.withdraw('morning',1,start+2),'withdrawn')
  check(s.finish(claim.token,start+2),'stale')
  const first = s.scheduleIdle(config,start+2)
  assert.equal(s.idleOptions(start+2).candidates.find(x=>x.topic==='cat').bonus,0)
  check(s.schedule(config,start+day),'busy')
  check(s.begin(start+2),'busy')
  const current = s.scheduleIdle({enabled:true,intervalMs:200},start+2)
  assert.notEqual(first.generation,current.generation)
  check(s.wake(start+day,first.generation),'stale')
  check(s.wake(start+202,current.generation),'no-material')
  assert.equal(s.inspect(start+202).spent,0)
})

fixture('no cached decision survives a hold, deadline, or lost evidence', ({s,reopen}) => {
  check(addMorning(s,start+1),'observed')
  const {generation} = s.scheduleIdle(config,start+1)
  check(s.idleOptions(start+1),'ready')
  const other = reopen()
  try {
    check(other.decideIntent({mode:'pause',topic:'cat',until:start+201},start+2),'recorded')
    check(s.wake(start+101,generation),'blocked')
    check(s.wake(start+201,generation),'blocked')
    check(s.readIntent('cat',start+201),'eligible')
    check(other.decideIntent({mode:'resume',topic:'cat',until:null},start+202),'recorded')
    check(s.idleOptions(start+202),'ready')
    check(other.withdraw('morning',1,start+203),'withdrawn')
    check(s.wake(start+301,generation),'no-material')
    assert.equal(s.inspect(start+301).spent,0)
  } finally { other.close() }
})

fixture('clock driver reports rollback of a failed write, never rest or a partial result', ({s,raw,marker}) => {
  check(addMorning(s,start+1),'observed')
  const schedule = s.scheduleIdle(config,start+1)
  const before = marker()
  raw(db => db.exec(`CREATE TRIGGER fault BEFORE UPDATE OF spent ON space
    BEGIN SELECT RAISE(ABORT,'synthetic late write failure'); END;`))
  let time = start+1, fire, error
  const events = []
  const timer = startClock(s,{
    now:() => time, setTimer(fn) { fire = fn; return 1 }, clearTimer() {},
    onTick:row => events.push(row), onError:e => { error=e }
  })
  time = schedule.nextAt
  fire()
  assert.match(error.message,/synthetic late write failure/)
  assert.equal(timer.reason,'error')
  assert.deepEqual(events,[])
  assert.equal(marker(),before)
  assert.deepEqual(s.clockState(),schedule)
  const view = s.inspect(start+1)
  assert.deepEqual([view.spent,view.reserved,view.questions.length,view.results.length],[0,0,0,0])
  raw(db => {
    for (const table of ['attempts','evidence','idle_results','label_used'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0)
    db.exec('DROP TRIGGER fault')
  })
  // Recovery is explicit. A surviving stale callback cannot consume the same slot.
  check(s.wake(time,schedule.generation),'done')
  check(s.wake(time,schedule.generation),'early')
  assert.equal(s.inspect(time).spent,1)
})

fixture('an injected timer wakes an already stocked space with no new input', ({s}) => {
  check(addMorning(s,start+1),'observed')
  const schedule = s.scheduleIdle(config,start+1)
  let fire, clock = start+1
  const seen = []
  const timer = startClock(s, {
    now:() => clock, setTimer(fn,ms) { assert.equal(ms,100); fire=fn; return 1 },
    clearTimer() {}, onTick:event => seen.push(event.status)
  })
  const old = fire
  clock = schedule.nextAt
  old(); old()
  clock += 100
  fire()
  timer.stop()
  assert.deepEqual(seen,['done','no-material'])
  assert.equal(s.inspect(clock).spent,1)
  assert.equal(s.idleHistory(clock).items[0].after,1)
})
