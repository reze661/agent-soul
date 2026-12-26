// This file contains no group transcript. Keep pseudonymous scope, evidence,
// expiry and a small vocabulary of preference codes in a separate SQLite DB.
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, lstatSync } from 'node:fs'

export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const roomKey = (self, group) => digest(['room',self,group])
export const actorKey = (room, user) => digest(['actor',room,user])
export const sourceKey = (self, group, id) => digest([self,'group',group,String(id)])
const cap = 2048

export function openSocialStore(dir) {
  const file = join(dir,'group-social.sqlite')
  if (existsSync(file) && !lstatSync(file).isFile()) throw Error('invalid social store')
  const db = new DatabaseSync(file,{allowExtension:false})
  let closed = false
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=150; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON')
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all()
    if (tables.length && !['blocks,clock,corrections,evidence','blocks,clock,corrections,evidence,story_votes']
      .includes(tables.map(r=>r.name).join(','))) throw Error('unknown social DB')
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS clock(slot INTEGER PRIMARY KEY CHECK(slot=1), last INTEGER NOT NULL);
      INSERT OR IGNORE INTO clock VALUES (1,0);
      CREATE TABLE IF NOT EXISTS blocks(subject TEXT PRIMARY KEY, version TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS corrections(actor TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS evidence(
        src TEXT PRIMARY KEY, sent TEXT NOT NULL UNIQUE, room TEXT NOT NULL, actor TEXT NOT NULL,
        grant TEXT NOT NULL, at INTEGER NOT NULL, expiry INTEGER NOT NULL, topic TEXT NOT NULL,
        proactive INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS story_votes(
        card TEXT NOT NULL, actor TEXT NOT NULL, proof TEXT NOT NULL, at INTEGER NOT NULL, expiry INTEGER NOT NULL,
        PRIMARY KEY(card,actor));
      CREATE INDEX IF NOT EXISTS topics ON evidence(actor,topic);
      CREATE INDEX IF NOT EXISTS expiry ON evidence(expiry);
      COMMIT;`)
    const get = query => db.prepare(query)
    const clock = get('SELECT last FROM clock WHERE slot=1')
    const seen = get('UPDATE clock SET last=? WHERE slot=1')
    const prune = get('DELETE FROM evidence WHERE expiry<=?')
    const pruneCorrections = get('DELETE FROM corrections WHERE at<?')
    const cutoff = get('SELECT at FROM corrections WHERE actor=?')
    const correct = get('INSERT INTO corrections VALUES(?,?) ON CONFLICT(actor) DO UPDATE SET at=max(at,excluded.at)')
    const block = get('INSERT OR REPLACE INTO blocks VALUES (?,?,?)')
    const denied = get('SELECT version,at FROM blocks WHERE subject=?')
    const remove = get('DELETE FROM evidence WHERE actor=?')
    const roomRemove = get('DELETE FROM evidence WHERE room=?')
    const clear = get('DELETE FROM evidence WHERE actor=? AND topic=?')
    const clearStories = get("DELETE FROM evidence WHERE actor=? AND topic=''")
    const revoke = get('DELETE FROM evidence WHERE src=? OR sent=?')
    const byActor = get('SELECT DISTINCT actor,grant FROM evidence')
    const known = get('SELECT 1 FROM evidence WHERE actor=? LIMIT 1')
    const rows = get("SELECT * FROM evidence WHERE actor=? AND grant=? AND expiry>? AND topic!='' ORDER BY at DESC,rowid DESC")
    const lookup = get('SELECT * FROM evidence WHERE src=? AND used=0 AND expiry>?')
    const consume = get('UPDATE evidence SET used=1 WHERE src=? AND grant=? AND sent=? AND used=0 AND expiry>?')
    const has = get('SELECT 1 FROM evidence WHERE src IN (?,?) OR sent IN (?,?)')
    const insert = get('INSERT INTO evidence(src,sent,room,actor,grant,at,expiry,topic,proactive) VALUES(?,?,?,?,?,?,?,?,?)')
    const size = get('SELECT count(*) n FROM evidence')
    const prunedVotes=get('DELETE FROM story_votes WHERE expiry<=?')
    const votedCards=get('SELECT DISTINCT card FROM story_votes')
    const dropVotes=get('DELETE FROM story_votes WHERE card=?')
    const approved=get('SELECT 1 FROM story_votes WHERE card=? AND actor=? AND proof=? AND at<=? AND expiry>?')
    const record=get('INSERT OR REPLACE INTO story_votes VALUES(?,?,?,?,?)')
    const voted=(now,{key,proof},who)=>!!approved.get(key,who,proof,now,now)
    const unchanged=(now,refs)=>refs.length>0 && refs.every(r=>{
      const hit=lookup.get(r.src,now)
      return hit && !hit.topic && ['actor','room','grant','sent','at','expiry','proactive'].every(k=>hit[k]===r[k])
    })
    const newer = get('SELECT 1 FROM evidence WHERE actor=? AND topic=? AND at>?')
    function check(now) {
      if (closed || !Number.isSafeInteger(now) || now < clock.get().last) throw Error('social clock')
    }
    function transaction(now,fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        check(now)
        prune.run(now)
        prunedVotes.run(now)
        pruneCorrections.run(now-180000)
        const result=fn()
        seen.run(now)
        db.exec('COMMIT')
        return result
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    }
    return {
      check,
      hasActor(who) { return !!known.get(who) },
      // A new consent version is required after a member asks to forget or leaves.
      blocked(subject, version, from) {
        const row=denied.get(subject)
        return !!row && (row.version === digest(version) || (row.version === '' && from <= row.at))
      },
      stop(now,subject,version,isRoom) {
        transaction(now,()=>{
          block.run(subject,version ? digest(version) : '',now)
          if (isRoom) roomRemove.run(subject)
          else remove.run(subject)
        })
      },
      sync(now,grants,liveCards=new Set()) {
        transaction(now,()=>{
          for (const {card} of votedCards.all()) if (!liveCards.has(card)) dropVotes.run(card)
          for (const row of byActor.all()) if (grants.get(row.actor)!==row.grant) remove.run(row.actor)
        })
      },
      recall(now,ref) { transaction(now,()=>revoke.run(ref,ref)) },
      superseded(actor,at) { return (cutoff.get(actor)?.at??0)>at },
      correct(now,actor,topic,at) {
        transaction(now,()=>{
          correct.run(actor,at)
          if (!topic) remove.run(actor)
          else { clear.run(actor,topic); clearStories.run(actor) }
        })
      },
      interests(now,actor,grant) { return rows.all(actor,grant,now) },
      find(now,key) { return lookup.get(key,now) },
      save(now,r) {
        return transaction(now,()=>{
          if ((cutoff.get(r.actor)?.at??0)>r.eventTime || r.expiry<=now || r.src===r.sent || has.get(r.src,r.sent,r.src,r.sent)) return false
          if (r.topic) {
            if (newer.get(r.actor,r.topic,r.at)) return false
            clear.run(r.actor,r.topic)
          }
          if (size.get().n>=cap) return false
          insert.run(r.src,r.sent,r.room,r.actor,r.grant,r.at,r.expiry,r.topic,+r.proactive)
          return true
        })
      },
      voted,
      vote(now,review,refs,who,action) {
        return transaction(now,()=>{
          if (review.until<=now || !unchanged(now,refs) || !refs.some(r=>r.actor===who)) return false
          const prior=voted(now,review,who)
          if (action==='approve') {
            if (prior) return false
            record.run(review.key,who,review.proof,now,review.until)
          } else {
            if (action!==(prior?'withdraw':'decline')) return false
            // Retire only this person's contributing sources. Other drafts using
            // them stop too. No rewritten text can restore a withdrawn source.
            for (const r of refs) if (r.actor===who && consume.run(r.src,r.grant,r.sent,now).changes!==1) throw Error('stale source')
            dropVotes.run(review.key)
          }
          return true
        })
      },
      // All contributors are consumed together before any network submission.
      claim(now,refs,review=null) {
        return transaction(now,()=>{
          if (!unchanged(now,refs))return false
          if (review && (review.until<=now || refs.some(r=>!voted(now,review,r.actor)))) return false
          for (const r of refs) if (consume.run(r.src,r.grant,r.sent,now).changes!==1) throw Error('stale card')
          if (review) dropVotes.run(review.key)
          return true
        })
      },
      close() { if (!closed) { closed=true; db.close() } },
    }
  } catch (error) { db.close(); throw error }
}
