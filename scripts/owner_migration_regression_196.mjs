import { initializeLegacy, stopLegacy } from '../packages/core-memoryd/legacy-fence.mjs'
// Synthetic SQLite only. Test each decision against the same valid private quote.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { ensureMemorydSchema } from '../packages/core-memoryd/schema.mjs'
import { stageOwner, transitionOwner } from '../packages/core-memoryd/owner-migration.mjs'
import { ownerLocation, openWriter } from '../packages/core-memoryd/owner-writer.mjs'

const root=mkdtempSync(join(tmpdir(),'owner-migration-196-'))
const now=1_800_000_000_000, at=now-1000, channel='private:10'
const hash=x=>createHash('sha256').update(x).digest('hex')
const tag='v2_'+hash('qq/v2/'+channel).slice(0,32)+'_open_loops'
const old={path:join(root,'old.db'),queuePath:join(root,'queue'),ownerId:'10',selfId:'2',
  character:'legacy',ownerRef:'sample',bindingVerified:true}
const literal='我喜欢蓝色风筝'
const cases=[
  {text:literal,accept:true,raw:'🪁旧页。'+literal+'。另一个话题。'},
  {text:'我喜欢《我们一起走》这本书',accept:true,owner:'sample'},
  {text:'我会折银色纸船',accept:true,about:'owner',owner:'10'},
  {text:'书架旁挂着琥珀风铃',accept:true,subject:'owner'},
  {text:'我们一起画过小船',about:'owner'}, {text:'你陪我写的那张卡片'},
  {text:'我喜欢和你一起散步'}, {text:'我俩以前在码头等过雨'},
  {text:'那天在海边画了小船'}, {text:'我们说好周末去露营'},
  {about:'relationship'}, {subject:'self'}, {about:'owner',subject:'shared'},
  {owner:'SeLf'}, {owner:'2'}, {owner:'11'}, {source:'shared'}, {kind:'event'},
  {proof:'none'}, {proof:'derived'}, {proof:'mixed'}, {proof:'duplicate'},
  {proof:'past-end'}, {proof:'unresolved'}, {evidence:'我喜欢纸灯'}, {self:1},
  {room:'private:11'}, {raw:'她说'+literal}, {raw:literal+'吗？'}, {raw:'我喜欢蓝色纸船'}
]
function withDb(path,fn,readOnly=false){
  const db=new DatabaseSync(path,{readOnly})
  try{return fn(db)}finally{db.close()}
}
function seed(db){
  ensureMemorydSchema(db)
  db.exec('ALTER TABLE memory_tombstones RENAME COLUMN created_at TO at; ALTER TABLE open_loops RENAME TO '+tag+
    '; ALTER TABLE memories ADD COLUMN subject TEXT; CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_at INTEGER,user_raw_id INTEGER,status TEXT)')
  for(const [i,row] of cases.entries()){
    const n=i+1,id='f'+n,text=row.text??literal,raw=row.raw??text,start=Math.max(0,raw.indexOf(text))
    db.prepare("INSERT INTO raw_messages(id,channel,channel_id,is_self,content,at) VALUES(?,'qq',?,?,?,?)")
      .run(n,row.room??channel,row.self??0,raw,at)
    db.prepare("INSERT INTO memories(id,legacy_id,character,kind,content,owner_ref,source_channel,source_channel_id,visibility,created_at,updated_at,about,subject,owner_id,source_type,evidence) VALUES(?,?,'legacy',?,?,'sample','qq',?,'private',?,?,?,?,?,?,?)")
      .run(id,n,row.kind??'fact',text,channel,at,at,row.about??null,row.subject??null,row.owner??'user:owner',row.source??'manual',row.evidence??null)
    if(['derived','mixed'].includes(row.proof))
      db.prepare("INSERT INTO memory_evidence(memory_id,relation,resolved) VALUES(?,'derived',0)").run(id)
    if(['none','derived'].includes(row.proof))continue
    const count=row.proof==='duplicate'?2:1
    for(let k=0;k<count;k++)
      db.prepare("INSERT INTO memory_evidence(memory_id,message_id,start,end,resolved,relation) VALUES(?,?,?,?,?,'quote')")
        .run(id,n,start,start+text.length+Number(row.proof==='past-end'),Number(row.proof!=='unresolved'))
  }
  db.prepare("INSERT INTO qq_turns VALUES('turn1','10','101',?,1,'done')").run(at)
  const plan=(title,due,parent='f1',status='open',reason=null)=>
    db.prepare('INSERT INTO '+tag+' (id,title,status,source_channel_id,source_memory_id,source,due_at,created_at,updated_at,close_reason) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(title,title,status,channel,parent,'reflect',due,at,at,reason)
  plan('已过期',now-1)
  plan('刚好到期',now)
  plan('仍有效',now+1)
  plan('未定日期',null)
  plan('时间无效','not-a-time')
  plan('缺失来源',null,null)
  plan('取消的旧时间',now+1000,'f1','closed')
  plan('标记矛盾',now+1000,'f1','open','cancelled')
  plan('改期后的时间',now+2000)
  plan('依赖未通过的事实',now+1000,'f5')
}
function config(time){
  process.env.HOME=process.env.USERPROFILE=mkdtempSync(join(root,'profile-'))
  const onebot={selfId:'2',ownerId:'10',enabled:true,paused:true,deliveryEnabled:false,backfill:false,
    legacyWriterStopped:true,ownerWriter:'agent-soul',sessionId:'synthetic',revision:'r196'}
  if(time!==undefined)onebot.handoffAt=time
  return {paths:{dataDir:mkdtempSync(join(root,'new-'))},persona:{characterId:'target',ownerId:'owner'},channels:{onebot}}
}
const fingerprints=()=>[old.path,old.queuePath].map(f=>hash(readFileSync(f)))
const realNow=Date.now
let clock=now
try {
  Date.now=()=>clock
  writeFileSync(old.queuePath,'')
  withDb(old.path,seed)
  initializeLegacy(old)
  stopLegacy(old)
  const original=fingerprints()
  for(const bad of [null,0,-1,1.5,'tomorrow',Infinity])assert.throws(()=>stageOwner(config(bad),old),/invalid handoff time/)
  const cfg=config(now-100)
  const {id,report}=stageOwner(cfg,old)
  const accepted=cases.flatMap((row,i)=>row.accept?[i+1]:[])
  assert.deepEqual(report,{facts:4,plans:3,quotes:4,tombstones:0,completed:1,unmappedTurns:0,excludedFacts:cases.length-4,excludedPlans:6,closed:1})
  const target=ownerLocation(cfg).path
  withDb(target,db=>{
    assert.deepEqual(db.prepare("SELECT legacy_id FROM memories WHERE status='active' AND visibility='private' ORDER BY legacy_id").all().map(r=>r.legacy_id),accepted)
    assert.deepEqual(db.prepare('SELECT content FROM raw_messages ORDER BY id').all().map(r=>r.content),accepted.map(n=>cases[n-1].text))
    assert.deepEqual(db.prepare("SELECT title FROM open_loops WHERE status='open' ORDER BY due_at").all().map(r=>r.title),['未定日期','仍有效','改期后的时间'])
  },true)
  assert.equal(transitionOwner(cfg,old,id,'activate').state,'active')
  cfg.channels.onebot.handoffId=id
  const writer=openWriter(cfg)
  try {assert.deepEqual(writer.reader.read(cfg.channels.onebot,'蓝色风筝',now).memories,[literal])}
  finally {writer.close()}
  withDb(target,db=>db.exec("UPDATE memories SET content='new write' WHERE legacy_id=1"))
  assert.equal(transitionOwner(cfg,old,id,'inspect').changed,true)
  assert.throws(()=>transitionOwner(cfg,old,id,'rollback'),/preserve and reconcile/)
  for(const supplied of [undefined,now]){
    for(const delay of [1,2]){
      clock=now
      const trial=config(supplied),stage=stageOwner(trial,old)
      clock+=delay
      const move=action=>transitionOwner(trial,old,stage.id,action)
      assert.throws(()=>move('activate'),/plan expired/)
      assert.deepEqual(move('inspect'),{state:'staged',changed:false,report:stage.report})
      assert.equal(move('rollback').state,'rolled-back')
    }
  }
  clock=now
  const explicit=config(now),cutoff=stageOwner(explicit,old)
  explicit.channels.onebot.handoffAt=now+1
  assert.throws(()=>transitionOwner(explicit,old,cutoff.id,'activate'),/plan expired/)
  const later=config(now+1),stage=stageOwner(later,old)
  assert.equal(stage.report.plans,2)
  later.channels.onebot.handoffAt=now+2
  assert.equal(transitionOwner(later,old,stage.id,'activate').state,'active')
  const stale=config(now),previous=stageOwner(stale,old)
  withDb(ownerLocation(stale).path,db=>db.exec('ALTER TABLE owner_handoff DROP COLUMN policy'))
  assert.throws(()=>transitionOwner(stale,old,previous.id,'activate'),/outdated stage/)
  assert.equal(transitionOwner(stale,old,previous.id,'rollback').state,'rolled-back')
  assert.deepEqual(fingerprints(),original)
  console.log('PASS 196 private quote and subject matrix, exact retrieval, plan expiry at both boundaries, unchanged source and rollback guards')
} finally {
  Date.now=realNow
  rmSync(root,{recursive:true,force:true})
}
