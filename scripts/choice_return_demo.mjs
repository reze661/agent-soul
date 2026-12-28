// Scripted control group only. Never point this at a private store.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { runChoice, revokeChoice } from '../packages/autonomy/search-choice.mjs'
import { decideReturn, previewReturn, readReturn } from '../packages/autonomy/choice-return.mjs'

const trials = ['excerpt','title','private','drop','revoked']
const gates = ['asked','free','permitted','willing']
const menu = [{n:1,provider:'wikipedia',query:'燕子'}]
const label = '海堤边的燕子观测簿'
const phrase = '日落前十分钟有三只燕子飞过海堤'
const marker = '未开放的虚构手记'
async function first(dir,id) {
  let calls=0
  const hidden= !['excerpt','title'].includes(id)
  const page={ns:0,pageid:960501+trials.indexOf(id),title:hidden?marker+id:label}
  const result=await runChoice({dir,id,menu,choose:()=>1,select:()=>id==='title'?null:1,
    send(req) {
      calls++
      const detail=new URLSearchParams(req.path.split('?')[1]).has('pageids')
      const query=detail?{pages:[{...page,lastrevid:111,extract:hidden?'未公开内容仅作私藏检查':phrase}]}:
        {searchinfo:{totalhits:1},search:[page]}
      return Object.assign(Readable.from([Buffer.from(JSON.stringify({batchcomplete:true,query}))]),
        {statusCode:200,complete:true,headers:{'content-type':'application/json'}})
    }
  })
  assert.equal(result.status,id==='title'?'headline':'read')
  assert.equal(calls,id==='title'?1:2)
}
async function worker(dir,op) {
  if (op==='choose') {
    for (const id of trials) {
      const receipt=await decideReturn({dir,id,decide({sources}) {
        assert.equal(sources.length,1)
        assert.equal(sources[0].depth,id==='title'?'headline':'intro')
        return {n:1,action:id==='drop'?'drop':id==='title'?'hold':'continue',
          sharing:id==='private'?'private':'on_request'}
      }})
      assert.equal(receipt.status,'recorded')
    }
    return 'recorded'
  }
  if (op==='withdraw') return (await revokeChoice({dir,id:'revoked'})).status
  assert.equal(op,'ask')
  const matrix = {}
  for (const id of trials) {
    const key = {dir,id}
    assert.equal((await readReturn(key))?.status,id==='revoked'?undefined:'recorded')
    const checks=[]
    for (let mask=0;mask<16;mask++) {
      const current=()=>Object.fromEntries(gates.map((k,i)=>[k,Boolean(mask & (1<<i))]))
      const output=await previewReturn({...key,current})
      const show=mask===15 && (id==='title'||id==='excerpt')
      if (!show) assert.deepEqual(output,{status:'silent'})
      else {
        assert.equal(output.status,'preview')
        assert.equal(output.source.title,label)
        assert.equal(output.source.text,id==='title'?null:phrase)
        assert.equal(output.source.depth,id==='title'?'headline':'intro')
      }
      const source=output.source
      checks.push(show?{status:output.status,depth:source.depth,title:source.title,text:source.text}:output)
    }
    matrix[id]=checks
  }
  return {mode:'scripted-offline',simulatedDays:2,childProcesses:3,gates,matrix}
}
function launch(dir,op) {
  const child=spawnSync(process.execPath,['--no-warnings',fileURLToPath(import.meta.url),'--worker',dir,op],
    {encoding:'utf8',windowsHide:true,timeout:30_000})
  assert.equal(child.status,0,child.stderr)
  return JSON.parse(child.stdout)
}
async function demo(out) {
  const dir=mkdtempSync(join(tmpdir(),'return-demo-'))
  try {
    for (const id of trials) await first(dir,id)
    assert.equal(launch(dir,'choose'),'recorded')
    assert.equal(launch(dir,'withdraw'),'revoked')
    const report=launch(dir,'ask')
    const json=JSON.stringify(report,null,2)+'\n'
    const template=readFileSync(new URL('./choice_return_reader.html',import.meta.url),'utf8')
    const prior=readFileSync(new URL('./search_choice_reader.html',import.meta.url),'utf8')
    const css=prior.match(/<style>([\s\S]*?)<\/style>/)[1]
    const cover=readFileSync(new URL('../packages/companion-ui/chibi.png',import.meta.url),'base64')
    const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
    const labels = {excerpt:'读过一段引言',title:'只看到标题',private:'留给自己',drop:'放下这条线索',revoked:'来源已撤回'}
    const cards = trials.map((id,index) => {
      const shown = report.matrix[id].find(item => item.status === 'preview')
      const detail = shown ? '<blockquote>' + esc(shown.text ?? shown.title) + '</blockquote>' : ''
      const states = report.matrix[id].map(x => x.status === 'preview' ? 1 : 0).join('')
      return '<article data-results="' + states + '"><div class="eyebrow">对照 ' + String(index + 1).padStart(2,'0') + '</div><h3>' + esc(labels[id]) + '</h3>' + detail + '<p class="quiet">没有可展示的内容</p></article>'
    }).join('')
    const html=template.replace('/*HANDWRITING*/',()=>css).replace('<!--COVER-->',()=>cover)
      .replace('/*MEASURED*/',()=>cards)
    for (const secret of [marker,'未公开内容仅作私藏检查']) assert.ok(!json.includes(secret)&&!html.includes(secret))
    mkdirSync(out,{recursive:true})
    writeFileSync(join(out,'choice-return.json'),json,{flag:'wx'})
    writeFileSync(join(out,'第二天还会说起吗.html'),html,{flag:'wx'})
    console.log('PASS 5 scripted records x 16 conditions, 3 child processes, 2 eligible previews, 78 silent')
    console.log(out)
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
if (process.argv[2]==='--worker') console.log(JSON.stringify(await worker(process.argv[3],process.argv[4])))
else await demo(process.argv[2]?resolve(process.argv[2]):mkdtempSync(join(tmpdir(),'choice-return-page-')))
