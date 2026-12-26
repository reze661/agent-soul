// An old database can be internally consistent yet predate a withdrawal.
// Keep the local generation beside (never inside backups of) the primary.
// A torn write leaves a mismatch and requires manual reconciliation.
import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

export const retentionSchema = 'CREATE TABLE IF NOT EXISTS owner_retention (slot INTEGER PRIMARY KEY CHECK(slot=1), generation TEXT NOT NULL)'
const bad = () => { throw Error('owner retention mismatch; reconcile offline') }
export function checkRetention(db,path) {
  const file=path+'.retention'
  const stat=lstatSync(file,{throwIfNoEntry:false})
  const has=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_retention'").get()
  const row=has && db.prepare('SELECT generation FROM owner_retention WHERE slot=1').get()
  if (!stat && !row) return
  if (!row || !stat?.isFile() || stat.nlink!==1 || stat.size!==36 ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.generation) ||
      readFileSync(file,'utf8')!==row.generation) bad()
}
export function advanceRetention(db,path) {
  if (!db.isTransaction) bad()
  checkRetention(db,path)
  const generation=randomUUID(), file=path+'.retention', temp=file+'.'+generation
  db.prepare('INSERT OR REPLACE INTO owner_retention VALUES(1,?)').run(generation)
  writeFileSync(temp,generation,{flag:'wx',mode:0o600,flush:true})
  renameSync(temp,file)
}
