// Offline fixtures only. Exercise the production migration and writer paths.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
const root = resolve(process.argv[2] || fileURLToPath(new URL('..', import.meta.url)))
const load = name => import(pathToFileURL(join(root, 'packages/core-memoryd', name + '.mjs')))
const { initializeLegacy,stopLegacy } = await load('legacy-fence')
const { stageOwner, transitionOwner } = await load('owner-migration')
const { factProof, readCorrectionSnapshot, readNotebookIndex, readOwnerImpact, readOwnerNotes } = await load('owner-notebook')
const { checkCorrectionSnapshot } = await load('owner-correction')
const { openWriter, ownerLocation } = await load('owner-writer')
const { ensureMemorydSchema } = await load('schema')

const dir = mkdtempSync(join(tmpdir(), 'owner-notebook-157-'))
const now = Date.now()
const native = { text: '我喜欢蓝色风筝🪁', at: now - 600, source: 'native' }
const migrated = { text: '明天下午去看电影', at: now - 1000, source: 'migration' }
const fallback = '我喜欢在树下看书'
const key = n => JSON.stringify(['2', 'private', '10', String(n)])
const hash = s => createHash('sha256').update(s).digest('hex')

const cfg = {
  paths: { dataDir: dir },
  persona: { ownerId: 'fixture-owner', characterId: 'fixture-character' },
  channels: { onebot: {
    selfId: '2', ownerId: '10', allowedPrivateUsers: ['10'], sessionId: 'fixture', revision: 'one',
    enabled: true, paused: false, backfill: false, allowOwnerContext: true, legacyWriterStopped: true,
    ownerWriter: 'disabled', deliveryEnabled: false, allowReflection: false, readOwnerStore: true,
    notebook: { enabled: true, readOwnerStore: true },
  } },
}
const c = cfg.channels.onebot
const withSettings = changes => ({ ...cfg, channels: { onebot: { ...c, ...changes } } })
const read = (config = cfg) => readOwnerNotes(config, now)
const denied = config => assert.throws(() => read(config), /^Error: owner notebook unavailable$/)
const location = ownerLocation(cfg)

