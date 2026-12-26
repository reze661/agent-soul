import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace } from '../packages/autonomy/space.mjs'
import { start } from './autonomy_probe.mjs'

const day=86_400_000, plan={enabled:true,intervalMs:1000}
const past={origin:'synthetic',actor:'self',scope:'self',topic:'open',kind:'past',depth:'note',ref:'past',revision:1,observedAt:start-100,expiresAt:start+day,value:'我以前在院子里看见石阶总是先干。'}
const present={origin:'synthetic',actor:'self',scope:'self',topic:'open',kind:'present',depth:'read',ref:'present',revision:1,observedAt:start,expiresAt:start+day,value:'今天雨停后，北墙边的石阶先出现了亮斑。'}
const labels={continue:['继续保留','新材料没有足够理由改变原问题。'],hold:['暂缓观察','两段材料还不能分开解释，先把问题留下。'],abandon:['放下旧问题','新材料让原来的方向失去继续追问的价值。'],rewrite:['改写问题','原来的提问过于笼统，换成更准确的版本。']}
const replyFor=d=>d==='rewrite'?{decision:d,question:'北墙边的石阶干湿顺序会随天气改变吗？',citations:[{n:3,quote:'第二天同一面北墙的石阶最后才干'}]}:{decision:d,citations:[{n:3,quote:'第二天同一面北墙的石阶最后才干'}]}
const old={decision:'ask',question:'北墙边的石阶是不是也总会先变干？',citations:[{n:2,quote:'北墙边的石阶先出现了亮斑'}]}
async function runScenario(root,decision){
 const s=createSpace({directory:join(root,decision),soulId:'synthetic-'+decision,now:start})
 try{
  s.configure({enabled:true,budget:1},start);s.schedule(plan,start);s.setInquiry({enabled:true,limit:1},start)
  s.observe(past,start);s.observe(present,start)
  let c=s.clockState(),t=s.wake(c.nextAt,c.generation);assert.equal(t.status,'inquiry-ready')
  let q=s.takeInquiry(t.nextAt);assert.equal(s.finishInquiry(q.token,old,t.nextAt).status,'asked')
  s.setReview({enabled:true,limit:2},t.nextAt)
  const at=start+3900
  s.observe({...present,ref:'new',observedAt:at,value:'第二天同一面北墙的石阶最后才干，墙角还积着水。'},at)
  c=s.clockState();t=s.wake(Math.max(c.nextAt,at+100),c.generation);assert.equal(t.status,'inquiry-review-ready')
  const r=s.takeReview(t.nextAt);assert.equal(r.status,'issued')
  const answer=replyFor(decision);const outcome=s.finishReview(r.token,answer,t.nextAt);assert.equal(outcome.status,decision==='rewrite'?'rewritten':decision)
  const view=s.inquiries(t.nextAt)
  return {id:decision,label:labels[decision][0],note:labels[decision][1],request:r.request,reply:answer,outcome,questions:view.questions,reviews:view.reviews}
 }finally{s.close()}
}
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function render(report){
 const nav=report.scenarios.map((s,i)=>'<button type="button" aria-pressed="'+(i===0)+'" aria-controls="v'+i+'"><b>0'+(i+1)+'</b>'+esc(s.label)+'</button>').join('')
 const panes=report.scenarios.map((s,i)=>{
  const marks=s.reply.citations||[]
  const records=s.request.records.map(r=>{const h=marks.find(c=>c.n===r.n)?.quote;let body=esc(r.text);if(h&&r.text.includes(h)){const a=r.text.indexOf(h);body=esc(r.text.slice(0,a))+'<mark>'+esc(h)+'</mark>'+esc(r.text.slice(a+h.length))}return '<p><small>'+r.n+' · '+esc(r.phase)+'</small>'+body+'</p>'}).join('')
  const qs=s.questions.map(q=>'<li><b>'+esc(q.state)+'</b>　'+esc(q.question)+'</li>').join('')
  return '<section id="v'+i+'" '+(i?'hidden':'')+'><div class="kicker">0'+(i+1)+' / '+esc(s.label)+'<em>'+esc(s.outcome.status)+'</em></div><h2>'+esc(s.reply.question||'这一回没有改写问题')+'</h2><p class="note">'+esc(s.note)+'</p><div class="records">'+records+'</div><div class="checks">✓ 新证据已引用　✓ 复核后已重开　✓ 旧问题历史保留</div><ul>'+qs+'</ul><details><summary>查看实际复核答复</summary><pre>'+esc(JSON.stringify(s.reply,null,2))+'</pre></details></section>'
 }).join('')
 const css='*{box-sizing:border-box}body{margin:0;background:#f7f5f2;color:#342f43;font:16px/1.75 "Microsoft YaHei UI","Microsoft YaHei",sans-serif}main{width:min(1050px,93%);margin:auto}header{display:flex;justify-content:space-between;color:#71677a;padding:24px 0}header strong{color:#665297;font-size:17px}.cover{padding:42px 6%;border-radius:24px;background:linear-gradient(120deg,#fff0dc,#f0e5f6);min-height:220px}.cover h1{font-size:clamp(30px,4vw,48px);margin:10px 0;color:#44324c}.layout{display:grid;grid-template-columns:210px 1fr;gap:26px;margin-top:24px}nav{display:grid;gap:6px}button{border:0;background:transparent;border-radius:11px;text-align:left;padding:11px 13px;color:#5a506b;font:inherit;cursor:pointer}button[aria-pressed=true]{background:#e9e0f6;color:#5d438e;font-weight:bold}button b{font:13px Georgia;margin-right:13px}section{background:#fff;border:1px solid #e6e0da;border-radius:22px;padding:29px;box-shadow:0 8px 28px #3c2b2108}.kicker{display:flex;justify-content:space-between;color:#735a91;font-size:13px}.kicker em{font-style:normal;color:#347165;background:#e8f4ee;border-radius:20px;padding:3px 11px}h2{font-size:25px;line-height:1.5;margin:17px 0}.note{color:#53645e;background:#f1f7f3;border-radius:12px;padding:13px 16px}.records{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px}.records p{background:#f5f2f8;border-radius:13px;padding:13px 16px;margin:0}.records p:nth-child(n+3){background:#edf6f1}.records small{display:block;color:#756a83;margin-bottom:6px}.records mark{background:#ffe2a6;border-radius:3px}.checks{border-block:1px solid #e6e2dd;padding:13px 0;margin-top:17px;color:#416b60;font-size:14px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f8f6f4;border-radius:12px;padding:14px;font-size:13px}@media(max-width:700px){.layout{grid-template-columns:1fr;gap:13px}.cover{padding:28px 23px;min-height:190px}.cover h1{font-size:30px}.records{grid-template-columns:1fr}section{padding:19px 15px}h2{font-size:20px}nav{grid-template-columns:1fr 1fr}button:last-child{grid-column:1/-1}}'
 const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';script-src \'unsafe-inline\';base-uri \'none\';form-action \'none\'"><title>小鱼如何改变问题 · 173</title><style>'+css+'</style><body><main><header><strong>✧ Agent Soul</strong><span>生活手记 · 173</span></header><div class="cover"><small>小鱼的方向 / 离线实验</small><h1>她会怎样改变问题？</h1><p>新证据出现以后，旧问题可以继续，也可以停下来。<br>每一次改变都留下原来的依据。</p></div><div class="layout"><aside><h3>四种复核选择</h3><nav>'+nav+'</nav><p>黄色标记是本次复核实际引用的新原文。</p></aside><div aria-live="polite">'+panes+'</div></div><footer>合成记录 · 无模型后台　/　review-report.json</footer></main><script>const b=[...document.querySelectorAll("nav button")],s=[...document.querySelectorAll("section")];b.forEach((x,i)=>x.onclick=()=>{b.forEach((y,j)=>y.setAttribute("aria-pressed",i===j));s.forEach((y,j)=>y.hidden=i!==j)})</script></body></html>'
 return html
}
export async function demonstrate(out){
 const root=mkdtempSync(join(tmpdir(),'soul-review-demo-')),scenarios=[]
 for(const d of ['continue','hold','abandon','rewrite'])scenarios.push(await runScenario(root,d))
 const report={synthetic:true,mode:'recorded-review',scenarios}
 writeFileSync(join(out,'review-report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 writeFileSync(join(out,'小鱼如何改变问题.html'),render(report),{flag:'wx'})
 return report
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const out=process.argv[2]?resolve(process.argv[2]):mkdtempSync(join(tmpdir(),'soul-review-output-'))
 if(process.argv[2])mkdirSync(out)
 const report=await demonstrate(out)
 for(const s of report.scenarios)console.log(s.id,s.outcome.status,s.reply.question||'—')
 console.log(out)
}
