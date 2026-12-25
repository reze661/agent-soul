import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = resolve(process.argv[2] || fileURLToPath(new URL('..', import.meta.url)))
const { checkCorrectionSnapshot } = await import(pathToFileURL(join(root, 'packages/core-memoryd/owner-correction.mjs')))
const ref = 'a'.repeat(64), sibling = 'b'.repeat(64), key = randomBytes(32)
const counts = { facts: 2, plans: 1, closedPlans: 0, quotes: 3, expressions: 0, minds: 0 }
const legacy = { diary: [{text:'合成日记'}], people: [] }
const impact = { schema: 1, ref, counts, related: [sibling], unlisted: false }
const data = { selected: { ref, text: '合成原话' }, impact, snapshot: 'c'.repeat(64), writerActive: false }
const first = checkCorrectionSnapshot(key, 'r1', data, legacy)
assert.equal(first.rechecked, false)
assert.match(first.digest, /^[0-9a-f]{64}$/)
assert.doesNotMatch(JSON.stringify(first), /合成|snapshot|selected|source|text|key|approved/)
const check = (changes = {}, extra = {}) => checkCorrectionSnapshot(key, 'r1',
  { ...data, ...changes, impact: { ...impact, ...extra } }, legacy, first.digest)
assert.deepEqual(check(), { ...first, rechecked: true })
for (const bad of [{ unlisted: true }, { related: [] }, { related: [ref] }, { related: [sibling, sibling] },
  { related: ['e'.repeat(64)] }, { counts: { ...counts, plans: 2 } }, { counts: { ...counts, facts: 3 } }])
  assert.throws(() => check({}, bad), /unavailable/)
for (const bad of [{ selected: { ref: sibling } }, { writerActive: true }, { snapshot: 'd'.repeat(64) }])
  assert.throws(() => check(bad), /unavailable/)
for (const change of [[randomBytes(32), 'r1', data, legacy], [key, 'r2', data, legacy],
    [key, 'r1', data, { ...legacy, diary: [{ text: '不同的内容' }] }]])
  assert.throws(() => checkCorrectionSnapshot(...change, first.digest), /unavailable/)
for (const invalid of ['', 1, {}, 'z'.repeat(64), 'a'.repeat(64)])
  assert.throws(() => checkCorrectionSnapshot(key, 'r1', data, legacy, invalid), /unavailable/)
console.log('PASS read-only draft fingerprint binds source, lease, runtime revision, reviewed history and complete scope')
