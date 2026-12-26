// Exercise the explicit search → review boundary in disposable synthetic spaces.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { start } from './autonomy_probe.mjs'
import { startFixture } from './synthetic_search.mjs'

const root=mkdtempSync(join(tmpdir(),'soul-search-handoff-'))
const options=id=>({directory:join(root,id),soulId:'synthetic-'+id})
const on={enabled:true,limit:4}, off={enabled:false}
const at=start+1500
const original='北墙边的石阶是不是每次都最先变干？'
const replacement='两份记录里白纸沾水的位置为什么相反？'
const common={origin:'synthetic',actor:'self',scope:'self',topic:'open',revision:1,expiresAt:start+86_400_000}
const follow={...common,ref:'follow',kind:'present',depth:'read',observedAt:at+1,
  value:'第三天的记录只写了院门打开的时间。'}
const past=['院门朝向西边。','石阶有三级。','墙角有一棵树。']
const present='雨停以后北墙边的石阶先出现了亮斑。'
const tick=s=>{
  const clock=s.clockState()
  return s.wake(clock.nextAt,clock.generation)
}
const lookupRefs=s=>s.inspect(at).observations.map(o=>o.ref).filter(ref=>ref.startsWith('lookup-')).sort()

function seed(s) {
  s.configure({enabled:true,budget:1},start)
  s.schedule({enabled:true,intervalMs:1000},start)
  s.setInquiry(on,start)
  past.forEach((value,i)=>assert.equal(s.observe({...common,ref:'past-'+i,
    kind:'past',depth:'note',observedAt:start-1-i,value},start).status,'observed'))
  assert.equal(s.observe({...common,ref:'present',kind:'present',depth:'read',
    observedAt:start,value:present},start).status,'observed')
  assert.equal(tick(s).status,'inquiry-ready')
  const ticket=s.takeInquiry(start+1000)
  assert.equal(ticket.status,'issued')
  const citations=[...past,present].map((quote,i)=>({n:i+1,quote}))
  assert.equal(s.finishInquiry(ticket.token,{decision:'ask',question:original,citations},start+1000).status,'asked')
  assert.equal(s.setReview(on,at).status,'enabled')
  assert.equal(s.setSearch(on,at).status,'enabled')
  return s.inquiries(at).questions[0].id
}

async function offer(s,port,questionId) {
  const result=await s.searchOnce({port,now:()=>at,decide:({stage})=>stage==='plan'
    ? {decision:'search',query:'栖灯院 石阶'} : {decision:'read',items:[1,2]}})
  assert.equal(result.status,'read')
  const entry=s.searches(at).entries.find(e=>e.id===result.id)
  assert.equal(entry.questionId,questionId)
  assert.deepEqual(entry.sources.map(r=>r.depth),['read','read'])
  assert.equal(s.offerSearch(result.id,at).status,'inquiry-review-ready')
  assert.equal(s.offerSearch(result.id,at).status,'stale')
  return entry
}

function collect(s,entry) {
  const ticket=s.takeReview(at)
  assert.equal(ticket.status,'issued')
  const {question,records}=ticket.request
  assert.equal(question.text,original)
  assert.deepEqual(question.citations.map(c=>c.quote),[...past,present])
  const fresh=records.filter(r=>r.phase==='new')
  assert.deepEqual(fresh.map(r=>r.text).sort(),entry.sources.map(r=>r.text).sort())
  assert(fresh.every(r=>r.kind==='present' && r.depth==='read'))
  const quote='北墙的石阶先干'
  const {n}=fresh.find(r=>r.text.includes(quote))
  return {token:ticket.token,citations:[{n,quote}]}
}

function rewrite(s,entry) {
  const {token,citations}=collect(s,entry)
  const done=s.finishReview(token,{decision:'rewrite',question:replacement,citations},at)
  assert.equal(done.status,'rewritten')
  const view=s.inquiries(at)
  assert.equal(view.questions.length,2)
  const before=view.questions.find(q=>q.id===entry.questionId)
  assert.equal(before.state,'superseded')
  assert.equal(before.citations.length,4)
  const after=view.questions.find(q=>q.id===done.id)
  assert.equal(after.question,replacement)
  assert.equal(after.state,'active')
  assert.deepEqual(after.citations,[{...citations[0],kind:'present',depth:'read'}])
  return done.id
}

