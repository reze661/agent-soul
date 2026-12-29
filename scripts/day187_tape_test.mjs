import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runDay187, day187Stub } from '../packages/autonomy/day187.mjs'
import { replayDay } from './day187_tape.mjs'

test('replay verifies requests, length and outcomes independently of the adapter', async () => {
  const turns = []
  const output = await runDay187({provider(request) {
    const reply = JSON.stringify(day187Stub(request))
    turns.push({request,reply})
    return reply
  }})
  const tape = {format:1, variant:'baseline', turns, output}
  assert.deepEqual(await replayDay(tape), output)
  for (const alter of [
    t => { t.turns[0].request.options = ['rest'] },
    t => { t.turns.splice(1, 1) },
    t => { t.turns.push(t.turns[0]) },
    t => { t.turns.at(-1).reply = '{"entries":[]}' },
    t => { t.output.spent++ },
    t => { t.variant = 'contrast' }
  ]) {
    const copy = structuredClone(tape)
    alter(copy)
    await assert.rejects(replayDay(copy))
  }
})

test('a fresh share adapter can only see live, shareable facts, and cannot fall back', async () => {
  const daytime = [], evening = []
  const provider = r => {
    daytime.push(r.phase)
    if (r.phase === 'choose') return {activity:'art'}
    return {next:'open',sharing:r.step === 2 ? 'private' : 'asked'}
  }
  const shareProvider = r => {
    evening.push(structuredClone(r))
    return {entries:r.allowed}
  }
  const report = await runDay187({provider,shareProvider,withdraw:[1]})
  assert.deepEqual(daytime,['choose','reflect','choose','reflect','choose','reflect'])
  assert.deepEqual(evening.map(r=>r.allowed),[[3]])
  assert.equal(evening[0].phase,'share')
  assert.doesNotMatch(JSON.stringify(evening), /day-1-|day-2-|"history"|"reflection"/)
  assert.deepEqual(report.sharing.entries, evening[0].entries)
  assert.equal(report.spent,3)
  const failed = await runDay187({provider,shareProvider:()=>{throw Error('unavailable')}})
  assert.equal(failed.sharing.status,'failed')
  assert(!daytime.includes('share'))
  await assert.rejects(runDay187({provider,shareProvider:null}))
  await assert.rejects(runDay187({shareProvider}))
})
