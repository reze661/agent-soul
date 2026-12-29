// Offline only. Compare the read-only preview with a real forget on a disposable native store.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(process.argv[2] || fileURLToPath(new URL('..', import.meta.url)))
const load = name => import(pathToFileURL(join(root, 'packages/core-memoryd', name + '.mjs')))
const { initializeOwnerDb, openWriter, ownerLocation } = await load('owner-writer')
const { readNotebookIndex, readOwnerImpact, readCorrectionSnapshot } = await load('owner-notebook')

const now = Date.now()
const secret = randomBytes(32)
const dir = mkdtempSync(join(resolve(tmpdir()), 'owner-impact-158-'))
process.env.HOME=process.env.USERPROFILE=dir
const c = {
  selfId: '2', ownerId: '10', allowedPrivateUsers: ['10'], sessionId: 'fixture', revision: 'one',
  enabled: true, paused: false, backfill: false, legacyWriterStopped: true, handoffId: 'fixture-handoff',
  ownerWriter: 'agent-soul', deliveryEnabled: true, allowReflection: true, allowOwnerContext: true,
  readOwnerStore: true, notebook: { enabled: true, readOwnerStore: true },
}
const cfg = { paths: { dataDir: dir }, persona: { ownerId: 'test-owner', characterId: 'test-character' },
  channels: { onebot: c } }
const location = ownerLocation(cfg)
const settings = changes => ({ ...cfg, channels: { onebot: { ...c, ...changes } } })
const index = (config = cfg, key = secret) => readNotebookIndex(config, now, key)
const impact = (ref, config = cfg, key = secret) => readOwnerImpact(config, now, key, ref)
const denied = fn => assert.throws(fn, /^Error: owner notebook unavailable$/)
const keyFor = n => JSON.stringify([c.selfId, 'private', c.ownerId, String(n)])
const row = (n, parts, at = now - 1000) => ({ input: keyFor(n), output: keyFor(n + 1), text: parts.join('。'), at })
const quote = (kind, text, source = 0) => ({ kind, source, quote: text })
const selected = '我喜欢蓝色风筝🪁', sibling = '我会画蓝鲸', other = '我收藏邮票', separate = '我喜欢清晨游泳'
const plan = '周末去植物园', done = '明天去书店', kept = '周六去看展览', expression = '就这么说好啦'
const counts = { facts: 2, plans: 1, closedPlans: 1, quotes: 6, expressions: 2, minds: 1 }
const find = (list, text) => list.memories.find(m => m.text === text)
let db

function withWriter(fn) {
  const writer = openWriter(cfg, () => now)
  try { return fn(writer) } finally { writer.close() }
}

function seed(writer) {
  // Equal timestamps and a shared batch must not merge the two source messages.
  const rows = [row(1, [selected, sibling, plan, done, expression]), row(3, [other, kept])]
  const items = [
    quote('fact', selected), quote('fact', sibling), quote('plan', plan), quote('plan', done),
    quote('expression', expression), quote('expression', sibling), // two raw records have identical text
    quote('fact', other, 1), quote('plan', kept, 1),
  ]
  assert.deepEqual(writer.save(rows, c.sessionId, { items, mind: '合成的共同心境，只与前两条输入有关。' }, () => true),
    { fact: 3, plan: 3, expression: 2, mind: 1, closed: 0 })
  const completion = done + '已经完成'
  const closed = { ...quote('closed', completion), title: done }
  assert.equal(writer.save([row(5, [completion])], c.sessionId, { items: [closed] }, () => true).closed, 1)
  assert.equal(writer.save([row(7, [separate])], c.sessionId, {
    items: [quote('fact', separate)], mind: '另一个批次的心境，请独立保留。',
  }, () => true).mind, 1)
}

function readOnly(fn) {
  // data_version also catches a lease acquired and released between two observations.
  const version = db.prepare('PRAGMA data_version')
  const before = version.get().data_version
  try { return fn() } finally {
    assert.equal(version.get().data_version, before, 'a preview changed the store')
    const lease = db.prepare('SELECT token, until_ms FROM owner_writer WHERE slot=1').get()
    assert.equal(lease.token, null)
    assert.equal(lease.until_ms, 0)
  }
}

