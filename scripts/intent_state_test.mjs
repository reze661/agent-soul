// Local, disposable synthetic spaces only. Run with node scripts/intent_state_test.mjs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { openSpace } from '../packages/autonomy/space.mjs'
import { addMorning, seed } from './autonomy_clock_demo.mjs'
import { history, start } from './autonomy_probe.mjs'

const soulId = 'synthetic-twilight'
const deadline = start + 1000
const schedule = { enabled: true, intervalMs: 100 }
const pause = { topic: 'cat', mode: 'pause', until: deadline }
const drop = { topic: 'cat', mode: 'drop', until: null }
const resume = { topic: 'cat', mode: 'resume', until: null }
const check = (reply, status) => assert.equal(reply.status, status)
const decide = (s, input, now, status = 'recorded') =>
  assert.deepEqual(s.decideIntent(input, now), { status })
const read = (s, now, status, until = null) =>
  assert.deepEqual(s.readIntent('cat', now), { status, until })
const totals = (s, now, spent, reserved) => {
  const v = s.inspect(now)
  assert.deepEqual([v.spent, v.reserved, v.results.length], [spent, reserved, spent])
}
const reopen = directory => openSpace({ directory, soulId })

// A fresh Node process must observe committed state even when its very first
// operation is an overdue wake, with no prior read or in-memory timer.
if (process.argv[2] === '--worker') {
  const [, , , directory, operation, generation] = process.argv
  const space = reopen(directory)
  try {
    if (operation === 'pause') decide(space, pause, start + 2)
    else if (operation === 'off') check(space.configure({ enabled:false, budget:1 }, start+3), 'off')
    else {
      assert.equal(operation, 'deadline')
      check(space.wake(deadline, generation), 'eligible')
      read(space, deadline, 'eligible', deadline)
      totals(space, deadline, 0, 0)
    }
  } finally { space.close() }
  process.exit(0)
}

function worker(directory, operation, generation = '-') {
  const child = spawnSync(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url),
    '--worker', directory, operation, generation], { timeout: 15000, encoding: 'utf8' })
  if (child.error) throw child.error
  assert.equal(child.status, 0, child.stderr)
}

const root = mkdtempSync(join(tmpdir(), 'soul-intent-test-'))
function fixture(name, test) {
  const directory = join(root, name)
  const space = seed(directory, start)
  try { test(space, directory) } finally { space.close() }
  console.log('PASS', name)
}
function raw(directory, fn) {
  const db = new DatabaseSync(join(directory, 'personal.sqlite'))
  try { fn(db) } finally { db.close() }
}
function active(space) {
  const q = space.begin(start)
  check(q, 'opened')
  check(addMorning(space, start + 1), 'observed')
  const claim = space.claim(q.id, start + 1)
  check(claim, 'claimed')
  return { id: q.id, token: claim.token }
}

