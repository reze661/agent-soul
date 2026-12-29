// Synthetic, offline review and revocation. Optional argument selects an unpacked package.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const load = name => import(process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'packages/core-memoryd', name))
  : new URL('../packages/core-memoryd/' + name, import.meta.url))
const { ensureMemorydSchema } = await load('schema.mjs')
const { initializeLegacy,stopLegacy } = await load('legacy-fence.mjs')
const { stageOwner, transitionOwner } = await load('owner-migration.mjs')
const { openWriter, ownerLocation } = await load('owner-writer.mjs')
const { suspendReviews } = await load('owner-plan-proof.mjs')
const { inspectPlans, reviewPlan } = await load('owner-plan-review.mjs')

const hour = 3600000, now = Date.UTC(2026, 3, 10, 3), at = now - hour, due = now + 25 * hour
const meal = '明天中午去吃自助餐', movie = '明天下午去看电影', match = '明天下午有球赛'
const home = mkdtempSync(join(tmpdir(), 'offline-plan-review-'))
const old = { path:join(home, 'legacy.db'), queuePath:join(home, 'empty-queue'),
  ownerId:'10', selfId:'42', character:'sample', ownerRef:'fixture', bindingVerified:true }
const c = { handoffAt:now, enabled:true, selfId:'42', ownerId:'10', sessionId:'fixture', revision:'r1',
  paused:true, deliveryEnabled:false, legacyWriterStopped:true, ownerWriter:'agent-soul', backfill:false,
  readOwnerStore:true, allowOwnerContext:true, allowedPrivateUsers:['10'], initiative:{mode:'off', plans:true} }
const cfg = { paths:{dataDir:join(home, 'target')}, persona:{characterId:'demo', ownerId:'owner'}, channels:{onebot:c} }
const key = n => JSON.stringify(['42','private','10',String(n)])
const checked = { sourceChecked:true, timeChecked:true, ownerAgreed:true, changesChecked:true }
const request = ({id,digest}, decision='approve') => ({id,digest,decision,...checked})
const inspect = () => inspectPlans(cfg, now)
function legacy() {
  mkdirSync(cfg.paths.dataDir)
  writeFileSync(old.queuePath, '')
  const db = new DatabaseSync(old.path)
  try {
    ensureMemorydSchema(db)
    const tag = 'v2_' + createHash('sha256').update('qq/v2/private:10').digest('hex').slice(0,32) + '_open_loops'
    db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at; ALTER TABLE open_loops RENAME TO ' + tag +
      '; CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT)')
    db.prepare("INSERT INTO memories(id,legacy_id,character,content,about,owner_ref,source_channel,source_channel_id,created_at,updated_at) VALUES('m',1,'sample',?,'owner','fixture','qq','private:10',?,?)")
      .run(meal,at,at)
    db.prepare("INSERT INTO memory_evidence(memory_id,message_id,relation,resolved,start,end,created_at) VALUES('m',1,'quote',1,0,?,?)").run(meal.length,at)
    function add(n, title, {raw=title, mapped=true, source='reflect', kind='followup', time=due, status='open', channel='private:10'}={}) {
      db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(?,'qq',?,0,?,?)").run(n,channel,raw,at)
      if (mapped) db.prepare("INSERT INTO qq_turns VALUES(?,'10',?,?,?,'done')").run('turn'+n,String(n+100),at,n)
      db.prepare('INSERT INTO '+tag+' (id,title,kind,source_channel_id,source_memory_id,source_message_id,quote,source,status,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
        .run('p'+n,title,kind,'private:10',n===1?'m':null,n,title,source,status,time,at,at)
    }
    add(1, meal)
    add(2, movie, {time:due+2*hour})
    add(3, match, {time:due+4*hour})
    add(4, '明天中午去聚餐', {mapped:false})
    add(5, '明天晚上去吃烧烤', {raw:'他说明天晚上去吃烧烤'})
    add(6, '明天下午去看展', {source:'manual'})
    add(7, '明天记得提醒我去考试')
    add(8, '明天可能要面试')
    add(9, '明天有演出', {status:'closed'})
    add(10, '明天去旅行', {time:null})
    add(11, '明天去吃大餐', {channel:'private:11', mapped:false})
    add(12, '明天有答辩', {kind:'question'})
    add(13, '明天要考驾照', {time:at-1})
    add(14, '明天电影不看了')
    add(15, '明天比赛不参加')
    add(16, '明天我不吃火锅了')
  } finally { db.close() }
}