function checkAccess(ref) {
  for (const changes of [
    { readOwnerStore: false }, { allowOwnerContext: false }, { notebook: undefined },
    { notebook: { ...c.notebook, enabled: false } }, { notebook: { ...c.notebook, readOwnerStore: false } },
    { legacyWriterStopped: false }, { paused: true }, { backfill: true }, { allowedPrivateUsers: ['10', '11'] },
    { handoffId: 'wrong' }, { ownerWriter: 'disabled' },
  ]) {
    denied(() => index(settings(changes)))
    denied(() => impact(ref, settings(changes)))
  }
  for (const changes of [{ sessionId: 'next' }, { revision: 'two' }]) denied(() => impact(ref, settings(changes)))
  for (const bad of ['', null, 123, {}, ref.slice(1), ref + '0', 'a'.repeat(64), 'X' + ref.slice(1)]) {
    denied(() => impact(bad))
  }
  for (const invalid of [null, randomBytes(31), randomBytes(33), secret.toString('hex')]) {
    denied(() => index(cfg, invalid))
    denied(() => impact(ref, cfg, invalid))
  }
  const another = randomBytes(32)
  denied(() => impact(ref, cfg, another))
  assert.notEqual(find(index(cfg, another), selected).ref, ref)
  const offline = settings({ ownerWriter: 'disabled', deliveryEnabled: false, allowReflection: false })
  assert.deepEqual(impact(find(index(offline), selected).ref, offline).counts, counts)
  for (const state of ['frozen', 'staged', 'rolled-back']) {
    db.prepare('UPDATE owner_handoff SET state=?').run(state)
    denied(() => index())
    denied(() => impact(ref))
  }
  db.exec("UPDATE owner_handoff SET state='active'")
}

function checkSource(ref, related, source) {
  const evidence = db.prepare('UPDATE memories SET evidence=? WHERE content=?')
  evidence.run('未通过逐字核验的合成内容', sibling)
  assert.equal(find(index(), sibling), undefined)
  denied(() => impact(related))
  assert.deepEqual(impact(ref), { counts, related: [], unlisted: true })
  denied(() => readCorrectionSnapshot(cfg, now, secret, ref))
  evidence.run(null, sibling)

  // The displayed fact stays identical, but its confirmed reply is no longer the same.
  const update = db.prepare('UPDATE owner_processed SET output=? WHERE input=?')
  update.run(randomBytes(32).toString('hex'), source.input)
  assert.notEqual(find(index(), selected).ref, ref)
  denied(() => impact(ref))
  update.run(source.output, source.input)
  for (const key of [source.input, source.output]) {
    db.prepare('INSERT INTO owner_revoked VALUES(?, ?)').run(key, now)
    denied(() => impact(ref))
    denied(() => readCorrectionSnapshot(cfg, now, secret, ref))
    assert.equal(find(index(), sibling), undefined)
    db.prepare('DELETE FROM owner_revoked WHERE key=?').run(key)
  }

  const change = db.prepare('UPDATE raw_messages SET content=? WHERE content=?')
  change.run('另一段合成文字', selected)
  denied(() => impact(ref))
  change.run(selected, '另一段合成文字')
  // A plan referencing the other input's quote would cross the selected source boundary.
  const relink = db.prepare('UPDATE open_loops SET source_message_id=(SELECT id FROM raw_messages WHERE content=?) WHERE title=?')
  relink.run(kept, plan)
  denied(() => impact(ref))
  relink.run(plan, plan)
  // An entity claimed by two different batches is ambiguous even when both are private.
  db.prepare("INSERT INTO owner_artifact SELECT 'another-batch', 'plan', id, ? FROM open_loops WHERE title=?")
    .run(source.input, plan)
  denied(() => impact(ref))
  db.exec("DELETE FROM owner_artifact WHERE batch='another-batch'")
  // A dangling quote must not be silently counted as a real raw row.
  db.prepare("INSERT INTO owner_artifact VALUES(?, 'quote', '9000000', ?)").run(source.batch, source.input)
  denied(() => impact(ref))
  db.exec("DELETE FROM owner_artifact WHERE kind='quote' AND item='9000000'")
  assert.deepEqual(impact(ref), { counts, related: [related], unlisted: false })
}

