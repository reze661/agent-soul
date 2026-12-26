import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { ownerLocation } from './owner-writer.mjs'
import { checkRetention } from './owner-retention.mjs'

export const LEGACY_NOTEBOOK_LIMITS = Object.freeze({
  maxDbBytes: 64 * 1024 * 1024,
  maxReviewBytes: 1 * 1024 * 1024,
  maxItems: 2000,
  maxWorkMs: 1500,
})

const SHA_RE = /^[0-9a-f]{64}$/i
const CHECKS = ['ownerChecked', 'privacyChecked', 'revocationChecked', 'dateChecked']
const fail = message => { throw new Error('legacy notebook: ' + message) }
const digestText = text => createHash('sha256').update(text, 'utf8').digest('hex')
const stamp = at => Number.isSafeInteger(at) && at > 0 && at <= 8640000000000000

function budget(start) {
  if (Date.now() - start > LEGACY_NOTEBOOK_LIMITS.maxWorkMs) fail('read time budget exceeded')
}

// Reject UNC, device namespaces and alternate streams before touching the path.
function localPath(input) {
  if (typeof input !== 'string' || !isAbsolute(input) || /^[/\\]{2}/.test(input) ||
      /[:\x00-\x1f]/.test(input.replace(/^[A-Za-z]:[/\\]/, '')) ||
      (process.platform === 'win32' && !/^[A-Za-z]:[/\\]/.test(input))) fail('absolute local path required')
  const path = resolve(input)
  const parents = []
  for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) parents.push(dir)
  for (const dir of parents.reverse()) {
    if (!lstatSync(dir).isDirectory()) fail('linked parent refused')
  }
  return path
}

function regularFile(path) {
  const st = lstatSync(localPath(path), { bigint: true })
  if (!st.isFile() || st.nlink !== 1n) fail('unlinked regular file required')
  return st
}

function sameFile(a, b) {
  return b.isFile() && b.nlink === 1n && b.dev === a.dev && b.ino === a.ino &&
    b.size === a.size && b.mtimeNs === a.mtimeNs && b.ctimeNs === a.ctimeNs
}

function refuseSqliteSidecars(path) {
  for (const suffix of ['-wal', '-journal', '-shm']) {
    try { lstatSync(path + suffix) } catch (error) {
      if (error?.code === 'ENOENT') continue
      fail('cannot inspect SQLite sidecar')
    }
    fail('SQLite sidecar refused')
  }
}

// Hash from a bounded, pinned file descriptor. Check both journal version bytes
// before SQLite sees the path: opening a bare WAL copy can create -shm/-wal.
function snapshot(path, start, isDb) {
  budget(start)
  const st = regularFile(path)
  const limit = isDb ? LEGACY_NOTEBOOK_LIMITS.maxDbBytes : LEGACY_NOTEBOOK_LIMITS.maxReviewBytes
  if (st.size < 1n || st.size > BigInt(limit)) fail('file size limit exceeded')
  if (isDb) refuseSqliteSidecars(path)
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    if (!sameFile(st, fstatSync(fd, { bigint: true }))) fail('file changed before read')
    const size = Number(st.size)
    const bytes = Buffer.alloc(isDb ? Math.min(size, 128 * 1024) : size)
    const hash = createHash('sha256')
    let offset = 0
    while (offset < size) {
      const count = Math.min(bytes.length, size - offset)
      for (let pos = 0; pos < count;) {
        budget(start)
        const n = readSync(fd, bytes, pos, count - pos, null)
        if (!n) fail('source truncated during read')
        pos += n
      }
      if (isDb && !offset) {
        if (size < 100 || !bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'))) fail('invalid SQLite header')
        if (bytes[18] !== 1 || bytes[19] !== 1) fail('WAL/journal database copy refused')
      }
      hash.update(bytes.subarray(0, count))
      offset += count
    }
    if (!sameFile(st, fstatSync(fd, { bigint: true })) || !sameFile(st, regularFile(path))) fail('file changed while hashing')
    if (isDb) refuseSqliteSidecars(path)
    return { digest: hash.digest('hex'), st, bytes: isDb ? undefined : bytes }
  } finally { closeSync(fd) }
}