function checkRemoval(id,refs,remaining) {
  const s=openSpace(options(id))
  try {
    assert.deepEqual(lookupRefs(s),[])
    assert.deepEqual(s.searches(at).entries,[])
    assert.equal(s.takeReview(at).status,'empty')
    const view=s.inquiries(at)
    assert.deepEqual(view.questions.map(q=>[q.question,q.state]),remaining?[[original,'active']]:[])
    assert.deepEqual(view.reviews,[])
  } finally { s.close() }
  const db=new DatabaseSync(join(options(id).directory,'personal.sqlite'),{readOnly:true})
  try {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
    const rows=db.prepare("SELECT * FROM sources WHERE ref LIKE 'lookup-%' ORDER BY ref").all()
    assert.deepEqual(rows.map(r=>r.ref),refs)
    assert(rows.every(r=>r.revision===1 && r.withdrawn===1))
    assert.equal(db.prepare('SELECT count(*) AS n FROM search_links').get().n,0)
    assert.equal(db.prepare('SELECT count(*) AS n FROM inquiry_review_inputs').get().n,0)
    assert.equal(db.prepare("SELECT count(*) AS n FROM search_jobs WHERE state!='closed' OR result IS NOT NULL OR proof IS NOT NULL").get().n,0)
  } finally { db.close() }
}

async function scenario(id,port,test) {
  const s=createSpace({...options(id),now:start})
  try {
    const originalId=seed(s)
    const entry=await offer(s,port,originalId)
    assert.equal(lookupRefs(s).length,2)
    return await test(s,entry)
  } finally { s.close() }
}

async function run(port) {
  await scenario('review-off',port,s=>{
    assert.equal(s.setReview(off,at).status,'off')
    assert.equal(tick(s).status,'rest')
    assert.equal(s.takeInquiry(start+2000).status,'empty')
    assert.equal(s.observe(follow,start+2000).status,'observed')
    assert.equal(tick(s).status,'inquiry-ready')
    const work=s.takeInquiry(start+3000)
    assert.equal(work.status,'issued')
    assert.deepEqual(work.request.records.map(r=>r.text),[...past,follow.value])
  })
  await scenario('new-present',port,s=>{
    assert.equal(s.observe(follow,at+1).status,'observed')
    assert.equal(s.takeReview(at+1).status,'empty')
    assert.equal(tick(s).status,'inquiry-review-ready')
    const work=s.takeReview(start+2000)
    assert.equal(work.status,'issued')
    assert.deepEqual(work.request.records.filter(r=>r.phase==='new').map(r=>r.text),[follow.value])
  })
  console.log('PASS cancelled handoffs never feed a new inquiry or mix into another review')

  for (const policy of ['setInquiry','setSearch','setReview']) {
    await scenario(policy.toLowerCase(),port,(s,entry)=>{
      const {token,citations}=collect(s,entry)
      assert.equal(s[policy](off,at).status,'off')
      assert.equal(s[policy](on,at).status,'enabled')
      if (policy==='setInquiry') assert.equal(s.setSearch(on,at).status,'enabled')
      assert.equal(s.finishReview(token,{decision:'hold',citations},at).status,'stale')
      assert.equal(s.takeReview(at).status,'empty')
      assert.equal(s.offerSearch(entry.id,at).status,'stale')
      assert.deepEqual(s.inquiries(at).reviews,[])
    })
  }
  console.log('PASS inquiry, search and review pauses invalidate issued handoff tickets')

  for (const mode of ['search','source','original']) {
    const id='withdraw-'+mode
    const refs=await scenario(id,port,async(s,entry)=>{
      const child=rewrite(s,entry)
      const pair=lookupRefs(s)
      // The replacement can be searched in its own right, with its own two pages.
      await offer(s,port,child)
      const all=lookupRefs(s)
      assert.equal(all.length,4)
      const pending=s.takeReview(at)
      assert.equal(pending.status,'issued')
      assert.equal(pending.request.question.text,replacement)
      const fresh=pending.request.records.find(r=>r.phase==='new')
      const result=mode==='search' ? s.withdrawSearch(entry.id,at)
        : s.withdraw(mode==='source'?pair[0]:'present',1,at)
      assert.equal(result.status,'withdrawn')
      assert.equal(s.finishReview(pending.token,{decision:'hold',
        citations:[{n:fresh.n,quote:fresh.text.slice(0,10)}]},at).status,'stale')
      return all
    })
    checkRemoval(id,refs,mode!=='original')
  }
  console.log('PASS four original citations stay separate from the rewrite and both search batches cascade on withdrawal')
}

try {
  const fixture=await startFixture('conflict')
  try { await run(fixture.port) } finally { await fixture.close() }
} finally { rmSync(root,{recursive:true,force:true}) }
