import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { start } from './autonomy_probe.mjs'

const root=mkdtempSync(join(tmpdir(),'soul-review-test-'))
const day=86_400_000, plan={enabled:true,intervalMs:1000}
const base=id=>({directory:join(root,id),soulId:'synthetic-'+id})
const past={origin:'synthetic',actor:'self',scope:'self',topic:'open',kind:'past',depth:'note',
  ref:'past',revision:1,observedAt:start-100,expiresAt:start+day,value:'我以前在院子里看见石阶总是先干。'}
const present={origin:'synthetic',actor:'self',scope:'self',topic:'open',kind:'present',depth:'read',
  ref:'present',revision:1,observedAt:start,expiresAt:start+day,value:'今天雨停后，北墙边的石阶先出现了亮斑。'}
const follow=(ref,at,value)=>({...present,ref,observedAt:at,value})
const originalReply={decision:'ask',question:'北墙边的石阶是不是也总会先变干？',
  citations:[{n:2,quote:'北墙边的石阶先出现了亮斑'}]}
const make=async(id,reviewLimit=2)=>{
  const s=createSpace({...base(id),now:start})
  s.configure({enabled:true,budget:1},start)
  s.schedule(plan,start)
  s.setInquiry({enabled:true,limit:1},start)
  assert.equal(s.observe(past,start).status,'observed')
  assert.equal(s.observe(present,start).status,'observed')
  const p=s.clockState()
  assert.equal(s.wake(p.nextAt,p.generation).status,'inquiry-ready')
  const w=s.takeInquiry(p.nextAt)
  assert.equal(s.finishInquiry(w.token,originalReply,p.nextAt).status,'asked')
  assert.equal(s.setReview({enabled:true,limit:reviewLimit},p.nextAt).status,'enabled')
  return s
}
const addReviewEvidence=async(s,ref='new',at=start+1900,expectedQuestion=originalReply.question)=>{
  assert.equal(s.observe(follow(ref,at,'第二天同一面北墙的石阶最后才干，墙角还积着水。'),at).status,'observed')
  const c=s.clockState()
  const tick=s.wake(Math.max(c.nextAt,at+100),c.generation)
  assert.equal(tick.status,'inquiry-review-ready')
  const request=s.takeReview(tick.nextAt)
  assert.equal(request.status,'issued')
  assert.equal(request.request.records.at(-1).phase,'new')
  assert.equal(request.request.question.text,expectedQuestion)
  assert.equal(request.request.records.some(r=>r.text.includes('第二天同一面')),true)
  return {request,at:tick.nextAt}
}
const quote='第二天同一面北墙的石阶最后才干'
const reply=decision=>decision==='rewrite'
  ? {decision,question:'北墙边的石阶干湿顺序会随天气改变吗？',citations:[{n:3,quote}]}
  : {decision,citations:[{n:3,quote}]}
