// Owner-writer integration for the 168 review route. Synthetic owner text only.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { SoulOrchestrator } from '../packages/channels/core-protocol/index.mjs'
import { createInbox } from '../packages/channels/core-protocol/ingress.mjs'
import { startReflection } from '../packages/core-memoryd/owner-reflection.mjs'
import { initializeOwnerDb, ownerLocation } from '../packages/core-memoryd/owner-writer.mjs'

const dir=mkdtempSync(join(tmpdir(),'expression-runtime-'))
process.env.HOME=process.env.USERPROFILE=dir
const c={enabled:true,ownerId:'10',selfId:'2',sessionId:'168',revision:'r1',allowedPrivateUsers:['10'],allowedGroups:[],
  participantsInformed:true,allowOwnerContext:true,allowModelProcessing:true,allowReflection:true,readOwnerStore:true,
  ownerWriter:'agent-soul',legacyWriterStopped:true,paused:false,backfill:false,deliveryEnabled:true,recoverReflection:false,
  handoffId:'expression-fixture',notebook:{enabled:true,readOwnerStore:true}}
const cfg={channels:{onebot:c},ports:{guardProxy:1,memoryd:2,onebot:3},paths:{dataDir:dir,logsDir:dir,backupDir:dir},persona:{ownerId:'owner',characterId:'demo'}}
const app=new SoulOrchestrator(cfg,{guardUrl:'http://guard.invalid'});app.running=async()=>true
let at=Date.now()+10000
const now=()=>at, location=ownerLocation(cfg)
const db=new DatabaseSync(location.path)
const inbox=createInbox({onRecall:k=>app.ownerContext.recall(k)})
let session
try {
  initializeOwnerDb(db)
  // Simulate an active handoff created before the 167 review schema.
  db.exec('DROP TABLE expression_reviews; CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY,binding TEXT,id TEXT,state TEXT)')
  db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active')").run(location.binding,c.handoffId)
  const quotes=['轻轻的','慢慢来','下雨啦']
  const generate=async()=>({items:quotes.map((quote,source)=>({kind:'expression',source,quote}))})
  session=startReflection(app,{automatic:false,now,generate})
  assert(session)
  for (const [source,quote] of quotes.entries()) {
    const id=source+1
    const event={post_type:'message',message_type:'private',sub_type:'friend',sender:{user_id:10},user_id:10,
      self_id:2,message_id:id,time:Math.floor(Date.now()/1000),message:'今天我想说，'+quote}
    const ticket=inbox(event,()=>c)
    app.ownerContext.begin(ticket)
    assert(app.ownerContext.confirm(ticket,'收到',100+id,ticket.wasRecalled))
  }
  const tick=await session.tick()
  assert.equal(tick.status,'saved')
  assert.equal(tick.counts.expression,3)
  const history=app.ownerContext.reflection().read()
  assert.throws(()=>session.expressions())
  c.notebook.allowExpressionReview=true
  // Unlinked rows, even newer ones in the same channel, cannot crowd out a valid candidate.
  db.prepare(`WITH RECURSIVE noise(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM noise WHERE n<210)
    INSERT INTO expressions(id,content,source,source_channel_id,status,created_at,updated_at)
    SELECT 'noise'||n,'没有来源','reflect','onebot:2:private:10','candidate',?,? FROM noise`).run(at,at+1)
  at+=2
  const candidates=session.expressions('candidate')
  assert.equal(candidates.length,3)
  const [first,second,third]=quotes.map(q=>candidates.find(r=>r.content===q))
  assert.equal(first.sourceAt,history[0].at)
  assert.match(first.basis,/^[a-f0-9]{64}$/)
  assert.equal(session.expressions('active').length,0)
  const review=(row,action,valid=()=>true)=>session.reviewExpression(row.id,action,'owner-panel','',valid)
  assert.throws(()=>review({id:'noise1'},'approve'))
  assert.throws(()=>review(first,'retire'))
  for (const flag of ['enabled','readOwnerStore','allowExpressionReview']) {
    c.notebook[flag]=false
    assert.throws(()=>session.expressions())
    assert.throws(()=>review(first,'approve'))
    c.notebook[flag]=true
  }
  // An invalidated ticket at either check rolls back the state and audit together.
  assert.throws(()=>review(first,'approve',row=>!row || row.basis!==first.basis))
  let checked=false
  assert.throws(()=>review(first,'approve',row=>{
    if (row) {assert.deepEqual(row,first);checked=true;return true}
    return !checked
  }))
  assert(checked)
  assert.equal(db.prepare('SELECT count(*) AS n FROM expression_reviews').get().n,0)
  assert.equal(session.expressions('candidate').length,3)
  const approved=review(first,'approve')
  assert.equal(approved.status,'active')
  assert.deepEqual(session.expressions('active'),[approved])
  assert.throws(()=>review(first,'approve'))
  const retired=review(first,'retire')
  assert.equal(retired.status,'retired')
  assert.throws(()=>review(first,'retire'))
  assert.equal(session.expressions('active').length,0)
  assert.equal(review(second,'reject').status,'rejected')
  assert.throws(()=>review(second,'reject'))
  assert.equal(db.prepare('SELECT count(*) AS n FROM expression_reviews').get().n,3)
  assert.deepEqual(app.ownerContext.reflection().read(),history)
  db.prepare("UPDATE raw_messages SET content='来源已改变' WHERE id=?").run(third.sourceMessageId)
  assert.deepEqual(session.expressions('candidate'),[])
  for (const action of ['approve','reject']) assert.throws(()=>review(third,action))
  assert(session.recall(JSON.stringify(['2','private','10','101'])))
  assert.deepEqual(session.expressions('retired'),[])
  assert.equal(db.prepare('SELECT count(*) AS n FROM expression_reviews WHERE expression_id=?').get(first.id).n,0)
  assert.equal(session.expressions('rejected').length,1)
  at+=151000
  assert.throws(()=>session.expressions())
  assert.throws(()=>review(second,'reject'))
  console.log('expression review runtime passed')
} finally { session?.stop();db.close();rmSync(dir,{recursive:true,force:true}) }