function verifySnapshot(path, before, start, isDb) {
  const after = snapshot(path, start, isDb)
  if (before.digest !== after.digest || !sameFile(before.st, after.st)) fail('file changed during read')
}

function withReadOnlyDb(path, job) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY; PRAGMA busy_timeout=100; BEGIN')
    return job(db)
  } finally { db.close() }
}

// Reject views, virtual tables, generated columns and ambiguous lookup keys.
// These are the columns used by 0.19.18 after its db.js migrations.
function requireTable(db, name, pk, type, columns) {
  const table = db.prepare("SELECT type FROM pragma_table_list WHERE schema='main' AND name=?").get(name)
  if (table?.type !== 'table') fail('missing regular table ' + name)
  const info = db.prepare('PRAGMA main.table_info(' + name + ')').all()
  const keys = info.filter(row => row.pk)
  if (keys.length !== 1 || keys[0].name !== pk || keys[0].type.toUpperCase() !== type ||
      !columns.every(col => info.some(row => row.name === col))) fail('incomplete table ' + name)
}

function verifyHandoff(context) {
  let blocked=false
  const { binding, handoffId, path } = context
  regularFile(path)
  withReadOnlyDb(path, db => {
    checkRetention(db,path)
    requireTable(db, 'owner_handoff', 'slot', 'INTEGER', ['id', 'binding', 'state'])
    requireTable(db, 'owner_writer', 'slot', 'INTEGER', ['binding'])
    const h = db.prepare('SELECT id,binding,state FROM owner_handoff WHERE slot=1').get()
    const w = db.prepare('SELECT binding FROM owner_writer WHERE slot=1').get()
    if (h?.state !== 'active' || h.id !== handoffId || h.binding !== binding || w?.binding !== binding)
      fail('owner handoff not active')
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_review_blocks'").get()) {
      blocked=!!db.prepare('SELECT 1 FROM owner_review_blocks WHERE digest=?').get(String(context.notebook.legacyReviewSha256).toLowerCase())
    }
  })
  return !blocked
}

function diaryText(content, at) {
  if (typeof content !== 'string') fail('invalid diary text')
  const match = /^(\d{4}-\d{2}-\d{2}) 的日记：([\s\S]+)$/.exec(content)
  if (!match) fail('invalid diary format')
  const [, day, body] = match
  // DiaryWriter.tick supports backdating. A diary cannot describe a day
  // later than its creation day in the legacy clock's UTC+08:00 zone.
  const midnight = Date.parse(day + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day ||
      day.startsWith('0000') || midnight - 8 * 3600_000 > at) fail('invalid diary day')
  const text = body.trim()
  if (!text || body.length > 600 || !text.isWellFormed() || text.includes('\0')) fail('invalid diary text')
  return { day, text }
}

// JSON.parse accepts duplicate keys, so a repeated selected or Checked flag
// could otherwise contradict the human-readable decision in the same file.
function parseJson(raw) {
  const value = JSON.parse(raw)
  const stack = []
  for (const [token, key] of raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token === '{') stack.push(new Set())
    else if (token === '}') stack.pop()
    else if (key) {
      const name = JSON.parse(token.slice(0, -key.length))
      if (stack.at(-1).has(name)) fail('duplicate JSON key')
      stack.at(-1).add(name)
    }
  }
  return value
}