try {
  const off=createSpace({...base('off'),now:start})
  off.configure({enabled:true,budget:1},start)
  assert.equal(off.setReview({enabled:true,limit:1},start).status,'off')
  off.schedule(plan,start)
  assert.equal(off.setReview({enabled:true,limit:1},start).status,'off')
  off.close()
  console.log('PASS review requires an enabled inquiry space and schedule')

  for (const decision of ['continue','hold','abandon','rewrite']) {
    const s=await make(decision)
    const {request,at}=await addReviewEvidence(s,decision+'-new')
    assert(!JSON.stringify(request.request).includes(request.token))
    assert.equal(s.finishReview(request.token,reply(decision),at).status,decision==='rewrite'?'rewritten':decision)
    const view=s.inquiries(at)
    assert.equal(view.reviewUsed,1)
    assert.equal(view.reviews.length,1)
    const rootQuestion=view.questions.find(q=>q.question===originalReply.question)
    assert(rootQuestion)
    assert.equal(rootQuestion.state,decision==='abandon'?'abandoned':decision==='rewrite'?'superseded':decision==='hold'?'held':'active')
    if(decision==='rewrite') {
      const replacement=view.questions.find(q=>q.question!==originalReply.question)
      assert.equal(replacement.state,'active')
      assert.equal(replacement.citations.some(c=>c.quote===quote),true)
      const followup=await addReviewEvidence(s,decision+'-newer',start+3900,decision==='rewrite'?'北墙边的石阶干湿顺序会随天气改变吗？':originalReply.question)
      assert.equal(followup.request.status,'issued')
    } else if(decision==='abandon') {
      assert.equal(s.observe(follow(decision+'-newer',start+3900,'第三天又看见石阶同时变干。'),start+3900).status,'observed')
      const c=s.clockState()
      const tick=s.wake(Math.max(c.nextAt,start+4000),c.generation)
      assert.equal(tick.status,'inquiry-budget')
      assert.equal(s.takeReview(tick.nextAt).status,'empty')
    } else {
      const followup=await addReviewEvidence(s,decision+'-newer',start+3900)
      assert.equal(followup.request.status,'issued')
    }
    s.close()
  }
  console.log('PASS continue, hold, abandon and rewrite preserve evidence and lifecycle state')

  const bad=await make('bad')
  const {request,at}=await addReviewEvidence(bad,'bad-new')
  assert.equal(bad.finishReview(request.token,{decision:'continue',citations:[{n:1,quote:'石阶总是先干'}]},at).status,'rejected')
  assert.equal(bad.inquiries(at).reviewUsed,1)
  assert.equal(bad.takeReview(at).status,'empty')
  bad.close()

  const stale=await make('stale')
  const issued=await addReviewEvidence(stale,'stale-new')
  assert.equal(stale.withdraw('stale-new',1,issued.at).status,'withdrawn')
  assert.equal(stale.finishReview(issued.request.token,reply('hold'),issued.at).status,'stale')
  assert.equal(stale.inquiries(issued.at).questions[0].state,'active')
  stale.close()

  const timeout=await make('timeout')
  assert.equal(timeout.observe(follow('timeout-new',start+1900,'第二天同一面北墙的石阶最后才干，墙角还积着水。'),start+1900).status,'observed')
  const timeoutClock=timeout.clockState()
  const timeoutTick=timeout.wake(Math.max(timeoutClock.nextAt,start+2000),timeoutClock.generation)
  assert.equal(timeoutTick.status,'inquiry-review-ready')
  let aborted=false,late
  const pending=new Promise(resolve=>{late=resolve})
  const result=await timeout.reviewOnce(timeout,(_,signal)=>{
    signal.addEventListener('abort',()=>{aborted=true})
    return pending
  },()=>timeoutTick.nextAt,{timeoutMs:10})
  assert.equal(result.status,'rejected')
  assert.equal(aborted,true)
  late(reply('continue'))
  assert.equal(timeout.inquiries(timeoutTick.nextAt).reviews.length,0)
  timeout.close()

  const concurrent=await make('concurrent')
  const issuedConcurrent=await addReviewEvidence(concurrent,'concurrent-new')
  const second=openSpace(base('concurrent'))
  assert.equal(second.takeReview(issuedConcurrent.at).status,'empty')
  assert.equal(concurrent.finishReview(issuedConcurrent.request.token,reply('hold'),issuedConcurrent.at).status,'hold')
  assert.equal(second.finishReview(issuedConcurrent.request.token,reply('hold'),issuedConcurrent.at).status,'stale')
  second.close(); concurrent.close()
  console.log('PASS invalid citation, withdrawal, timeout cancellation, late callback and two-connection fencing')

  const expire=await make('expire')
  const issuedExpire=await addReviewEvidence(expire,'expire-new')
  assert.equal(expire.finishReview(issuedExpire.request.token,reply('hold'),issuedExpire.at+120001).status,'stale')
  assert.equal(expire.inquiries(issuedExpire.at+120001).reviewUsed,1)
  expire.close()
  console.log('PASS review ticket expiry does not write a conclusion')
} finally { rmSync(root,{recursive:true,force:true}) }
