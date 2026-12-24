// Run directly, or pass a trusted unpacked plugin directory to test its reader.
// The legacy store, its real migration target and every mutation are temporary.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url))
const load = name => import(pathToFileURL(join(root, 'packages', 'core-memoryd', name + '.mjs')))
const { ensureMemorydSchema } = await load('schema')
const { stageOwner, transitionOwner } = await load('owner-migration')
const { ownerLocation } = await load('owner-writer')
const { openOwnerStore } = await load('owner-store')

const home = mkdtempSync(join(tmpdir(), 'deep-owner-recall-'))
const now = 1800000000000, day = 86400000
const binding = { selfId:'42', ownerId:'10' }
const old = { ...binding, path:join(home,'legacy.db'), queuePath:join(home,'queue'),
  character:'legacy', ownerRef:'fixture', bindingVerified:true, format:'scoped-v2' }
const cfg = { paths:{ dataDir:home }, persona:{ characterId:'demo', ownerId:'owner' },
  channels:{ onebot:{ ...binding, enabled:true, paused:true, deliveryEnabled:false, backfill:false,
    legacyWriterStopped:true, ownerWriter:'agent-soul' } } }
const tag = 'v2_' + createHash('sha256').update('qq/v2/private:10').digest('hex').slice(0,32) + '_open_loops'
const facts = { 5:'以后叫我小柏', 6:'自行车在仓库', 240:'池塘边有一片睡莲', 241:'窗外有一架紫藤花', 521:'书架旁挂着琥珀风铃' }
const plans = { 80:'明天去海洋馆看鲸鱼', 81:'明天去天文台看星星', 173:'明天去取望远镜' }

function seed() {
  writeFileSync(old.queuePath, '')
  const db = new DatabaseSync(old.path)
  try {
    ensureMemorydSchema(db)
    db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at; ALTER TABLE open_loops RENAME TO ' + tag +
      '; CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT)')
    db.exec('BEGIN')
    const fact = db.prepare("INSERT INTO memories(id,legacy_id,character,content,owner_ref,source_channel,source_channel_id,created_at,updated_at) VALUES(?,?,'legacy',?,'fixture','qq','private:10',?,?)")
    for (let i=1; i<=521; i++) {
      const at = now - i*1000
      fact.run('m'+i, i, facts[i] ?? '橱柜里的瓷碗编号'+i, at, at)
    }
    const raw = db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(?,'qq','private:10',0,?,?)")
    raw.run(1, facts[521], now-521000)
    db.prepare("INSERT INTO memory_evidence(memory_id,message_id,relation,resolved,start,end) VALUES('m521',1,'quote',1,0,?)").run(facts[521].length)
    raw.run(2, plans[81], now-81000)
    const loop = db.prepare('INSERT INTO '+tag+"(id,title,source_channel_id,source,source_memory_id,source_message_id,quote,created_at,updated_at) VALUES(?,?,'private:10',?,?,?,?,?,?)")
    for (let i=1; i<=173; i++) {
      const at = now - i*1000
      loop.run('p'+i, plans[i] ?? '整理储物箱编号'+i, i===81 || i===173 ? 'reflect' : 'manual',
        i===173 ? 'm241' : null, i===81 ? 2 : null, i===81 ? plans[81] : null, at, at)
    }
    db.exec('COMMIT')
  } finally { db.close() }
}