function migrateFixture() {
  const old = {
    path: join(dir, 'fixture.sqlite'), queuePath: join(dir, 'fixture-queue.jsonl'),
    ownerId: '10', selfId: '2', ownerRef: 'sample', character: 'legacy', bindingVerified: true,
  }
  writeFileSync(old.queuePath, '')
  const plans = 'v2_' + hash('qq/v2/private:10').slice(0, 32) + '_open_loops'
  const src = new DatabaseSync(old.path)
  try {
    ensureMemorydSchema(src)
    src.exec(`
      ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at;
      ALTER TABLE open_loops RENAME TO ${plans};
      CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY, user_id TEXT, message_id TEXT,
        user_at INTEGER, user_raw_id INTEGER, status TEXT);
    `)
    // Only the first private fact has a completed turn with the original timestamp.
    for (const [id, text] of [[1, migrated.text], [2, fallback], [3, '时间有出入'], [4, '可见范围不匹配']]) {
      src.prepare(`INSERT INTO raw_messages(id, channel, channel_id, is_self, content, at)
        VALUES(?, 'qq', 'private:10', 0, ?, ?)`).run(id, text, migrated.at)
      src.prepare(`INSERT INTO memories(id, legacy_id, character, kind, content, owner_ref,
        source_channel, source_channel_id, visibility, created_at, updated_at)
        VALUES(?, ?, 'legacy', 'fact', ?, 'sample', 'qq', 'private:10', 'private', ?, ?)`)
        .run('original-' + id, id, text, migrated.at, migrated.at)
      src.prepare(`INSERT INTO memory_evidence(memory_id, message_id, start, end, resolved, relation)
        VALUES(?, ?, 0, ?, 1, 'quote')`).run('original-' + id, id, text.length)
    }
    src.prepare("INSERT INTO qq_turns VALUES('done-1', '10', '77', ?, 1, 'done')").run(migrated.at)
    src.prepare("INSERT INTO qq_turns VALUES('done-3', '10', '78', ?, 3, 'done')").run(migrated.at - 1)
    src.prepare("INSERT INTO qq_turns VALUES('done-4', '10', '79', ?, 4, 'done')").run(migrated.at)
    src.exec("UPDATE memories SET visibility='normal' WHERE legacy_id=4")
    // A sibling from the very same message lacks private provenance. It can
    // affect counts but may never appear as a second visible quote.
    src.prepare(`INSERT INTO memories(id, legacy_id, character, kind, content, owner_ref,
        source_channel, source_channel_id, visibility, created_at, updated_at)
        VALUES('hidden-5', 5, 'legacy', 'fact', ?, 'sample', 'qq', 'private:10', 'normal', ?, ?)`)
      .run(migrated.text, migrated.at, migrated.at)
    src.prepare(`INSERT INTO memory_evidence(memory_id, message_id, start, end, resolved, relation)
        VALUES('hidden-5', 1, 0, ?, 1, 'quote')`).run(migrated.text.length)
    src.exec("UPDATE memories SET about='owner'")
    // One plan has its own attested quote, the other only a parent memory.
    src.prepare(`INSERT INTO ${plans}(id, title, created_at, updated_at, source, source_channel_id,
        source_message_id, source_memory_id, quote, due_at)
        VALUES('plan-1', ?, ?, ?, 'reflect', 'private:10', 1, 'original-1', ?, ?)`)
      .run(migrated.text, migrated.at, migrated.at, migrated.text, now + 86400000)
    src.prepare(`INSERT INTO ${plans}(id, title, created_at, updated_at, source, source_channel_id, source_memory_id)
        VALUES('plan-2', '仅有上游事实的合成约定', ?, ?, 'reflect', 'private:10', 'original-1')`)
      .run(migrated.at, migrated.at)
  } finally {
    src.close()
  }
  const offline = withSettings({ ownerWriter: 'agent-soul', paused: true })
  // Create the independent mutation fixture before freezing the primary.
  const alternate = join(dir,'alternate.sqlite')
  copyFileSync(old.path, alternate)
  process.env.HOME=process.env.USERPROFILE=dir
  initializeLegacy(old)
  stopLegacy(old)
  const stage = stageOwner(offline, old)
  assert.equal(stage.report.facts, 5)
  assert.equal(stage.report.plans, 2)
  c.handoffId = stage.id
  denied(cfg)
  transitionOwner(offline, old, stage.id, 'activate')
  try { checkPassiveCorrection(old, plans, alternate) }
  finally { process.env.HOME=process.env.USERPROFILE=dir }
}

function checkPassiveCorrection(old, plans, alternate) {
  // A complete fact can be corrected even when its duplicate follow-up has no due time.
  const dataDir = mkdtempSync(join(dir, 'passive-'))
  const source = { ...old, path: join(dataDir, 'old.sqlite') }
  copyFileSync(alternate, source.path)
  process.env.HOME=process.env.USERPROFILE=dataDir
  const src = new DatabaseSync(source.path)
  try {
    src.exec(`UPDATE memories SET status='retired' WHERE id='hidden-5';
      UPDATE ${plans} SET due_at=NULL WHERE id='plan-1'`)
  } finally { src.close() }
  const offline = withSettings({ ownerWriter: 'agent-soul', paused: true, handoffId: '' })
  offline.paths = { dataDir }
  initializeLegacy(source)
  stopLegacy(source)
  const { id } = stageOwner(offline, source)
  transitionOwner(offline, source, id, 'activate')
  const live = withSettings({ ownerWriter: 'agent-soul', deliveryEnabled: true, allowReflection: true,
    handoffId: id, notebook: { ...c.notebook, allowCorrections: true } })
  live.paths = { dataDir }
  const db = new DatabaseSync(ownerLocation(live).path, { readOnly: true })
  try {
    assert.deepEqual(db.prepare("SELECT kind FROM owner_artifact WHERE kind IN ('fact-proof','plan-proof')").all()
      .map(row => row.kind), ['fact-proof'])
  } finally { db.close() }
  const writer = openWriter(live, () => now)
  try {
    const secret = randomBytes(32), legacy = { diary: [], people: [] }
    const { ref } = readNotebookIndex(live, now, secret).memories.find(row => row.text === migrated.text)
    const evidence = readCorrectionSnapshot(live, now, secret, ref)
    const { digest } = checkCorrectionSnapshot(secret, c.revision, evidence, legacy)
    const recall = () => writer.reader.read(live.channels.onebot, '电影', now)
    assert.deepEqual(recall().plans, [migrated.text])
    const content = '后天下午去看电影'
    assert(writer.correct({ secret, revision: c.revision, ref, digest, content, legacy, confirmed: true }, () => true).ok)
    const result = recall()
    assert.deepEqual(result.plans, [])
    assert.deepEqual(result.memories, [content])
    assert.deepEqual(result.uncertain, [0])
    console.log('PASS migrated fact correction remains uncertain when the duplicate plan lacks proof')
  } finally { writer.close() }
}