// Count actual changes to the underlying tables independently of owner_artifact.
function totals() {
  const count = from => db.prepare('SELECT count(*) AS n FROM ' + from).get().n
  return {
    facts: count("memories WHERE status='active'"), plans: count("open_loops WHERE status='open'"),
    closedPlans: count("open_loops WHERE status='closed' AND title<>''"),
    quotes: count('raw_messages'), expressions: count('expressions'), minds: count('working_mind'),
  }
}

function checkSnapshot(ref, related) {
  const snap = (cfgOverride = cfg, time = now) => readCorrectionSnapshot(cfgOverride, time, secret, ref)
  const before = readOnly(() => snap())
  assert.match(before.snapshot, /^[0-9a-f]{64}$/)
  assert.deepEqual(before, {
    selected: { text: selected, at: now - 1000, source: 'native', ref },
    impact: { schema: 1, ref, counts, related: [related], unlisted: false },
    snapshot: before.snapshot, writerActive: false,
  })
  assert.deepEqual(readOnly(() => snap()), before)
  denied(() => snap(settings({ revision: 'new-revision' })))
  denied(() => snap(settings({ paused: true })))
  denied(() => readCorrectionSnapshot(cfg, now, randomBytes(32), ref))
  const preview = settings({ ownerWriter: 'disabled', deliveryEnabled: false, allowReflection: false })
  assert.equal(snap(preview).writerActive, false)
  assert.notEqual(snap(preview).snapshot, before.snapshot)

  // A different connection must not see a partial update. Once committed,
  // the same number of links no longer means the reviewed state is current.
  const changeDue = db.prepare('UPDATE open_loops SET due_at=? WHERE title=?')
  db.exec('BEGIN IMMEDIATE')
  try {
    assert.equal(changeDue.run(now + 10000, plan).changes, 1)
    assert.deepEqual(snap(), before)
    db.exec('COMMIT')
  } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  assert.deepEqual(snap().impact, before.impact)
  assert.notEqual(snap().snapshot, before.snapshot)
  changeDue.run(null, plan)
  changeDue.run(now + 10000, kept)
  assert.deepEqual(snap(), before, 'another input in the batch is outside this scope')
  changeDue.run(null, kept)
  for (const [sql, target] of [
    ['UPDATE memory_evidence SET note=? WHERE memory_id=(SELECT id FROM memories WHERE content=?)', sibling],
    ['UPDATE expressions SET meaning=? WHERE content=?', expression],
    ['UPDATE working_mind SET note=? WHERE content=?', '合成的共同心境，只与前两条输入有关。'],
  ]) {
    const update = db.prepare(sql)
    assert.equal(update.run('仅改内容，数量不变', target).changes, 1)
    assert.deepEqual(snap().impact, before.impact)
    assert.notEqual(snap().snapshot, before.snapshot)
    update.run(null, target)
    assert.deepEqual(snap(), before)
  }

  let firstLease
  withWriter(() => {
    const held = snap()
    firstLease = held.snapshot
    assert.equal(held.writerActive, true)
    assert.equal(snap(preview).writerActive, false)
    assert.notEqual(firstLease, before.snapshot)
    const expiry = db.prepare('SELECT until_ms FROM owner_writer WHERE slot=1').get().until_ms
    db.prepare('UPDATE owner_writer SET until_ms=until_ms+10 WHERE slot=1').run()
    assert.deepEqual(snap(), held, 'routine lease renewals are not a new writer')
    const expired = snap(cfg, expiry + 10)
    assert.equal(expired.writerActive, false)
    assert.notEqual(expired.snapshot, firstLease)
  })
  withWriter(() => assert.notEqual(snap().snapshot, firstLease, 'new writer acquired a different lease'))
  assert.deepEqual(readOnly(() => snap()), before)
}

