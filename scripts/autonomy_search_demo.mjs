// Isolated replay. The decisions are scripted and all quoted material is fictional.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { start } from './autonomy_probe.mjs'
import { startFixture } from './synthetic_search.mjs'
import { trials } from './autonomy_search_trials.mjs'
import reader from './autonomy_search_reader.cjs'

const question='北墙边的石阶是不是也总会先变干？'
function seed(space) {
  const common={origin:'synthetic',actor:'self',scope:'self',topic:'open',revision:1,expiresAt:start+86_400_000}
  space.configure({enabled:true,budget:1},start)
  space.schedule({enabled:true,intervalMs:1000},start)
  space.setInquiry({enabled:true,limit:1},start)
  space.observe({...common,ref:'past',kind:'past',depth:'note',observedAt:start-100,
    value:'我以前在院子里看见石阶总是先干。'},start)
  space.observe({...common,ref:'present',kind:'present',depth:'read',observedAt:start,
    value:'今天雨停后，北墙边的石阶先出现了亮斑。'},start)
  const clock=space.clockState(), tick=space.wake(clock.nextAt,clock.generation)
  assert.equal(tick.status,'inquiry-ready')
  const issued=space.takeInquiry(tick.nextAt)
  assert.equal(issued.status,'issued')
  const reply={decision:'ask',question,citations:[{n:2,quote:'北墙边的石阶先出现了亮斑'}]}
  assert.equal(space.finishInquiry(issued.token,reply,tick.nextAt).status,'asked')
  space.setReview({enabled:true,limit:1},tick.nextAt)
  return space.inquiries(tick.nextAt).questions[0]
}

const cases=[
  ['skip','这次先不查','问题先留在这里。这次没有发出检索请求，也没有读到新材料。','skipped',0,[]],
  ['headline','只看了标题','标题里提到了两处石阶。没有打开正文，还不知道哪一边先干。','headline',1,['headline']],
  ['empty','没有找到结果','这组词没有搜到条目。换一组词会怎样，这次还不知道。','empty',1,[]],
  ['broken','链接已失效','找到了旧告示的标题。打开时收到 404，观察表的内容仍然未知。','missing',2,['missing']],
  ['error','服务暂时不可用','搜索服务返回了 503。这次查询中断，无法判断有没有相关记录。','error',1,[]],
  ['read','读完一篇正文','东窗值日簿说北墙先干。一次雨后的观察，还不足以回答“总会”这两个字。','read',2,['read']],
  ['conflict','两份记录相互矛盾','同一时刻，两份记录对哪张纸沾了水说法相反。先保留两份原文，等核对。','read',3,['read','read']]
]
const query='北墙 石阶 雨后'
function replay(mode) {
  return async request=>{
    if (request.stage==='plan') return mode==='skip'?{decision:'skip'}:{decision:'search',query}
    if (mode==='headline') return {decision:'stop'}
    return {decision:'read',items:mode==='conflict'?[1,2]:[1]}
  }
}

async function scenario(root,[id,label,note,status,count,sourceStates]) {
  const options={directory:join(root,id),soulId:'synthetic-search-'+id}
  const now=start+3900, fixture=await startFixture(id)
  let saved
  try {
    const s=createSpace({...options,now:start})
    try {
      const original=seed(s)
      s.setSearch({enabled:true,limit:1},now)
      const result=await s.searchOnce({port:fixture.port,decide:replay(id),now:()=>now,timeoutMs:3000})
      assert.equal(result.status,status,id)
      assert.equal(fixture.requests.length,count,id)
      saved=s.searches(now)
      assert.equal(saved.status,'ready')
      assert.equal(saved.used,1)
      assert.equal(saved.entries.length,1)
      const [entry]=saved.entries
      assert.equal(entry.id,result.id)
      assert.equal(entry.questionId,original.id)
      assert.equal(entry.question,question)
      assert.equal(entry.status,status)
      if (id!=='skip') assert.equal(entry.query,query)
      assert.deepEqual(entry.sources.map(item=>item.status),sourceStates)
      for (const source of entry.sources) {
        assert.equal(source.depth,source.status==='read'?'read':'headline')
        if (source.depth==='headline') assert.equal(source.text,null)
        else assert.ok(source.text?.length>=20)
        assert.equal(source.quote,source.text??source.title)
      }
    } finally { s.close() }
  } finally { await fixture.close() }

  // Check the saved account of the search with the HTTP server already gone.
  const reopened=openSpace(options)
  try {
    const view=reopened.searches(now)
    assert.deepEqual(view,saved)
    const history=reopened.inquiries(now)
    assert.equal(history.reviewUsed,0)
    assert.equal(history.questions.length,1)
    assert.equal(history.questions[0].state,'active')
    const [entry]=view.entries
    return {id,label,note,question:entry.question,query:entry.query,status:entry.status,
      at:entry.at,requests:fixture.requests.length,sources:entry.sources}
  } finally { reopened.close() }
}

export async function demonstrate(out) {
  const root=mkdtempSync(join(tmpdir(),'soul-search-demo-')), scenarios=[]
  try {
    for (const item of cases) scenarios.push(await scenario(root,item))
    const report={synthetic:true,mode:'loopback-replay',scenarios,trials:await trials(root)}
    const html=reader.render(report)
    writeFileSync(join(out,'search-report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
    writeFileSync(join(out,'小鱼去查了什么.html'),html,{flag:'wx'})
    return report
  } finally { rmSync(root,{recursive:true,force:true}) }
}
if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const out=process.argv[2]?resolve(process.argv[2]):mkdtempSync(join(tmpdir(),'soul-search-output-'))
  if (process.argv[2]) mkdirSync(out)
  const report=await demonstrate(out)
  for (const row of report.scenarios) console.log(row.id,row.status,row.requests,row.label)
  for (const row of report.trials) console.log(row.id,row.status,row.requests,row.review?.decision ?? '—')
  console.log(out)
}
