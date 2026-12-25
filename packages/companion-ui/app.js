// Companion prototype. All data is synthetic and exists only while this page is open.
const $=q=>document.querySelector(q)
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const paths={
 home:'M3 10 12 3l9 7v10H3V10ZM9 20v-7h6v7',memory:'M12 5C9 3 5 3 2 4v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-4-1-7-1-10 1v15',
 character:'M20 21a8 8 0 0 0-16 0M17 8a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
 daily:'M4 5h16a1 1 0 0 1 1 1v14H3V6a1 1 0 0 1 1-1Zm3-3v5m10-5v5M3 10h18M7 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
 platform:'M12 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM10 8l-3 7m7-7 3 7m-8 3h6',
 model:'m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 20V12l9-5m-9 5L3 7',system:'M3 6h5m4 0h9M3 18h11m4 0h3M3 12h10m4 0h4M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm5 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm1 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
 arrow:'m9 6 6 6-6 6',go:'M4 12h16m-6-6 6 6-6 6',back:'m15 6-6 6 6 6',search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6',star:'m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2Z',
 pen:'m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4',heart:'M20 5c-3-3-6-2-8 1-3-3-6-4-9-1-5 6 3 12 9 16 6-4 13-11 8-16Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-5-10v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 pin:'M6 3h12v18l-6-4-6 4Z',check:'m4 12 5 5 11-11',close:'m6 6 12 12M18 6 6 18',plus:'M4 12h16M12 4v16',menu:'M3 6h18M3 12h18M3 18h18',
 chat:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM8 10h.1m4 0h.1m4 0h.1',
 moon:'M19 15a8 8 0 0 1-10-11A9 9 0 1 0 20 15Z',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2',
 restore:'M3 10a9 9 0 1 1 2 7M3 4v6h6',photo:'M3 5h18v14H3V5Zm0 12 6-6 5 5 3-3 4 4M16 9h.1',
 leaf:'M4 21Q6 14 14 10M6 17C2 5 14 7 20 3c0 14-6 18-14 14Z',people:'M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a4 4 0 0 1 0 7m1 3a5 5 0 0 1 5 5'
}
const ic=(n,size=19)=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[n]}"/></svg>`
const btn=(a,label,cls='',aria='')=>`<button type="button" class="${cls}" data-do="${esc(a)}" ${aria?'aria-label="'+esc(aria)+'"':''}>${label}</button>`
const tag=(s,t='')=>`<span class="tag ${t}">${esc(s)}</span>`
const go=(a,s)=>btn(a,esc(s)+ic('go',16),'textlink')
const panel=(s,body,tools='')=>`<section class="box"><div class="line"><h2>${s}</h2>${tools}</div>${body}</section>`
const note=s=>`<div class="note">${ic('star',15)}<span>${esc(s)}</span></div>`
const empty=s=>`<p class="empty">${esc(s)}</p>`
const father=sample.family
const nav={
 home:['首页'],memory:['记忆','记忆内容','人物与关系','检索测试','周记','存档与备份'],
 character:['角色','人格卡','成长','说话习惯','世界书','群设定'],
 daily:['日常','日记','最近动态','主动开口','日程','表情包','学到的说法'],
 platform:['平台','总览','QQ','微信','抖音','贴吧','B站'],
 model:['模型','功能分配','语音与视觉','用量','联网搜索'],
 system:['系统','接入检查','界面','原型说明']
}
const subs=Object.fromEntries(Object.keys(nav).map(k=>[k,1]))
let page='home',day=24,scope='全部',query='',person='',recallScope='私聊',lastSearch='自助',disposePanel,customURL=''
const original={
 memories:[
 [1,'周六去吃自助，想试试那家的烤肉','约定',father,'私聊','12 月 24 日  ·  17:26','这周六去吃自助，我想去试试那家烤肉。',24,true],
 [2,'喜欢傍晚的天空，尤其是橘粉色的晚霞','偏好',father,'私聊','12 月 23 日  ·  18:02','还是最喜欢这种橘粉色的天。',23,true],
 [3,'小满最近在给小猫找一只合适的纸箱','近况','小满','群聊','12 月 24 日  ·  15:18','给它买了猫窝也不睡，还是去找个纸箱吧。',24,false],
 [4,'阿远在学画画，最喜欢用蓝紫色','偏好','阿远','群聊','12 月 22 日  ·  20:05','我这周开始学画画了，蓝紫色最好看。',22,false],
 [5,'下雨时喜欢一边听雨一边看推理小说','偏好',father,'私聊','12 月 21 日  ·  21:10','下雨天我就爱听着雨声看推理。',21,false],
 [6,'想把拍过的晚霞做成一本小相册','约定',father,'私聊','12 月 20 日  ·  18:30','把这些晚霞印出来做成相册应该挺好看的。',20,false]
 ].map(([id,title,type,who,space,date,source,d,pin])=>({id,title,type,who,space,date,source,d,pin,changes:[],forgotten:false})),
 diary:{
 20:['想留住的颜色','相册第一页该放什么呢？那张橘子汽水一样的天空，我投它一票。','温柔',[6]],
 21:['雨落了一晚上','窗台上的雨声特别密。说到推理小说，我又忍不住先猜结局了。','安静',[5]],
 22:['新买的颜料','今天聊起了颜色。蓝紫色像天快黑的时候，怎么调都差一点点。','好奇',[4]],
 23:['把窗外拍下来','傍晚的云是橘粉色的。还没想好配什么字，就已经想发给你看了。','雀跃',[2]],
 24:['今天的小事','刚才的天跟橘子汽水一个颜色。本来只想画一小块，画着画着，快把整页都涂满了。\n\n突然想起来，'+father+'说周六要去吃自助。等他吃完再问问，那家烤肉到底怎么样。','开心',[1,3]]
 },
 profile:'有时候话很多，有时候懒得打字。遇到好笑的事会笑，没听懂就问，理解错了也会自然地改口。很喜欢与熟悉的人拌嘴，也听得出什么时候对方在认真说话。',
 bond:'要记住，你的'+father+'很爱你，你也很爱他。',
 habits:'不必每次都接着提问。想讲的时候就多讲几句，也可以只回一个表情。',
 lore:'窗边有一本没写完的手账，夹着几张黄昏的照片。',
 tasks:[['周六晚饭后','问问那家烤肉怎么样',false],['有空的时候','整理这周喜欢的插画',true]],
 mood:'开心',growth:['待看看','待看看'],phrase:'这也行啊',media:['忍住不笑','有点委屈','好耶','疑惑'],hidden:[],settings:{follow:true,share:false,group:false,voice:false,vision:true,web:false},services:['对话模型 A','对话模型 A','本地规则','未分配']
}
let state=structuredClone(original)
const live=()=>state.memories.filter(m=>!m.forgotten)
const get=id=>state.memories.find(m=>m.id===Number(id))
const tabs=()=>nav[page].slice(1).map((name,i)=>btn('tab:'+page+':'+(i+1),name,subs[page]===i+1?'picked':'')).join('')
function shell(){
 $('#side').innerHTML=`<div class="brand"><span class="sign">${ic('star',21)}<i></i></span>Agent Soul</div>
 <button class="profile" data-do="tab:character:1"><span class="avatar"></span><span><strong>肥鱼</strong><small>查看角色</small></span>${ic('arrow',15)}</button>
 <nav aria-label="主要栏目">${Object.entries(nav).map(([key,[title]])=>btn('nav:'+key,ic(key)+'<span>'+title+'</span>',page===key?'current':'')).join('')}</nav>
 <footer>${btn('about',ic('star',16)+' 离线原型 · 158.1','footlink')}<small>示例资料，不连接真实账号</small></footer>`
 $('#bar').innerHTML=btn('menu',ic('menu'),'mobile','打开菜单')+`<strong>${nav[page][0]}</strong><span class="crumb">${page==='home'?'':ic('arrow',14)+nav[page][subs[page]]}</span><div class="space"></div>`+btn('search',ic('search',17)+'<span>搜索记忆、人物和日记</span><kbd>Ctrl K</kbd>','quick','搜索全部')+btn('about','<i></i> 离线演示','demo')
}
function timeline(){
 const items=[['17:26','heart','记下了一个约定',get(1).title,'mem:1','coral'],['15:18','chat','群里聊起了猫咪',get(3).title,'who:小满','lav'],['11:40','leaf','收藏了一篇插画分享','想试试用铅笔画夕阳。','tab:daily:2','green']]
 return '<div class="timeline">'+items.filter((_,i)=>!i? !get(1).forgotten:i===1?!get(3).forgotten:true).map(([at,key,title,desc,act,color])=>btn(act,`<time>${at}</time><span class="badge ${color}">${ic(key,17)}</span><span class="copy"><b>${title}</b><small>${esc(desc)}</small></span>${ic('arrow',15)}`,'event')).join('')+'</div>'
}
function home(){
 const today=state.diary[24]
 return `<div class="cover"><div class="daymark">${ic('sun',18)} 12 月 24 日　星期四 </div><h1>肥鱼的一天 <em>✦</em></h1><p>${esc(father)}，快看窗外！<br>今天的晚霞好像橘子汽水啊。</p><div class="coverActions">${btn('date:24',ic('memory',17)+' 读今天的日记','primary')}${btn('mood',ic('heart',16)+esc(state.mood),'mood')}</div><button type="button" class="coverEdit" data-bg-open data-do="portrait" aria-haspopup="dialog" aria-label="选择背景">${ic('photo',16)}<span>换背景</span></button></div>
 <div class="duo">${panel('今天的足迹',timeline(),go('tab:daily:2','全部动态'))}
 <section class="paper"><div class="line"><h2>${ic('pen',18)} 日记一角</h2><span>12 / 24</span></div><div class="papertext">${esc(today[1].split('\n')[0])}</div><div class="journal-links">${go('date:24','翻开这一天')}${go('book:sources','原话与影响预览')}</div></section></div>
 <section class="recent"><div class="line"><h2>记在心里的事</h2>${go('tab:memory:1','查看记忆')}</div>
 <div class="tiles">${live().slice().sort((a,b)=>Number(b.pin)-Number(a.pin)).slice(0,3).map((m,i)=>btn('mem:'+m.id,`<span class="line">${tag(m.type,['coral','lav','green'][i])}${ic(m.pin?'pin':'arrow',16)}</span><strong>${esc(m.title)}</strong><small>${esc(m.who)} · ${m.space} · ${esc(m.date.split('  ')[0])}</small>`,'tile')).join('')||empty('暂时没有可见的记忆。')}</div></section>`
}

