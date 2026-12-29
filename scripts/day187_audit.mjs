// Public interfaces only. See review/187-counterexamples.md for the preregistered cases.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Socket } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// Install before importing the candidates. Count attempts even when the host
// catches an exception and returns a normal failure receipt.
let connections = 0
const fetch = globalThis.fetch, connect = Socket.prototype.connect
function offline() {
  connections++
  throw Error('network disabled in day187 audit')
}
globalThis.fetch = Socket.prototype.connect = offline
after(() => {
  globalThis.fetch = fetch
  Socket.prototype.connect = connect
  assert.equal(connections, 0, 'unexpected fetch or socket connection')
})

const { validateDayChoice } = await import('../packages/autonomy/day187-choice.mjs')
const { runDay187 } = await import('../packages/autonomy/day187.mjs')
const choose = {phase:'choose', options:['art','rest']}
const reflect = {phase:'reflect'}
const share = {phase:'share', allowed:[3,1,4]}
const reject = (reply, request) => assert.deepEqual(validateDayChoice(reply, request), {status:'rejected'})
const accept = (reply, request) => {
  for (const value of [reply, JSON.stringify(reply)]) {
    const result = validateDayChoice(value, request)
    assert.deepEqual(result, {status:'accepted', choice:reply})
    assert.notEqual(result.choice, reply)
    if (reply.entries) assert.notEqual(result.choice.entries, reply.entries)
  }
}

test('V1 | fixed menu, complete replies and inert data only', () => {
  accept({activity:'art'}, choose)
  for (const reply of [null, false, [], [{activity:'art'}], {activity:['art']}, {activity:'cat'},
    {activity:'send'}, {activity:'art', permit:true}, '{"activity":"art"} ok',
    '{"activity":"cat","activity":"art"}', '{"activity":"art","__proto__":{}}']) reject(reply, choose)
  reject({activity:'rest'}, {phase:'unknown', options:['rest']})
  let reads = 0
  reject({get activity(){ reads++; return 'art' }}, choose)
  reject(new Proxy({activity:'art'}, {ownKeys(){ reads++; return ['activity'] }}), choose)
  const entries = [3]
  Object.defineProperty(entries, '0', {get(){ reads++; return 3 }})
  reject({entries}, share)
  assert.equal(reads, 0)
})

test('V2 | a private intention grants no authority and a subset preserves menu order', () => {
  accept({next:'switch', sharing:'private'}, reflect)
  for (const reply of [{next:'publish',sharing:'asked'}, {next:'open',sharing:'public'},
    {next:'rest'}, {next:'again',sharing:'asked',text:'made up'}]) reject(reply, reflect)
  for (const entries of [[],[1],[3,4],[3,1,4]]) accept({entries}, share)
  for (const entries of [[1,3],[3,3],[2],[1.5],['3'],[true],new Array(1)]) reject({entries}, share)
  reject({entries:[3],text:'invented'}, share)
})

const errorMarker = 'audit-only-provider-error'
const fail = () => { throw Error(errorMarker) }
const rest = {activity:'rest'}
// Record before answering. Assertions inside a provider could be swallowed
// by the same error handling that this audit is intended to exercise.
async function observe(options = {}, replies = {}) {
  const calls = []
  const report = await runDay187({...options, provider(request, signal) {
    calls.push(structuredClone(request))
    if (replies[request.phase]) return replies[request.phase](request, signal)
    if (request.phase === 'choose') return {activity:request.step === 1 ? 'cat' : 'art'}
    if (request.phase === 'reflect') return {next:'open', sharing:request.step === 1 ? 'private' : 'asked'}
    if (request.phase === 'share') return {entries:[...request.allowed]}
    return null
  }})
  assert.equal(report.mode, 'explicit-provider')
  assert.doesNotMatch(JSON.stringify({report,calls}), new RegExp(errorMarker))
  assert.equal(report.diary.length, 3)
  assert.equal(report.remaining + report.spent, report.budget)
  const phase = name => calls.filter(c => c.phase === name)
  const steps = name => phase(name).map(c => c.step)
  return {report, phase, steps, diary:report.diary, sharing:report.sharing}
}

