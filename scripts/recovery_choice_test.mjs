import assert from 'node:assert/strict'
import test from 'node:test'
import { observation } from '../packages/autonomy/choice.mjs'
import { chooseIdle } from '../packages/autonomy/idle-choice.mjs'
import { history, start } from './autonomy_probe.mjs'

const hour = 3_600_000
const week = 168 * hour
function inputs(topic, age = 15 * hour) {
  const row = (ref, kind, depth, observedAt, value) => observation({
    ref: topic + ref, revision: 1, actor: 'self', scope: 'self', topic, kind, depth,
    observedAt, expiresAt: start + week, value
  }, start)
  return [
    ...history(topic).map(({ impression }, i) =>
      row('-i' + i, 'impression', 'reaction', start - age - [24, 23, 0][i] * hour, impression)),
    row('-a', 'sample', 'labels', start - 2, ['甲', '甲']),
    row('-b', 'sample', 'labels', start - 1, ['乙', '丙'])
  ]
}
const cat = inputs('cat')
const miss = { topic: 'cat', after: 0, verified: start - 13 * hour }
const rested = Object.freeze({ ...miss, restedAt: start })
const decide = (hours, results, rows = cat) => chooseIdle({
  rows, results, now: start + hours * hour, remaining: 1, holds: { cat: 'open', art: 'open' }, used: new Set()
})

test('only elapsed rest reduces the existing weekly penalty, never above base', () => {
  for (const [hours, status] of [[0, 'rest'], [3, 'rest'], [12, 'ready'], [24, 'rest']]) {
    const original = decide(hours, [miss])
    const out = decide(hours, [rested])
    const [c] = out.candidates
    assert.equal(original.status, 'rest')
    assert.equal(original.candidates[0].bonus, -(1 - (13 + hours) / 168))
    assert.equal(c.base, original.candidates[0].base)
    assert.equal(c.bonus, original.candidates[0].bonus / 2 ** (hours / 3))
    assert.ok(c.score <= c.base)
    assert.equal(out.status, status)
    assert.equal(out.topic, status === 'ready' ? 'cat' : null)
    if (hours === 0) assert.deepEqual(out, original)
  }
  assert.equal(decide(12, [rested], inputs('cat', 30 * hour)).status, 'rest')
  assert.equal(decide(155, [rested]).candidates[0].bonus, 0)
})

test('rest may begin at settlement and decays continuously between half-lives', () => {
  const same = { ...rested, verified: start }
  const [c] = decide(1.5, [same]).candidates
  assert.ok(Math.abs(c.bonus + (1 - 1.5 / 168) / Math.SQRT2) < 1e-12)
})

test('recovery stays with the latest valid miss and its topic', () => {
  const both = [...cat, ...inputs('art')]
  const art = { ...rested, topic: 'art' }
  assert.equal(decide(12, [rested, art], both).status, 'undecided')
  assert.equal(decide(12, [rested, { ...art, restedAt: start + hour * 9 }], both).topic, 'cat')
  assert.equal(decide(12, [miss, art], both).topic, 'art')
  for (const after of [0, 1, 2, 64]) {
    const newer = { ...miss, after }
    assert.deepEqual(decide(12, [rested, newer]), decide(12, [newer]))
    if (after !== 0) assert.deepEqual(decide(12, [{ ...rested, after }]), decide(12, [newer]))
  }
  assert.equal(decide(12, [{ ...miss, after: 2 }, { ...rested, after: 1 }]).candidates[0].bonus, 0)
  assert.deepEqual(decide(12, [rested, { ...miss, verified: start + 13 * hour }]), decide(12, [rested]))
})

test('invalid or inherited rest times have no effect', () => {
  const original = decide(12, [miss])
  for (const restedAt of [null, false, String(start), NaN, Infinity, start + 0.5,
    miss.verified - 1, start + 12 * hour + 1]) {
    assert.deepEqual(decide(12, [{ ...miss, restedAt }]), original)
  }
  assert.deepEqual(decide(12, [Object.assign(Object.create({ restedAt: start }), miss)]), original)
})

test('a recovered score of exactly 2.5 still rests', () => {
  const results = [{ ...rested, verified: start - 81 * hour }]
  const out = decide(3, results)
  assert.equal(out.candidates[0].score, 2.5)
  assert.equal(out.status, 'rest')
  assert.equal(decide(3, results, inputs('cat', 15 * hour - 1)).status, 'ready')
})