function save(writer, n, texts, at) {
  const row = { input: key(n), output: key(n + 1), text: texts.join('。'), at }
  const items = texts.map(quote => ({ source: 0, kind: 'fact', quote }))
  const result = writer.save([row], c.sessionId, { items }, () => true)
  assert.equal(result.fact, texts.length)
}

function checkSettings(live) {
  for (const mode of [cfg, live]) {
    const current = mode.channels.onebot
    for (const changes of [
      { enabled: false }, { paused: true }, { backfill: true }, { allowOwnerContext: false },
      { legacyWriterStopped: false }, { readOwnerStore: false }, { notebook: undefined },
      { notebook: { ...c.notebook, enabled: false } },
      { notebook: { ...c.notebook, readOwnerStore: false } },
      { handoffId: '' }, { handoffId: 'wrong' }, { sessionId: ' ' }, { revision: '' },
      { allowedPrivateUsers: [] }, { allowedPrivateUsers: ['10', '11'] },
      { allowedPrivateUsers: ['10', '10'] }, { allowedPrivateUsers: [10] },
      { allowedPrivateUsers: ['11'] }, { selfId: '10' }, { selfId: '42' },
      { ownerId: 10, allowedPrivateUsers: [10] }, { ownerWriter: undefined },
      { deliveryEnabled: !current.deliveryEnabled }, { allowReflection: !current.allowReflection },
      { ownerWriter: current.ownerWriter === 'disabled' ? 'agent-soul' : 'disabled' },
    ]) denied(withSettings({ ...current, ...changes }))
    for (const field of ['legacyWriterStopped', 'allowReflection', 'deliveryEnabled', 'handoffId']) {
      const missing = structuredClone(mode)
      delete missing.channels.onebot[field]
      denied(missing)
    }
  }
  assert.throws(() => openWriter(cfg), /handoff required/)
  assert.throws(() => readOwnerNotes(cfg, NaN), /owner notebook unavailable/)
}