const row=(title,sub,act='',tail='',key='')=>{
 const s=(key?'<span class="badge lav">'+ic(key,17)+'</span>':'')+'<span class="copy"><b>'+esc(title)+'</b><small>'+esc(sub)+'</small></span>'+tail+(act?ic('arrow',16):'')
 return act?btn(act,s,'item'):'<div class="item">'+s+'</div>'
}
const mrow=m=>row(m.title,m.who+' · '+m.space+' · '+m.date,'mem:'+m.id,tag(m.type,m.space==='群聊'?'green':'lav'),m.pin?'pin':'memory')
const pre=(s)=>'<p class="prose">'+esc(s)+'</p>'
const change=(k,label,desc)=>row(label,desc,'toggle:'+k,`<span class="switch ${state.settings[k]?'on':''}">${state.settings[k]?'开':'关'}</span>`)
const weeks=['日','一','二','三','四','五','六']
const memoryList=()=>live().filter(m=>(scope==='全部'||scope===m.space||scope==='置顶'&&m.pin)&&(!person||m.who===person)&&(!query||[m.title,m.who,m.type,...(m.changes.length?[]:[m.source])].join(' ').includes(query)))
const bookLink=(tab,label)=>btn('book:'+tab,
 '<span>'+ic('memory',17)+esc(label)+'</span><small>薄荷日记 · 独立只读示例</small>'+ic('arrow',15),'source-link')
