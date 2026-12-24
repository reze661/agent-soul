// Independent implementation of the group-route123.mjs pacing policy
// from release 138. See scripts/migration_group_138.mjs for the reference replay.
// Reservations count attempts, including suppressed output and uncertain sends.
import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const hour = 3600000, day = 24 * hour
const digest = parts => createHash('sha256').update(JSON.stringify(parts)).digest()

function identity(turn) {
  if (typeof turn?.bare !== 'boolean' || turn.event?.isGroup === false) return null
  const key = JSON.parse(turn.key)
  if (!Array.isArray(key) || key.length !== 4 || key[1] !== 'group') return null
  const [self, , group, message] = key
  const prefix = `onebot:${self}:group:${group}:`
  const actor = turn.event.userId
  if (![self,group].every(id => typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id)) ||
      typeof message !== 'string' || !/^-?[1-9]\d{0,18}$/.test(message) ||
      typeof actor !== 'string' || !actor.startsWith(prefix) || !/^[1-9]\d{0,19}$/.test(actor.slice(prefix.length))) return null
  return { room:digest(['room',self,group]), actor:digest(['actor',actor]), message:digest(key), bare:turn.bare }
}

// A quick follow-up needs separate confirmation and consent from the caller.
// The digest must match the exact ordinary attempt whose interval is skipped.
function classify(rows, time, bare, quick) {
  const slots = bare ? 1 : 0
  if (rows.length >= 30 - slots || rows.filter(r => time - r.at < hour).length >= 8 - slots) return null
  let kind = bare ? 'bare' : 'text'
  for (const row of rows) {
    if (row.duplicate) return null
    const age = time - row.at
    if (row.mine && !bare && row.kind === 'bare') continue
    if (row.mine && !bare && quick === row.source && row.kind === 'text' && age >= 6000 && age < 45000) {
      kind = 'quick'
      continue
    }
    if (age < (row.mine ? 45000 : 15000)) return null
  }
  return kind
}

function openStore(dir) {
  if (dir !== null && (typeof dir !== 'string' || !dir.trim())) throw Error('invalid group data directory')
  const file = dir === null ? ':memory:' : join(dir,'onebot-groups.sqlite')
  const existing = dir !== null && lstatSync(file,{throwIfNoEntry:false})
  if (existing && !existing.isFile()) throw Error('invalid group database')
  const db = new DatabaseSync(file,{allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=150; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON')
    db.exec('BEGIN IMMEDIATE')
    const schema = db.prepare("SELECT type,name FROM sqlite_schema WHERE type!='index' ORDER BY name").all()
    if (!existing && !schema.length) {
      db.exec(`CREATE TABLE attempts (
        message BLOB PRIMARY KEY CHECK(length(message)=32),
        room BLOB NOT NULL CHECK(length(room)=32),
        actor BLOB NOT NULL CHECK(length(actor)=32),
        at INTEGER NOT NULL CHECK(at>=0),
        kind TEXT NOT NULL CHECK(kind IN ('bare','text','quick'))
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX by_room ON attempts(room);
      CREATE INDEX expiry ON attempts(at);`)
    } else if (schema.length !== 1 || schema[0].type !== 'table' || schema[0].name !== 'attempts') {
      throw Error('unknown group database')
    }
    db.exec('COMMIT')
    const future = db.prepare('SELECT 1 FROM attempts WHERE at>? LIMIT 1')
    const prune = db.prepare('DELETE FROM attempts WHERE at<=?')
    const recent = db.prepare('SELECT at,kind,lower(hex(message)) AS source,actor=? AS mine,message=? AS duplicate FROM attempts WHERE room=? LIMIT 30')
    const insert = db.prepare('INSERT INTO attempts(message,room,actor,at,kind) VALUES(?,?,?,?,?)')
    return {
      reserve({room,actor,message,bare},time,quick) {
        db.exec('BEGIN IMMEDIATE')
        if (future.get(time)) throw Error('group clock rollback')
        prune.run(time-day)
        const kind = classify(recent.all(actor,message,room),time,bare,quick)
        if (kind && insert.run(message,room,actor,time,kind).changes !== 1) throw Error('group reservation lost')
        db.exec('COMMIT')
        return kind !== null
      },
      close() { db.close() },
    }
  } catch (error) { db.close(); throw error }
}

export function openGroupPacing(dataDir = null, {now = Date.now} = {}) {
  let store = null, closed = false
  function close() {
    closed = true
    // Closing SQLite also rolls back any incomplete reservation.
    try { store?.close() } catch {}
    store = null
  }
  function reserve(turn, quick = false) {
    if (closed) return false
    let id
    try { id = identity(turn) } catch { return false }
    if (!id) return false
    try {
      const time = now()
      if (!Number.isSafeInteger(time) || time < 0) return false
      store ??= openStore(dataDir)
      return store.reserve(id,time,quick)
    } catch {
      // No in-memory fallback on a durable failure. Private traffic uses
      // a separate journal and never depends on this handle.
      close()
      return false
    }
  }
  return { reserve, close, healthy:()=>!closed }
}
