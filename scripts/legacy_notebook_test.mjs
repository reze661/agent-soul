// Offline only. All databases and review files are disposable synthetic fixtures.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : resolve(fileURLToPath(new URL('..', import.meta.url)))
const load = name => import(pathToFileURL(join(root, 'packages/core-memoryd', name)))
const { inspectLegacyNotebookCandidates: inspect, readReviewedNotebook: read } = await load('legacy-notebook.mjs')
const { ownerLocation } = await load('owner-writer.mjs')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const parent = resolve(tmpdir())
const dir = mkdtempSync(join(parent, 'legacy-notebook-'))
const copies = join(dir, 'copies')
const source = join(copies, 'legacy.sqlite')
const reviewPath = join(dir, 'review.json')
const now = Date.UTC(2026, 11, 24, 16, 1)
const day = '2026-12-25' // UTC+08:00 has just crossed midnight.
const text = '今天记下了一件小事。'
const profileText = '主人喜欢给盆栽浇水。'
const profile = { text: profileText, by: 'dream', locked: false, updatedAt: now - 1000,
  fields: { likes: '结构化字段不应返回' }, lockedFields: [] }
const notebook = { enabled: false, legacyDbPath: source, legacyReviewPath: '', legacyReviewSha256: '' }
const cfg = {
  paths: { dataDir: join(dir, 'owner-store') },
  persona: { ownerId: 'fixture-owner', characterId: 'fixture-character' },
  channels: { onebot: { ownerId: '10001', selfId: '20002', handoffId: 'handoff-test', notebook } },
}
const location = ownerLocation(cfg)
const patch = (changes = {}, channel = {}) => ({
  ...cfg, channels: { onebot: { ...cfg.channels.onebot, ...channel, notebook: { ...notebook, ...changes } } },
})
const checks = { ownerChecked: true, privacyChecked: true, revocationChecked: true, dateChecked: true }

function withDb(path, work) {
  const db = new DatabaseSync(path)
  try { work(db) } finally { db.close() }
}

function legacyFixture(db) {
  // 0.19.18 db.js DDL plus the memory/person migrations relevant to this reader.
  db.exec(`
    PRAGMA journal_mode=DELETE;
    CREATE TABLE memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT, character_id TEXT NOT NULL DEFAULT 'feiyu',
      owner_id TEXT NOT NULL, channel TEXT NOT NULL, channel_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL, content TEXT NOT NULL, keywords TEXT NOT NULL DEFAULT '',
      importance INTEGER NOT NULL DEFAULT 1, emotion INTEGER NOT NULL DEFAULT 0, source_session TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, valid_to INTEGER, superseded_by INTEGER,
      status TEXT NOT NULL DEFAULT 'active', evidence TEXT NOT NULL DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'normal', about TEXT, recall_count INTEGER NOT NULL DEFAULT 0,
      last_recalled_at INTEGER, importance_locked INTEGER NOT NULL DEFAULT 0,
      importance_auto_recalled INTEGER NOT NULL DEFAULT 0, sort_date TEXT, invalid_kind TEXT
    );
    CREATE TABLE person (
      canonical_id TEXT PRIMARY KEY, qq_uin TEXT UNIQUE, douyin_uid TEXT UNIQUE,
      display_name TEXT NOT NULL DEFAULT '未知用户', aliases TEXT NOT NULL DEFAULT '[]',
      relation_stage TEXT NOT NULL DEFAULT 'stranger', interaction_count INTEGER NOT NULL DEFAULT 0,
      first_seen_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, bili_uid TEXT, deleted_at INTEGER
    );
    CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `)
  const add = db.prepare(`INSERT INTO memory(owner_id,channel,kind,content,source_session,created_at,updated_at,visibility)
    VALUES('self','self','diary',?,'',?,?,'private')`)
  add.run(day + ' 的日记：' + text, now - 20000, now - 20000)
  add.run('2024-02-29 的日记：补写的日记。', now - 10000, now - 10000)
  for (const change of [
    "character_id='other'", "owner_id='user:other'", "channel='qq-group'", "channel_id='group:9'",
    "kind='weekly'", "visibility='normal'", "status='archived'", "status='outdated'", "status='superseded'",
    "status='corrected'", "status='deleted'", 'valid_to=1', 'superseded_by=1',
    "invalid_kind='corrected'", "invalid_kind='superseded'", "about='user:p_11112222'",
  ]) {
    const row = add.run(day + ' 的日记：不可读取。', now - 2000, now - 2000)
    db.prepare('UPDATE memory SET ' + change + ' WHERE id=?').run(row.lastInsertRowid)
  }
  const person = db.prepare('INSERT INTO person(canonical_id,qq_uin,first_seen_at,last_seen_at) VALUES(?,?,?,?)')
  person.run('master', '10001', now - 100000, now)
  person.run('p_11112222', '30003', now - 100000, now)
  const kv = db.prepare('INSERT INTO kv(key,value) VALUES(?,?)')
  kv.run('profile.user:master', JSON.stringify(profile))
  kv.run('profile.user:p_11112222', JSON.stringify({ ...profile, text: '其他画像不应进入' }))
  kv.run('profile.user:MASTER', JSON.stringify({ ...profile, text: '错误大小写' }))
  kv.run('profile.self', JSON.stringify({ ...profile, text: '其他资料' }))
  kv.run('diary.topics', '{"items":[]}')
}

