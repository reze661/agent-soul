// Recorded choices from two separate model sessions, not calls to a model.
// Reconstruct the 172 questions, then verify each step against real local I/O.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { start } from './autonomy_probe.mjs'
import { startFixture } from './synthetic_search.mjs'

const initial=JSON.parse(readFileSync(new URL('./fixtures/autonomy_inquiry.json',import.meta.url),'utf8'))
const plans={
  fern:{decision:'skip'},
  bay:{decision:'search',query:'纸张卷曲 湿度变化 日光老化 抗张强度 脆化 相关性'}
}
const expectedTitles=['日光老化会伴随脆化吗 · 六周后的抗张强度读数','纸张卷曲和湿度变化 · 同批试纸的对照记录','纸灯制作 · 湿度变化与灯罩颜色']
const choice={decision:'read',items:[1,2]}
const revision={
  decision:'rewrite',
  question:'把同一张纸裁成的纸条分别贴在窗框旁和玻璃中央，逐条记录卷边时间，一个月后揭下时，先卷边的纸条是否更常在胶点以外断裂？',
  citations:[
    {n:1,quote:'过了一个月，揭下来时有两条断在了手里。'},
    {n:3,quote:'靠近窗框的两根卷起了边，中间那根还平贴着。'},
    {n:5,quote:'没有逐张标注卷曲先后，也没有记录揭下时是否断裂。'},
    {n:6,quote:'一个月后揭下时，两组各有一条从胶点处断开。'}
  ]
}
const at=start+2000
async function replay(root,id) {
  const options={directory:join(root,id),soulId:'synthetic-search-'+id}
  const {records,reply}=initial.trials.find(row=>row.id===id)
  const server=await startFixture('library')
  let space, snapshot
  try {
    space=createSpace({...options,now:start})
    space.configure({enabled:true,budget:1},start)
    const clock=space.schedule({enabled:true,intervalMs:1000},start)
    space.setInquiry({enabled:true,limit:1},start)
    for (const {n,kind,depth,text} of records) {
      const input={origin:'synthetic',actor:'self',scope:'self',topic:'open',kind,depth,
        ref:'record-'+n,revision:1,observedAt:start-(kind==='past'?86400000:0)-n,
        expiresAt:start+10*86400000,value:text}
      assert.equal(space.observe(input,start).status,'observed')
    }
    assert.equal(space.wake(clock.nextAt,clock.generation).status,'inquiry-ready')
    const batch=space.takeInquiry(clock.nextAt)
    assert.deepEqual(batch.request.records,records)
    assert.equal(space.finishInquiry(batch.token,reply,clock.nextAt).status,'asked')
    space.setReview({enabled:true,limit:1},clock.nextAt)
    space.setSearch({enabled:true,limit:1},clock.nextAt)
    assert.equal(space.wake(at,clock.generation).status,'search-ready')
    let presented
    const result=await space.searchOnce({port:server.port,now:()=>at,decide:request=>{
      assert.equal(request.question,reply.question)
      if (request.stage==='plan') return plans[id]
      presented=request.titles.map(t=>t.title)
      return choice
    }})
    assert.equal(result.status,id==='fern'?'skipped':'read')
    assert.equal(server.requests.length,id==='fern'?0:3)
    const [saved]=space.searches(at).entries
    const row={id,question:reply.question,decision:plans[id],requests:server.requests.length,
      sources:saved.sources,status:saved.status}
    if (id==='bay') {
      assert.deepEqual(presented,expectedTitles)
      assert.deepEqual(saved.sources.map(s=>s.depth),['read','read','headline'])
      assert.equal(space.inquiries(at).reviews.length,0)
      // The harness explicitly opts in to review. Search alone cannot do this.
      assert.equal(space.offerSearch(result.id,at).status,'inquiry-review-ready')
      const issued=space.takeReview(at)
      const batch=issued.request.records
      assert.deepEqual(batch.slice(0,4).map(r=>r.text),records.map(r=>r.text))
      assert.deepEqual(batch.slice(4).map(r=>r.text),saved.sources.slice(0,2).map(s=>s.text))
      for (const c of revision.citations) assert(batch[c.n-1].text.includes(c.quote))
      assert.equal(space.finishReview(issued.token,revision,at).status,'rewritten')
      Object.assign(row,{choice,review:revision})
    }
    snapshot=space.inquiries(at)
    const current=snapshot.questions.find(q=>q.state==='active')
    assert.equal(current.question,id==='fern'?reply.question:revision.question)
    if (id==='bay') assert.equal(current.citations.length,4)
    space.close()
    space=openSpace(options)
    assert.deepEqual(space.inquiries(at),snapshot)
    assert.deepEqual(space.searches(at).entries[0],saved)
    return row
  } finally {space?.close();await server.close()}
}

export async function trials(root) {
  return [await replay(root,'fern'),await replay(root,'bay')]
}