function checkEvidence(db) {
  const fact = db.prepare(`SELECT m.id, e.id AS evidence, e.message_id AS raw, p.input, p.output
    FROM memories m JOIN memory_evidence e ON e.memory_id = m.id
    JOIN owner_artifact f ON f.kind = 'fact' AND f.item = m.id
    JOIN owner_processed p ON p.input = f.source WHERE m.source_type = 'confirmed-owner'`).get()
  const omitted = () => assert.deepEqual(read().memories, [migrated])
  function change(table, id, values) {
    for (const [field, value] of Object.entries(values)) {
      const old = db.prepare(`SELECT ${field} AS value FROM ${table} WHERE id=?`).get(id).value
      const update = db.prepare(`UPDATE ${table} SET ${field}=? WHERE id=?`)
      update.run(value, id)
      omitted()
      update.run(old, id)
    }
  }
  change('memories', fact.id, {
    visibility: 'normal', owner_id: 'wrong', owner_ref: 'wrong', character: 'wrong',
    source_channel: 'qq', channel_id: 'group:10', source_channel_id: 'group:10',
    status: 'retired', superseded_by: 'other', invalid_reason: 'invalid', t_to: now,
    t_from: now + 1, created_at: now + 1, evidence: 'different', kind: 'plan', source_type: 'migration',
  })
  change('memory_evidence', fact.evidence, {
    message_id: null, relation: 'derived', resolved: 0, start: 1, end: native.text.length - 1,
  })
  change('raw_messages', fact.raw, {
    who: 'other', is_self: 1, channel: 'qq', channel_id: 'group:10', at: now + 1,
    content: '与原话不一致', source: 'migration-span',
  })
  const extra = db.prepare(`INSERT INTO memory_evidence(memory_id, relation, resolved, message_id)
    VALUES(?, 'derived', 0, NULL)`).run(fact.id)
  omitted() // An inner join on raw_messages alone would hide this extra evidence row.
  db.prepare('DELETE FROM memory_evidence WHERE id=?').run(extra.lastInsertRowid)
  db.prepare('UPDATE memory_evidence SET memory_id=? WHERE id=?').run('orphan', fact.evidence)
  omitted()
  db.prepare('UPDATE memory_evidence SET memory_id=? WHERE id=?').run(fact.id, fact.evidence)
  db.prepare('INSERT INTO memory_tombstones(legacy_id, memory_id) VALUES(300, ?)').run(fact.id)
  omitted()
  db.exec('DELETE FROM memory_tombstones WHERE legacy_id=300')
  for (const value of [fact.input, fact.output]) {
    db.prepare('INSERT INTO owner_revoked VALUES(?, ?)').run(value, now)
    omitted()
    db.prepare('DELETE FROM owner_revoked WHERE key=?').run(value)
  }
  assert.deepEqual(read().memories, [native, migrated])
}

function checkProof(db) {
  const proof = db.prepare("SELECT batch, item, source FROM owner_artifact WHERE kind='fact-proof'").get()
  assert.equal(db.prepare("SELECT count(*) n FROM owner_artifact WHERE kind='fact-proof'").get().n, 1)
  const id = db.prepare('SELECT id FROM memories WHERE legacy_id=1').get().id
  const args = [location.binding, c.handoffId, id, migrated.text, migrated.at, proof.source]
  assert.equal(proof.item, hash(JSON.stringify(args)))
  assert.equal(proof.item, factProof(...args))
  const local = db.prepare(`SELECT m.id, a.source FROM memories m
    JOIN owner_artifact a ON a.kind='fact' AND a.item=m.id WHERE m.legacy_id=2`).get()
  assert.equal(local.source, hash(JSON.stringify([location.binding, 'local', 'fact:original-2'])))
  assert.notEqual(local.source, hash(JSON.stringify([location.binding, 'local', 'fact:' + local.id])))

  const hidden = () => assert.deepEqual(read().memories, [native])
  db.exec("DELETE FROM owner_artifact WHERE kind='fact-proof'")
  hidden()
  const insert = db.prepare("INSERT INTO owner_artifact VALUES(?, 'fact-proof', ?, ?)")
  for (const mismatch of [
    { batch: 'other' }, { source: local.source }, { item: 'wrong' },
    { item: factProof(location.binding, 'old', id, migrated.text, migrated.at, proof.source) },
  ]) {
    const row = { ...proof, ...mismatch }
    insert.run(row.batch, row.item, row.source)
    hidden()
    db.exec("DELETE FROM owner_artifact WHERE kind='fact-proof'")
  }
  insert.run(proof.batch, proof.item, proof.source)
  db.exec('INSERT INTO memory_tombstones(legacy_id) VALUES(1)')
  hidden()
  db.exec('DELETE FROM memory_tombstones WHERE legacy_id=1')
  assert.deepEqual(read().memories, [native, migrated])
}

