// Synthetic clock only. The writer exits before either wake worker opens the space.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { history, start } from './autonomy_probe.mjs'

const soulId = 'synthetic-clock-race'
const day = 86_400_000, next = start + day, intervalMs = 60_000
const common = { origin: 'synthetic', revision: 1, actor: 'self', scope: 'self', topic: 'cat', expiresAt: start + 10 * day }
const frame = { ...common, kind: 'sample', depth: 'labels' }

function seed(directory) {
  const api = createSpace({ directory, soulId, now: start })
  try {
    api.configure({ enabled: true, budget: 1 }, start)
    history('cat').forEach(({ at, impression }, i) => {
      api.observe({ ...common, ref: 'reaction-' + i, kind: 'impression', depth: 'reaction',
        observedAt: at, value: impression }, start)
    })
    api.observe({ ...frame, ref: 'frame-1', observedAt: start, value: ['窗边','窗边','纸箱','窗边'] }, start)
    const schedule = api.schedule({ enabled: true, intervalMs }, start)
    assert.equal(schedule.status, 'scheduled')
    assert.equal(api.wake(schedule.nextAt, schedule.generation).status, 'opened')
    return schedule.generation
  } finally { api.close() }
}

function exercise(api, op, generation) {
  if (op === 'observe') return api.observe({ ...frame, ref: 'frame-2', observedAt: next,
    value: ['纸箱','椅背','椅背','窗边'] }, next).status
  if (op === 'wake') return api.wake(next, generation).status
  const at = next + 2 * intervalMs
  if (op === 'prepare-inquiry') {
    api.configure({enabled:true,budget:2},at)
    api.setInquiry({enabled:true,limit:2},at)
    api.observe({...common,topic:'open',kind:'present',depth:'read',ref:'new',observedAt:at,
      value:'叶片背面有一小排水珠，叶面上却没看见。'},at)
    return api.wake(at,generation).status
  }
  if (op === 'propose') {
    const work = api.takeInquiry(at)
    if (work.status !== 'issued') return work.status
    const reply = {decision:'ask',question:'附近的叶片背面也有水珠吗？',citations:[{n:1,quote:'背面有一小排水珠'}]}
    return api.finishInquiry(work.token,reply,at).status
  }
  if (op === 'verify-inquiry') {
    const view = api.inquiries(at)
    assert.deepEqual([view.used,view.questions.length],[1,1])
    assert.equal(api.takeInquiry(at).status,'empty')
    api.withdraw('new',1,at)
    assert.deepEqual(api.inquiries(at).questions,[])
    assert.equal(api.inspect(at).results.length,1)
    return 'verified'
  }
  // A full day of missed intervals must have produced just one further review.
  const { checks, reviews, nextAt } = api.clockState()
  assert.deepEqual([checks, reviews, nextAt], [2, 2, next + intervalMs])
  const view = api.inspect(next)
  assert.deepEqual([view.results.length, view.spent, view.reserved], [1, 1, 0])
  assert.equal(api.wake(next, generation).status, 'early')
  assert.equal(api.wake(nextAt, generation).status, 'quiet')
  const state = api.clockState()
  assert.deepEqual([state.checks, state.reviews, state.nextAt], [3, 2, nextAt + intervalMs])
  assert.deepEqual(api.inspect(nextAt).results, view.results)
  return 'verified'
}

function launch(directory) {
  const child = fork(fileURLToPath(import.meta.url), ['--worker'], {
    cwd: directory, windowsHide: true, execArgv: ['--no-warnings'], timeout: 15_000, killSignal: 'SIGKILL'
  })
  const closed = new Promise(resolve => child.once('close', resolve))
  const receive = () => Promise.race([
    once(child, 'message').then(([reply]) => reply),
    closed.then(code => { throw Error('Clock worker exited before reply: ' + code) })
  ])
  return { child, closed, receive }
}

async function run(directory, generation, op, expected) {
  const workers = []
  try {
    for (let i = 0; i < expected.length; i++) workers.push(launch(directory))
    const ready = await Promise.all(workers.map(w => w.receive()))
    assert.deepEqual(ready, expected.map(() => 'ready'))
    const replies = await Promise.all(workers.map(w => {
      const reply = w.receive()
      w.child.send({ op, generation })
      return reply
    }))
    assert.deepEqual(replies.sort(), expected)
    for (const w of workers) assert.equal(await w.closed, 0)
  } finally {
    for (const { child } of workers) if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    await Promise.all(workers.map(w => w.closed))
  }
}

if (process.argv[2] === '--worker' && process.send) {
  const api = openSpace({ directory: process.cwd(), soulId })
  process.once('message', ({ op, generation }) => {
    try { process.send(exercise(api, op, generation)) }
    finally { api.close(); process.disconnect() }
  })
  process.send('ready')
} else {
  const root = mkdtempSync(join(tmpdir(), 'soul-autonomy-clock-race-'))
  const directory = join(root, 'space')
  try {
    const generation = seed(directory)
    await run(directory, generation, 'observe', ['observed'])
    await run(directory, generation, 'wake', ['done', 'early'])
    await run(directory, generation, 'replay', ['verified'])
    await run(directory, generation, 'prepare-inquiry', ['inquiry-ready'])
    await run(directory, generation, 'propose', ['asked', 'empty'])
    await run(directory, generation, 'verify-inquiry', ['verified'])
    console.log('autonomy clock race OK | concurrent wake and inquiry, one claim, restart, withdrawal, quiet check')
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
}