function saveReview(review) {
  const raw = typeof review === 'string' ? review : JSON.stringify(review, null, 2) + '\n'
  writeFileSync(reviewPath, raw)
  return patch({ enabled: true, legacyReviewPath: reviewPath, legacyReviewSha256: digest(raw) })
}

function run() {
  mkdirSync(copies)
  withDb(source, legacyFixture)
  const before = readFileSync(source)
  const empty = patch({ legacyDbPath: '' })
  assert.deepEqual(read(empty, now), { diary: [], people: [] })
  assert.deepEqual(inspect(empty, now), { version: 1, sourceSha256: null, items: [] })

  // A preview can be prepared before enabling the notebook, with no live store.
  assert.equal(existsSync(location.path), false)
  const overview = inspect(cfg, now)
  assert.deepEqual(overview, {
    version: 1, binding: location.binding, handoffId: 'handoff-test', sourceSha256: digest(before),
    items: [
      { id: 'diary:1', kind: 'diary', day, at: now - 20000, summary: digest(text) },
      { id: 'diary:2', kind: 'diary', day: '2024-02-29', at: now - 10000, summary: digest('补写的日记。') },
      { id: 'owner-profile', kind: 'profile', at: now - 1000, summary: digest(profileText) },
    ],
  })
  assert.doesNotMatch(JSON.stringify(overview), /master|p_11112222|profile\.user|主人|日记|字段|10001|20002/)
  assert.equal(existsSync(location.path), false)
  const review = { ...overview, items: overview.items.map((item, i) =>
    i === 1 ? { ...item, selected: false } : { ...item, selected: true, ...checks }) }
  const configured = saveReview(review)
  assert.throws(() => read(configured, now), /legacy notebook/)
  mkdirSync(cfg.paths.dataDir)
  withDb(location.path, db => {
    db.exec(`CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY CHECK(slot=1),id TEXT,binding TEXT,state TEXT);
      CREATE TABLE owner_writer(slot INTEGER PRIMARY KEY CHECK(slot=1),binding TEXT);`)
    db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active')").run(overview.handoffId, location.binding)
    db.prepare('INSERT INTO owner_writer VALUES(1,?)').run(location.binding)
  })
  const expected = { diary: [{ day, text, at: now - 20000 }], people: [{ text: profileText, at: now - 1000 }] }
  assert.deepEqual(read(configured, now), expected)
  withDb(location.path, db => {
    db.exec('CREATE TABLE owner_review_blocks(digest TEXT PRIMARY KEY NOT NULL)')
    db.prepare('INSERT INTO owner_review_blocks VALUES(?)').run(configured.channels.onebot.notebook.legacyReviewSha256)
  })
  assert.deepEqual(read(configured, now), {diary:[],people:[],suspended:true})
  assert.deepEqual(readFileSync(source),before)
  withDb(location.path, db => db.exec("DELETE FROM owner_review_blocks"))
  writeFileSync(location.path+'.retention','independent marker',{flag:'wx'})
  try { assert.throws(()=>read(configured,now),/legacy notebook/) }
  finally { unlinkSync(location.path+'.retention') }
  assert.deepEqual(read(saveReview({ ...overview, items: overview.items.map(item => ({ ...item, selected: false })) }), now),
    { diary: [], people: [] })
  assert.deepEqual(read(saveReview(review), now), expected)
  assert.deepEqual(readFileSync(source), before)
  assert.deepEqual(readdirSync(copies), ['legacy.sqlite'])

  for (const change of ["state='staged'", "state='rolled-back'", "id='other'", "binding='wrong'"]) {
    withDb(location.path, db => db.exec('UPDATE owner_handoff SET ' + change))
    assert.throws(() => read(configured, now), /handoff/)
    withDb(location.path, db => db.prepare("UPDATE owner_handoff SET state='active',id=?,binding=?")
      .run(overview.handoffId, location.binding))
  }
  withDb(location.path, db => db.exec("UPDATE owner_writer SET binding='wrong'"))
  assert.throws(() => read(configured, now), /handoff/)
  withDb(location.path, db => db.prepare('UPDATE owner_writer SET binding=?').run(location.binding))

  const rejected = review => assert.throws(() => read(saveReview(review), now), /legacy notebook/)
  for (const changes of [{ version: 2 }, { binding: 'other' }, { handoffId: 'other' }, { sourceSha256: '0'.repeat(64) },
    { items: review.items.slice(1) }, { items: [review.items[0], review.items[0], review.items[2]] }])
    rejected({ ...review, ...changes })
  for (const changes of [
    { selected: 'true' }, { selected: undefined }, { summary: '0'.repeat(64) }, { at: now },
    { day: '2024-01-01' }, { kind: 'profile' }, { id: 'diary:999' },
    ...Object.keys(checks).map(key => ({ [key]: false })),
  ]) rejected({ ...review, items: [{ ...review.items[0], ...changes }, ...review.items.slice(1)] })
  rejected({ ...review, items: [review.items[0], overview.items[1], review.items[2]] })
  rejected(JSON.stringify(review).replace('"selected":true', '"selected":false,"selec\\u0074ed":true'))
  writeFileSync(reviewPath, '{}')
  assert.throws(() => read(configured, now), /review list hash mismatch/)
  saveReview(review)
  assert.throws(() => read(cfg, now), /legacy notebook/)
  assert.throws(() => inspect(patch({}, { handoffId: '' }), now), /handoffId/)
  assert.throws(() => inspect(cfg, now - 30000), /diary candidate/)
  assert.throws(() => inspect(cfg, -1), /current time/)

  // Source mutations must invalidate the review, even if displayed text is unchanged.
  withDb(source, db => db.exec("INSERT INTO kv VALUES('unrelated','1')"))
  assert.throws(() => read(configured, now), /source hash mismatch/)
  writeFileSync(source, before)
  const mutate = (sql, ...params) => {
    withDb(source, db => db.prepare(sql).run(...params))
    try { return inspect(cfg, now) } finally { writeFileSync(source, before) }
  }
  for (const change of [
    "UPDATE person SET deleted_at=1 WHERE canonical_id='master'",
    "UPDATE person SET qq_uin='12345' WHERE canonical_id='master'",
    "UPDATE person SET qq_uin=NULL WHERE canonical_id='master'",
  ]) assert.throws(() => mutate(change), /owner identity/)
  assert.throws(() => mutate('UPDATE person SET canonical_id=? WHERE qq_uin=?', 'master\0extra', '10001'), /owner identity/)
  assert.throws(() => mutate('UPDATE memory SET updated_at=? WHERE id=1', now + 1), /diary candidate/)
  for (const bad of ['2026-02-29', '2026-12-26', '2026-11-31', '0000-01-01', 'bad'])
    assert.throws(() => mutate('UPDATE memory SET content=? WHERE id=1', bad + ' 的日记：不应读取。'), /diary/)
  for (const bad of ['not-json', '{"text":"x","updatedAt":"12"}', JSON.stringify({ ...profile, updatedAt: now + 1 })])
    assert.throws(() => mutate("UPDATE kv SET value=? WHERE key='profile.user:master'", bad), /legacy notebook/)
  assert.deepEqual(mutate("DELETE FROM kv WHERE key='profile.user:master'").items, overview.items.slice(0, 2))
  assert.throws(() => mutate('ALTER TABLE memory DROP COLUMN invalid_kind'), /incomplete table/)
  withDb(source, db => db.exec(`ALTER TABLE person RENAME TO original;
    CREATE TABLE person(canonical_id TEXT PRIMARY KEY, qq_uin TEXT, deleted_at INTEGER);
    INSERT INTO person VALUES('master','10001',NULL),('another','10001',NULL);`))
  assert.throws(() => inspect(cfg, now), /owner identity/)
  writeFileSync(source, before)

  for (const badPath of ['relative.db', '//server/share/file', '\\\\server\\share\\copy', '\\\\?\\C:\\copy',
    source + ':stream', 'file:///tmp/copy.db']) {
    assert.throws(() => inspect(patch({ legacyDbPath: badPath }), now), /local path/)
    assert.throws(() => read(patch({ ...configured.channels.onebot.notebook, legacyReviewPath: badPath }), now), /local path/)
  }
  for (const path of [source, reviewPath]) {
    const alias = join(dir, 'hardlink')
    linkSync(path, alias)
    try { assert.throws(() => read(configured, now), /regular file/) } finally { unlinkSync(alias) }
  }
  const alias = join(dir, 'linked-dir')
  symlinkSync(copies, alias, process.platform === 'win32' ? 'junction' : 'dir')
  try {
    assert.throws(() => inspect(patch({ legacyDbPath: join(alias, 'legacy.sqlite') }), now), /linked parent/)
  } finally { unlinkSync(alias) }
  for (const suffix of ['-journal', '-wal', '-shm']) {
    writeFileSync(source + suffix, '')
    try { assert.throws(() => inspect(cfg, now), /sidecar/) } finally { unlinkSync(source + suffix) }
  }
  // Copy a closed WAL database's main file alone. Opening it with SQLite first
  // would create sidecars on writable media, even on a read-only connection.
  const wal = join(dir, 'wal.sqlite')
  copyFileSync(source, wal)
  withDb(wal, db => db.exec('PRAGMA journal_mode=WAL'))
  const walCopy = join(copies, 'wal-copy.sqlite')
  copyFileSync(wal, walCopy)
  const walBytes = readFileSync(walCopy)
  assert.equal(walBytes[18], 2)
  assert.throws(() => inspect(patch({ legacyDbPath: walCopy }), now), /WAL/)
  assert.deepEqual(readFileSync(walCopy), walBytes)
  assert.deepEqual(readdirSync(copies).sort(), ['legacy.sqlite', 'wal-copy.sqlite'])
  assert.deepEqual(read(configured, now), expected)
  assert.deepEqual(readFileSync(source), before)
}

try {
  run()
  console.log('legacy_notebook_test: ok')
} finally {
  assert.equal(dirname(resolve(dir)), parent)
  rmSync(dir, { recursive: true, force: true })
}
