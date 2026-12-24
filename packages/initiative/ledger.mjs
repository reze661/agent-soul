import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { isAbsolute,join } from 'node:path'
import { day,minute } from './policy.mjs'

export const hash = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Atomic claim across adapter processes. Uncertain delivery consumes the claim.
// No message text, URL, account or un-hashed receipt is written here.
export function openLedger(dir,scope) {
  if (!isAbsolute(dir))throw Error('missing local state directory')
  const db=new DatabaseSync(join(dir,'initiative.sqlite'),{allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=100; CREATE TABLE IF NOT EXISTS attempts(scope TEXT NOT NULL, item TEXT NOT NULL, anchor TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, outcome TEXT NOT NULL, PRIMARY KEY(scope,item), UNIQUE(scope,anchor))')
    db.exec('CREATE TABLE IF NOT EXISTS preferences(scope TEXT PRIMARY KEY, muted INTEGER NOT NULL CHECK(muted IN (0,1)))')
    const hit=db.prepare('SELECT 1 FROM attempts WHERE scope=? AND (item=? OR anchor=?)')
    const window=db.prepare("SELECT count(*) AS n, max(at) AS last, max(CASE WHEN kind='share' THEN at END) AS share FROM attempts WHERE scope=? AND at>?")
    const allowed=(p,now)=>{
      if (hit.get(scope,p.id,p.anchor))return false
      const r=window.get(scope,now-day)
      return r.n<2 && (r.last==null || now-r.last>=90*minute) && (p.kind!=='share' || r.share==null)
    }
    return {
      allowed,
      muted:()=>db.prepare('SELECT muted FROM preferences WHERE scope=?').get(scope)?.muted===1,
      setMuted:value=>db.prepare('INSERT OR REPLACE INTO preferences VALUES(?,?)').run(scope,value?1:0),
      claim(p,now) {
        db.exec('BEGIN IMMEDIATE')
        try {
          db.prepare('DELETE FROM attempts WHERE scope=? AND at<?').run(scope,now-35*day)
          if (!allowed(p,now)) {db.exec('ROLLBACK');return false}
          db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?,'pending')").run(scope,p.id,p.anchor,p.kind,now)
          db.exec('COMMIT')
          return true
        } catch(e){db.exec('ROLLBACK');throw e}
      },
      finish(p,status) {
        db.prepare('UPDATE attempts SET outcome=? WHERE scope=? AND item=?').run(status,scope,p.id)
      },
      close(){db.close()}
    }
  } catch(e){db.close();throw e}
}