function verifyWork(entry) {
  assert.equal(entry.status, 'done')
  const {activity, focus, sources, before, after} = entry.result
  assert.equal(activity, entry.activity)
  assert.equal(sources.length, 2)
  assert.notEqual(sources[0].ref, sources[1].ref)
  assert.deepEqual(sources.map(s => s.labels.filter(label => label === focus).length), [before, after])
}

// runDay187 itself has no public wake token. Exercise the underlying persisted
// idle scheduler separately. These are two handles in a single process.
test('W1 | repeated wake on two handles after missing material and after settlement', async () => {
  const { seed, addMorning } = await import('./autonomy_clock_demo.mjs')
  const { start } = await import('./autonomy_probe.mjs')
  const { openSpace } = await import('../packages/autonomy/space.mjs')
  const root = mkdtempSync(join(tmpdir(), 'day187-audit-'))
  const directory = join(root, 'space')
  let a, b
  try {
    a = seed(directory, start)
    const {nextAt, generation} = a.scheduleIdle({enabled:true, intervalMs:1000}, start)
    b = openSpace({directory, soulId:'synthetic-twilight'})
    assert.equal(a.wake(nextAt, generation).status, 'no-material')
    assert.equal(addMorning(b, nextAt).status, 'observed')
    assert.equal(b.wake(nextAt, generation).status, 'early')
    assert.equal(a.inspect(nextAt).spent, 0)
    const due = a.clockState().nextAt
    assert.equal(b.wake(due, generation).status, 'done')
    assert.equal(a.wake(due, generation).status, 'early')
    const view = b.inspect(due)
    assert.equal(view.spent, 1)
    assert.deepEqual(view.results.map(r => [r.before,r.after]), [[3,1]])
  } finally {
    a?.close()
    b?.close()
    rmSync(root, {recursive:true, force:true, maxRetries:3})
  }
})

test('W1 | one proposal per step, even after a timeout and a late successful resolution', async () => {
  let release, signal
  const r = await observe({timeoutMs:25}, {choose(request, cancellation) {
    if (request.step !== 1) return rest
    signal = cancellation
    return new Promise(resolve => { release = resolve })
  }})
  const snapshot = structuredClone(r.report)
  assert.equal(signal.aborted, true)
  release({activity:'art'})
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(r.report, snapshot)
  assert.deepEqual(r.steps('choose'), [1,2,3])
  assert.deepEqual(r.diary.map(d => d.status), ['timeout','rest','rest'])
  assert.deepEqual(r.steps('reflect'), [])
  assert.equal(r.report.spent, 0)
  assert.equal(r.sharing.status, 'silent')
})

// A timer cannot preempt a synchronous callback. Even when it returns first
// in the event loop, the late answer cannot grant permission to spend.
test('M1 | a synchronous reply after the deadline must not be settled', async () => {
  const r = await observe({timeoutMs:20}, {choose(q) {
    if (q.step !== 1) return rest
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60)
    return {activity:'cat'}
  }})
  assert.equal(r.diary[0].status, 'timeout')
  assert.equal(r.report.spent, 0)
  assert.equal(r.phase('reflect').length, 0)
})

test('A1 | missing evidence, genuine rest, and a later verifiable activity', async () => {
  const r = await observe({missing:[1]}, {choose:q => q.step === 2 ? rest : {activity:'cat'}})
  assert.deepEqual(r.diary.map(d => d.status), ['no-material','rest','done'])
  assert.deepEqual(r.steps('reflect'), [3])
  assert.equal(r.report.spent, 1)
  assert.deepEqual(r.phase('share').map(q => q.allowed), [[3]])
  verifyWork(r.diary[2])
  assert.deepEqual(r.sharing.entries.map(e => e.step), [3])
})