function compareForget() {
  const list = readOnly(() => index())
  assert.deepEqual(Object.keys(list).sort(), ['memories', 'truncated'])
  assert.equal(list.truncated, false)
  assert.equal(list.memories.length, 4)
  assert.equal(new Set(list.memories.map(m => m.ref)).size, 4)
  for (const text of [selected, sibling, other, separate]) {
    const item = find(list, text)
    assert.match(item.ref, /^[a-f0-9]{64}$/)
    assert.deepEqual(item, { text, at: now - 1000, source: 'native', ref: item.ref })
  }
  const ref = find(list, selected).ref, related = find(list, sibling).ref
  const source = db.prepare("SELECT m.id, p.batch, p.input, p.output FROM memories m JOIN owner_artifact a " +
    "ON a.kind='fact' AND a.item=m.id JOIN owner_processed p ON p.input=a.source WHERE m.content=?").get(selected)
  const shared = db.prepare("SELECT item FROM owner_artifact WHERE batch=? AND kind='mind' AND source IS NULL").get(source.batch)
  assert(shared)
  const otherRef = find(list, other).ref, independentRef = find(list, separate).ref
  const preview = readOnly(() => {
    const result = impact(ref)
    assert.deepEqual(result, { counts, related: [related], unlisted: false })
    assert.deepEqual(impact(related), { counts, related: [ref], unlisted: false })
    assert.deepEqual(impact(otherRef), {
      counts: { facts: 1, plans: 1, closedPlans: 0, quotes: 2, expressions: 0, minds: 1 },
      related: [], unlisted: false,
    })
    checkAccess(ref)
    checkSource(ref, related, source)
    assert.deepEqual(index(), list)
    return result
  })

  checkSnapshot(ref, related)
  const before = totals()
  withWriter(writer => assert.equal(writer.forget(source.id), true))
  const after = totals()
  for (const [kind, n] of Object.entries(preview.counts)) assert.equal(before[kind] - after[kind], n, kind)
  assert.equal(db.prepare('SELECT 1 FROM working_mind WHERE id=?').get(shared.item), undefined)
  assert.deepEqual(db.prepare('SELECT content FROM raw_messages').all().map(r => r.content).sort(), [other, kept, separate].sort())
  assert.equal(db.prepare("SELECT title FROM open_loops WHERE status='open'").get().title, kept)
  readOnly(() => {
    denied(() => impact(ref))
    denied(() => impact(related))
    denied(() => readCorrectionSnapshot(cfg, now, secret, ref))
    assert.deepEqual(index().memories, list.memories.filter(m => [other, separate].includes(m.text)))
    assert.equal(impact(otherRef).counts.minds, 0)
    assert.equal(impact(independentRef).counts.minds, 1)
  })
}

function checkLimit() {
  const pair = ['甲合成事实', '乙合成事实'].sort()
  const save = (writer, n, texts, at) => {
    const items = texts.map(text => quote('fact', text))
    assert.equal(writer.save([row(n, texts, at)], c.sessionId, { items }, () => true).fact, texts.length)
  }
  withWriter(writer => save(writer, 10, pair, now - 500))
  const old = readOnly(() => index())
  const first = find(old, pair[0]).ref, beyond = find(old, pair[1]).ref
  withWriter(writer => {
    for (let i = 0; i < 199; i += 5) {
      const texts = Array.from({ length: Math.min(5, 199 - i) }, (_, j) => '合成编号' + (i + j))
      save(writer, 100 + i, texts, now - 1)
    }
  })
  readOnly(() => {
    const list = index()
    assert.equal(list.truncated, true)
    assert.equal(list.memories.length, 200)
    assert.equal(list.memories.at(-1).ref, first)
    denied(() => impact(beyond))
    denied(() => readCorrectionSnapshot(cfg, now, secret, first))
    assert.deepEqual(impact(first), {
      counts: { facts: 2, plans: 0, closedPlans: 0, quotes: 2, expressions: 0, minds: 0 },
      related: [], unlisted: true,
    })
  })
}

try {
  denied(() => index())
  denied(() => impact('0'.repeat(64)))
  assert(!existsSync(location.path))
  db = new DatabaseSync(location.path, { allowExtension: false })
  initializeOwnerDb(db)
  db.exec('CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY, binding TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL)')
  db.prepare("INSERT INTO owner_handoff VALUES(1, ?, ?, 'active')").run(location.binding, c.handoffId)
  withWriter(seed)
  compareForget()
  checkLimit()
  console.log('PASS correction snapshot, hidden links, transaction isolation, same-count changes and writer renewal')
  console.log('PASS owner impact read-only access, source isolation, stale refs, visible limit and writer parity')
} finally {
  db?.close()
  assert.equal(dirname(dir), resolve(tmpdir()))
  rmSync(dir, { recursive: true, force: true })
}