try {
  fixture('strict input and unmodified v1 space', (s, dir) => {
    read(s, start, 'open')
    for (const value of [null, [], 'pause', {}, { ...pause, topic:'tea' }, { ...pause, mode:'like' },
      { ...pause, actor:'self' }, { ...pause, [Symbol()]:1 }, Object.create(pause), { ...drop, until:1 },
      { topic:'cat', mode:'resume' }, { ...resume, until:undefined },
      Object.defineProperty({ ...pause }, 'hidden', { value:1 }),
      { ...pause, get mode() { throw Error('must not invoke accessors') } },
      ...[start, -1, 1.1, '100', null, NaN, Infinity, 2 ** 53].map(until => ({ ...pause, until }))])
      decide(s, value, start, 'rejected')
    decide(s, pause, NaN, 'rejected')
    check(s.readIntent('unknown', start), 'rejected')
    raw(dir, db => assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='label_intent'").get(), undefined))
    s.configure({ enabled:false, budget:1 }, start)
    decide(s, pause, start, 'off')
    check(s.readIntent('cat', start), 'off')
    s.configure({ enabled:true, budget:1 }, start)
    check(s.begin(start), 'opened')
  })

  fixture('pause extension and conflicting decisions', s => {
    decide(s, pause, start)
    decide(s, resume, start, 'rejected')
    decide(s, { ...pause, until:deadline-1 }, start+1, 'rejected')
    decide(s, { ...pause, until:deadline+1 }, start+2)
    decide(s, resume, deadline, 'rejected')
    read(s, deadline, 'paused', deadline+1)
    decide(s, drop, deadline)
    decide(s, resume, deadline, 'rejected')
    decide(s, resume, deadline-1, 'clock-rollback')
    check(s.readIntent('cat', deadline-1), 'clock-rollback')
    decide(s, { ...pause, until:deadline+100 }, deadline+1, 'rejected')
    read(s, deadline+2, 'dropped')
    check(s.begin(deadline+2), 'dropped')
    decide(s, resume, deadline+3)
    // A restriction arriving at the same instant as an opening wins.
    decide(s, drop, deadline+3)
    read(s, deadline+3, 'dropped')
    assert.equal(s.inspect(deadline+3).topic, 'cat')
  })

  fixture('old handle observes a different process cancelling its lease', (s, dir) => {
    const { id, token } = active(s)
    totals(s, start+1, 0, 1)
    worker(dir, 'pause')
    totals(s, start+2, 0, 0)
    check(s.begin(start+2), 'paused')
    check(s.claim(id, start+2), 'paused')
    check(s.finish(token, start+2), 'stale')
    read(s, deadline-1, 'paused', deadline)
    check(s.claim(id, deadline), 'eligible')
    check(s.begin(deadline), 'eligible')
    decide(s, resume, deadline)
    read(s, deadline, 'open')
    totals(s, deadline, 0, 0)
    const fresh = s.claim(id, deadline)
    check(fresh, 'claimed')
    assert.notEqual(fresh.token, token)
    check(s.finish(token, deadline), 'stale')
    totals(s, deadline, 0, 1)
    fixture('tokens cannot cross spaces', other => check(other.finish(fresh.token, deadline), 'stale'))
    const result = s.finish(fresh.token, deadline)
    assert.deepEqual(result, { status:'done', id, before:3, after:1, repeated:false })
    totals(s, deadline, 1, 0)
  })

  fixture('late callbacks after another process switches off', (s, dir) => {
    const { generation } = s.schedule(schedule, start)
    const { token } = active(s)
    decide(s, pause, start+2)
    worker(dir, 'off')
    check(s.wake(deadline, generation), 'off')
    check(s.finish(token, deadline), 'stale')
    decide(s, resume, deadline, 'off')
    s.configure({ enabled:true, budget:1 }, deadline)
    read(s, deadline, 'eligible', deadline)
    check(s.wake(deadline, generation), 'off')
    decide(s, resume, deadline)
    check(s.finish(token, deadline), 'stale')
    totals(s, deadline, 0, 0)
  })

  const dir = join(root, 'restart')
  const initial = seed(dir, start)
  let generation
  try {
    generation = initial.schedule(schedule, start).generation
    active(initial)
    decide(initial, pause, start+2)
  } finally { initial.close() }
  worker(dir, 'deadline', generation)
  const next = reopen(dir)
  try {
    check(next.wake(deadline+100, generation), 'eligible')
    decide(next, resume, deadline+100)
    totals(next, deadline+100, 0, 0)
    check(next.wake(deadline+200, generation), 'done')
    check(next.wake(deadline+300, generation), 'quiet')
    totals(next, deadline+300, 1, 0)
  } finally { next.close() }
  console.log('PASS restart exactly at deadline, next explicit choice and one settlement')

  fixture('held clock, no automatic opening, budget rechecked', s => {
    const { generation } = s.schedule(schedule, start)
    decide(s, pause, start)
    check(s.wake(start+100, generation), 'paused')
    check(s.wake(start+200, generation), 'paused')
    check(s.wake(deadline, generation), 'eligible')
    assert.equal(s.inspect(deadline).questions.length, 0)
    s.configure({ enabled:true, budget:0 }, deadline)
    decide(s, resume, deadline)
    check(s.begin(deadline), 'budget')
    check(s.wake(deadline+100, generation), 'budget')
    assert.equal(s.inspect(deadline+100).questions.length, 0)
    s.configure({ enabled:true, budget:1 }, deadline+100)
    check(s.wake(deadline+200, generation), 'opened')
    check(s.claim(s.inspect(deadline+200).questions[0].id, deadline+200), 'waiting')
  })

  for (const reason of ['withdrawal','expiry']) fixture(reason + ' during pause', s => {
    const { id, token } = active(s)
    decide(s, pause, start+2)
    if (reason === 'withdrawal') s.withdraw('morning', 1, start+3)
    const time = reason === 'withdrawal' ? deadline : start+11*86400000
    decide(s, resume, time)
    check(s.claim(id, time), 'absent')
    check(s.finish(token, time), 'stale')
    totals(s, time, 0, 0)
  })

  fixture('drop cancels active work and survives a policy toggle', s => {
    const { id, token } = active(s)
    decide(s, drop, start+2)
    check(s.finish(token, start+2), 'stale')
    check(s.claim(id, start+2), 'dropped')
    totals(s, start+2, 0, 0)
    s.configure({ enabled:false, budget:1 }, start+2)
    s.configure({ enabled:true, budget:1 }, start+3)
    read(s, deadline, 'dropped')
    decide(s, resume, deadline)
    check(s.finish(token, deadline), 'stale')
    check(s.claim(id, deadline), 'claimed')
  })

  fixture('another topic keeps its reservation and can finish', s => {
    s.configure({ enabled:true, budget:1 }, start)
    const { generation } = s.schedule(schedule, start)
    const { token } = active(s)
    const now = start+100
    const base = { origin:'synthetic', actor:'self', scope:'self', topic:'art', revision:1,
      expiresAt:now+86400000, kind:'sample', depth:'labels', observedAt:now }
    for (const [i,row] of history('art').entries())
      check(s.observe({ ...base, ref:'art-'+i, kind:'impression', depth:'reaction',
        observedAt:row.at+100, value:row.impression }, now), 'observed')
    check(s.observe({ ...base, ref:'sky', value:['蓝','蓝','紫'] }, now), 'observed')
    decide(s, { ...drop, topic:'art' }, now)
    totals(s, now, 0, 1)
    decide(s, { ...resume, topic:'art' }, now+1)
    check(s.begin(now+1), 'budget')
    check(s.wake(now+1, generation), 'budget')
    assert.deepEqual(s.inspect(now+1).questions.map(q => q.topic), ['cat'])
    decide(s, pause, now+2)
    check(s.finish(token, now+2), 'stale')
    const q = s.begin(now+2)
    check(q, 'opened')
    check(s.observe({ ...base, ref:'dawn', observedAt:now+3, value:['蓝','红'] }, now+3), 'observed')
    const lease = s.claim(q.id, now+3)
    check(lease, 'claimed')
    decide(s, drop, now+4)
    totals(s, now+4, 0, 1)
    check(s.finish(lease.token, now+4), 'done')
    totals(s, now+4, 1, 0)
  })

  // Only inspect the scheduler's coarse offer. No searchOnce, network or provider.
  for (const held of [false, true]) fixture('independent search offer, pause=' + held, s => {
    const { generation } = s.schedule(schedule, start)
    const on = { enabled:true, limit:3 }
    check(s.setInquiry(on, start), 'enabled')
    check(s.observe({ origin:'synthetic', actor:'self', scope:'self', topic:'open',
      ref:'stairs', revision:1, observedAt:start, expiresAt:start+900000, kind:'present',
      depth:'read', value:'石阶外侧的湿痕先褪去，墙角还有一片水印。' }, start), 'observed')
    if (held) decide(s, pause, start)
    check(s.wake(start+100, generation), 'inquiry-ready')
    const job = s.takeInquiry(start+100)
    check(s.finishInquiry(job.token, { decision:'ask', question:'距离墙壁远近会影响水印干得快慢吗？',
      citations:[{ n:1, quote:'墙角还有一片水印' }] }, start+100), 'asked')
    check(s.setSearch(on, start+100), 'enabled')
    check(s.wake(start+200, generation), held ? 'paused' : 'opened')
    assert.deepEqual(s.wake(start+300, generation),
      { status:'search-ready', reviewed:false, missed:0, nextAt:start+400 })
    if (held) {
      read(s, start+300, 'paused', deadline)
      assert.equal(s.inspect(start+300).questions.length, 0)
      check(s.setSearch({ enabled:false }, start+300), 'off')
      check(s.wake(deadline, generation), 'eligible')
    }
    totals(s, deadline, 0, 0)
  })

  fixture('failed cancellation rolls back both state and intent', (s, dir) => {
    const { token } = active(s)
    raw(dir, db => db.exec(`CREATE TRIGGER fault BEFORE UPDATE OF state ON attempts
      WHEN NEW.state='cancelled' BEGIN SELECT RAISE(ABORT,'fixture fault'); END`))
    assert.throws(() => s.decideIntent(pause, start+2), /fixture fault/)
    read(s, start+1, 'open')
    totals(s, start+1, 0, 1)
    raw(dir, db => db.exec('DROP TRIGGER fault'))
    decide(s, pause, start+2)
    check(s.finish(token, start+2), 'stale')
    totals(s, start+2, 0, 0)
  })
} finally {
  rmSync(root, { recursive:true, force:true, maxRetries:3 })
}
