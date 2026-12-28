// All material is fictional. Choices were collected once, then replayed without a model.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { runChoice, readChoice, revokeChoice } from '../packages/autonomy/search-choice.mjs'

const menu = [
  {n:1,provider:'wikipedia',query:'彩虹'}, {n:2,provider:'europepmc',query:'birdsong'},
  {n:3,provider:'europepmc',query:'light pollution'}, {n:4,provider:'wikipedia',query:'燕子'}
]
const titles = ['人工照明下的夜航昆虫与水面反光','灯下的第一声鸟鸣：同一座栈桥的两周清晨记录','住宅街区深夜照度的测量误差']
const sample = '连续十四天的记录中，亮灯的七天有两天比所有熄灯日更晚听到第一声鸟鸣。记录没有标注鸟种。'
const withdrawn = ['已撤回的虚构岛屿名','This withdrawn fixture must never reach the report.']
const cases = [
  {id:'skip',term:null,pick:null,count:0,status:'skipped'},
  {id:'headlines',term:3,pick:null,count:1,status:'headline'},
  {id:'pier',term:3,pick:2,count:2,status:'read'},
  {id:'withdrawn',term:2,pick:1,count:2,status:'revoked'}
]
// Do not retain pre-withdrawal projections for rendering. Only count boundary calls.
async function perform(dir,entry) {
  const {id,term,pick,count} = entry, calls = []
  const list = id === 'withdrawn' ? [withdrawn[0]] : titles
  const records = list.map((title,i) => ({title,source:'MED',isOpenAccess:'Y',id:String((id==='withdrawn'?970006241:970006231)+i)}))
  const send = req => {
    const params = new URLSearchParams(req.path.split('?')[1])
    const resultType = params.get('resultType'), detail = resultType === 'core'
    calls.push(resultType)
    assert.equal(req.hostname,'www.ebi.ac.uk')
    assert.equal(req.method,'GET')
    assert.equal(params.get('query'), detail
      ? `EXT_ID:${records[pick-1].id} AND SRC:MED AND OPEN_ACCESS:Y`
      : `TITLE:"${menu[term-1].query}" AND SRC:MED AND OPEN_ACCESS:Y AND HAS_ABSTRACT:Y`)
    const result = detail ? [{...records[pick-1],abstractText:id==='withdrawn'?withdrawn[1]:sample}] : records
    const body = {request:{queryString:params.get('query'),resultType,pageSize:detail?1:3},
      hitCount:result.length,resultList:{result}}
    return Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
      statusCode:200,headers:{'content-type':'application/json'},complete:true
    })
  }
  const result = await runChoice({dir,id,menu,send,
    choose(input) { assert.deepEqual(input,{menu}); return term },
    select(input) {
      assert.deepEqual(input,{titles:list.map((title,i)=>({n:i+1,title}))})
      return pick
    }
  })
  assert.equal(result.status,id === 'withdrawn'?'read':entry.status)
  assert.equal(result.requests,calls.length)
  assert.deepEqual(calls,['lite','core'].slice(0,count))
  if (id === 'withdrawn') assert.equal(result.sources[0].text,withdrawn[1])
  return calls
}

