import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createSpace, openSpace, LEASE_MS } from '../packages/autonomy/space.mjs'
import { history, start } from './autonomy_probe.mjs'

const root = mkdtempSync(join(tmpdir(), 'soul-personal-test-'))
const day = 86400000, next = start + day, later = next + 1
const soulId = 'synthetic-sky'
const config = { enabled: true, budget: 1 }
const base = { origin: 'synthetic', scope: 'self', actor: 'self', revision: 1, topic: 'cat', expiresAt: start + 10 * day }
const frame = { ...base, kind: 'sample', depth: 'labels', ref: 'frame-one',
  observedAt: start, value: ['窗边','纸箱','窗边','窗边'] }
const follow = { ...frame, ref: 'frame-two', observedAt: next, value: ['椅背','窗边','纸箱','纸箱'] }
const impressions = topic => history(topic).map(({ at, impression }, i) =>
  ({ ...base, topic, kind: 'impression', depth: 'reaction', ref: topic + '-' + i,
    observedAt: at, value: impression }))
const reactions = impressions('cat')
const expect = (value, expected) => assert.equal(value.status, expected)
const spaces = new Set()
function make(name) {
  const directory = join(root, name)
  const space = createSpace({ directory, soulId, now: start })
  spaces.add(space)
  return { space, directory, file: join(directory, 'personal.sqlite') }
}
function close(space) { space.close(); spaces.delete(space) }
function seed(name, { first = frame, rows = reactions } = {}) {
  const data = make(name), { space } = data
  expect(space.configure(config, start), 'enabled')
  for (const row of [...rows, first]) expect(space.observe(row, start), 'observed')
  const q = space.begin(start)
  expect(q, 'opened')
  expect(space.begin(start), 'existing')
  expect(space.claim(q.id, start), 'waiting')
  expect(space.observe(follow, next), 'observed')
  const lease = space.claim(q.id, next)
  expect(lease, 'claimed')
  return { ...data, id: q.id, token: lease.token }
}
function verifyGone(space, now, spent = 0) {
  const view = space.inspect(now)
  assert.deepEqual([view.questions, view.results, view.reserved, view.spent], [[], [], 0, spent])
}
function raw(file, fn) {
  const db = new DatabaseSync(file)
  try { return fn(db) } finally { db.close() }
}

