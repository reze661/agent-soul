// Render the migration review offline. No workspace paths or runtime data in the output.
import {readFileSync,writeFileSync} from 'node:fs'
import {isAbsolute} from 'node:path'
import assert from 'node:assert/strict'
const dest=process.argv[2]
assert(dest && isAbsolute(dest) && /\.html$/i.test(dest),'Use a new absolute HTML filename')
const guide=readFileSync(new URL('../docs/MIGRATION_138_152.md',import.meta.url),'utf8')
const rows=guide.split(/\r?\n/).filter(s=>/^\| \d\d \|/.test(s)).map(s=>s.slice(1,-1).split('|').map(x=>x.trim()))
const stages=['已移植','部分移植','尚未移植','架构替代','真正新增']
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
assert.equal(rows.length,46)
for (const [i,r] of rows.entries()) {
  assert.equal(r.length,8)
  assert.equal(r[0],String(i+1).padStart(2,'0'))
  assert(stages.includes(r[3]) && r.every(Boolean))
}
const choices=field=>[...new Set(rows.map(r=>r[field]))].map(x=>'<option>'+esc(x)+'</option>').join('')
const cards=rows.map(row=>{
 const [id,area,title,stage,order,then,now,action]=row.map(esc)
 return `<details id="r${id}" class="row" data-area="${area}" data-stage="${stage}" data-order="${order}">
 <summary><span class="n">${id}</span><span class="area">${area}</span><strong>${title}</strong><span class="tag s${stages.indexOf(stage)}">${stage}</span><span class="order ${order==='切换前'?'pre':''}">${order}</span><span class="plus" aria-hidden="true"></span></summary>
 <div class="compare"><div><b>138 · 本地依据</b><p>${then}</p></div><div><b>152 · 插件行为</b><p>${now}</p></div><div><b>下一步与验收</b><p>${action}</p></div></div></details>`
}).join('\n')
const examples=[
 ['02','改口后还会答旧话','周六改成周日，模拟端收到了两条回复。'],
 ['32','去重没有限制频率','同一人连发 9 条提及，旧版回了 1 条，新版回了 9 条。'],
 ['07','旧记忆还在库里','第 240 条能搜到，第 241 条按原词也没命中。'],
 ['13','能查到，未必会追问','自助餐约定迁入后可查，未进入主动回访候选。'],
 ['35','没有发送，却说已发送','模拟模型说“我已经发送好了”，旧版拦截，新版放行。'],
 ['18','能发图，还看不了图','图片、语音、视频和普通引用夹文字都被挡在入口。']
]
const html=`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>肥鱼 · 功能移植核对｜138 → 152</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#173545;background:#f5f6f2;font:15px/1.7 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif}
main{max-width:1200px;margin:auto;padding:22px 34px 55px}header,.h,.filters,summary,.shelf{display:flex;align-items:center;gap:12px}header,.h{justify-content:space-between}
header{font-size:13px;letter-spacing:.04em;color:#516873;padding:0 0 19px}header b{font-weight:650;font-size:16px;color:#123947}header i{display:inline-block;width:13px;height:13px;background:#158677;border-radius:50%;box-shadow:inset -4px -3px #6ec5b8;margin-right:8px}
h1,h2,p{margin:0}h1{font-size:clamp(26px,3.6vw,40px);letter-spacing:.01em;line-height:1.3;margin:9px 0 10px}h2{font-size:21px;line-height:1.6}button,input,select{font:inherit;min-height:40px;color:inherit;border:1px solid #d2e0de;background:white;border-radius:9px;padding:7px 13px;font-size:14px}
button,summary,select{cursor:pointer}button:hover,select:hover,summary:hover{background:#edf6f4}button:focus-visible,select:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid #e49248;outline-offset:2px}
.hero{border-radius:22px;background:#123e48;color:#fff;padding:29px 33px;position:relative;overflow:hidden;isolation:isolate}.hero:before,.hero:after{content:'';position:absolute;border:1px solid #a4ebde50;border-radius:50%;width:370px;height:370px;right:-45px;top:-110px;box-shadow:0 0 0 32px #70d2c30c,0 0 0 66px #70d2c30b,0 0 0 110px #70d2c309;z-index:-1}.hero:after{width:250px;height:250px;right:15px;top:-45px}
.hero .cap{color:#ace0d8;font-weight:600;letter-spacing:.08em;font-size:13px}.hero p{color:#e4f2ef;font-size:15px;max-width:790px}.hero button{border:0;color:#123e48;background:#c6eee2;margin-top:19px;font-weight:bold}.hero button:hover{background:white}
.h{margin:24px 0 12px}.muted,.n,.area,.order,footer{color:#56707a;font-size:13px}.shelf{align-items:stretch;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.sample{display:flex;flex-direction:column;text-align:left;padding:15px 16px 17px;border-radius:13px;gap:6px}.sample small{color:#146a62;font-weight:600;letter-spacing:.06em;font-size:12px}.sample b{font-size:15px}.sample span{color:#506571;font-size:13px}
.box{background:white;border:1px solid #dfe7e4;border-radius:16px;overflow:hidden}.filters{padding:17px 18px 13px;flex-wrap:wrap;gap:8px}.filters input{flex:1;min-width:185px}.link{border:0;color:#0b7069;font-size:13px;background:transparent}.sub{padding:0 19px 11px;margin:0;display:flex;align-items:center;justify-content:space-between;gap:8px}.sub .link{min-height:30px;padding:3px 9px}
summary{display:grid;grid-template-columns:36px 80px minmax(0,1fr) 108px 82px 20px;list-style:none;min-height:56px;padding:10px 20px;gap:8px}summary::-webkit-details-marker{display:none}
.row{border-top:1px solid #e4ebe8;scroll-margin:14px}.row[open] summary{background:#edf6f4}.n{font:13px ui-monospace,monospace}.tag{font-size:12px;justify-self:start;display:inline-block;border-radius:6px;padding:2px 9px;color:#396170;background:#edf2f6}.s0{color:#126551;background:#def3e8}.s1{color:#89560d;background:#fcf1dc}.s2{color:#994437;background:#fcece6}.s4{color:#67558b;background:#f0edfa}.pre{color:#95452e;font-weight:600}.plus:before{content:'＋';font-size:18px;color:#22695f}.row[open] .plus:before{content:'−'}
.compare{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;padding:18px 20px 21px;background:#fcfdfc;font-size:14px;overflow-wrap:anywhere}.compare b{font-size:13px;color:#167168}.compare p{margin-top:5px;color:#344d59}footer{padding:16px 2px}footer p{margin-top:7px}footer details{padding-top:9px}footer summary{display:block;padding:2px 0;min-height:30px;font-weight:600;color:#176558}#empty{padding:28px;text-align:center}
@media(max-width:900px){.shelf{grid-template-columns:repeat(2,1fr)}.compare{grid-template-columns:1fr}.filters input{flex-basis:100%}summary{grid-template-columns:28px 48px minmax(0,1fr) 83px 60px 18px}}
@media(max-width:620px){main{padding:15px 13px 24px}.hero{padding:20px;border-radius:15px}.h{align-items:flex-start;flex-direction:column;gap:0}header{font-size:11px;gap:6px}header b{font-size:14px}.sample{padding:11px 12px}.sample b{font-size:14px}.hero p{font-size:14px}.filters{padding:12px;display:grid;grid-template-columns:1fr 1fr}.filters input{min-width:0;grid-column:1/-1}.filters select{width:100%;min-width:0}.sub{padding:0 12px 10px}.sub .link,.muted{font-size:12px}summary{grid-template-columns:23px auto auto 1fr 18px;gap:3px 9px;padding:11px 12px}summary strong{grid-column:2/5;grid-row:1}.area{grid-column:2;grid-row:2}.tag{grid-column:3;grid-row:2}.order{grid-column:4;grid-row:2}.plus{grid-row:1/3;grid-column:5}.compare{padding:15px}.n{grid-row:1;grid-column:1}.shelf{gap:8px}}
@media print{.hero,.hero p,.hero .cap{background:white;color:#123e48}.hero{padding:0}.sample,.filters,.link,.hero button,.plus,.sub{display:none}.row{break-inside:avoid}.compare{gap:12px}main{padding:0}}
</style>
<main><header><b><i></i>Agent Soul</b><span>本机移植核对　/　153</span></header>
<section class="hero"><div class="cap">138 日常版　→　152 开发包</div><h1>肥鱼的功能搬到哪一步了？</h1><p>日常仍用 138。先补聊天、记忆和群回复的缺口，再接平台与管理页。以下均为隔离验证。</p><button id="focus">查看切换前要核对的 ${rows.filter(r=>r[4]==='切换前').length} 项　↓</button></section>
<div class="h"><h2>已复现的六处差异</h2><span class="muted">选择一项查看依据与验收方法</span></div>
<div class="shelf">${examples.map(([id,t,d])=>`<button class="sample" data-pick="${id}"><small>${id}　↘</small><b>${t}</b><span>${d}</span></button>`).join('')}</div>
<div class="h" id="list"><h2>功能移植清单</h2><span class="muted">前 31 项对应本地能力，后 15 项为细分与新增，彼此有交叉</span></div>
<section class="box"><div class="filters"><input type="search" aria-label="搜索功能和代码" placeholder="搜索功能、现象或文件名" id="query"><select aria-label="领域" id="field"><option value="">全部领域</option>${choices(1)}</select><select aria-label="移植状态" id="state"><option value="">全部状态</option>${choices(3)}</select><select aria-label="复验顺序" id="order"><option value="">全部顺序</option>${choices(4)}</select><button class="link" id="clear">重置筛选</button></div>
<div class="sub"><span class="muted" id="count" aria-live="polite"></span><button class="link" id="toggle">展开当前结果</button></div>
<div id="rows">${cards}</div><p id="empty" hidden>没有符合的项目，换个词或重置筛选试试。</p></section>
<footer><p>已移植表示核心行为可复用。所有结论均限于对应源码和隔离验证，未连接真实 QQ，未改动日常运行版。状态数量不能换算成完成率。</p>
<details><summary>查看源码标记、核对范围与开源来源　＋</summary>
<p>旧版 H 为桌面插件 lib，I 为已安装的记忆注入插件，S 为旧服务 tools。新版 C 为 channels/core-protocol，Q 为 channels/onebot-qq，M 为 core-memoryd，D 为 dsh-plugin。数字表示对应快照的行号。</p>
<p>138 的 18 份增量与已安装代码相符。152 发行清单 64 个文件核对通过。42 组群入口与 144 次续聊判断通过对照。静态导入只表明依赖关系，不能证明功能已开启。</p>
<p>参考 Agent Soul、Britneycode/dsh-fish-soul、LockyBee/dsh-douyin-agent 与 Nekomeow114/dsh-tieba-dive。具体版本、许可、复验命令见同目录技术说明。页面本身不联网，不读取聊天数据。</p></details></footer></main>
<script>
const by=id=>document.getElementById(id)
const rows=[...document.querySelectorAll('.row')]
const filters=['query','field','state','order'].map(by)
function label(){
 const visible=rows.filter(r=>!r.hidden)
 by('count').textContent='显示 '+visible.length+' / '+rows.length+' 项'
 by('empty').hidden=visible.length>0
 by('toggle').disabled=!visible.length
 by('toggle').textContent=visible.length&&visible.every(r=>r.open)?'收起当前结果':'展开当前结果'
}
function filter(){
 const [q,a,s,o]=filters.map(f=>f.value.trim().toLowerCase())
 for(const r of rows) r.hidden=!!((a&&r.dataset.area!==a)||(s&&r.dataset.stage!==s)||(o&&r.dataset.order!==o)||(q&&!r.textContent.toLowerCase().includes(q)))
 label()
}
function reset(){for(const f of filters)f.value='';for(const r of rows)r.open=false;filter()}
for(const f of filters)f.addEventListener('input',filter)
for(const r of rows)r.addEventListener('toggle',label)
by('clear').onclick=reset
by('toggle').onclick=()=>{const visible=rows.filter(r=>!r.hidden),open=visible.some(r=>!r.open);for(const r of visible)r.open=open;label()}
by('focus').onclick=()=>{reset();by('order').value='切换前';filter();by('list').scrollIntoView()}
for(const b of document.querySelectorAll('[data-pick]'))b.onclick=()=>{reset();const r=by('r'+b.dataset.pick);r.open=true;r.querySelector('summary').focus({preventScroll:true});r.scrollIntoView({block:'center'})}
filter()
</script></html>`
writeFileSync(dest,html,{flag:'wx'})