function checkHandoff(db, live) {
  for (const state of ['staged', 'frozen', 'rolled-back']) {
    db.prepare('UPDATE owner_handoff SET state=?').run(state)
    denied(cfg)
    denied(live)
  }
  db.exec("UPDATE owner_handoff SET state='active'")
  for (const table of ['owner_writer', 'owner_handoff']) {
    const update = db.prepare(`UPDATE ${table} SET binding=?`)
    update.run('unrelated')
    denied(cfg)
    denied(live)
    update.run(location.binding)
  }
  db.exec('ALTER TABLE owner_handoff RENAME TO missing_handoff')
  denied(cfg)
  denied(live)
  db.exec('ALTER TABLE missing_handoff RENAME TO owner_handoff')
}

function checkLimit(writer) {
  // One migrated row is still visible after the native source was revoked.
  for (let i = 0; i < 199; i += 5) {
    const texts = Array.from({ length: Math.min(5, 199 - i) }, (_, j) => '合成事实编号' + (i + j))
    save(writer, 100 + i, texts, now - 500 + i)
  }
  const full = read()
  assert.equal(full.memories.length, 200)
  assert.equal(full.truncated, false)
  assert.deepEqual(full.memories.at(-1), migrated)
  save(writer, 400, ['最新的合成事实'], now - 1)
  const limited = read()
  assert.equal(limited.memories.length, 200)
  assert.equal(limited.truncated, true)
  assert.equal(limited.memories[0].text, '最新的合成事实')
  assert(limited.memories.every(m => m.source === 'native'))
  // Bring the migration back into view before testing revocation itself.
  assert(writer.revokeMessage(key(400)))
}

function checkMigratedImpact(db, writer) {
  const secret = randomBytes(32)
  const list = readNotebookIndex(cfg, now, secret)
  assert.equal(list.truncated, false)
  const { ref } = list.memories.find(row => row.source === 'migration')
  const preview = () => readOwnerImpact(cfg, now, secret, ref)
  const proofs = db.prepare("SELECT count(*) n FROM owner_artifact WHERE kind IN ('fact-proof', 'plan-proof')")
  assert.equal(proofs.get().n, 2)
  assert.deepEqual(preview(), {
    counts: { facts: 2, plans: 2, closedPlans: 0, quotes: 3, expressions: 0, minds: 0 },
    related: [], unlisted: true,
  })
  assert(writer.revokeMessage(key(77)))
  assert.throws(preview, /^Error: owner notebook unavailable$/)
  assert.equal(proofs.get().n, 0)
  assert.equal(db.prepare("SELECT count(*) n FROM open_loops WHERE status='closed' AND title=''").get().n, 2)
  assert.equal(read().memories.some(row => row.source === 'migration'), false)
}

let db, writer
try {
  denied(withSettings({ handoffId: 'absent' }))
  assert(!existsSync(location.path))
  migrateFixture()
  const live = withSettings({ ownerWriter: 'agent-soul', deliveryEnabled: true, allowReflection: true })
  checkSettings(live)
  writer = openWriter(live, () => now)
  save(writer, 1, [native.text], native.at)
  db = new DatabaseSync(location.path)
  const version = db.prepare('PRAGMA data_version')
  const before = version.get().data_version
  assert.deepEqual(read(), { memories: [native, migrated], truncated: false })
  assert.deepEqual(read(live), read())
  assert.equal(version.get().data_version, before)
  writer.close()
  checkHandoff(db, live)
  checkEvidence(db)
  checkProof(db)
  writer = openWriter(live, () => now)
  assert(writer.revokeMessage(key(1)))
  assert.deepEqual(read().memories, [migrated])
  checkLimit(writer)
  checkMigratedImpact(db, writer)
  assert.equal(read().truncated, false)
  console.log('PASS owner notebook access, handoff, exact evidence, mapped proof, migrated impact, revocation and limit')
} finally {
  writer?.close()
  db?.close()
  rmSync(dir, { recursive: true, force: true })
}
