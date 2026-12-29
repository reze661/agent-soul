// 196 migration boundary regression. Synthetic SQLite only.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { ensureMemorydSchema } from '../packages/core-memoryd/schema.mjs'
import { stageOwner, transitionOwner } from '../packages/core-memoryd/owner-migration.mjs'
import { ownerLocation } from '../packages/core-memoryd/owner-writer.mjs'

const root=mkdtempSync(join(tmpdir(),'owner-migration-196-'))
const now=1_800_000_000_000
const day=86_400_000
const channel='private:10'
const hash=x=>createHash('sha256').update(x).digest('hex')
const tag='v2_'+hash('qq/v2/'+channel).slice(0,32)+'_open_loops'
const cfg={paths:{dataDir:join(root,'native')},persona:{characterId:'target',ownerId:'owner'},channels:{onebot:{
  selfId:'2',ownerId:'10',enabled:true,paused:true,deliveryEnabled:false,backfill:false,
  legacyWriterStopped:true,ownerWriter:'agent-soul',sessionId:'synthetic',revision:'r196',handoffAt:now
}}}
mkdirSync(cfg.paths.dataDir)
const oldPath=join(root,'old.sqlite'), queuePath=join(root,'queue.jsonl')
writeFileSync(queuePath,'')
const old={path:oldPath,queuePath,ownerId:'10',selfId:'2',character:'legacy',ownerRef:'sample',bindingVerified:true}
try {
  const db=new DatabaseSync(oldPath)
  ensureMemorydSchema(db)
  db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at')
  db.exec('ALTER TABLE open_loops RENAME TO '+tag)
  db.exec('CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT,assistant_at INTEGER,created_at INTEGER,updated_at INTEGER)')
  const raw='我喜欢蓝色风筝。明天去公园放风筝。'
  db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(1,'qq',?,0,?,?)").run(channel,'我喜欢蓝色风筝',now-1000)
  db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(3,'qq',?,0,?,?)").run(channel,'我们一起画过橙色的小船',now-1000)
  db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(4,'qq',?,0,?,?)").run(channel,'她喜欢旧唱片',now-1000)
  db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(5,'qq',?,0,?,?)").run(channel,'这是原句',now-1000)
  const add=(id,kind,text,about=null)=>db.prepare("INSERT INTO memories(id,legacy_id,character,kind,content,owner_ref,source_channel,source_channel_id,created_at,updated_at,about) VALUES(?,?,?,?,?,'sample','qq',?,?,?,?)").run(id,Number(id.slice(1)),'legacy',kind,text,channel,now-1000,now-1000,about)
  add('f1','fact','我喜欢蓝色风筝')
  db.prepare("INSERT INTO memory_evidence(memory_id,message_id,start,end,resolved,relation) VALUES('f1',1,0,7,1,'quote')").run()
  add('f2','fact','我以前住在松树旁边')
  db.prepare("INSERT INTO memory_evidence(memory_id,relation,resolved) VALUES('f2','derived',0)").run()
  add('f3','event','我们一起画过橙色的小船','relationship')
  db.prepare("INSERT INTO memory_evidence(memory_id,message_id,start,end,resolved,relation) VALUES('f3',3,0,11,1,'quote')").run()
  add('f4','fact','她喜欢旧唱片','self')
  db.prepare("INSERT INTO memory_evidence(memory_id,message_id,start,end,resolved,relation) VALUES('f4',4,0,6,1,'quote')").run()
  add('f5','fact','不匹配的结论')
  db.prepare("INSERT INTO memory_evidence(memory_id,message_id,start,end,resolved,relation) VALUES('f5',5,0,4,1,'quote')").run()
  db.prepare("UPDATE memories SET source_type='shared' WHERE id='f3'").run()
  db.prepare("UPDATE memories SET owner_id='self' WHERE id='f4'").run()
  db.prepare("INSERT INTO qq_turns VALUES('turn1','10','101',?,1,'done',?,?,?)").run(now-1000,now-1000,now-1000,now-1000)
  const plan=(id,title,due)=>db.prepare('INSERT INTO '+tag+' (id,title,status,source_channel_id,source_memory_id,source_message_id,quote,source,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,title,'open',channel,'f1',1,'我喜欢蓝色风筝','reflect',due,now-1000,now-1000)
  plan('future','未来去公园',now+day)
  plan('expired','已经过期的约定',now-1)
  plan('invalid','无效时间约定','not-a-time')
  db.close()
  const staged=stageOwner(cfg,old)
  assert.equal(staged.state,'staged')
  assert.deepEqual(staged.report,{facts:1,plans:1,quotes:2,tombstones:0,completed:1,unmappedTurns:0,excludedFacts:4,excludedPlans:2,closed:0})
  const target=ownerLocation(cfg).path
  const out=new DatabaseSync(target,{readOnly:true})
  assert.equal(out.prepare("SELECT count(*) n FROM memories WHERE status='active' AND visibility='private'").get().n,1)
  assert.equal(out.prepare("SELECT count(*) n FROM memories WHERE kind='event'").get().n,0)
  assert.equal(out.prepare("SELECT count(*) n FROM open_loops WHERE status='open'").get().n,1)
  assert.equal(out.prepare('SELECT title FROM open_loops').get().title,'未来去公园')
  out.close()
  cfg.channels.onebot.handoffAt=now+1000
  assert.throws(()=>transitionOwner(cfg,old,staged.id,'activate'),/handoff time changed/)
  cfg.channels.onebot.handoffAt=now
  assert.equal(transitionOwner(cfg,old,staged.id,'activate').state,'active')
  cfg.channels.onebot.handoffId=staged.id
  const changed=new DatabaseSync(target)
  changed.prepare("UPDATE memories SET content='synthetic new write' WHERE legacy_id=1").run()
  changed.close()
  assert.equal(transitionOwner(cfg,old,staged.id,'inspect').changed,true)
  assert.throws(()=>transitionOwner(cfg,old,staged.id,'rollback'),/preserve and reconcile/)
  console.log('PASS 196 quote gate, subject/kind gate, handoffAt expiry gate, and rollback guard')
} finally { rmSync(root,{recursive:true,force:true}) }
