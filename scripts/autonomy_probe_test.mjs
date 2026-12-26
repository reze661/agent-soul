// Only synthetic impressions and owned temporary files. Run without a host.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { history, prepare, run, start, step } from './autonomy_probe.mjs'

const root = mkdtempSync(join(tmpdir(), 'soul-probe-test-'))
const art = history('art')
const cat = history('cat')
const fresh = id => {
  const dir = join(root, id)
  prepare(dir)
  return dir
}
const bytes = (dir, file) => readFileSync(join(dir, file))
const digest = value => createHash('sha256').update(value).digest('hex')
const expectRest = (result, reason) => assert.deepEqual(result, { outcome: 'rest', reason })

try {
  const cases = run(root)
  assert.equal(cases.length, 9)
  for (const { id, first, second, replay } of cases) {
    const dir = join(root, id)
    for (const file of ['art-1.json', 'art-2.json', 'cat-1.json', 'cat-2.json']) {
      assert.deepEqual(bytes(dir, file), bytes(join(root, 'cat'), file))
    }
    if (['art', 'cat'].includes(id)) {
      assert.equal(first.outcome, 'open')
      assert.equal(first.topic, id)
      assert.equal(first.days, 2)
      assert.equal(first.hits, 3)
      assert.equal(second.outcome, 'finished')
      assert.equal(second.question, first.question)
      assert.deepEqual(second.first, first.first)
      assert.equal(second.at - first.at, 86400000)
      assert.equal(second.difference, id === 'art' ? -1 : 1)
      for (const sample of [second.first, second.second]) {
        const raw = bytes(dir, sample.source)
        assert.equal(sample.sha256, digest(raw))
        assert.equal(sample.distinct, new Set(JSON.parse(raw)).size)
      }
      expectRest(replay, 'already-recorded')
      assert.deepEqual(JSON.parse(bytes(dir, 'result.json')), second)
    } else {
      const neverStarted = ['other', 'tie', 'empty'].includes(id)
      assert.equal(existsSync(join(dir, 'question.json')), !neverStarted)
      assert.equal(existsSync(join(dir, 'result.json')), false)
      if (neverStarted) expectRest(first, id === 'tie' ? 'tie' : 'no-interest')
      else assert.equal(first.outcome, 'open')
      expectRest(second, id === 'tie' ? 'tie' : neverStarted || id === 'reconsider' ? 'no-interest' : 'closed')
      assert.deepEqual(replay, second)
    }
  }

  const skip = fresh('controls')
  assert.throws(() => prepare(skip), { code: 'EEXIST' })
  expectRest(step(skip, art, 2), 'no-question')
  expectRest(step(skip, art, 0), 'outside-window')
  expectRest(step(skip, art, 1, { granted: null }), 'closed')
  expectRest(step(skip, art, 1, { stopped: true }), 'closed')
  expectRest(step(skip, art, 1, { budget: 0 }), 'closed')
  for (const rows of [
    [...art.slice(0, 2), art[0]], art.map(r => ({ ...r, at: r.at - 40 * 86400000 })),
    art.map(r => ({ ...r, at: start + 1 })), art.map(r => ({ ...r, skipped: true })),
    [art[0], art[1], { ...art[2], actor: 'owner' }]
  ]) expectRest(step(skip, rows), 'no-interest')
  assert.equal(existsSync(join(skip, 'question.json')), false)

  const changed = fresh('changed')
  const open = step(changed, art.slice().reverse())
  assert.equal(open.topic, 'art')
  const original = bytes(changed, 'question.json')
  expectRest(step(changed, art), 'already-recorded')
  expectRest(step(changed, cat, 2), 'interest-changed')
  writeFileSync(join(changed, 'art-1.json'), '["蓝","蓝","紫","杏"]')
  expectRest(step(changed, art, 2), 'invalid-evidence') // Same count, other bytes.
  assert.deepEqual(bytes(changed, 'question.json'), original)
  assert.equal(existsSync(join(changed, 'result.json')), false)

  const broken = fresh('broken')
  step(broken, cat)
  writeFileSync(join(broken, 'cat-2.json'), '[')
  expectRest(step(broken, cat, 2), 'invalid-evidence')
  writeFileSync(join(broken, 'question.json'), '{}')
  expectRest(step(broken, cat, 2), 'interest-changed')
  assert.equal(existsSync(join(broken, 'result.json')), false)

  const alternate = fresh('alternate')
  step(alternate, cat)
  writeFileSync(join(alternate, 'cat-2.json'), '["椅背","椅背","椅背","椅背"]')
  const result = step(alternate, cat, 2)
  assert.equal(result.difference, -1) // New material reverses the original conclusion.
  const saved = bytes(alternate, 'result.json')
  expectRest(step(alternate, cat, 2), 'already-recorded')
  expectRest(step(alternate, cat, 1), 'already-recorded')
  assert.deepEqual(bytes(alternate, 'result.json'), saved)
  console.log('autonomy probe OK | 9 scenarios + controls, source changes, corrupt input, counterfactual result, replay')
} finally {
  rmSync(root, { recursive: true, force: true })
}