try {
  const isolated = make('disabled')
  const a = isolated.space
  assert.throws(() => createSpace({ directory: isolated.directory, soulId, now: start }))
  assert.throws(() => createSpace({ directory: 'relative', soulId, now: start }))
  assert.throws(() => createSpace({ directory: join(root,'unknown'), soulId: 'real', now: start }))
  assert.throws(() => openSpace({ directory: isolated.directory, soulId: 'synthetic-other' }))
  assert.throws(() => openSpace({ directory: join(root, 'missing'), soulId }))
  assert(!existsSync(join(root, 'missing')))
  for (const response of [a.begin(start), a.inspect(start), a.observe(frame,start), a.claim('no',start)])
    expect(response, 'off')
  assert.throws(() => a.configure({ enabled: true }, start))
  a.configure(config, start)
  for (const r of reactions) expect(a.observe({ ...r, actor: 'owner' },start), 'outside-scope')
  expect(a.observe({ ...frame, scope:'group' }, start), 'outside-scope')
  expect(a.begin(start), 'rest')
  assert.equal(a.inspect(start).observations.length, 0)
  for (const change of [{ origin:'real' }, { origin:undefined }, { observedAt:next }, { expiresAt:start }, { depth:'title' }, { value:['abc'] },
    { revision:0 }, { ref:'../invalid' }, { value:['a','<script>'] }, { topic:'unknown' }])
    assert.throws(() => a.observe({ ...frame, ...change }, start))
  expect(a.observe(frame,start), 'observed')
  expect(a.observe(frame,start), 'duplicate')
  expect(a.observe({ ...frame, value:['纸箱','纸箱'] },start), 'conflict')
  for (const r of [...reactions, ...impressions('art')]) a.observe(r,start)
  expect(a.begin(start), 'rest') // Identical interest scores.
  a.withdraw('art-0',1,start)
  expect(a.begin(start), 'opened')
  assert.equal(a.inspect(start).questions[0].evidence.length, 4)
  assert(!JSON.stringify(a.inspect(start)).includes(reactions[0].value))
  close(a)
  assert.deepEqual(readdirSync(isolated.directory).sort(), ['personal.sqlite','personal.sqlite.retention'])
  console.log('PASS isolated identity, opt-in, scope, depth, expiry, duplicate, conflict, tie')

  const win = seed('win')
  assert.equal(win.space.inspect(next).reserved, 1)
  expect(win.space.claim(win.id,next), 'busy')
  expect(win.space.finish(win.token, start), 'clock-rollback')
  const ok = win.space.finish(win.token, later)
  expect(ok, 'done')
  assert.deepEqual([ok.before,ok.after,ok.repeated], [3,1,false])
  expect(win.space.finish(win.token,later), 'stale')
  const snapshot = win.space.inspect(later)
  assert.deepEqual([snapshot.spent,snapshot.reserved,snapshot.results.length], [1,0,1])
  assert(!JSON.stringify(snapshot).includes(win.token))
  close(win.space)
  const fresh = openSpace({ directory:win.directory, soulId })
  try {
    assert.deepEqual(fresh.inspect(later),snapshot)
    expect(fresh.claim(win.id,later),'done')
    fresh.withdraw('cat-1',1,later)
    verifyGone(fresh,later,1)
    assert.equal(fresh.inspect(later).topic,null)
    expect(fresh.observe(reactions[1],later),'withdrawn')
    expect(fresh.observe({ ...reactions[1],revision:2 },later),'observed')
    expect(fresh.withdraw('cat-1',1,later),'stale')
    assert.equal(fresh.inspect(later).topic,'cat')
  } finally { fresh.close() }
  raw(win.file, db => {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
    for(const table of ['questions','attempts','evidence','results'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0)
    assert(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name IN ('open_loops','memories','raw_messages')").get())
  })
  console.log('PASS restart, one result, no retained token in view, cascading withdrawal and version fence')

  for(const ref of ['frame-one','frame-two','cat-0']) {
    const { space,token,id } = seed('remove-'+ref)
    expect(space.withdraw(ref,1,start),'withdrawn') // A rollback cannot prevent revocation.
    expect(space.finish(token,later),'stale')
    expect(space.claim(id,later),'absent')
    verifyGone(space,later)
    assert(!space.inspect(later).observations.some(r=>r.ref===ref))
  }
  const narrowed = seed('narrowed')
  expect(narrowed.space.observe({ ...frame,scope:'group' },next),'outside-scope')
  assert.equal(narrowed.space.inspect(next).reserved,1)
  expect(narrowed.space.observe({ ...frame,revision:2,scope:'group' },next),'outside-scope')
  expect(narrowed.space.finish(narrowed.token,next),'stale')
  expect(narrowed.space.observe(frame,next),'withdrawn')
  verifyGone(narrowed.space,next)
  const off = seed('scope-off')
  off.space.configure({...config,enabled:false},next)
  expect(off.space.observe({...frame,revision:2,actor:'owner'},start),'outside-scope')
  off.space.configure(config,next)
  verifyGone(off.space,next)
  const expiry = seed('expiry',{first:{...frame,expiresAt:later}})
  expect(expiry.space.finish(expiry.token,later),'stale')
  verifyGone(expiry.space,later)
  const changed = seed('revision')
  expect(changed.space.observe({...frame,revision:2,value:['水边','水边']},next),'observed')
  expect(changed.space.finish(changed.token,later),'stale')
  verifyGone(changed.space,later)
  const negative = seed('reconsider')
  negative.space.observe({...reactions[0],ref:'new-reaction',observedAt:next,value:'小猫看腻了'},next)
  expect(negative.space.finish(negative.token,next),'rest')
  assert.equal(negative.space.inspect(next).reserved,0)
  expect(negative.space.claim(negative.id,next),'rest')
  console.log('PASS source revocation during work, replacement, expiry and negative evidence')

  const paused = seed('paused')
  paused.space.configure({enabled:false,budget:1},start)
  expect(paused.space.inspect(next),'off')
  paused.space.configure(config,next)
  expect(paused.space.finish(paused.token,next),'stale')
  paused.space.configure({enabled:true,budget:0},next)
  expect(paused.space.claim(paused.id,next),'budget')
  paused.space.configure(config,next)
  const again = paused.space.claim(paused.id,next)
  expect(again,'claimed')
  assert.notEqual(again.token,paused.token)
  expect(paused.space.finish(again.token,next+LEASE_MS),'stale')
  expect(paused.space.finish(again.token,next+1),'clock-rollback')
  assert.equal(paused.space.inspect(next+LEASE_MS).reserved,0)
  const two = seed('two')
  for (const r of impressions('art')) two.space.observe({ ...r,observedAt:r.observedAt+day },next)
  two.space.observe({ ...frame,ref:'other-one',topic:'art',observedAt:next,value:['蓝','蓝'] },next)
  const other = two.space.begin(next)
  expect(other,'opened')
  two.space.observe({ ...follow,ref:'other-two',topic:'art',observedAt:later,value:['红','蓝'] },later)
  expect(two.space.claim(other.id,later),'budget')
  expect(two.space.finish(two.token,later),'rest')
  const token = two.space.claim(other.id,later)
  expect(token,'claimed')
  expect(two.space.finish(token.token,later),'done')
  two.space.withdraw('frame-one',1,later)
  assert.equal(two.space.inspect(later).results.length,1)
  console.log('PASS policy changes, clock guard, expired leases, shared budget and independent topics')

  const stale = seed('restore')
  const backup = join(root,'prior.sqlite')
  copyFileSync(stale.file,backup)
  stale.space.withdraw('frame-one',1,next)
  close(stale.space)
  copyFileSync(backup,stale.file)
  assert.throws(()=>openSpace({directory:stale.directory,soulId}),/retention mismatch/)
  const priorClock = seed('prior-clock')
  copyFileSync(priorClock.file,backup)
  priorClock.space.inspect(next+100)
  close(priorClock.space)
  copyFileSync(backup,priorClock.file)
  assert.throws(()=>openSpace({directory:priorClock.directory,soulId}),/retention mismatch/)
  const torn = seed('torn')
  close(torn.space)
  writeFileSync(torn.file+'.retention','invalid')
  assert.throws(()=>openSpace({directory:torn.directory,soulId}),/retention mismatch/)
  const edited = seed('edited')
  raw(edited.file,db=>db.exec("UPDATE observations SET content='[]' WHERE ref='frame-two'"))
  assert.throws(()=>edited.space.finish(edited.token,next),/integrity mismatch/)
  edited.space.withdraw('frame-two',1,next)
  verifyGone(edited.space,next)
  assert(!readFileSync(edited.file).includes(Buffer.from('椅背')))
  console.log('PASS stale database, torn generation, altered samples and removal from queryable state')
} finally {
  for (const space of spaces) space.close()
  rmSync(root,{recursive:true,force:true,maxRetries:3})
}