// Use the same bundled panel as System. Only its dialog is shown here, so
// closing a preview leaves the caller's day, filters and scroll position intact.
function openBook(tab){
 const root=document.createElement('div')
 root.className='book-only'
 document.body.append(root)
 const dispose=mountRuntime(root)
 const book=root.querySelector('dialog.as-book')
 book.addEventListener('close',()=>{dispose();root.remove()},{once:true})
 root.querySelector('[data-act=notebook]').click()
 if(tab!=='diary')book.querySelector('[data-tab="'+tab+'"]').click()
}
function memoryResults(){return memoryList().map(mrow).join('')||empty('没有匹配的记忆，试试别的关键词。')}
function memory(){
 switch(subs.memory){
 case 1:return panel('记忆内容',`${bookLink('sources','原话与影响预览')}<div class="filters"><label class="search">${ic('search',17)}<input aria-label="搜索记忆" id="filter" placeholder="搜索当前内容或人物" value="${esc(query)}"></label><div class="pills">${['全部','私聊','群聊','置顶'].map(s=>btn('scope:'+s,s,scope===s?'picked':'')).join('')}</div></div>${person?btn('clearPerson',esc(person)+ic('close',15),'tint'):''}<div id="results">${memoryResults()}</div>`,btn('add',ic('plus',16)+'新增记忆','primary'))+note('选择一条记忆可查看出处、纠正内容或移入已遗忘。所有操作只影响当前演示。')
 case 2:return panel('人物与关系',bookLink('people','查看已审核的人物印象')+people().map(p=>row(p.name,p.role+' · '+p.scope,'who:'+p.name,tag(p.count+' 条记忆'),'people')).join(''))+note('私聊与每个群分开查看。这里展示的群友和经历均为虚构样例，未从 QQ 导入。')+buttons(go('storyPreview','群里的趣事，能说给你听吗？'))
 case 3:return panel('检索测试',pre('用同一句话切换场景，看看哪些记忆可以用在这次聊天里。')+`<form id="recall" class="filters"><label class="search">${ic('search',17)}<input id="recallQuery" aria-label="检索词" maxlength="50" value="${esc(lastSearch)}" required></label><button class="primary">试一下</button></form><div class="pills">${['私聊','群聊'].map(s=>btn('recall:'+s,s,recallScope===s?'picked':'')).join('')}</div>`+recallResults()+note('本页只做样例关键词匹配，展示可见范围。运行插件里的群聊前文、印象和跨场合分享各有独立授权，默认都关闭。'))
 case 4:return panel('这周的小事',pre('12 月 20 日 — 12 月 24 日')+Object.entries(state.diary).reverse().map(([d,r])=>row('12 月 '+d+' 日　'+r[0],r[1].split('\n')[0],'date:'+d,tag(r[2],'coral'))).join(''))
 case 5:return panel('已遗忘',state.memories.filter(m=>m.forgotten).map(m=>row(m.title,'已从检索与记忆列表中移除','restore:'+m.id,tag('恢复'))).join('')||empty('还没有移入这里的样例记忆。'))+panel('备份与恢复',note('导出只包含本页的示例与临时改动，不会访问真实数据库。恢复会替换当前页面的演示内容。')+buttons(btn('backup','导出演示副本','tint'),btn('import','导入副本','plain')))
 }
}
function people(){
 return [[father,'家人','QQ 私聊'],['小满','群友','周末闲聊群'],['阿远','群友','周末闲聊群']].map(([name,role,scope])=>({name,role,scope,count:live().filter(m=>m.who===name).length}))
}
function recallResults(){
 const matches=live().filter(m=>m.space===recallScope&&m.title.includes(lastSearch)&&(recallScope==='私聊'||state.settings.group))
 if(recallScope==='群聊'&&!state.settings.group)return '<div class="minor"><strong>群聊可用 · 0 条</strong></div>'+note('群内回忆尚未开启。即使开启，群里也无法检索私聊记忆。')+buttons(go('tab:character:5','查看示例群设定'))
 return '<div class="line minor"><strong>'+esc(recallScope)+'可用 · '+matches.length+' 条</strong></div>'+(matches.map(mrow).join('')||empty('这个场景没有可用的匹配。'))
}
const buttons=(...b)=>'<div class="buttons">'+b.join('')+'</div>'
function cardtext(key,label){return panel(label,pre(state[key]),btn('edit:'+key,ic('pen',15)+'编辑','plain'))}
function character(){
 switch(subs.character){
 case 1:return `<div class="profileHead"><span class="avatar"></span><div class="copy"><h2>肥鱼</h2><small>在 Q 版和拟人版之间切换，头像会一起更新。</small></div>${btn('portrait',ic('photo',16)+'选择背景','plain')}</div>`+cardtext('profile','她的性格')+cardtext('bond','私下的相处方式')+note('群聊只使用公开角色描述，不会带入私人关系卡。')
 case 2:return panel('成长记录',pre('这些是等待你确认的观察，采纳后才加入演示里的说话习惯。')+['有人在认真倾诉时，先听他说完。','看到好玩的东西可以先收着，不用每次都立刻分享。'].map((x,i)=>row(x,'来自示例日记 · 12 月 '+(24-i)+' 日',state.growth[i]==='待看看'?'grow:'+i:'',tag(state.growth[i],'green'),'leaf')).join(''))+go('tab:character:3','查看现在的说话习惯')
 case 3:return cardtext('habits','说话习惯')+panel('两种相处方式',row('熟悉的人','允许接梗、停顿，也可以只回一个表情。')+row('刚刚认识的人','从当前话题聊起，不假设对方的经历。'))
 case 4:return cardtext('lore','世界书')+note('这里只记录创作背景，不当作现实里发生过的事。')
 case 5:return panel('周末闲聊群',row('回应范围','只有明确提到她时才回应。','',tag('示例群','green'))+change('group','查看群内已复核的经历','仅模拟群内使用，不带到私聊。')+row('私聊关系卡','不可用于群聊。','',tag('隔离','lav')))+note('演示设置不会修改真实群权限。群内回忆与跨场合分享分开授权。')+buttons(go('tab:memory:3','试试群聊检索'),go('storyPreview','看看她能不能告诉你'))
 }
}
function diary(){
 const e=state.diary[day],days=Object.keys(state.diary).map(Number)
 return `<div class="journal"><aside class="calendar box"><div class="line"><h2>2026 年 12 月</h2>${btn('date:24','今天','tint')}</div><div class="days">${weeks.map(w=>'<small>'+w+'</small>').join('')}<i></i><i></i>${Array.from({length:31},(_,i)=>btn('date:'+(i+1),i+1,(day===i+1?'selected ':'')+(days.includes(i+1)?'written':''),'12 月 '+(i+1)+' 日')).join('')}</div><small>带圆点的日期有日记</small>${bookLink('diary','查看已审核的日记')}</aside><section class="box entry"><div class="line"><span>12 月 ${day} 日　星期${weeks[(day+1)%7]}</span>${e?tag(e[2],'coral'):''}</div>
 ${e?'<h2>'+esc(e[0])+'</h2>'+pre(e[1])+'<div class="minor"><b>相关记忆</b></div>'+(e[3].map(get).filter(m=>m&&!m.forgotten).map(mrow).join('')||empty('暂无可见记忆。')):empty('这天还没有留下日记。')}${buttons(btn('write',ic('pen',16)+(e?'编辑日记':'写一篇日记'),'tint'),go('tab:memory:4','本周回顾'))}</section></div>`
}
const stickers=['( ˶˙ᵕ˙˶ )','(｡•́︿•̀｡)','٩(ˊᗜˋ*)و','(・・？)']
function daily(){
 switch(subs.daily){
 case 1:return diary()
 case 2:return panel('今天的足迹',timeline())+panel('收藏的见闻',row('一支铅笔也能画出落日','B站 · 手绘作品 · 只保留感兴趣的部分','story:0',tag('待看看','lav'),'leaf')+row('小猫为什么总爱挤纸箱','贴吧 · 养猫日常 · 公开话题','story:1',tag('待看看','green'),'chat'))+note('原型采用虚构见闻，外部插件没有运行。收藏不会自动转成私人记忆。')
 case 3:return panel('什么时候想找你',change('follow','聊到一半停下来','有话还没说完才考虑跟进。说了要休息就不追问。')+change('share','把有趣的事留给你','仅演示偏好选择。分享前还要核对来源、时机和许可。')+go('tab:daily:4','查看还惦记的事'))+panel('预览',pre(state.settings.follow?'聊到一半突然没了下文，过一会儿她可能会问一句「人呢？」':'不会因为短暂的沉默主动追问。')+pre(state.settings.share?'碰到喜欢的内容可以先收藏，等话题合适再聊。':'主动分享已暂停。'))
 case 4:return panel('还惦记的事',state.tasks.map(([when,t,ok],i)=>row(t,when,'task:'+i,tag(ok?'已完成':'待跟进',ok?'green':'lav'),ok?'check':'clock')).join('')||empty('暂时没有安排。'),btn('newtask',ic('plus',15)+'新增','primary'))+note('点击事项切换完成状态。它只改变演示清单，不会创建定时发送任务。')
 case 5:return panel('表情包复核',`<div class="stickers">${state.media.map((t,i)=>btn('sticker:'+i,`<span class="face">${stickers[i]}</span><b>${esc(t)}</b><small>${state.hidden.includes(i)?'暂不使用':'可用 · 修改含义'}</small>`,state.hidden.includes(i)?'faded':'')).join('')}</div>`)+note('这里用四个颜文字演示纠正与停用。未导入你的私人图库。')
 case 6:return cardtext('phrase','最近学到的说法')+panel('使用场合',pre('适合朋友之间轻松接梗。有人在认真讲自己的事时，先听对方说完。'))
 }
}