function restart(dir,operation) {
  const run = spawnSync(process.execPath,['--no-warnings',fileURLToPath(import.meta.url),'--worker',dir,operation],
    {encoding:'utf8',windowsHide:true,timeout:20_000})
  assert.equal(run.status,0,run.stderr)
  return JSON.parse(run.stdout)
}
async function worker(dir,operation) {
  const key = {dir,id:'withdrawn'}
  if (operation === 'withdraw') {
    const prior = await readChoice(key)
    assert.equal(prior.status,'read')
    assert.equal(prior.sources[0].text,withdrawn[1])
    return revokeChoice(key)
  }
  assert.equal(operation,'reread')
  return Promise.all(cases.map(({id})=>readChoice({dir,id})))
}
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function render(rows) {
  const source = rows[2].sources.find(s=>s.depth==='abstract')
  const list = (r) => r.sources.map(s=>`<li><span>${String(s.n).padStart(2,'0')}</span><strong>${esc(s.title)}</strong><small>${s.depth==='abstract'?'已读摘要摘录':'仅标题'}</small></li>`).join('')
  const heading = ['没有发出请求','到标题就停下','她打开了第二条','撤回之后，再开一次']
  const body = [
    '选词时返回了空选项。没有请求标题，也没有进入选读环节。没有查过，不能由此推断没有相关资料。',
    '三个标题都看到了。下一步选了停下，所以这份记录没有任何摘要内容。',
    '她在四个核准词里选了 light pollution（光污染），又从三个标题中选了第二条。这里是模拟摘要中实际读到的部分。',
    '另一次演示先读了一条，在新进程中撤回，再启动进程重读。旧标题和引文都没有进入这份新生成的手记。'
  ]
  const panels = rows.map((r,i) => `<section role="tabpanel" tabindex="0" aria-labelledby="t${i}" id="p${i}" ${i===2?'':'hidden'}>
    <div class="copy"><div class="eyebrow">${i===2?'独立会话的选择 · 离线重放':'脚本对照 · 独立记录'}</div>
    <h2>${heading[i]}</h2><p>${body[i]}</p>
    ${i===2?`<blockquote>${esc(source.text)}</blockquote><p class="limit">这段记录不足以判断灯光是否让鸟更早开口，也不能把听到叫声的时间当作醒来的时间。</p>`:''}
    ${r.sources.length?`<ol>${list(r)}</ol>`:`<div class="empty">${i===0?'没有检索记录':'没有可展示的来源'}</div>`}</div>
    <aside><h3>传输记录</h3>
    <div class="total"><b>${r.observed.length}</b> 次模拟请求</div>
    <dl><div><dt>查标题</dt><dd>${r.observed.includes('lite')?1:0} 次</dd></div>
    <div><dt>取摘要</dt><dd>${r.observed.includes('core')?1:0} 次</dd></div>
    <div><dt>重启重读新增</dt><dd>0 次</dd></div>
    <div><dt>现有来源</dt><dd>${r.sources.length} 条</dd></div></dl>
    <details><summary>核对依据</summary><p>状态 ${esc(r.status)} · 实际计数与记录一致。${i===3?'历史次数包括撤回前的两次请求。':''}</p>
    ${r.sources.map(s=>`<p class="trace">模拟编号 ${esc(s.id)} · ${s.depth==='headline'?'标题':'摘要摘录'}<br>SHA-256 <code>${esc(s.hash)}</code></p>`).join('')}</details></aside></section>`).join('')
  const template = readFileSync(new URL('./search_choice_reader.html',import.meta.url),'utf8')
  const cover = readFileSync(new URL('../packages/companion-ui/chibi.png',import.meta.url),'base64')
  return template.replace('<!--COVER-->',()=>cover).replace('<!--PANELS-->',()=>panels)
}
async function writeEdition(out) {
  const dir = mkdtempSync(join(tmpdir(),'choice-182-'))
  try {
    const observed = []
    for (const entry of cases) observed.push(await perform(dir,entry))
    assert.deepEqual(restart(dir,'withdraw'),{id:'withdrawn',status:'revoked'})
    const projections = restart(dir,'reread')
    assert.deepEqual(restart(dir,'reread'),projections)
    const rows = cases.map(({id,status,count},i)=>{
      const r=projections[i]
      assert.equal(r.mode,'replay')
      assert.equal(r.id,id)
      assert.equal(r.status,status)
      assert.equal(r.requests,count)
      assert.equal(r.sources.length,i===1||i===2?3:0)
      for (const s of r.sources) {
        assert.equal(s.title,titles[s.n-1])
        const read = i===2 && s.n===2
        assert.equal(s.depth,read?'abstract':'headline')
        assert.equal(s.text,read?sample:null)
        assert.equal(s.hash,createHash('sha256').update(read?s.text:s.title).digest('hex'))
      }
      // Synthetic identifiers must not be rendered as links to real publications.
      return {id,status,mode:r.mode,requests:r.requests,observed:observed[i],
        sources:r.sources.map(({n,id,title,depth,text,hash})=>({n,id,title,depth,text,hash}))}
    })
    const html=render(rows), json=JSON.stringify({mode:'replay',data:'fictional',workerStarts:3,
      independentChoice:{menu,term:3,pick:2},rows},null,2)+'\n'
    for (const marker of withdrawn) assert.ok(!html.includes(marker) && !json.includes(marker))
    mkdirSync(out,{recursive:true})
    writeFileSync(join(out,'search-choice.json'),json,{flag:'wx'})
    writeFileSync(join(out,'小鱼读到哪里了.html'),html,{flag:'wx'})
    console.log('PASS offline replay: 0/1/2, distinct fourth record revoked, 3 restart workers, no withdrawn text')
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
if (process.argv[2]==='--worker') console.log(JSON.stringify(await worker(process.argv[3],process.argv[4])))
else {
  const out = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(),'choice-reader-'))
  await writeEdition(out)
  console.log(out)
}