function withWriter(fn) {
  const writer = openWriter(cfg, () => now)
  try { return fn(writer) } finally { writer.close() }
}
function withTarget(fn) {
  const db = new DatabaseSync(ownerLocation(cfg).path)
  try { return fn(db) } finally { db.close() }
}
const later = due + 7*hour
const texts = (writer, binding=c, time=later) => writer.reader.due(binding,time).map(r=>r.text).sort()
const realNow = Date.now
try {
  Date.now = () => now
  legacy()
  initializeLegacy(old)
  stopLegacy(old)
  process.env.HOME=process.env.USERPROFILE=mkdtempSync(join(home,'profile-'))
  const batch = stageOwner(cfg, old)
  c.handoffId = batch.id
  assert.throws(inspect)
  transitionOwner(cfg, old, batch.id, 'activate')
  const list = inspect()
  assert.deepEqual(list.map(r=>r.text).sort(), [meal,movie,match].sort())
  assert(list.every(r=>r.approved===false && typeof r.digest==='string' && r.digest.length>0))
  const buffet = list.find(r=>r.text===meal), film = list.find(r=>r.text===movie), game = list.find(r=>r.text===match)
  assert.equal(buffet.due,due)
  const approve = request(buffet)
  withWriter(writer => {
    assert.deepEqual(writer.reader.read(c,'明天自助餐',now).plans,[meal])
    assert.deepEqual(texts(writer,{...c,initiative:{...c.initiative,reviewedPlans:true}}),[])
    assert.throws(()=>reviewPlan(cfg,approve,now))
  })
  for (const patch of [{paused:false},{deliveryEnabled:true},{legacyWriterStopped:false},{backfill:true},
    {ownerWriter:'off'},{handoffId:'other'},{ownerId:'11'},{selfId:'43'}]) {
    const invalid = {...cfg,channels:{onebot:{...c,...patch}}}
    assert.throws(()=>reviewPlan(invalid,approve,now),JSON.stringify(patch))
  }
  for (const name of Object.keys(checked)) {
    assert.throws(()=>reviewPlan(cfg,{...approve,[name]:false},now),name)
  }
  for (const patch of [{decision:'all'},{id:film.id},{digest:'stale'},{id:'*'}]) {
    assert.throws(()=>reviewPlan(cfg,{...approve,...patch},now))
  }
  assert.throws(()=>reviewPlan(cfg,approve,due))
  assert.throws(()=>reviewPlan(cfg,approve,at-1))
  assert(inspect().every(r=>!r.approved))
  console.log('PASS only mapped, complete, consenting follow-ups can be reviewed offline, one identity and item at a time')

  reviewPlan(cfg,approve,now)
  assert.deepEqual(inspect().filter(r=>r.approved).map(r=>r.id),[buffet.id])
  withWriter(writer => {
    assert.deepEqual(texts(writer),[])
    c.initiative.reviewedPlans = true
    assert.deepEqual(texts(writer),[meal])
    for (const patch of [{readOwnerStore:false},{ownerWriter:'off'},{handoffId:'wrong'},{ownerId:'11'},{selfId:'43'},
      {initiative:{...c.initiative,plans:false}},{initiative:{...c.initiative,reviewedPlans:false}}]) {
      assert.deepEqual(texts(writer,{...c,...patch}),[],JSON.stringify(patch))
    }
    assert.deepEqual(texts(writer,c,due-1),[])
    assert.deepEqual(texts(writer,c,due+12*hour+1),[])
  })
  withTarget(db => assert.equal(db.prepare('SELECT source FROM open_loops WHERE id=?').get(buffet.id).source,'migration'))
  reviewPlan(cfg,request(inspect().find(r=>r.id===buffet.id),'revoke'),now)
  assert(!inspect().some(r=>r.id===buffet.id && r.approved))
  assert.throws(()=>reviewPlan(cfg,approve,now))
  withWriter(writer => {
    assert.deepEqual(texts(writer),[])
    assert.deepEqual(writer.reader.read(c,'明天自助餐',now).plans,[meal])
  })
  console.log('PASS review, opt-in, time window and revocation are independent of passive recall and preserve migration provenance')

  reviewPlan(cfg,request(film),now)
  withWriter(writer => assert.deepEqual(texts(writer),[movie]))
  withTarget(db => db.prepare('UPDATE open_loops SET due_at=due_at+? WHERE id=?').run(hour,film.id))
  withWriter(writer => assert.deepEqual(texts(writer),[]))
  assert.throws(()=>reviewPlan(cfg,request(film),now))
  reviewPlan(cfg,request(game),now)
  withWriter(writer => {
    assert.deepEqual(texts(writer),[match])
    assert(!writer.revokeMessage(JSON.stringify(['42','group','10','103'])))
    assert.deepEqual(texts(writer),[match])
    assert(writer.revokeMessage(key(103)))
    assert.deepEqual(texts(writer),[])
    assert.deepEqual(writer.reader.read(c,'明天球赛',now).plans,[])
    const control = '明天中午去吃火锅'
    const rows = [{input:key(201),output:key(202),at:now,text:control}]
    assert.equal(writer.save(rows,'fixture',{items:[{kind:'plan',source:0,quote:control,dueAt:due}]},()=>true).plan,1)
    assert.deepEqual(texts(writer,{...c,initiative:{...c.initiative,reviewedPlans:false}}),[control])
  })
  assert(!inspect().some(r=>r.id===game.id))
  assert.throws(()=>reviewPlan(cfg,request(game),now))
  console.log('PASS changed time, stale review and source recall invalidate the original approval while native reflection stays independent')

  // Each mutation starts from an independently approved handoff. Never restore
  // deleted evidence to make the next case pass.
  function approvedCopy(name) {
    cfg.paths.dataDir = join(home,name)
    mkdirSync(cfg.paths.dataDir)
    process.env.HOME=process.env.USERPROFILE=mkdtempSync(join(home,'profile-'))
    const next = stageOwner(cfg,old)
    c.handoffId = next.id
    transitionOwner(cfg,old,next.id,'activate')
    const row = inspect().find(r=>r.text===meal)
    reviewPlan(cfg,request(row),now)
    withWriter(writer => assert.deepEqual(texts(writer),[meal],name))
    return row
  }
  const first = approvedCopy('revision')
  for (const patch of [{sessionId:'another'},{revision:'r2'}]) {
    withWriter(writer => assert.deepEqual(texts(writer,{...c,...patch}),[]))
    const rotated = {...cfg,channels:{onebot:{...c,...patch}}}
    const pending = inspectPlans(rotated,now).find(r=>r.id===first.id)
    assert(!pending.approved)
    assert.notEqual(pending.digest,first.digest)
    assert.throws(()=>reviewPlan(rotated,request(first),now))
  }
  c.revision = 'r2'
  const revised = inspect().find(r=>r.id===first.id)
  reviewPlan(cfg,request(revised),now)
  assert(inspect().find(r=>r.id===first.id).approved)
  withWriter(writer => {
    assert.deepEqual(texts(writer),[meal])
    assert.deepEqual(texts(writer,{...c,revision:'r1'}),[])
  })
  console.log('PASS a changed session or revision rejects the old approval and requires a fresh review')

  const raw = '(SELECT source_message_id FROM open_loops WHERE id=?)'
  const parentId = '(SELECT source_memory_id FROM open_loops WHERE id=?)'
  const parentRaw = '(SELECT message_id FROM memory_evidence WHERE memory_id='+parentId+')'
  const mutations = [
    ['parent-tombstone', "INSERT INTO memory_tombstones(legacy_id,memory_id,reason,created_at) SELECT legacy_id,id,'forgotten',updated_at FROM memories WHERE id=(SELECT source_memory_id FROM open_loops WHERE id=?)"],
    ['parent-evidence-loss', 'DELETE FROM raw_messages WHERE id='+parentRaw],
    ['parent-uses-plan-quote', 'UPDATE memory_evidence SET message_id=(SELECT source_message_id FROM open_loops WHERE source_memory_id=memory_evidence.memory_id) WHERE memory_id='+parentId],
    ['parent-shifted-start', 'UPDATE memory_evidence SET start=1 WHERE memory_id='+parentId],
    ['parent-shortened-end', 'UPDATE memory_evidence SET end=end-1 WHERE memory_id='+parentId],
    ['parent-wrong-speaker', "UPDATE raw_messages SET who='assistant' WHERE id="+parentRaw],
    ['parent-wrong-provenance', "UPDATE raw_messages SET source='owner-span' WHERE id="+parentRaw],
    ['changed-quote', "UPDATE open_loops SET quote='明天晚上去吃自助餐' WHERE id=?"],
    ['changed-raw', "UPDATE raw_messages SET content='这件事还没定' WHERE id="+raw],
    ['missing-raw', 'DELETE FROM raw_messages WHERE id='+raw],
    ['different-channel', "UPDATE raw_messages SET channel_id='onebot:42:private:11' WHERE id="+raw],
    ['different-provenance', "UPDATE raw_messages SET source='owner-span' WHERE id="+raw],
    ['wrong-source', "UPDATE owner_artifact SET source='different-input' WHERE kind='quote' AND item=CAST("+raw+" AS TEXT)"],
    ['same-text-different-quote', 'UPDATE open_loops SET source_message_id=(SELECT message_id FROM memory_evidence WHERE memory_id=open_loops.source_memory_id) WHERE id=?'],
    ['cancelled', "UPDATE open_loops SET status='closed',close_reason='cancelled',closed_at=updated_at WHERE id=?"],
  ]
  for (const [name,sql] of mutations) {
    const row = approvedCopy(name)
    withTarget(db => assert.equal(db.prepare(sql).run(row.id).changes,1,name))
    withWriter(writer => assert.deepEqual(texts(writer),[],name))
    assert(!inspect().some(r=>r.id===row.id),name)
    assert.throws(()=>reviewPlan(cfg,request(row),now),name)
  }
  console.log('PASS parent tombstone, missing or changed evidence, wrong source, same-text swap and cancellation invalidate review',mutations.length)

  // No approval has been written in this handoff. A cancellation arriving
  // between inspection and a decision must invalidate even this first digest.
  cfg.paths.dataDir = join(home,'pending-review')
  mkdirSync(cfg.paths.dataDir)
  process.env.HOME=process.env.USERPROFILE=mkdtempSync(join(home,'profile-'))
  const pendingBatch = stageOwner(cfg,old)
  c.handoffId = pendingBatch.id
  transitionOwner(cfg,old,pendingBatch.id,'activate')
  const scope = {binding:ownerLocation(cfg).binding,id:c.handoffId}
  for (const text of [meal,movie]) {
    const before = inspect().find(r=>r.text===text)
    assert.equal(before.approved,false)
    suspendReviews(cfg.paths.dataDir,scope)
    assert.throws(()=>reviewPlan(cfg,request(before),now))
    const after = inspect().find(r=>r.id===before.id)
    assert.equal(after.approved,false)
    assert.notEqual(after.digest,before.digest)
    withWriter(writer=>assert.deepEqual(texts(writer),[]))
    reviewPlan(cfg,request(after),now)
    assert(inspect().find(r=>r.id===after.id).approved)
    withWriter(writer=>assert.deepEqual(texts(writer),[text]))
  }
  console.log('PASS suspension invalidates a pending digest both before the first approval and after another item was approved')
} finally {
  Date.now = realNow
  rmSync(home,{recursive:true,force:true})
}