function collectCandidates(db, ownerId, now, start) {
  if (db.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'delete') fail('WAL/journal database copy refused')
  requireTable(db, 'memory', 'id', 'INTEGER', [
    'character_id', 'owner_id', 'channel', 'channel_id', 'kind', 'content', 'created_at', 'updated_at',
    'valid_to', 'superseded_by', 'status', 'visibility', 'about', 'invalid_kind',
  ])
  requireTable(db, 'person', 'canonical_id', 'TEXT', ['qq_uin', 'deleted_at'])
  requireTable(db, 'kv', 'key', 'TEXT', ['value'])
  // Never guess the owner from a display name, the literal "master", or a
  // different platform. Even self diaries require a matching legacy account.
  const owners = db.prepare(`SELECT canonical_id, deleted_at, instr(canonical_id,char(0)) AS nul
    FROM person NOT INDEXED WHERE typeof(qq_uin)='text' AND qq_uin COLLATE BINARY=? LIMIT 2`).all(ownerId)
  const cid = owners[0]?.canonical_id
  if (owners.length !== 1 || owners[0].deleted_at !== null || owners[0].nul !== 0 ||
      typeof cid !== 'string' || !/^[^\x00-\x1f\x7f]{1,120}$/.test(cid) || cid.trim() !== cid)
    fail('a unique active owner identity is required')

  const rows = db.prepare(`SELECT id, created_at, updated_at,
      CASE WHEN typeof(content)='text' AND length(CAST(content AS BLOB))<=4096
        AND instr(content,char(0))=0 THEN content END AS content
    FROM memory NOT INDEXED WHERE character_id COLLATE BINARY='feiyu' AND owner_id COLLATE BINARY='self'
      AND channel COLLATE BINARY='self' AND channel_id COLLATE BINARY='' AND kind COLLATE BINARY='diary'
      AND status COLLATE BINARY='active' AND visibility COLLATE BINARY='private' AND valid_to IS NULL
      AND superseded_by IS NULL AND invalid_kind IS NULL AND about IS NULL
    ORDER BY created_at,id LIMIT ?`).all(LEGACY_NOTEBOOK_LIMITS.maxItems + 1)
  if (rows.length > LEGACY_NOTEBOOK_LIMITS.maxItems) fail('too many diary candidates')
  const items = []
  for (const { id, content, created_at: at, updated_at: updated } of rows) {
    budget(start)
    if (!Number.isSafeInteger(id) || id <= 0 || !stamp(at) || !stamp(updated) || updated < at || updated > now)
      fail('invalid diary candidate')
    const { day, text } = diaryText(content, at)
    items.push({ id: 'diary:' + id, kind: 'diary', day, text, at, summary: digestText(text) })
  }

  // Only the exact profile.user:<canonical_id> JSON value is eligible. Never
  // return its key, identity, structured fields, locks, or other kv entries.
  const profile = db.prepare(`SELECT CASE WHEN typeof(value)='text' AND length(CAST(value AS BLOB))<=65536
    AND instr(value,char(0))=0 THEN value END AS value FROM kv NOT INDEXED WHERE key COLLATE BINARY=?`)
    .get('profile.user:' + cid)
  if (profile) {
    if (typeof profile.value !== 'string') fail('invalid profile value')
    const value = parseJson(profile.value)
    const text = typeof value?.text === 'string' ? value.text.trim() : ''
    const at = value?.updatedAt
    if (!text || value.text.length > 400 || !text.isWellFormed() || text.includes('\0') || !stamp(at) || at > now)
      fail('invalid owner profile')
    items.push({ id: 'owner-profile', kind: 'profile', text, at, summary: digestText(text) })
  }
  if (items.length > LEGACY_NOTEBOOK_LIMITS.maxItems) fail('too many notebook candidates')
  return items
}

function readCandidates(context, now, start, expectedHash) {
  const path = localPath(context.notebook.legacyDbPath)
  const before = snapshot(path, start, true)
  if (expectedHash !== undefined && before.digest !== expectedHash) fail('review source hash mismatch')
  const items = withReadOnlyDb(path, db => collectCandidates(db, context.identity.ownerId, now, start))
  verifySnapshot(path, before, start, true)
  return { sourceSha256: before.digest, items }
}

function configContext(cfg) {
  const c = cfg?.channels?.onebot
  const notebook = c?.notebook
  if (!notebook || typeof notebook !== 'object') fail('onebot notebook configuration missing')
  const handoffId = c.handoffId
  if (typeof handoffId !== 'string' || !handoffId.trim() || handoffId.trim() !== handoffId) fail('handoffId required')
  return { ...ownerLocation(cfg), notebook, handoffId }
}