function check(identity) {
  const native = identity.format === 'native'
  const table = native ? 'open_loops' : tag
  const channel = native ? 'onebot:42:private:10' : 'private:10'
  const group = native ? 'onebot:42:group:10' : 'group:10'
  const other = native ? 'onebot:42:private:11' : 'private:11'
  const db = new DatabaseSync(identity.path)
  let store
  try {
    const ids = db.prepare("SELECT id,legacy_id FROM memories WHERE status='active' ORDER BY created_at DESC,id").all()
    const loops = db.prepare("SELECT title FROM "+table+" WHERE status='open' ORDER BY coalesce(last_touched_at,updated_at,created_at) DESC,id").all()
    for (const n of [240,241,521]) assert.equal(ids[n-1].legacy_id, n)
    for (const n of [80,81,173]) assert.equal(loops[n-1].title, plans[n])
    if (native) {
      const evidence = db.prepare('SELECT relation,resolved FROM memory_evidence WHERE memory_id=?')
      assert.equal(evidence.get(ids[240].id).relation, 'derived')
      assert.equal(evidence.get(ids[520].id).resolved, 1)
    }
    store = openOwnerStore(identity)
    const read = q => store.read(binding, q, now)
    const version = () => db.prepare('PRAGMA data_version').get().data_version
    const before = version()
    const view = result => [result.memories, result.plans]
    const empty = q => assert.deepEqual(view(read(q)), [[],[]], q)
    const flower = () => read('你还记得紫藤花吗')
    const bell = () => read('你还记得琥珀风铃吗')
    const stars = () => read('明天天文台')
    const lens = () => read('明天望远镜')
    const f = flower(), b = bell(), s = stars(), l = lens()
    assert.deepEqual(f.uncertain,[0])
    assert.deepEqual(b.uncertain,[])
    empty('你还记得我叫什么吗')
    empty('单车')
    const bike=read('自行车')
    assert.deepEqual(bike.memories,[facts[6]])
    assert.deepEqual(bike.uncertain,[0])
    assert.deepEqual(view(read('你还记得池塘边的睡莲吗')), [[facts[240]],[]])
    assert.deepEqual(view(read('明天海洋馆')), [[],[plans[80]]])
    assert.deepEqual({fact241:view(f),fact521:view(b),plan81:view(s),plan173:view(l)}, {
      fact241:[[facts[241]],[]], fact521:[[facts[521]],[]], plan81:[[],[plans[81]]], plan173:[[],[plans[173]]]
    }, identity.format+' deep recall')
    for (const q of ['你还记得木雕小鹿吗','嗯','忘掉紫藤花','天文台取消了','她说琥珀风铃']) empty(q)
    assert.throws(() => store.read({...binding,ownerId:'11'}, '紫藤花', now))
    assert.throws(() => store.read({...binding,selfId:'43'}, '紫藤花', now))
    assert.equal(version(), before)
    assert.equal(db.prepare('SELECT sum(recall_count+hit_count) n FROM memories').get().n, 0)

    // Give each forbidden row a different subject so a plan tie cannot hide a leak.
    const bad = db.prepare('INSERT INTO memories(id,character,content,owner_id,owner_ref,source_channel,source_channel_id,t_to,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    for (const [topic,owner,source,end] of [
      ['翡翠耳环','foreign',channel,null], ['青铜罗盘',identity.ownerRef,group,null],
      ['珊瑚手串',identity.ownerRef,other,null], ['石榴挂坠',identity.ownerRef,channel,now-1]
    ]) bad.run(topic,identity.character,topic,owner,owner,native?'onebot':'qq',source,end,now-day,now-day)
    const blocked = db.prepare('INSERT INTO '+table+'(id,title,source_channel_id,created_at,updated_at,due_at,source_memory_id) VALUES(?,?,?,?,?,?,?)')
    for (const [topic,source,age,due,ref] of [
      ['陶艺展览',group,day,null,null], ['竹林野餐',other,day,null,null],
      ['樱花集市',channel,15*day,null,null], ['龙舟比赛',channel,day,now-15*day,null],
      ['橄榄球赛',channel,day,null,'翡翠耳环']
    ]) blocked.run(topic,topic,source,now-age,now-age,due,ref)
    const forbiddenFacts = ['翡翠耳环','青铜罗盘','珊瑚手串','石榴挂坠']
    const forbiddenPlans = ['陶艺展览','竹林野餐','樱花集市','龙舟比赛','橄榄球赛']
    for (const q of forbiddenFacts) empty('你还记得'+q+'吗')
    for (const q of forbiddenPlans) empty('明天'+q)
    function state(result, expected) {
      assert.equal(result.valid(), expected)
      assert.equal(result.retained(), expected)
    }
    for (const snapshot of [f,b,s,l]) state(snapshot,true)
    db.prepare('INSERT INTO memory_tombstones(legacy_id,memory_id) VALUES(241,?)').run(ids[240].id)
    state(f,false)
    state(l,false)
    empty('你还记得紫藤花吗')
    empty('明天望远镜')
    state(b,true)
    state(s,true)
    db.prepare('UPDATE memories SET content=? WHERE legacy_id=521').run('窗边挂着琥珀风铃')
    state(b,false)
    db.prepare('UPDATE memories SET content=? WHERE legacy_id=521').run(facts[521])
    state(b,false)
    const restored = bell()
    assert.deepEqual(restored.memories, [facts[521]])
    db.exec("UPDATE memories SET status='retired' WHERE legacy_id=521")
    state(restored,false)
    empty('你还记得琥珀风铃吗')
    db.prepare('UPDATE '+table+" SET status='closed',closed_at=? WHERE title=?").run(now,plans[81])
    state(s,false)
    empty('明天天文台')
    // A recent plan and an equally relevant older one must remain ambiguous.
    const alternative = '明天去天文台看月亮'
    blocked.run('recent',alternative,channel,now,now,null,null)
    assert.deepEqual(stars().plans,[alternative])
    db.prepare('UPDATE '+table+" SET status='open',closed_at=NULL WHERE title=?").run(plans[81])
    empty('明天天文台')
    state(s,false)

    // Demonstrate that the negative probes actually match if made eligible.
    const allow = db.prepare('UPDATE memories SET owner_id=?,owner_ref=?,source_channel_id=?,t_to=NULL WHERE id=?')
    for (const q of forbiddenFacts) {
      allow.run(identity.ownerRef,identity.ownerRef,channel,q)
      assert.deepEqual(read('你还记得'+q+'吗').memories,[q])
    }
    const reopen = db.prepare('UPDATE '+table+' SET source_channel_id=?,updated_at=?,due_at=NULL WHERE id=?')
    for (const q of forbiddenPlans) {
      reopen.run(channel,now,q)
      assert.deepEqual(read('明天'+q).plans,[q])
    }
    console.log('PASS '+identity.format+' facts 240/241/521, plans 80/81/173, ownership, expiry, read-only recall and snapshot invalidation')
  } finally { store?.close(); db.close() }
}

try {
  seed()
  const batch = stageOwner(cfg,old)
  assert.equal(batch.report.facts,521)
  assert.equal(batch.report.plans,173)
  cfg.channels.onebot.handoffId = batch.id
  transitionOwner(cfg,old,batch.id,'activate')
  const { identity, path, binding:token } = ownerLocation(cfg)
  const native = { ...identity, path, format:'native', handoff:{binding:token,id:batch.id} }
  const failures = []
  for (const target of [native,old]) {
    try { check(target) } catch (error) { failures.push(error) }
  }
  if (failures.length) throw new AggregateError(failures,'owner-store regression')
} finally { rmSync(home,{recursive:true,force:true}) }
