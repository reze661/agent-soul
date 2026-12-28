import assert from 'node:assert/strict'
import test from 'node:test'
import { observation } from '../packages/autonomy/choice.mjs'
import { chooseIdle } from '../packages/autonomy/idle-choice.mjs'
import { history, start as now } from './autonomy_probe.mjs'

const day = 86_400_000
const week = 7 * day
const source = { revision: 1, actor: 'self', scope: 'self', expiresAt: now + day }
const open = { cat: 'open', art: 'open' }
function impressions(topic, age = 0) {
  const events = history(topic)
  return events.map(({ impression, at }, i) => observation({
    ...source, ref: topic + '-i' + i, topic, kind: 'impression', depth: 'reaction',
    observedAt: now - age - (events.at(-1).at - at), value: impression
  }, now))
}
const sample = (topic, ref, t, value) => observation({
  ...source, ref, topic, kind: 'sample', depth: 'labels', observedAt: now + t, value
}, now)
const materials = topic => [
  sample(topic, topic + '-a', -2, ['甲', '甲', '乙']),
  sample(topic, topic + '-b', -1, ['丙', '乙'])
]
const inputs = (topic, age) => [...impressions(topic, age), ...materials(topic)]
const both = [...inputs('cat'), ...inputs('art')]
const result = (topic, after, age = 0) => ({ topic, after, verified: now - age })
const decide = (opts = {}) => chooseIdle({
  rows: both, results: [], holds: open, used: new Set(), remaining: 1, now, ...opts
})
const candidate = (out, topic) => out.candidates.find(c => c.topic === topic)
function skip(out, expected) {
  assert.equal(out.status, expected)
  assert.equal(out.topic, null)
  assert.equal(out.pair, null)
}

test('equal preferences are real candidates, including in reverse input order', () => {
  const out = decide()
  skip(out, 'undecided')
  assert.deepEqual(decide({ rows: [...both].reverse() }), out)
  assert.equal(out.candidates.length, 2)
  for (const topic of ['cat', 'art']) {
    assert.deepEqual(candidate(out, topic), { topic, base: 3, bonus: 0, score: 3, availability: 'ready' })
  }
})

test('change only the last outcome, then swap topics and remove the result', () => {
  for (const [topic, alternative] of [['cat', 'art'], ['art', 'cat']]) {
    for (const after of [0, 1, 2, 64]) {
      const out = decide({ results: [result(topic, after, day)] })
      const bonus = Math.sign(after - 1) * (1 - 1 / 7)
      assert.equal(candidate(out, topic).bonus, bonus)
      assert.equal(candidate(out, topic).score, 3 + bonus)
      assert.equal(candidate(out, alternative).bonus, 0)
      if (after === 1) skip(out, 'undecided')
      else {
        assert.equal(out.status, 'ready')
        assert.equal(out.topic, after === 0 ? alternative : topic)
        assert.deepEqual(out.pair, materials(out.topic))
      }
    }
  }
  skip(decide(), 'undecided')
})

test('only the last verified result per topic counts, including ties in time', () => {
  const cat = result('cat', 0), art = result('art', 0, 4 * day), hit = result('cat', 2)
  skip(decide({ results: [result('art', 0, day), hit, cat] }), 'rest')
  assert.equal(decide({ results: [art, hit, cat] }).topic, 'art')
  assert.equal(decide({ results: [art, cat, hit] }).topic, 'cat')
  skip(decide({ results: [hit, result('cat', 1)] }), 'undecided')
  for (const age of [week, week + 1]) {
    const out = decide({ results: [result('cat', 0, age)] })
    skip(out, 'undecided')
    assert.equal(candidate(out, 'cat').bonus, 0)
  }
  assert.equal(decide({ results: [result('art', 2, week - 1)] }).topic, 'art')
})

test('the same result can be outweighed by stronger preferences', () => {
  const results = [result('art', 2, day)]
  assert.equal(decide({ results }).topic, 'art')
  const out = decide({ results, rows: [...inputs('cat'), ...inputs('art', 3 * day)] })
  assert.equal(candidate(out, 'art').base, 2)
  assert.equal(out.topic, 'cat')
})

test('rest precedes ties at the threshold, and score comparisons tolerate 1e-9', () => {
  const age = 1.5 * day
  skip(decide({ rows: [...inputs('art', age), ...inputs('cat', age)] }), 'rest')
  skip(decide({ rows: inputs('cat', age + 1) }), 'rest')
  assert.equal(decide({ rows: inputs('cat', age - 1) }).status, 'ready')
  const almost = decide({ rows: inputs('art', age - 1), results: [result('art', 0, week - 2)] })
  assert.ok(candidate(almost, 'art').score > 2.5)
  skip(almost, 'rest')
  const tie = decide({ rows: [...inputs('cat', 1), ...inputs('art')], results: [result('cat', 2, week - 2)] })
  assert.notEqual(candidate(tie, 'cat').score, candidate(tie, 'art').score)
  skip(tie, 'undecided')
  assert.equal(decide({ rows: [...inputs('cat', 1), ...inputs('art')] }).topic, 'art')
})

test('no interest, exhausted budget, holds and unavailable material are distinct', () => {
  skip(decide({ rows: [], remaining: 0 }), 'budget')
  skip(decide({ remaining: 0, results: [result('art', 2)] }), 'budget')
  const none = decide({ rows: materials('cat'), results: [result('cat', 2)] })
  skip(none, 'no-interest')
  assert.deepEqual(candidate(none, 'cat'), {
    topic: 'cat', base: null, bonus: 1, score: null, availability: 'no-interest'
  })
  skip(decide({ rows: impressions('art') }), 'no-material')
  for (const hold of ['paused', 'eligible', 'dropped']) {
    const holds = { cat: hold, art: 'open' }
    const out = decide({ holds, results: [result('cat', 2)] })
    assert.equal(candidate(out, 'cat').availability, hold)
    assert.equal(out.topic, 'art')
    skip(decide({ holds, rows: inputs('cat') }), 'blocked')
    skip(decide({ holds, rows: [...inputs('cat'), ...impressions('art')] }), 'no-material')
    skip(decide({ holds: { cat: hold, art: hold } }), 'blocked')
  }
})

test('pairing ignores ties for focus, used refs and same-time seconds, never selects by outcome', () => {
  const rows = [
    ...impressions('cat'),
    sample('cat', 'unrepeat', -9, ['甲', '乙']),
    sample('cat', 'ambiguous', -8, ['甲', '甲', '乙', '乙']),
    sample('cat', 'used', -7, ['甲', '甲']),
    sample('cat', 'z-first', -6, ['乙', '乙']),
    sample('cat', 'a-first', -6, ['甲', '甲']),
    sample('cat', 'z-second', -4, ['甲', '甲']),
    sample('cat', 'a-second', -4, ['乙', '丙']),
    ...materials('art')
  ]
  const used = new Set(['used'])
  const snapshot = structuredClone({ rows, used })
  const out = decide({ rows, used })
  assert.equal(out.status, 'ready')
  assert.deepEqual(out.pair.map(r => r.ref), ['a-first', 'a-second'])
  assert.deepEqual({ rows, used }, snapshot)
  assert.deepEqual(decide({ rows: [...rows].reverse(), used }), out)
  skip(decide({ rows: rows.slice(0, -4), used }), 'no-material')
  skip(decide({ rows: inputs('cat'), used: new Set(['cat-b']) }), 'no-material')
  assert.equal(decide({ used: new Set(['cat-a']), results: [result('cat', 2)] }).topic, 'art')
})