const channels=[
  ['QQ','待实机核对','已在隔离环境验证 OneBot HTTP 和正向 WebSocket 两种入口。','私聊、明确提及、撤回和重启去重已做模拟验证。主人私聊的引用、图片和语音识别默认关闭。','仍需核对实际消息桥、唯一收发方、回执和媒体服务。群聊上下文、印象、分享和主动转述须分别授权。'],
 ['微信','旧通道待迁移','旧插件留有微信消息入口和回复通道。','可研究独立适配，尚未在 Agent Soul 完成联调。','旧版会把微信私聊直接并入 QQ 主人会话。这里要求另行确认身份，默认分开。'],
 ['抖音','独立插件待接入','本机有抖音浏览插件，已完成公开视频候选的离线转换。','仅接收外部工具已经提供的公开视频摘要，不启动浏览器。','私信、转发、评论和代发均未接入。'],
 ['贴吧','独立插件待接入','本机有贴吧只读插件，已完成公开主题候选的离线转换。','只选取复核过的主题条目，保留必要的来源信息。','不保存整页、楼层和账号信息，不执行发帖。'],
 ['B站','旧通道待迁移','旧插件里有浏览和私信代码，已完成公开视频候选的离线转换。','可使用外部服务返回的推荐、热门或搜索条目。','登录、私信、发图文和会话映射需分别交接。']
]
function platform(){
 if(subs.platform===1)return panel('软件接入',channels.map(([name,status,intro],i)=>row(name,intro,'tab:platform:'+(i+2),tag(status,i===0?'green':'lav'),'platform')).join(''))+note('这里展示代码盘点结果，未检测登录状态。演示不连接任何平台，也不会更改你当前的聊天。')
 const [name,status,intro,scope,limit]=channels[subs.platform-2]
 return panel(name,pre(intro)+row('已具备',scope)+row('仍需处理',limit)+row('本页对外操作','没有连接外部账号，不会自动发信或执行平台操作。','',tag('关闭','green')),tag(status,'lav'))+
 (subs.platform>3?panel('公开见闻预览',pre('外部插件提供公开条目 → 核对授权与来源 → 选出待复核的见闻。')+go('example:'+subs.platform,'查看这个平台的样例')):panel('会话边界',row('跨平台身份','不按相同昵称、号码或本机登录自动认定为同一个人。')+go('tab:memory:3','对照私聊与群聊的检索范围')))
}
function model(){
 switch(subs.model){
 case 1:return panel('按用途选择', ['日常对话','反思整理','表达筛选','语音合成'].map((x,i)=>row(x,state.services[i],'service:'+i,tag('演示'),'model')).join(''))+note('此处的选项只演示分配方式。不会读取模型地址、凭证或调用外部服务。')
 case 2:return panel('语音与视觉',change('voice','语音偏好','宿主未提供语音服务时，继续用文字回复。')+change('vision','图片理解','这里只演示设置，未上传图片。')+go('tab:daily:5','管理表情含义'))
 case 3:return panel('今日用量示例',`<div class="usage"><strong>12,400</strong> / 50,000 tokens<progress max="50000" value="12400"></progress></div>`+row('对话','9,600 tokens')+row('反思与整理','2,800 tokens')+go('tab:system:1','查看预算规则'))
 case 4:return panel('联网搜索',change('web','允许搜索公开信息','只更改样例开关，本页始终离线。')+go('tab:platform:1','查看平台来源'))
 }
}
function system(){
 switch(subs.system){
 case 1:return '<div id="runtime"></div>'
 case 2:return panel('界面',row('首页背景','内置 Q 版和拟人版，也可临时预览本机图片。','portrait','','photo')+row('恢复演示','恢复内置样例，保留已选的内置背景。','reset','','restore'))
 case 3:return panel('关于这次预览',pre('Agent Soul 158.1 · 肥鱼的一天')+pre('首页和六组栏目沿用 150 的设计。这里的日记、人物、平台和用量都是虚构示例，不连接真实账号。系统里的接入检查使用 158 的模块面板。')+pre('“原话与影响预览”单独使用一组只读的薄荷日记样例。编辑、遗忘和恢复只改变当前页面的练习内容，不会改动这组样例。')+pre('刷新或关闭页面后只保留内置背景选择。可以从记忆页导出演示副本，之后再导入。角色配图不包含在副本内。')+go('tab:memory:5','打开存档与备份'))
 }
}
function draw(top=false){
 if(disposePanel){disposePanel();disposePanel=null}
 shell()
 $('#page').innerHTML=(page==='home'?'':`<div class="heading"><h1>${nav[page][0]}</h1><div class="tabs">${tabs()}</div></div>`)+({home,memory,character,daily,platform,model,system})[page]()
 if($('#runtime'))disposePanel=mountRuntime($('#runtime'))
 if(top)window.scrollTo({top:0,behavior:'instant'})
}
function navTo(key,sub){
 page=key
 if(sub)subs[key]=Number(sub)
 document.body.classList.remove('open')
 if($('#dialog').open)$('#dialog').close()
 draw(true)
}
const dialog=$('#dialog')
function modal(title,contents){
 $('#toast').textContent=''
 dialog.innerHTML=`<div class="line"><h2 id="dialogTitle">${esc(title)}</h2>${btn('close',ic('close'),'icon','关闭')}</div>${contents}`
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
let toastTimer
function toast(text){const el=$('#toast');el.textContent=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.textContent='',2400)}
function done(text){dialog.close();draw();if(text)toast(text)}
function form(title,fields,callback,label='保存更改'){
 const input=fields.map(([name,v,mode='text',len=120])=>`<label>${esc(name)}${mode==='area'?' <textarea maxlength="'+len+'" required>'+esc(v)+'</textarea>':'<input maxlength="'+len+'" required value="'+esc(v)+'">'}</label>`).join('')
 modal(title,`<form id="editForm">${input}<div class="buttons end">${btn('close','取消','plain')}<button class="primary">${label}</button></div></form>`)
 const f=$('#editForm')
 f.onsubmit=e=>{e.preventDefault();const vals=Array.from(f.querySelectorAll('input,textarea'),el=>el.value.trim());if(vals.some(v=>!v))return toast('请填写完整内容。');callback(...vals)}
 f.querySelector('input,textarea')?.focus()
}
function openMemory(id){
 const m=get(id);if(!m||m.forgotten)return
 modal('记忆详情',`<div class="meta">${tag(m.space,'lav')}${tag(m.type,'green')}${esc(m.date)}</div><h3>${esc(m.title)}</h3><blockquote>“${esc(m.source)}”</blockquote>
 ${row('关联人物',m.who,'who:'+m.who,'','people')}${row('当天的日记','12 月 '+m.d+' 日','date:'+m.d,'','memory')}
 ${m.changes.length?'<details><summary>修订历史 · '+m.changes.length+'</summary>'+m.changes.map(x=>pre(x)).join('')+'</details>':''}
 ${buttons(btn('fix:'+id,ic('pen',15)+'纠正','primary'),btn('pin:'+id,m.pin?'取消置顶':'置顶','plain'),btn('forget:'+id,'遗忘','danger'))}`)
}
function find(s){
 const hits=[...live().filter(m=>[m.title,m.who,...(m.changes.length?[]:[m.source])].some(x=>x.includes(s))).map(m=>[m.title,'记忆','mem:'+m.id]),...people().filter(p=>p.name.includes(s)).map(p=>[p.name,'人物','who:'+p.name]),...Object.entries(state.diary).filter(([,e])=>e[0].includes(s)||e[1].includes(s)).map(([d,e])=>[e[0],'日记 · 12 月 '+d+' 日','date:'+d])]
 return hits.map(([title,label,a])=>row(title,label,a)).join('')||empty('没有匹配结果。')
}
function search(){
 modal('搜索',`<label class="search">${ic('search',18)}<input id="global" aria-label="关键词" placeholder="输入记忆、人物或日记关键词"></label><div id="matches">${find('')}</div>`)
 $('#global').focus()
 $('#global').oninput=e=>$('#matches').innerHTML=find(e.target.value.trim())
}
function setImage(url=''){
 if(customURL)URL.revokeObjectURL(customURL)
 customURL=url
 document.documentElement.style.setProperty('--portrait',url?'url("'+url+'")':'none')
 document.body.classList.toggle('custom',!!url)
}
function chooseImage(){
 const input=$('#picture')
 input.value=''
 input.onchange=async()=>{
  const f=input.files[0]
  if(!f)return
  if(f.size>8*1024*1024||!['image/jpeg','image/png','image/webp'].includes(f.type))return toast('请选择 8 MB 以内的 JPG、PNG 或 WebP 图片。')
  const url=URL.createObjectURL(f),img=new Image()
  img.src=url
  try{await img.decode();setImage(url);done('仅在本页更换了配图。')}catch{URL.revokeObjectURL(url);toast('图片无法读取。')}
 }
 input.click()
}
function backup(){
 const blob=new Blob([JSON.stringify({format:'soul-demo-149',state},null,2)],{type:'application/json'})
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Agent-Soul-158.1-demo.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function validateBackup(data){
 const o=data?.state,ok=v=>{if(!v)throw Error('format')},str=(x,n=2400)=>typeof x==='string'&&x.trim()&&x.length<=n,arr=(a,n)=>Array.isArray(a)&&a.length<=n
 ok(data?.format==='soul-demo-149'&&o&&arr(o.memories,200)&&o.memories.length>=6)
 const who=people().map(x=>x.name)
 for(const [i,m] of o.memories.entries()){
  ok(m.id===i+1&&str(m.title,160)&&str(m.source,240)&&str(m.date,60)&&str(m.type,12)&&who.includes(m.who)&&m.space===(m.who===father?'私聊':'群聊')&&Number.isInteger(m.d)&&m.d>=1&&m.d<=31)
  ok(typeof m.pin==='boolean'&&typeof m.forgotten==='boolean'&&arr(m.changes,80)&&m.changes.every(t=>str(t,160)))
 }
 ok(o.diary&&typeof o.diary==='object'&&!Array.isArray(o.diary)&&o.diary[24])
 for(const [d,e] of Object.entries(o.diary)){
  ok(/^(?:[1-9]|[12]\d|3[01])$/.test(d)&&arr(e,4)&&str(e[0],80)&&str(e[1])&&str(e[2],16)&&arr(e[3],200)&&e[3].every(x=>Number.isInteger(x)&&x>=1&&x<=o.memories.length))
 }
 ok(['profile','bond','lore','habits','phrase','mood'].every(k=>str(o[k]))&&str(o.mood,12))
 ok(arr(o.tasks,100)&&o.tasks.every(t=>arr(t,3)&&str(t[0],120)&&str(t[1],120)&&typeof t[2]==='boolean'))
 for(const k of ['growth','services','media'])ok(arr(o[k],4)&&o[k].length===original[k].length&&o[k].every(t=>str(t,60)))
 ok(arr(o.hidden,4)&&o.hidden.every(i=>Number.isInteger(i)&&i>=0&&i<4))
 ok(Object.keys(original.settings).every(k=>typeof o.settings[k]==='boolean'))
 return o
}
function restoreBackup(){
 const input=$('#importFile')
 input.value=''
 input.onchange=async()=>{
  const file=input.files[0]
  if(!file)return
  try{
   if(file.size>1000000)throw Error()
   const v=validateBackup(JSON.parse(await file.text(),(k,x)=>{if(['__proto__','prototype','constructor'].includes(k))throw Error();return x}))
   modal('导入演示副本',pre('将替换本页当前的记忆、人物设置和日记，原型外的资料不受影响。')+buttons(btn('close','取消','plain'),btn('acceptBackup','确认导入','primary')))
   dialog.querySelector('[data-do=acceptBackup]').onclick=e=>{e.stopPropagation();state=v;query=person='';scope='全部';done('已导入演示副本。')}
  }catch{toast('无法读取，请使用这版原型导出的 JSON 副本。')}
 }
 input.click()
}
const names={profile:'她的性格',bond:'私下的相处方式',habits:'说话习惯',lore:'世界书',phrase:'最近学到的说法'}

// The states below are fictional scenarios, never grants on behalf of actual participants.
function sharing(kind){
 const choices={off:'未获同意',allowed:'仅可回答',proactive:'允许主动分享',expired:'已过期'}
 const visible=!get(3).forgotten && !get(3).changes.length
 const approved=visible && ['allowed','proactive'].includes(kind)
 const title='这件事能说给你听吗？'
 const reason=!visible?'来源被修改或遗忘，原有复核不再有效。':kind==='expired'?'这条趣事的分享期限已过，不能再使用。':!approved?'缺少群或当事人的许可，群里聊过的内容留在群里。':'示例中你也在这个群里，群和当事人已经同意这段具体内容。'
 const bubble=approved?'<div class="bubble">'+(kind==='proactive'?esc(father)+'哈哈哈哈哈<br>':'')+'群里有人给猫买了个新窝<br>结果它钻进装猫窝的纸箱里睡着了<br>你说这钱花的，到底买了个啥啊</div>':''
 modal(title,pre('切换虚构的授权场景，看看同一件事会怎么处理。')+'<div class="pills">'+Object.entries(choices).map(([key,t])=>btn('shareDemo:'+key,t,key===kind?'picked':'')).join('')+'</div>'+pre(reason)+bubble+note(!approved?'不会带入私聊，也不会主动发送。':kind==='allowed'?'只有你问起时才可以讲。这里的内容不会写成你的私人记忆。':'只有在合适的时候才考虑主动分享。现在只展示样例，不会对外发送。'))
}
function act(action){
 const [a,x,y]=action.split(':'),n=Number(x),m=get(n)
 switch(a){
 case 'book':openBook(x);break
 case 'menu':document.body.classList.toggle('open');break
 case 'nav':navTo(x);break
 case 'tab':navTo(x,y);break
 case 'close':dialog.close();break
 case 'about':navTo('system',3);break
 case 'search':search();break
 case 'mem':openMemory(n);break
 case 'date':day=n;navTo('daily',1);break
 case 'mood':modal('今天的心情',pre('为这一天的示例日记挑一个心情。')+buttons(...['开心','好奇','平静','困困','有点烦'].map(s=>btn('setMood:'+s,s,state.mood===s?'primary':'plain'))));break
 case 'setMood':state.mood=state.diary[24][2]=x;done('今天的心情已更新。');break
 case 'portrait':gallery.open();break
 case 'who':{
  const p=people().find(p=>p.name===x)
  if(p)modal(p.name,pre(p.role+' · '+p.scope)+live().filter(m=>m.who===x).map(mrow).join('')+go('filterWho:'+p.name,'在记忆里查看'))
  break}
 case 'scope':scope=x;draw();break
 case 'filterWho':person=x;scope='全部';query='';navTo('memory',1);break
 case 'clearPerson':person='';draw();break
 case 'recall':lastSearch=$('#recallQuery')?.value.trim()||lastSearch;recallScope=x;draw();break
 case 'pin':m.pin=!m.pin;draw();openMemory(n);break
 case 'fix':form('纠正记忆',[['新的内容',m.title,'area',160]],s=>{if(s!==m.title){m.changes.unshift(m.title);m.changes.length=Math.min(m.changes.length,80);m.title=s}draw();openMemory(n);toast('已保留原话和修订记录。')});break
 case 'forget':modal('移入已遗忘？',pre('这条记忆将从检索、主页和日记关联里移除。你可以从「存档与备份」恢复它。原始日记和独立的日程不会被改写。')+buttons(btn('close','取消','plain'),btn('drop:'+n,'确认遗忘','danger')));break
 case 'drop':m.forgotten=true;done('已移入「已遗忘」。');break
 case 'restore':m.forgotten=false;done('已恢复到记忆列表。');break
 case 'add':if(state.memories.length>=200)return toast('本次演示已达 200 条上限。')
  form('新增私聊记忆',[['记忆内容','','area',160],['来处或原话','','text',200]],(s,src)=>{
   const id=state.memories.length+1
   state.memories.push({id,title:s,type:'手动',who:father,space:'私聊',date:'12 月 24 日  ·  手动记录',source:src,d:24,pin:false,changes:[],forgotten:false})
   state.diary[24][3].push(id);query=person='';scope='全部';draw();openMemory(id)
  },'添加');break
 case 'edit':form('编辑'+names[x],[[names[x],state[x],'area',1800]],v=>{state[x]=v;done('已保存在本次演示。')});break
 case 'grow':{
  const idea=['有人在认真倾诉时，先听他说完。','看到好玩的东西可以先收着，不用每次都立刻分享。'][n]
  modal('看看这条变化',pre(idea)+pre('采纳后会添加到「说话习惯」。')+buttons(btn('reject:'+n,'暂不采纳','plain'),btn('adopt:'+n,'采纳','primary')));break}
 case 'reject':state.growth[n]='未采纳';done();break
 case 'adopt':state.habits+='\n'+['有人在认真倾诉时，先听他说完。','看到好玩的东西可以先收着，不用每次都立刻分享。'][n];state.growth[n]='已采纳';done('已加入说话习惯。');break
 case 'write':{
  const entry=state.diary[day]||['','','平静',[]]
  form('12 月 '+day+' 日的日记',[['标题',entry[0],'text',60],['内容',entry[1],'area',2200]],(t,s)=>{state.diary[day]=[t,s,entry[2],entry[3]];done('日记已更新。')});break}
 case 'task':state.tasks[n][2]=!state.tasks[n][2];draw();break
 case 'newtask':if(state.tasks.length>=100)return toast('本次演示已达 100 项上限。')
  form('新增日程',[['什么时候','周末'],['惦记的事','']],(w,t)=>{state.tasks.unshift([w,t,false]);done('已加入演示清单。')},'添加');break
 case 'sticker':modal('表情含义',`<div class="face">${stickers[n]}</div>`+pre('当前标注　'+state.media[n])+buttons(btn('rename:'+n,'纠正含义','primary'),btn('hold:'+n,state.hidden.includes(n)?'恢复使用':'暂不使用','plain')));break
 case 'rename':form('纠正含义',[['它想表达什么？',state.media[n],'text',24]],v=>{state.media[n]=v;done('已更新这张表情的含义。')});break
 case 'hold':state.hidden=state.hidden.includes(n)?state.hidden.filter(x=>x!==n):[...state.hidden,n];done();break
 case 'storyPreview':case 'shareDemo':return sharing(a==='shareDemo'?x:'off')
 case 'story':act('example:'+(n===0?6:5));break
 case 'example':modal(channels[n-2][0]+' · 公开见闻样例',pre(['小狗学着主人跳舞，最后自己先转晕了。','小猫把新买的猫窝当成了纸箱的盖子。','插画师用一支铅笔画出了落日的层次。'][n-4])+note('这是为了演示而写的虚构短句。真实转换需要明确授权、核对来源并逐条复核。')+buttons(btn('close','知道了','primary'),go('tab:platform:'+n,'查看来源能力')));break
 case 'toggle':state.settings[x]=!state.settings[x];draw();toast('只修改了演示偏好。');break
 case 'service':modal('分配示例服务',buttons(...['对话模型 A','对话模型 B','本地规则','未分配'].map((s,i)=>btn('assign:'+n+':'+i,s,state.services[n]===s?'primary':'plain'))));break
 case 'assign':state.services[n]=['对话模型 A','对话模型 B','本地规则','未分配'][Number(y)];done();break
 case 'backup':backup();break
 case 'import':restoreBackup();break
 case 'reset':modal('恢复演示？',pre('所有在本页做的临时更改将被清除。')+buttons(btn('close','取消','plain'),btn('resetNow','恢复演示','primary')));break
 case 'resetNow':state=structuredClone(original);day=24;person=query='';scope='全部';recallScope='私聊';lastSearch='自助';setImage();resetRuntime();done('演示已重置。');navTo('home');break
 }
}
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-do]')
 if(button)return act(button.dataset.do)
 if(e.target===dialog&&e.clientX!==0){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()}
})
document.addEventListener('input',e=>{if(e.target.id==='filter'){query=e.target.value.trim();$('#results').innerHTML=memoryResults()}})
document.addEventListener('submit',e=>{if(e.target.id==='recall'){e.preventDefault();lastSearch=$('#recallQuery').value.trim()||lastSearch;draw()}})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')document.body.classList.remove('open')
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){e.preventDefault();search()}
})
const gallery=hostPanel.backgrounds(document.body,{pick:chooseImage,clear:()=>setImage(),notify:toast})
draw(true)
