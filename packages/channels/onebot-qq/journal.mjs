// Short, durable OneBot idempotency window. The DSH data-directory lock
// serializes runtimes. No message content, account or raw receipt is recorded.
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, lstatSync } from 'node:fs'
import { join, resolve } from 'node:path'

const digest = key => createHash('sha256').update(key).digest()
const lifetime = 300000 // Covers a 150 s abandoned writer lease plus the full input window.

const issued=new WeakMap()
export const boundJournal=(journal,dir)=>issued.get(journal)===resolve(dir,'onebot-inbox.sqlite') && journal.healthy()
export function openInboxJournal(dir, limit = 8192, preview = false) {
  const file = join(dir, preview ? 'onebot-preview.sqlite' : 'onebot-inbox.sqlite')
  if (existsSync(file) && !lstatSync(file).isFile()) throw Error('invalid inbox')
  const db = new DatabaseSync(file, { allowExtension: false })
  let failed = false, closed = false
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=100; PRAGMA synchronous=FULL')
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all()
    if (tables.length && tables.map(r=>r.name).join(',') !== 'inbox,watermark') throw Error('not an inbox journal')
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS inbox (
        key BLOB PRIMARY KEY, until_ms INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('reserved','attempted','confirmed','unknown','recalled'))
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS expiry ON inbox(until_ms);
      CREATE TABLE IF NOT EXISTS watermark (
        slot INTEGER PRIMARY KEY CHECK(slot=1), seen_ms INTEGER NOT NULL, blocked_ms INTEGER NOT NULL
      );
      INSERT OR IGNORE INTO watermark VALUES(1,0,0); COMMIT;`)
    const lookup = db.prepare('SELECT state FROM inbox WHERE key=?')
    const stamp = db.prepare('SELECT seen_ms,blocked_ms FROM watermark WHERE slot=1')
    const update = db.prepare('UPDATE watermark SET seen_ms=?,blocked_ms=? WHERE slot=1')
    const trim = db.prepare('DELETE FROM inbox WHERE until_ms<=?')
    const count = db.prepare('SELECT COUNT(*) AS n FROM inbox')
    const insert = db.prepare('INSERT INTO inbox VALUES(?,?,?)')
    const recall = db.prepare("UPDATE inbox SET state='recalled',until_ms=? WHERE key=?")
    const attempt = db.prepare("UPDATE inbox SET state='attempted' WHERE key=? AND state='reserved' AND until_ms>?")
    const finish = db.prepare("UPDATE inbox SET state=? WHERE key=? AND state='attempted'")
    const healthy = () => !closed && !failed
    // Losing a recall or an attempted-send marker is unsafe. Disable the
    // entire runtime on any DB error, never fall back to the in-memory map.
    function run(job, fallback = false) {
      if (!healthy()) return fallback
      try { return job() }
      catch {
        failed = true
        try { if (db.isTransaction) db.exec('ROLLBACK') } catch {}
        return fallback
      }
    }
    function reserve(key, time, revoked) {
      return run(() => {
        db.exec('BEGIN IMMEDIATE')
        const mark = stamp.get()
        if (!Number.isSafeInteger(time) || !mark || time < mark.seen_ms) throw Error('clock rollback')
        trim.run(time)
        const k = digest(key)
        let blocked = mark.blocked_ms, accepted = false
        if (lookup.get(k)) {
          if (revoked) recall.run(time+lifetime,k)
        } else if (count.get().n >= limit) {
          if (revoked) blocked = time+lifetime
        } else if (revoked || time >= blocked) {
          insert.run(k,time+lifetime,revoked ? 'recalled' : 'reserved')
          accepted = true
        }
        update.run(time,blocked)
        db.exec('COMMIT')
        return accepted
      })
    }
    const journal={
      reserve, healthy,
      recalled: (key, time) => run(() => stamp.get().blocked_ms > time || lookup.get(digest(key))?.state === 'recalled', true),
      attempt: (key, time) => run(() => attempt.run(digest(key),time).changes === 1),
      finish: (key, ok) => run(() => finish.run(ok ? 'confirmed' : 'unknown',digest(key)).changes === 1),
      close() { if (!closed) { closed = true; db.close() } },
    }
    issued.set(journal,resolve(file))
    return journal
  } catch (error) { db.close(); throw error }
}