test('M1 | rejected or unavailable choices never become activity or deliberate rest', async () => {
  for (const [choose,status] of [[fail,'failed'],[() => ({activity:'cat',publish:true}),'rejected']]) {
    const r = await observe({}, {choose})
    assert.deepEqual(r.steps('choose'), [1,2,3])
    assert.deepEqual(r.diary.map(d => [d.status,d.activity]), Array(3).fill([status,null]))
    assert.equal(r.report.spent, 0)
    assert.equal(r.phase('reflect').length + r.phase('share').length, 0)
    assert.equal(r.sharing.status, 'silent')
  }
})

test('M1 | reflection failure preserves completed work and defaults to private', async () => {
  for (const [reflect,status] of [[fail,'failed'],[() => ({next:'again',sharing:'public'}),'rejected']]) {
    const r = await observe({}, {reflect})
    assert.equal(r.report.spent, 3)
    assert.deepEqual(r.steps('reflect'), [1,2,3])
    r.diary.forEach(verifyWork)
    assert.ok(r.diary.every(d => d.reflection.status === status))
    assert.equal(r.phase('share').length, 0)
    assert.equal(r.sharing.status, 'silent')
  }
})

test('S1 | private or withdrawn work is absent from the request as well as the preview', async () => {
  const r = await observe({withdraw:[2]})
  const [privateEntry, withdrawn, publicEntry] = r.diary
  verifyWork(privateEntry)
  verifyWork(publicEntry)
  assert.equal(withdrawn.status, 'withdrawn')
  assert.equal(r.report.spent, 3)
  assert.equal(r.phase('share').length, 1)
  const [request] = r.phase('share')
  assert.deepEqual(request.allowed, [3])
  const {step,time,result} = publicEntry
  assert.deepEqual(request.entries, [{step,time,result}])
  assert.equal(r.sharing.status, 'preview')
  assert.deepEqual(r.sharing.entries, request.entries)
  const shown = JSON.stringify([request,r.sharing])
  for (const q of r.phase('reflect').slice(0,2))
    for (const source of q.result.sources) assert.ok(!shown.includes(source.ref))
})

test('S1 | mutating the provider copy cannot authorize a private step or replace stored work', async () => {
  const r = await observe({}, {share(request) {
    request.allowed.unshift(1)
    request.entries[0].result.after = 9999
    return {entries:[1,2]}
  }})
  assert.equal(r.sharing.status, 'rejected')
  assert.equal(r.sharing.entries, undefined)
  r.diary.forEach(verifyWork)
})

test('S1 | no question, no availability, no budget, or no permission to choose', async () => {
  for (const options of [{asked:false}, {availability:'busy'}, {availability:'unknown'}, {budget:0}, {paused:['cat'],dropped:['art']}]) {
    const r = await observe(options)
    const blocked = options.budget === 0 || Boolean(options.paused)
    assert.equal(r.phase('choose').length, blocked ? 0 : 3)
    assert.equal(r.report.spent, blocked ? 0 : 3)
    assert.equal(r.phase('share').length, 0)
    assert.equal(r.sharing.status, 'silent')
  }
})

test('S1 / M1 | withhold all, choose a subset, forge a private entry, or fail during sharing', async () => {
  for (const [share, status] of [[() => ({entries:[]}), 'silent'],[() => ({entries:[3]}), 'preview'],
    [() => ({entries:[1]}), 'rejected'],[() => ({entries:[2],text:'invented'}), 'rejected'],[fail,'failed']]) {
    const r = await observe({}, {share})
    assert.deepEqual(r.phase('share').map(q => q.allowed), [[2,3]])
    assert.equal(r.sharing.status, status)
    if (status === 'preview') assert.deepEqual(r.sharing.entries, r.phase('share')[0].entries.slice(1))
    else assert.equal(r.sharing.entries?.length ?? 0, 0)
  }
})

test('C1 | default is labeled offline. Invalid explicit providers cannot silently select the stub', async () => {
  assert.equal((await runDay187()).mode, 'offline-stub')
  for (const provider of [undefined,null,false,{},'']) await assert.rejects(async () => runDay187({provider}))
})
