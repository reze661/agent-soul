// Synthetic observations only. Each round owns a fresh space under the test root.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace, LEASE_MS } from '../packages/autonomy/space.mjs'
import { history, start } from './autonomy_probe.mjs'

const script = fileURLToPath(import.meta.url)
const soulId = 'synthetic-race'
const day = 86_400_000
const next = start + day
const firstSource = 'frame-1'

function seed(directory) {
  const api = createSpace({ directory, soulId, now: start })
  const common = { origin: 'synthetic', revision: 1, actor: 'self', scope: 'self', topic: 'cat', expiresAt: start + 10 * day }
  const frame = { ...common, kind: 'sample', depth: 'labels' }
  try {
    api.configure({ enabled: true, budget: 1 }, start)
    history('cat').forEach(({ at, impression }, i) => {
      api.observe({ ...common, ref: 'reaction-' + i, kind: 'impression', depth: 'reaction',
        observedAt: at, value: impression }, start)
    })
    api.observe({ ...frame, ref: firstSource, observedAt: start, value: ['窗边','窗边','纸箱','窗边'] }, start)
    const opened = api.begin(start)
    assert.equal(opened.status, 'opened')
    api.observe({ ...frame, ref: 'frame-2', observedAt: next, value: ['纸箱','椅背','椅背','窗边'] }, next)
    return opened.id
  } finally { api.close() }
}

function worker() {
  const api = openSpace({ directory: process.cwd(), soulId })
  let held
  process.on('message', ({ op, id, now, delay, token }) => {
    if (op === 'claim') {
      const claim = () => {
        const result = api.claim(id, now)
        if (result.status === 'claimed') held = result.token
        process.send(result)
      }
      if (delay) setTimeout(claim, delay)
      else claim()
    } else if (op === 'settle') {
      process.send(api.finish(token, now))
    } else if (op === 'withdraw') {
      process.send(api.withdraw(firstSource, 1, now))
    } else if (op === 'commit') {
      assert.equal(api.finish(held, now).status, 'done')
      process.exit(0) // No close or acknowledgement after the commit.
    } else if (op === 'replay') {
      const before = api.inspect(now)
      assert.equal(before.results.length, 1)
      assert.equal(before.results[0].question, id)
      assert.equal(before.spent, 1)
      assert.equal(before.reserved, 0)
      assert.equal(api.claim(id, now).status, 'done')
      assert.equal(api.finish(token, now).status, 'stale')
      const after = api.inspect(now)
      assert.deepEqual(after.results, before.results)
      assert.equal(after.spent, 1)
      assert.equal(after.reserved, 0)
      api.close()
      process.disconnect()
    }
  })
  process.send('ready')
}

function launch(directory) {
  const child = fork(script, ['--worker'], {
    cwd: directory, windowsHide: true, execArgv: ['--no-warnings'], timeout: 15_000, killSignal: 'SIGKILL'
  })
  const closed = new Promise(resolve => child.once('close', resolve))
  function receive() {
    return Promise.race([
      once(child, 'message').then(([message]) => message),
      closed.then(code => { throw Error('Worker exited before reply: ' + code) })
    ])
  }
  const ready = receive()
  const claim = (id, now, delay = 0) => {
    const reply = receive()
    child.send({ op: 'claim', id, now, delay })
    return reply
  }
  function settle(op, token) {
    const reply = receive()
    child.send({ op, token, now: next })
    return reply
  }
  return { child, ready, claim, settle, closed }
}

async function race(directory, delays, crash, reverse) {
  const id = seed(directory)
  const workers = []
  try {
    workers.push(launch(directory))
    workers.push(launch(directory))
    assert.deepEqual(await Promise.all(workers.map(w => w.ready)), ['ready', 'ready'])
    if (reverse) workers.reverse()
    // Both claims use the same clock. Neither process may finish until both have replied.
    const claims = await Promise.all(workers.map((w, i) => w.claim(id, next, delays[i])))
    assert.deepEqual(claims.map(c => c.status).sort(), ['busy', 'claimed'])
    const index = claims.findIndex(c => c.status === 'claimed')
    let winner = workers[index], token = claims[index].token, now = next
    assert.ok(token)
    const loser = workers[1 - index]
    if (crash) {
      assert.ok(winner.child.kill('SIGKILL'))
      await winner.closed
      now += LEASE_MS
      assert.equal((await loser.claim(id, now - 1)).status, 'busy')
      const fresh = await loser.claim(id, now)
      assert.equal(fresh.status, 'claimed')
      assert.ok(fresh.token)
      assert.notDeepEqual(fresh.token, token)
      const api = openSpace({ directory, soulId })
      try {
        assert.equal(api.finish(token, now).status, 'stale')
        const state = api.inspect(now)
        assert.equal(state.results.length, 0)
        assert.equal(state.spent, 0)
        assert.equal(state.reserved, 1)
      } finally { api.close() }
      winner = loser
      token = fresh.token
    } else {
      loser.child.kill()
      await loser.closed
    }
    winner.child.send({ op: 'commit', now })
    assert.equal(await winner.closed, 0)

    const replay = launch(directory)
    workers.push(replay)
    assert.equal(await replay.ready, 'ready')
    replay.child.send({ op: 'replay', id, token, now: now + LEASE_MS })
    assert.equal(await replay.closed, 0)
  } finally {
    for (const { child } of workers) if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    await Promise.all(workers.map(w => w.closed))
  }
}

async function compete(directory, withdraw) {
  const id = seed(directory)
  const workers = []
  try {
    workers.push(launch(directory))
    workers.push(launch(directory))
    await Promise.all(workers.map(w => w.ready))
    const ticket = await workers[0].claim(id, next)
    assert.equal(ticket.status, 'claimed')
    const [first, second] = await Promise.all([
      workers[0].settle('settle', ticket.token),
      workers[1].settle(withdraw ? 'withdraw' : 'settle', ticket.token)
    ])
    const api = openSpace({ directory, soulId })
    try {
      const view = api.inspect(next)
      assert.equal(view.reserved, 0)
      if (withdraw) {
        assert.equal(second.status, 'withdrawn')
        assert.ok(['done', 'stale'].includes(first.status))
        assert.equal(view.spent, Number(first.status === 'done'))
        assert.equal(view.results.length, 0)
        assert.equal(view.questions.length, 0)
      } else {
        assert.deepEqual([first.status, second.status].sort(), ['done', 'stale'])
        assert.equal(view.spent, 1)
        assert.equal(view.results.length, 1)
      }
    } finally { api.close() }
  } finally {
    for (const { child } of workers) if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    await Promise.all(workers.map(w => w.closed))
  }
}

if (process.argv[2] === '--worker' && process.send) {
  worker()
} else {
  const root = mkdtempSync(join(tmpdir(), 'soul-autonomy-race-'))
  try {
    await race(join(root, 'together'), [0, 0], false, false)
    await race(join(root, 'reverse'), [0, 0], true, true)
    await race(join(root, 'lag-a'), [20, 0], true, false)
    await race(join(root, 'lag-b'), [0, 20], false, false)
    await compete(join(root, 'two-commits'), false)
    await compete(join(root, 'withdraw-during-commit'), true)
    console.log('autonomy race OK | 4 claim schedules, interrupted worker, replay, duplicate commit, concurrent withdrawal')
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
}
