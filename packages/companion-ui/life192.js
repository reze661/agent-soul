const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=k=>icons[k]?'<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>':''
const go=(key,label)=>'<button class="link" data-go="'+key+'">'+esc(label)+icon('arrow')+'</button>'
const btn=(k,t,cls='',i='')=>'<button class="btn '+cls+'" data-do="'+esc(k)+'">'+icon(i)+esc(t)+'</button>'
const head=(h,link='')=>'<div class="top"><h2>'+esc(h)+'</h2>'+link+'</div>'
const card=(h,html)=>'<div class="card"><h3>'+esc(h)+'</h3>'+html+'</div>'
const p=t=>'<p>'+esc(t)+'</p>'
const fmt=(at,opts)=>new Date(at).toLocaleString('zh-CN',opts)
const day=at=>new Date(at).toDateString()
const today=()=>day(Date.now())
const yesterday=()=>{const d=new Date();d.setDate(d.getDate()-1);return day(d)}
const md=at=>fmt(at,{month:'numeric',day:'numeric'})
const hm=at=>fmt(at,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const exact=at=>fmt(at,{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
const shelf={cat:['巷子里的猫','屋檐与脚印','从巷口走到窗下，看猫这一路在找什么。'],art:['小画室','色彩与留白','在两张画稿之间，找出后来擦掉的一笔。'],harbor:['旧码头','潮水与灯影','沿着潮线，看灯光怎样在水里移动。']}
const names={read:'翻书',compare:'对照',make:'三行诗',rest:'休息'}
const hosted=location.protocol==='http:'&&location.hostname==='127.0.0.1'
const key='fish.life.192.v1',formKey='fish.life.192.form',token=location.hash.slice(1)
let view,localState,tab='home',filter='all',dateFilter='today',portrait=false,limit=20
let lastRender='',blocked=false,stopped=false,working=false,volatile=false,closed=false,openedId=null,activeTask=0
try{portrait=localStorage.getItem(formKey)==='p'}catch{}
function art(k){
 const s={
 cat:'<path fill="#c58458" d="M0 20L67 47V109H0M240 30L200 54V109H240"/><path d="M0 18L71 45M194 54L240 28" stroke="#74494a" stroke-width="8"/><path d="M0 64H49V88H0M210 64H240V88H210" fill="#ffda8e"/><path fill="#b66950" d="M0 97L240 88V126H0"/><g fill="#35374c"><path d="M116 105Q112 94 121 81L118 62L128 68L139 61L138 81Q150 97 146 105Z"/><path d="M144 102Q163 109 166 95T175 91" fill="none" stroke="#35374c" stroke-width="6" stroke-linecap="round"/></g>',
 art:'<path d="M0 41L240 96V126H0" fill="#aa6b54"/><g transform="rotate(10 120 65)"><rect x="55" y="18" width="125" height="90" rx="4" fill="#fff5d4"/><circle cx="141" cy="48" r="14" fill="#ef9566"/><path d="M65 75Q115 24 144 82L169 65V97H65" fill="#6a9c98"/><path d="M66 90Q133 61 168 87V97H66" fill="#395966"/></g><path d="M188 102L213 31" stroke="#513846" stroke-width="6" stroke-linecap="round"/><path d="M207 42L217 19L217 44Z" fill="#d37653"/>',
 harbor:'<path d="M0 76Q50 66 119 74T240 71V126H0" fill="#53828a"/><path d="M107 78H150M95 86H138M109 94H159M89 104H128M114 112H148" stroke="#ffdc98" stroke-width="3" stroke-linecap="round"/><path d="M0 109L76 95M59 82V119M11 90V126" stroke="#374b58" stroke-width="9"/><path d="M180 79L184 41H198L204 79" fill="#fff2ce"/><path d="M181 52H200M179 39H202M185 30H197" stroke="#a95343" stroke-width="6"/><path d="M0 56L28 40L88 74L0 77" fill="#657480"/>'
 }[k]
 return '<span class="poster"><svg viewBox="0 0 240 126" aria-hidden="true"><rect width="240" height="126" fill="'+(k==='art'?'#e7ba82':'#eda77d')+'"/><path d="M0 44Q40 30 77 46T176 39T250 40V98H0Z" fill="#f7c590"/><circle cx="127" cy="48" r="21" fill="#fff2c7"/>'+s+'</svg></span>'
}
function tiles(){
 return '<div class="tiles">'+Object.entries(shelf).map(([k,v])=>'<button class="tile" data-do="shelf-'+k+'">'+art(k)+'<strong>'+v[0]+'</strong><small>'+(view.access[k]?v[1]:'已收起')+'</small></button>').join('')+'</div>'
}
function poem(w){
 return w?'<div class="work"><h3>《'+esc(w.title)+'》</h3>'+w.lines.map(esc).join('<br>')+'</div>':''
}
function modal(title,html,id=null){
 openedId=id
 $('modalBody').innerHTML='<h2 id="dialog-title">'+esc(title)+'</h2>'+html
 if(!$('modal').open)$('modal').showModal()
 $('modal').scrollTop=0
}
function dismiss(){
 $('modal').close();$('modalBody').replaceChildren();openedId=null
}
$('modal').addEventListener('cancel',e=>{e.preventDefault();dismiss()})
$('modal').querySelector('form').onsubmit=e=>{e.preventDefault();dismiss()}
function showEvent(e){
 if(!e)return
 modal(e.title,'<small>'+exact(e.at)+'　·　'+names[e.kind]+'</small>'+p(e.detail)+poem(e.work)+'<h3>为什么这样选</h3>'+p(e.reason)+(e.sources.length?'<h3>当时翻过的页</h3>'+e.sources.map(s=>'<blockquote><b>'+esc(s.title)+'</b>'+esc(s.text)+'</blockquote>').join('')+'<small>本地合成材料 · 公开手记</small>':''),e.id)
}
function journal(events,n,empty){
 if(!events.length)return '<div class="empty"><h3>'+esc(empty)+'</h3>'+p(view.startedAt===null?'回到首页，开始后才会有第一条手记。':'这里只列出仍在保存、允许展示的记录。')+'</div>'
 return '<ol class="journal">'+events.slice(-n).reverse().map(e=>'<li><button class="entry" data-do="event-'+esc(e.id)+'"><time datetime="'+new Date(e.at).toISOString()+'">'+(day(e.at)===today()?'':md(e.at)+'<br>')+hm(e.at)+'</time><i class="pin '+esc(e.kind)+'"></i><span><strong>'+esc(e.title)+'</strong><span class="desc">'+esc(e.detail)+'</span><em>'+names[e.kind]+'</em><span class="more">'+(e.work?'读作品与原文':e.kind==='rest'?'看看缘由':'看看她为什么选')+' ›</span></span></button></li>').join('')+'</ol>'+(events.length>n?(tab==='home'?go('daily','去看日常手记'):btn('more','再看早一些的记录')):'')
}
function level(label,value){
 return '<div class="level"><span>'+label+'</span><span class="meter"><i style="width:'+Math.max(0,Math.min(100,value))+'%"></i></span><b>'+value+'</b></div>'
}
function levels(){
 return level('余力',view.energy)+Object.entries(view.interests).map(([k,n])=>view.access[k]?level({cat:'猫巷',art:'画室',harbor:'码头'}[k],n):'').join('')
}
function switches(group,opts,value){
 return '<div class="mode">'+Object.entries(opts).map(([k,v])=>'<button class="pill" aria-pressed="'+(value===k)+'" data-do="'+group+'-'+k+'">'+esc(v)+'</button>').join('')+'</div>'
}
function workBox(){
 const e=view.events.findLast(x=>x.work)
 return e?'<div class="card"><span class="eyebrow">最近写下的三行</span>'+poem(e.work)+'<button class="link spaced" data-do="event-'+esc(e.id)+'">从哪两页写起'+icon('arrow')+'</button></div>':''
}
function nextBox(){
 return '<div class="desk">'+head('留着的书签',go('character','看兴趣'))+p(view.pending?view.pending.title:'眼下没有待续的页。下一回也可以先歇着。')+level('余力',view.energy)+'</div>'
}
// Remember only the last time seen here, never a cached copy of the journal.
let lastSeen=0,cutoff=0,through=0,returning=true
function noteVisit(){
 if(!view||document.hidden||!view.startedAt)return
 const stamp=view.events.at(-1)?.at||0
 const storage='fish.life.192.visit.'+view.startedAt
 if(returning){
  returning=false
  try{lastSeen=lastSeen||Number(localStorage.getItem(storage))||0}catch{}
  if(lastSeen&&stamp>lastSeen){cutoff=lastSeen;through=stamp}
 }
 if(stamp>lastSeen){
  lastSeen=stamp
  try{localStorage.setItem(storage,String(stamp))}catch{}
 }
}
function recentReturn(){
 const records=view.events.filter(e=>cutoff&&e.at>cutoff&&e.at<=through)
 if(!records.length)return ''
 const work=records.findLast(e=>e.work),rest=records.filter(e=>e.kind==='rest').length
 const main=records.filter(e=>e.topic),first=main[0],last=main.at(-1)
 const pivot=main.find(e=>e.topic!==first.topic)
 const changed=pivot?'从《'+shelf[first.topic][0]+'》翻到了《'+shelf[pivot.topic][0]+'》。':last?'她翻了《'+shelf[last.topic][0]+'》。':''
 const saved=work?' <button class="link" data-do="event-'+work.id+'">读读《'+esc(work.work.title)+'》'+icon('arrow')+'</button>':''
 return '<div class="note"><strong>回来时多了 '+records.length+' 条可见手记。</strong> '+changed+(rest?'有 '+rest+' 回在休息。':'')+saved+' <button class="link" data-do="seen">收起</button></div>'
}

function home(){
 if(view.startedAt===null)return '<div class="grid"><section>'+head('书桌上的三本小册',go('platform','整理书架'))+'<p class="welcome">小鱼可以顺着一个疑问翻下去，换一本看，也可以合上书休息。<br>点开封面，看看她手边有哪些材料。</p>'+tiles()+'</section><aside class="desk">'+head('第一次来，怎么陪她？')+p('选「15 秒观察」，第一条手记会马上出现。再过一会儿，点开新记录，看看她为什么接着读，或转去做别的事。')+'<div class="note">'+(hosted?'保留启动窗口就能离开网页。回来时再双击 Start.cmd，接着看这一天。':'这个单页要保持打开。想关掉网页再回来，可以用独立运行版。')+'</div>'+go('system','了解计时和保存')+'</aside></div>'
 return '<div class="grid"><section>'+head('最近的手记',go('memory','翻看记忆'))+journal(view.events,6,'暂时没有可见的手记')+'</section><aside>'+nextBox()+(workBox()||'<div class="card">'+head('书桌上的小册',go('platform','整理'))+tiles()+'</div>')+'</aside></div>'
}

const modeName=hosted?'本机独立运行':'单页体验'
const introduction=(title,t)=>'<div class="lead"><div class="eyebrow">肥鱼的一天　/　'+navLabels[tab]+'</div><h2>'+title+'</h2>'+p(t)+'</div>'
const row=(title,detail,button)=>'<div class="row"><div><h3>'+esc(title)+'</h3>'+p(detail)+'</div>'+button+'</div>'
function runControls(){
 const run=view.running,quick=view.pace==='quick',first=view.startedAt===null
 return btn(run?'pause':'start',run?'暂停一会儿':first?(quick?'开始观察':'开始这一天'):'继续这一天','primary',run?'moon':'sun')+
 btn(first&&!quick?'quickstart':'change',quick?'切回 5 分钟':first?'15 秒观察':'改为 15 秒','soft','clock')
}
function section(){
 const events=view.events
 if(tab==='home')return recentReturn()+home()
 if(tab==='daily'){
  const list=events.filter(e=>day(e.at)===(dateFilter==='today'?today():yesterday()))
  const count=kind=>list.filter(e=>e.kind===kind).length
  const summary=list.length?'这一天留下 '+list.length+' 条手记。翻开 '+count('read')+' 页，对照 '+count('compare')+' 次，写了 '+count('make')+' 首小诗，休息 '+count('rest')+' 次。':'这一天没有留下可见的记录。'
  return introduction('她这一天怎么过的',summary)+switches('date',{today:'今天',yesterday:'昨天'},dateFilter)+'<div class="grid" style="padding-top:0"><section>'+journal(list,limit,'这页手记还是空的')+'</section><aside>'+card('这一天的作品',list.some(e=>e.work)?list.filter(e=>e.work).reverse().slice(0,3).map(e=>poem(e.work)+'<button class="link" data-do="event-'+e.id+'">'+hm(e.at)+' · 查看出处</button>').join(''):p('没有留下作品。'))+'<p class="small">按电脑的本地日期整理，最多保留最近 576 条。这里的计数只包括仍可见的手记。</p></aside></div>'
 }
 if(tab==='memory'){
  const list=events.filter(e=>filter==='all'||e.topic===filter||(filter==='works'&&e.work)||(filter==='rest'&&e.kind==='rest'))
  return introduction('从一页翻到另一页','打开手记，可以看到她用过的材料和当时的选择依据。')+switches('filter',{all:'全部',works:'三行诗',cat:'猫巷',art:'画室',harbor:'码头',rest:'休息'},filter)+'<div class="grid" style="padding-top:0"><section>'+journal(list,limit,'这里还没有留下手记')+'</section><aside>'+nextBox()+workBox()+'</aside></div>'
 }
 if(tab==='character')return introduction('大肥鱼','一个知道自己是 AI 的蓝色鲸鱼娘。她有两种形态，共用同一本手记。')+'<div class="pair">'+card('此刻的兴趣',levels()+'<p class="small">这些数字供本地规则做选择。每次翻书、写作或休息，都会影响下一回。</p>')+card('手账上的她',p(portrait?'现在是拟人形态。':'现在是小鲸鱼形态。')+'<div class="actions">'+btn('switchhome','切换形态并回首页','primary','photo')+'</div>')+'</div>'
 if(tab==='platform')return introduction('她可以翻哪些书','这三本小册来自本机。没有连接社交平台，也没有读取真实账号。')+'<div class="card">'+Object.entries(shelf).map(([k,v])=>row(v[0],view.access[k]?v[2]:'这本已收起。重新放回后，从头积累。',view.access[k]?btn('revoke-'+k,'收起','danger'):btn('allow-'+k,'放回书架'))).join('')+'</div><div class="note">收起前会请你确认。收起后，该册的手记、作品、兴趣积累和书签一并移除。若全部收起，她可以什么也不做。</div>'
 if(tab==='model')return introduction('她如何选下一件事','当前使用本地规则。没有调用语言模型、付费接口或在线搜索。')+'<div class="pair">'+card('有时接着读，有时换一本',p('她会比较兴趣、书签、搁了多久、最近是否一直在读同一本，再按余力选择。余力不够时就休息。')+p('点一条手记能看到当时的依据。能回看的只有公开记录。'))+card('三行诗怎样写成',p('书架里有 24 页合成材料。两页对照之后，程序按阅读次数、间隔和余力，从预写的句子里各取一行，组成一首小诗。')+p('素材有限，会重读，也会写出相似的诗。这里还做不到开放式创作或自己上网找新内容。'))+'</div>'
 if(tab==='system')return introduction('这一页的时钟',hosted?'关掉网页后，只要电脑醒着、启动窗口还在，她就能按时继续。双击 Start.cmd 可再打开。':'单页只在打开时计时，浏览器可能让后台标签变慢。关页停止，再次打开后可以继续。')+
 '<div class="pair">'+card(view.running?'时钟正在走':view.startedAt===null?'还没有开始':'时钟已暂停',p('常速每 5 分钟一次，观察模式每 15 秒一次。切换后重新计时，不补写过去的活动。')+'<div class="actions">'+runControls()+'</div>')+
 card('手记存在哪里',p(hosted?'独立版保存在同目录的 local-data 文件夹。请勿分享这个文件夹或带有临时凭据的本机链接。':volatile?'浏览器禁用了本地保存。关闭或刷新页面后，这次记录会丢失。':'保存在当前浏览器对这个文件开放的本地存储中。清理浏览器数据或移动文件，可能无法再读到。')+p('两个版本各自保存，最多各留 576 条。撤回只移除当前版本内相关的活动，不保证磁盘上的旧字节不可恢复。'))+'</div>'+
 (hosted?'<div class="card spaced">'+row('退出本机原型','先暂停、保存，再关闭本机时钟。下次打开时仍为暂停。',btn('stop','保存并退出','danger'))+'</div>':'')
}
function clock(){
 const el=$('clock')
 if(!el||!view)return
 const pace=view.pace==='quick'?'15 秒':'5 分钟',s=Math.max(0,Math.ceil((view.nextAt-Date.now())/1000))
 el.textContent=view.running?(s>0?'下一次选择约在 '+(s>=60?Math.floor(s/60)+' 分 ':'')+(s%60)+' 秒后':'等待时钟更新'):'每 '+pace+' 一次 · '+(view.startedAt===null?'尚未开始':'已暂停')
}
function draw(force=false){
 if(!view||blocked||stopped)return
 const latest=view.events.at(-1)
 const sig=JSON.stringify([tab,cutoff,through,today(),portrait,filter,limit,dateFilter,view.running,view.pace,view.nextAt,view.startedAt,view.access,view.events.length,latest?.id,view.energy])
 if(!force&&sig===lastRender){clock();return}
 lastRender=sig
 if(openedId&&!view.events.some(e=>e.id===openedId))dismiss()
 $('nav').innerHTML=Object.entries(navLabels).map(([k,v])=>'<button data-go="'+k+'" '+(k===tab?'aria-current="page"':'')+'>'+icon(k)+esc(v)+'</button>').join('')
 $('statusText').textContent=view.running?'正在生活':view.startedAt===null?'还没开始':'已暂停'
 $('status').classList.toggle('live',view.running)
 $('q').hidden=portrait;$('p').hidden=!portrait
 $('switch').innerHTML=icon('photo')+(portrait?'小鲸鱼形态':'拟人形态')
 $('cover').hidden=tab!=='home'
 $('date').textContent=fmt(Date.now(),{month:'long',day:'numeric',weekday:'long'})+'　·　小鱼的手账'
 $('headline').textContent=view.startedAt===null?'今天，先翻哪一页？':!view.running?'书签留在这里。':!latest?'把这一页留白。':({read:'刚翻开一页。',compare:'两页之间，有点不同。',make:'刚写下三行。',rest:'歇一会儿也好。'})[latest.kind]
 $('intro').textContent=view.startedAt===null?'三本小册，一段留给自己的时间。你不在的时候，小鱼也有自己的事可以做。':latest?exact(latest.at)+'　'+latest.title+'。'+(view.running?(view.pending?'有一件事还没做完。':''):'等你按下继续。'):'这里暂时没有可见的手记。'
 $('controls').innerHTML=runControls()
 $('strip').innerHTML='<span>'+icon('leaf')+modeName+' · 本地规则</span><span>'+icon('clock')+'<span id="clock"></span></span>'
 $('content').innerHTML=section()
 clock()
}

function notice(message=''){
 $('notice').hidden=!message;$('notice').textContent=message
}
function halt(message){
 blocked=true;dismiss();view=null
 $('status').classList.remove('live');$('statusText').textContent=stopped?'已退出':'无法连接'
 $('cover').hidden=true
 for(const id of ['strip','controls','content','nav','intro','headline'])$(id).replaceChildren()
 notice(message)
}
async function api(path,body){
 if(!/^[\w-]{43}$/.test(token))throw Error('missing session')
 const headers={Authorization:'Bearer '+token}
 if(body)headers['Content-Type']='application/json'
 const r=await fetch('/api/'+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4500)})
 if(!r.ok)throw Error('local session')
 return r.json()
}
let stored=false
function readLocal(){
 if(!volatile){
  let text
  try{text=localStorage.getItem(key)}catch(err){
   if(stored)throw err
   volatile=true
  }
  if(text!==null&&!volatile){stored=true;return JSON.parse(text)}
  if(stored)throw Error('saved state removed')
 }
 return localState||Life.createLife(Date.now())
}
function saveLocal(s){
 if(!volatile){
  const text=JSON.stringify(s)
  try{
   localStorage.setItem(key,text)
   stored=true
   if(localStorage.getItem(key)!==text)throw Error('save mismatch')
  }catch(err){
   if(stored)throw err
   volatile=true
  }
 }
 localState=s
 if(volatile)notice('浏览器无法访问存档。当前是临时体验，不会更改旧存档，关闭或刷新后本次记录会丢失。')
}
function applyLocal(actions,tick,opening){
 let s=readLocal()
 if(opening&&s.running)s=Life.commandLife(s,{type:'pause'},Date.now())
 for(const act of actions)s=Life.commandLife(s,act,Date.now())
 if(tick)s=Life.advanceLife(s,Date.now())
 const fresh=Life.viewLife(s)
 if(opening||actions.length||tick)saveLocal(s)
 else localState=s
 return fresh
}
async function sync(actions=[],opening=false,tick=false){
 if(stopped||closed||blocked)return
 if(working&&actions.length===0)return
 if(working&&activeTask>0)return
 const id=++requestId
 working=true
 if(actions.length)activeTask=id
 try{
  let result
  if(hosted){
   if(!actions.length)result=await api('view')
   for(const act of actions){
    if(act.type==='stop'){await api('stop',{});stopped=true;halt('手记已保存，本机时钟已停止。下次双击 Start.cmd 可以继续。');return}
    result=await api('act',act)
   }
  }else{
   const run=()=>closed?null:applyLocal(actions,tick,opening)
   result=navigator.locks?.request?await navigator.locks.request(key,run):run()
  }
  if(id!==requestId||closed||!result)return
  view=result;noteVisit();draw()
 }catch{
  if(id===requestId)halt(hosted?'无法读取本机时钟。请重新双击 Start.cmd 打开有效页面。已隐藏过期内容。':actions.some(a=>a.type==='access'&&!a.enabled)?'撤回未能确认保存。旧记录可能仍在，请检查浏览器存储空间和权限后刷新重试。':'无法确认单页存档，已停止计时。请检查浏览器存储空间和权限后刷新重试。')
 }finally{
  if(id===requestId)working=false
  if(id===activeTask)activeTask=0
 }
}
let requestId=0
function navigate(k){
 if(!Object.hasOwn(navLabels,k)||blocked||!view)return
 tab=k;limit=20;filter='all';dateFilter='today';dismiss();draw(true);window.scrollTo(0,0)
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button')
 if(!b||blocked||!view)return
 if(b.dataset.go)return navigate(b.dataset.go)
 const action=b.dataset.do
 if(!action)return
 const [type,arg]=action.split('-')
 if(action==='switch'||action==='switchhome'){
  portrait=!portrait
  try{localStorage.setItem(formKey,portrait?'p':'q')}catch{}
  if(action==='switchhome')navigate('home')
  else draw(true)
 }else if(type==='event')showEvent(view.events.find(x=>x.id===action.slice(6)))
 else if(type==='shelf')modal(shelf[arg][0],art(arg)+p(view.access[arg]?shelf[arg][2]:'这本小册已经收起。')+'<p class="small">这是一册合成材料。翻看封面不会替小鱼做选择。</p><div class="actions">'+go('platform','去整理书架')+'</div>')
 else if(type==='filter'||type==='date'){
  if(type==='filter')filter=arg
  else dateFilter=arg
  limit=20;draw(true)
 }else if(action==='seen'){cutoff=0;draw(true)}
 else if(action==='more'){limit+=20;draw(true)}
 else if(action==='pause'||action==='start')await sync([{type:action}])
 else if(action==='quickstart')await sync([{type:'pace',value:'quick'},{type:'start'}])
 else if(action==='change')await sync([{type:'pace',value:view.pace==='normal'?'quick':'normal'}])
 else if(type==='revoke')modal('收起《'+shelf[arg][0]+'》？',p('这会移除这本册子相关的所有手记、作品、书签和兴趣积累。以后放回也无法恢复这些记录。')+'<div class="actions">'+btn('cancel','先留着')+btn('clear-'+arg,'确认收起并移除','danger')+'</div>')
 else if(type==='allow'||type==='clear'){dismiss();await sync([{type:'access',topic:arg,enabled:type==='allow'}])}
 else if(action==='stop'&&hosted)modal('结束这次运行？',p('时钟会暂停，已留下的手记将保存在本机。')+'<div class="actions">'+btn('cancel','取消')+btn('exit','保存并退出','danger')+'</div>')
 else if(action==='exit'&&hosted){dismiss();await sync([{type:'stop'}])}
 else if(action==='cancel')dismiss()
})
window.addEventListener('pagehide',()=>{
 closed=true
 if(releasePage){releasePage();releasePage=null}
 if(!hosted&&!blocked&&localState){
  try{const latest=readLocal();if(latest.running)saveLocal(Life.commandLife(latest,{type:'pause'},Date.now()))}catch{}
 }
})
window.addEventListener('pageshow',()=>{if(closed){closed=false;returning=true;openPage()}})
window.addEventListener('storage',e=>{if(!hosted&&e.key===key&&!volatile)sync()})
document.addEventListener('visibilitychange',()=>{if(document.hidden)returning=true;else if(view)sync()})
let pollAt=0
setInterval(()=>{
 if(!view||closed||blocked||stopped)return
 const now=Date.now()
 if(hosted&&now>=pollAt){pollAt=now+(document.hidden?10000:2000);sync()}
 else if(!hosted&&view.running&&now>=view.nextAt)sync([],false,true)
 else draw()
},500)
let releasePage=null
async function openPage(){
 if(hosted||!navigator.locks?.request)return sync([],true)
 try{
  await navigator.locks.request(key+'.open.'+location.pathname,{ifAvailable:true},async lock=>{
   if(closed)return
   if(!lock){halt('这份单页已经打开。请回到原来的标签页，或关闭它后刷新这里。');return}
   const lifetime=new Promise(resolve=>{releasePage=resolve})
   await sync([],true)
   if(!closed&&!blocked)await lifetime
  })
 }catch{halt('浏览器无法锁定这份存档。请关闭重复标签后刷新重试。')}
}
openPage()