function emptyConfig(cfg) {
  const n = cfg?.channels?.onebot?.notebook
  return n && n.legacyDbPath === '' && n.legacyReviewPath === '' && (n.legacyReviewSha256 ?? '') === ''
}

function loadReview(context, start) {
  const path = localPath(context.notebook.legacyReviewPath)
  const configured = context.notebook.legacyReviewSha256
  if (typeof configured !== 'string' || !SHA_RE.test(configured)) fail('legacyReviewSha256 required')
  const first = snapshot(path, start, false)
  if (first.digest !== configured.toLowerCase()) fail('review list hash mismatch')
  const review = parseJson(new TextDecoder('utf-8', { fatal: true }).decode(first.bytes))
  if (review?.version !== 1 || review.binding !== context.binding || review.handoffId !== context.handoffId ||
      typeof review.sourceSha256 !== 'string' || !SHA_RE.test(review.sourceSha256) || !Array.isArray(review.items))
    fail('review binding or source hash mismatch')
  if (review.items.length > LEGACY_NOTEBOOK_LIMITS.maxItems) fail('review list too large')
  return { path, first, review }
}

function reviewedSelection(review, candidates) {
  if (review.items.length !== candidates.length) fail('review list does not explicitly cover every candidate')
  const remaining = new Map(candidates.map(item => [item.id, item]))
  const chosen = []
  for (const item of review.items) {
    const candidate = remaining.get(item?.id)
    if (!candidate || item.kind !== candidate.kind || item.at !== candidate.at ||
        item.summary !== candidate.summary || item.day !== candidate.day) fail('review item is duplicated or no longer matches')
    remaining.delete(item.id)
    if (typeof item.selected !== 'boolean') fail('review selection is missing')
    if (!item.selected) continue
    if (!CHECKS.every(key => item[key] === true)) fail('review confirmation missing')
    chosen.push(candidate)
  }
  if (remaining.size) fail('review list has missing candidates')
  return chosen
}

// Never send file paths, SQL diagnostics, identity values or JSON excerpts back
// to a caller. All deliberately raised messages contain only static labels.
function guarded(work) {
  try { return work() } catch (error) {
    if (error?.message?.startsWith('legacy notebook:')) throw error
    fail('cannot verify local notebook data')
  }
}

export function inspectLegacyNotebookCandidates(cfg, now = Date.now()) {
  return guarded(() => {
    const start = Date.now()
    if (!stamp(now)) fail('invalid current time')
    if (emptyConfig(cfg)) return { version: 1, items: [], sourceSha256: null }
    // Offline inspection needs only the configured identity, handoff and copy.
    const context = configContext(cfg)
    const candidates = readCandidates(context, now, start)
    budget(start)
    return {
      version: 1, binding: context.binding, handoffId: context.handoffId, sourceSha256: candidates.sourceSha256,
      items: candidates.items.map(({ text, ...metadata }) => metadata),
    }
  })
}

export function readReviewedNotebook(cfg, now = Date.now()) {
  return guarded(() => {
    const start = Date.now()
    if (!stamp(now)) fail('invalid current time')
    if (emptyConfig(cfg)) return { diary: [], people: [] }
    const context = configContext(cfg)
    if (!verifyHandoff(context)) return {diary:[],people:[],suspended:true}
    const { review, first, path } = loadReview(context, start)
    const candidates = readCandidates(context, now, start, review.sourceSha256)
    const chosen = reviewedSelection(review, candidates.items)
    verifySnapshot(path, first, start, false)
    if (!verifyHandoff(context)) return {diary:[],people:[],suspended:true}
    budget(start)
    return {
      diary: chosen.filter(item => item.kind === 'diary').map(({ day, text, at }) => ({ day, text, at })),
      people: chosen.filter(item => item.kind === 'profile').map(({ text, at }) => ({ text, at })),
    }
  })
}
