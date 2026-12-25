// Exercise the shipped command in a clean process, using only local synthetic fixtures.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
  symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : resolve(fileURLToPath(new URL('..', import.meta.url)))
const cli = join(root, 'scripts', 'notebook_review.mjs')
const { ownerLocation } = await import(pathToFileURL(join(root, 'packages/core-memoryd/owner-writer.mjs')))
const parent = resolve(tmpdir())
const home = mkdtempSync(join(parent, 'notebook-review-'))
const copies = join(home, 'copies')
const dataDir = join(home, 'store')
const source = join(copies, 'snapshot.sqlite')
const review = join(copies, '审核清单.json')
const file = join(home, 'offline.json')
const now = Date.UTC(2024, 3, 2, 3)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const notebook = { enabled: false, readOwnerStore: false, legacyDbPath: source, legacyReviewPath: review, legacyReviewSha256: '' }
const channel = { enabled: false, ownerId: '10101', selfId: '20202', handoffId: 'test-handoff', notebook }
const cfg = { version: 1, dshRuntime: { enabled: false }, dataDir, channels: { onebot: channel } }
const location = ownerLocation({ ...cfg, paths: { dataDir } })

function database(path, work) {
  const db = new DatabaseSync(path)
  try { work(db) } finally { db.close() }
}

function run(command, ok = true, config = file) {
  const result = spawnSync(process.execPath, ['--no-warnings', cli, command, config], {
    cwd: home, env: {}, windowsHide: true, encoding: 'utf8', timeout: 15000,
  })
  assert.ifError(result.error)
  assert.equal(result.signal, null)
  if (!ok) {
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr.trim(), 'Cannot ' + command + ' notebook review.')
    return
  }
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, '')
  const json = JSON.parse(result.stdout)
  assert.equal(result.stdout, JSON.stringify(json) + '\n')
  return json
}

function configure(changes = {}) {
  const onebot = { ...channel, notebook: { ...notebook, ...changes } }
  writeFileSync(file, JSON.stringify({ ...cfg, channels: { onebot } }))
}

function test() {
  mkdirSync(copies)
  database(source, db => {
    db.exec(`
      CREATE TABLE memory (
        id INTEGER PRIMARY KEY AUTOINCREMENT, character_id TEXT, owner_id TEXT, channel TEXT, channel_id TEXT,
        kind TEXT, content TEXT, created_at INTEGER, updated_at INTEGER, valid_to INTEGER,
        superseded_by INTEGER, status TEXT, visibility TEXT, about TEXT, invalid_kind TEXT
      );
      CREATE TABLE person(canonical_id TEXT PRIMARY KEY, qq_uin TEXT UNIQUE, deleted_at INTEGER);
      CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO person VALUES('master','10101',NULL),('p_123abcd0','30303',NULL);`)
    db.prepare(`INSERT INTO memory VALUES(NULL,'feiyu','self','self','','diary',?,?,?,NULL,NULL,'active','private',NULL,NULL)`)
      .run('2024-04-02 的日记：合成日记正文', now, now)
    const kv = db.prepare('INSERT INTO kv VALUES(?,?)')
    kv.run('profile.user:master', JSON.stringify({ text: '合成主人摘要', by: 'dream', locked: false, updatedAt: now }))
    kv.run('profile.user:p_123abcd0', JSON.stringify({ text: '合成其他摘要', updatedAt: now }))
  })
  configure()
  const original = readFileSync(source)
  const configBytes = readFileSync(file)
  assert.deepEqual(run('prepare'), { candidates: 2 })
  assert.equal(existsSync(dataDir), false)
  const draft = JSON.parse(readFileSync(review, 'utf8'))
  const expected = [
    { id: 'diary:1', kind: 'diary', day: '2024-04-02', at: now, summary: digest('合成日记正文') },
    { id: 'owner-profile', kind: 'profile', at: now, summary: digest('合成主人摘要') },
  ]
  assert.deepEqual(draft, {
    version: 1, binding: location.binding, handoffId: channel.handoffId, sourceSha256: digest(original),
    items: expected.map(item => ({
      ...item, selected: false, ownerChecked: false, privacyChecked: false,
      revocationChecked: false, dateChecked: false,
    })),
  })
  if (process.platform !== 'win32') assert.equal(statSync(review).mode & 0o077, 0)
  const draftBytes = readFileSync(review)
  run('prepare', false)
  assert.deepEqual(readFileSync(review), draftBytes)
  run('verify', false) // No active handoff. No store should be created.
  assert.equal(existsSync(dataDir), false)

  mkdirSync(dataDir)
  database(location.path, db => {
    db.exec(`CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY, id TEXT, binding TEXT, state TEXT);
      CREATE TABLE owner_writer(slot INTEGER PRIMARY KEY, binding TEXT);`)
    db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'staged')").run(channel.handoffId, location.binding)
    db.prepare('INSERT INTO owner_writer VALUES(1,?)').run(location.binding)
  })
  run('verify', false)
  database(location.path, db => db.exec("UPDATE owner_handoff SET state='active'"))
  const verify = (diary, people) => {
    const bytes = readFileSync(review)
    assert.deepEqual(run('verify'), { legacyReviewSha256: digest(bytes), diary, people })
    assert.deepEqual(readFileSync(review), bytes)
    assert.deepEqual(readFileSync(file), configBytes)
    assert.deepEqual(readFileSync(source), original)
  }
  verify(0, 0)
  const save = () => writeFileSync(review, JSON.stringify(draft, null, 2) + '\r\n')
  draft.items[0].selected = true
  save()
  run('verify', false)
  const approve = item => Object.assign(item, {
    selected: true, ownerChecked: true, privacyChecked: true, revocationChecked: true, dateChecked: true,
  })
  approve(draft.items[0])
  save()
  verify(1, 0)
  approve(draft.items[1])
  save()
  verify(1, 1)
  draft.items[0].selected = false
  save()
  verify(0, 1)
  run('prepare', false)
  verify(0, 1)
  database(source, db => db.exec("UPDATE memory SET status='archived'"))
  run('verify', false)
  writeFileSync(source, original)

  for (const invalid of [basename(file), '//invalid.example/share/settings.json', '\\\\?\\C:\\config.json',
    join(root, 'scripts', 'nonexistent-review-config.json')]) run('prepare', false, invalid)
  const blocked = join(dataDir, 'blocked.json')
  const alias = join(home, 'alias')
  symlinkSync(copies, alias, process.platform === 'win32' ? 'junction' : 'dir')
  try {
    for (const path of [blocked, source, file, source + '-journal', source + '-shm', source + '-wal',
      join(alias, 'blocked.json'), '//invalid.example/share/private.json', 'relative.json',
      join(root, 'scripts', 'notebook_review.mjs'), review + ':stream']) {
      configure({ legacyReviewPath: path })
      run('prepare', false)
      run('verify', false)
    }
    configure({ legacyDbPath: join(alias, basename(source)) })
    run('verify', false)
    assert.equal(existsSync(blocked), false)
    assert.equal(existsSync(join(copies, 'blocked.json')), false)
  } finally { unlinkSync(alias) }
  configure()
  for (const path of [file, source, review]) {
    const linked = join(home, 'hardlink')
    linkSync(path, linked)
    try { run('verify', false) } finally { unlinkSync(linked) }
  }
  assert.deepEqual(readdirSync(copies).sort(), [basename(source), basename(review)].sort())
  verify(0, 1)
}

try {
  test()
  console.log('notebook_review_test: ok')
} finally {
  assert.equal(dirname(resolve(home)), parent)
  rmSync(home, { recursive: true, force: true })
}
