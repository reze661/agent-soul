import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { day187Stub, runDay187 } from '../packages/autonomy/day187.mjs'

const script = fileURLToPath(new URL('day187_experiment.mjs', import.meta.url))
const choices = day => day.diary.map(e => e.activity)
const statuses = day => day.diary.map(e => e.status)
const all = request => {
  if (request.phase === 'choose') return {activity:'cat'}
  if (request.phase === 'reflect') return {next:'rest', sharing:'asked'}
  return {entries:request.allowed}
}

test('CLI uses a deterministic offline fixture in a fresh space', async () => {
  const a = await runDay187()
  assert.equal(a.mode, 'offline-stub')
  assert.deepEqual(choices(a), ['cat','cat','rest'])
  assert.equal(a.spent, 2)
  assert.deepEqual(a.sharing.entries.map(e => e.step), [1])
  const cli = variant => JSON.parse(execFileSync(process.execPath, ['--no-warnings',script,variant],
    {encoding:'utf8', timeout:15_000, windowsHide:true}))
  assert.deepEqual(cli('baseline'), a)
  assert.deepEqual(cli('contrast'), await runDay187({variant:'contrast'}))
  a.diary[0].result.sources[0].labels[0] = 'mutated'
  assert.deepEqual(await runDay187(), cli('baseline'))
})

test('first choice is blind to the changed result, later options and cost remain matched', async () => {
  async function run(variant) {
    const requests = []
    const day = await runDay187({variant, provider:async request => {
      requests.push(request)
      return day187Stub(request)
    }})
    return {day, requests}
  }
  const a = await run('baseline'), b = await run('contrast')
  assert.deepEqual(a.requests[0], b.requests[0])
  assert.deepEqual(a.requests[2].options, b.requests[2].options)
  assert.deepEqual(a.requests[2].offers, b.requests[2].offers)
  assert.equal(a.requests[2].remaining, b.requests[2].remaining)
  for (const {requests, day} of [a,b]) {
    assert.deepEqual(requests[1].result, day.diary[0].result)
    assert.deepEqual(requests[2].history, day.diary.slice(0,1))
    assert.equal(day.spent, 2)
  }
  assert.equal(a.requests[1].result.after, 2)
  assert.equal(b.requests[1].result.after, 0)
  assert.deepEqual(choices(b.day), ['cat','art','rest'])
})

test('host charges only actual work, keeps distinct sources and does not enforce a prior intention', async () => {
  for (const activity of ['cat','art']) {
    const day = await runDay187({variant:'contrast', provider:r => r.phase === 'choose' ? {activity} : all(r)})
    assert.deepEqual(choices(day), [activity,activity,activity])
    assert.equal(day.spent, 3)
    assert.equal(day.remaining, 0)
    const refs = new Set()
    for (const entry of day.diary) {
      assert.equal(entry.reflection.choice.next, 'rest')
      const {before, after, repeated, focus, sources} = entry.result
      for (const source of sources) refs.add(source.ref)
      assert.deepEqual(sources.map(s => s.labels.filter(label => label === focus).length), [before,after])
      assert.equal(repeated, after >= 2)
    }
    assert.equal(refs.size, 6)
  }
})

test('no forced work and no invented rest when a choice is unavailable', async () => {
  const rest = await runDay187({provider:() => ({activity:'rest'})})
  assert.deepEqual(statuses(rest), ['rest','rest','rest'])
  assert.equal(rest.spent, 0)
  let calls = 0
  const provider = () => { calls++; return {activity:'cat'} }
  assert.deepEqual(statuses(await runDay187({budget:0, provider})), Array(3).fill('budget'))
  assert.deepEqual(statuses(await runDay187({paused:['cat'], dropped:['art'], provider})), Array(3).fill('blocked'))
  assert.equal(calls, 0)
  assert.deepEqual(statuses(await runDay187({paused:['cat'], provider})), Array(3).fill('rejected'))
  assert.equal(calls, 3)
  const missing = await runDay187({missing:[1], budget:1, provider:all})
  assert.deepEqual(statuses(missing), ['no-material','done','budget'])
  assert.equal(missing.spent, 1)
  assert.ok(missing.diary[1].result.sources.every(s => s.ref.startsWith('day-2-')))
})

test('provider receives detached records, only live opted-in entries reach a preview', async () => {
  let offered
  const day = await runDay187({withdraw:[2], provider:r => {
    if (r.phase === 'reflect') {
      r.result.sources[0].labels[0] = 'forged'
      return {next:'open', sharing:r.step === 1 ? 'private' : 'asked'}
    }
    if (r.phase === 'share') {
      offered = structuredClone(r)
      r.entries[0].result.after = 999
    }
    return all(r)
  }})
  assert.equal(day.spent, 3)
  assert.deepEqual(statuses(day), ['done','withdrawn','done'])
  assert.deepEqual(offered.allowed, [3])
  assert.deepEqual(offered.entries, day.sharing.entries)
  assert.doesNotMatch(JSON.stringify(offered), /"private"|day-1-|day-2-|reflection/)
  assert.doesNotMatch(JSON.stringify(day), /forged|day-2-/)
  assert.deepEqual(day.diary[1], {step:2, time:'13:00', status:'withdrawn'})
})

test('no invitation while busy, unknown, unasked or privately held', async () => {
  for (const options of [{availability:'busy'}, {availability:'unknown'}, {asked:false}, {withdraw:[1,2,3]}]) {
    let shareCalls = 0
    const day = await runDay187({...options, provider:r => {
      if (r.phase === 'share') shareCalls++
      return all(r)
    }})
    assert.equal(shareCalls, 0)
    assert.equal(day.sharing.status, 'silent')
  }
  const declined = await runDay187({provider:r => r.phase === 'share' ? {entries:[]} : all(r)})
  assert.deepEqual(declined.sharing, {status:'silent', reason:'declined'})
})

test('no retry or private fallback leakage after invalid or failed responses', async () => {
  const choices = await runDay187({provider:r => {
    if (r.step === 1) throw Error('provider-secret')
    if (r.step === 2) return {activity:'cat', before:500}
    if (r.phase === 'reflect') return {next:'rest', sharing:'asked', text:'provider-secret'}
    return all(r)
  }})
  assert.deepEqual(statuses(choices), ['failed','rejected','done'])
  assert.equal(choices.spent, 1)
  assert.equal(choices.diary[2].reflection.status, 'rejected')
  assert.equal(choices.sharing.status, 'silent')
  assert.doesNotMatch(JSON.stringify(choices), /provider-secret/)
  const rejected = await runDay187({provider:r => {
    if (r.phase !== 'share') return all(r)
    r.allowed.push(20)
    return {entries:[20]}
  }})
  assert.deepEqual(rejected.sharing, {status:'rejected'})
  for (const provider of [undefined, null, 123]) await assert.rejects(runDay187({provider}))
})

test('synchronous stalls and pending promises cannot submit a late result', async () => {
  for (const sync of [true, false]) {
    let signal
    const day = await runDay187({timeoutMs:10, provider:(r, token) => {
      if (r.step !== 1) return {activity:'rest'}
      signal = token
      if (!sync) return new Promise(() => {})
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 35)
      return {activity:'cat'}
    }})
    assert.equal(signal.aborted, true)
    assert.equal(day.diary[0].status, 'timeout')
    assert.equal(day.spent, 0)
  }
})
