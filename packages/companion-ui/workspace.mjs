// Bundled verbatim in the DSH entry. The editable prototype is never imported.
export function createWorkspace(root,demo,mount,{paths,nav,css}){
  // All visible labels come from this UI or the module controller's fixed vocabulary.
  // The notebook is the only surface that can unlock or display private text.
  const $=selector=>root.querySelector(selector)
  const icon=(key,size=19)=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`
  const keys=Object.keys(nav)
  let page='home',sub=1,available=false,state={},modules={},facts=summarize({}),snapshot='',closed=false
  const bridge={frame:root,sync}
  const style=document.createElement('style')
  style.textContent=css
  root.classList.add('as-workspace')
  root.setAttribute('aria-busy','true')
  root.innerHTML=`<div class="ws-layout">
    <aside class="ws-side" aria-label="肥鱼的一天">
      <div class="ws-brand"><span>${icon('star',21)}</span>Agent Soul</div>
      <button type="button" class="ws-profile" data-go="character:1"><i class="ws-avatar"></i><span><b>肥鱼</b><small>查看角色</small></span>${icon('arrow',15)}</button>
      <nav class="ws-nav" aria-label="主要栏目">${keys.map(k=>`<button type="button" data-nav="${k}">${icon(k)}<span>${nav[k][0]}</span></button>`).join('')}</nav>
      <footer><button type="button" data-go="system:3">${icon('star',16)} Agent Soul · 163</button><small>${demo?'离线示例 · 未连接账号':'本机插件 · 查看需授权'}</small></footer>
    </aside>
    <button type="button" class="ws-veil" tabindex="-1" data-drawer="close" aria-label="收起菜单"></button>
    <div class="ws-main">
      <div class="ws-inner">
        <header class="ws-bar">
          <button type="button" class="ws-menu" data-drawer="open" aria-label="打开菜单" aria-expanded="false">${icon('menu')}</button>
          <b class="ws-title"></b><span class="ws-crumb"></span>
          <button type="button" class="ws-search" data-open-book="search" aria-label="搜索获准查看的记忆、人物和日记" disabled>${icon('search',17)}<span>搜索记忆、人物和日记</span><kbd>Ctrl K</kbd></button>
          <button type="button" data-go="system:1" class="ws-indicator"></button>
        </header>
        <div class="ws-heading"></div>
        <section class="ws-content"></section>
        <section class="ws-runtime"></section>
      </div>
    </div>
  </div>`
  root.prepend(style)
  const main=$('.ws-main'),content=$('.ws-content'),runtime=$('.ws-runtime'),menu=$('.ws-menu')
  const hint=s=>`<p class="ws-hint">${icon('star',15)}<span>${s}</span></p>`
  const link=(action,text)=>`<button type="button" class="ws-link" ${action}>${text}${icon('go',16)}</button>`
  const go=(target,title)=>link(`data-go="${target}"`,title)
  const book=(tab,title)=>link(`data-open-book="${tab}"`,title)
  const card=(title,body,extra='')=>`<section class="ws-box"><div class="ws-line"><h2>${title}</h2>${extra}</div>${body}</section>`
  const item=(key,title,desc,value='',action='')=>{
    const tag=action?'button':'div'
    return `<${tag} class="ws-row" ${action?'type="button" '+action:''}><i class="ws-symbol">${icon(key,18)}</i><span class="ws-copy"><b>${title}</b><small>${desc}</small></span>${value?`<span class="ws-label">${value}</span>`:''}${action?icon('arrow',15):''}</${tag}>`
  }
  const moduleRow=(key,desc,glyph)=>item(glyph,modules[key]?.[0]||'读取中',desc,modules[key]?.[1]||'待核对',`data-module="${key}"`)
  const badge=()=>demo?'离线示例':state.phase==='running'?(state.delivery===true?'运行中':'未开放投递'):
    ({unknown:'无法读取',starting:'启动中',blocked:'待检查',stopped:'已急停',off:'未启用'})[state.phase]||'正在读取'
  const access=()=>available?(demo?'这里使用独立的只读示例，不会连接账号。':'解锁后查看，离开页面或满 90 秒自动锁定。'):
    state.phase==='unknown'?'暂时无法核对查看权限，请到系统检查宿主状态。':
    state.phase==='stopped'?'已急停，私人内容已锁定。':!state.phase?'正在核对本机状态…':'本机尚未开放查看。请核对专库交接、主人授权和查看密钥。'
  const review=(tab,label,description)=>card(label,
    `<div class="ws-read"><i class="ws-symbol">${icon(tab==='people'?'people':tab==='diary'?'pen':'memory',22)}</i><div><b>${description}</b><p>${access()}</p></div></div>`,
    available?book(tab,demo?'打开示例':'解锁查看'):go('system:1','接入检查'))
  // Display only known status labels. Never render arbitrary server strings.
  function summarize(s) {
    const label=(v,map,fallback='未核验')=>typeof v==='string'&&Object.hasOwn(map,v)?map[v]:fallback
    const checks=s.checks||{},t=s.transport||{},incoming=s.inbound||{}
    const channel=label(t.kind,{ws:'正向 WebSocket',http:'HTTP 回调'},'QQ 入口')
    const link=label(t.link,{ready:'账号匹配',connecting:'连接中',verifying:'核验中',offline:'已断开',mismatch:'账号不符',inactive:'未连接',listening:'监听中'})
    const receipt=label(t.receipt,{none:'暂无回执',pending:'等待回执',confirmed:'请求已确认',unknown:'结果未知'})
    const memory=label(checks.memory,{writer:'专库可读写',reader:'专库只读',lost:'写入权已失效',inactive:'交接已失效',disabled:'未接入专库'})
    const model=label(t.model,{responded:'最近一次调用已响应',failed:'最近一次调用失败',untried:'本次运行尚未调用'})
    const budget=label(checks.budget,{available:'预算可用',exhausted:'预算已用完',unavailable:'预算未就绪'})
    const media=v=>label(v,{off:'未开启',configured:'已配置',missing:'缺少服务'})
    const voice=label(checks.voice,{ready:'已配置语音合成',missing:'缺少合成服务',disabled:'未开启语音回复'})
    const initiative=label(s.modules?.initiative,{shadow:'只观察，不会主动发出消息',deliver:'按约定与最近对话判断时机',off:'当前未开启主动联系'})
    const recognition='图片理解'+media(incoming.images)+' · 语音转写'+media(incoming.records)
    const allowed=s.social?.state==='ready'
    const group=allowed?['context','impression','share','proactive'].filter(k=>s.social[k]===true).length+' 项可选授权已开启':'未开放可选群权限'
    const note=label(t.journal,{ready:'重启去重已启用',failed:'去重记录不可用',inactive:'未启用重启去重'})
    return {channel,link,receipt,memory,model,budget,recognition,voice,initiative,group,note}
  }
  function home(){
    const now=new Date(Date.now()+480*60000)
    const date=(now.getUTCMonth()+1)+' 月 '+now.getUTCDate()+' 日',week='星期'+'日一二三四五六'[now.getUTCDay()]
    const tile=(tab,k,b,desc)=>`<button type="button" data-open-book="${tab}" class="ws-tile"><span>${icon(k,18)}${b}${icon('arrow',16)}</span><strong>${desc}</strong><small>${available?demo?'只读示例':'需解锁查看':'暂未开放查看'}</small></button>`
    return `<section class="ws-cover">
      <div class="ws-day">${icon('sun',17)}${date}　${week}</div>
      <h1>肥鱼的一天 <em>✦</em></h1>
      <p>窗边的手账，<br>装着我们一起记下的小事。</p>
      <div class="ws-cover-actions"><button type="button" data-open-book="diary">${icon('memory',17)}${demo?'读一篇日记':available?'解锁日记':'日记未开放'}</button>${go('memory:1','查看记忆')}</div>
      <button type="button" data-bg-open class="ws-change" aria-label="选择背景">${icon('photo',16)}<span>换背景</span></button>
    </section>
    <div class="ws-duo">${card('今天的足迹',
      moduleRow('listener',facts.channel+' · '+facts.link,'chat')+moduleRow('ownerMemory',facts.memory+(available?' · 可查看来源':''),'memory')+moduleRow('initiative',facts.initiative,'heart'),
      go('daily:2','查看动态'))}
      <section class="ws-paper"><div class="ws-line"><h2>${icon('pen',18)}日记一角</h2><i>UTC+8</i></div>
      <p>${available?demo?'翻开这篇日记，看看一条原话怎样关联到另一段记忆。':'日记收在这里。解锁后，可以按日期翻看日记和当日的原话。':access()}</p>
      <div class="ws-paper-actions">${available?book('diary','翻开日记'):go('system:1','检查查看权限')}${book('sources','原话与影响预览')}</div></section>
    </div>
    <div class="ws-line ws-recent"><h2>记在心里的事</h2>${go('memory:1','查看记忆')}</div>
    <div class="ws-tiles">${tile('sources','memory','记忆来源','从原话看相关的记忆')}${tile('people','people','人物与关系','读一读关于你的印象')}<button type="button" class="ws-tile" data-go="daily:3"><span>${icon('clock',18)}主动开口${icon('arrow',16)}</span><strong>看看她什么时候会接着聊</strong><small>${modules.initiative?.[1]||'待核对'}</small></button></div>`
  }
  function memory(){
    switch(sub){
      case 1:return review('sources','记忆内容',state.writable?'查看原话和纠正记录，逐条确认新的说法。':'查看原话、预览影响，或起草一条纠正。')+card('记忆与反思',moduleRow('ownerMemory','绑定当前主人和专库','memory')+moduleRow('reflection','仅处理已确认发送的私聊，查看写入条件','leaf'),go('memory:3','检索测试'))+hint(state.writable?'在“预览影响 → 纠正预览”起草，复核后用独立纠正密钥提交。原话会保留，每条只能纠正一次。':'在“预览影响 → 纠正预览”起草。关闭窗口会清空草稿，原话保持不变。')
      case 2:return review('people','人物与关系','查看已经逐条审核的主人印象。')+card('资料范围',moduleRow('persona','关系卡只在对应的私聊中使用','people')+moduleRow('group','核对群聊上下文、印象与分享授权','chat'))+hint('不展示未获准的群成员资料，也不按昵称合并跨平台身份。')
      case 3:return review('search','检索测试','在获准查看的原话、纠正记录、日记和人物印象中查找文字。')+hint('搜索只在当前解锁的内容中进行。这里不运行聊天召回，也不把搜索词发给模型或群聊。')
      case 4:return card('周记',item('pen','尚未接入周记服务','现在可以按日期回看经过审核的日记。'),go('daily:1','查看日记'))
      case 5:return card('存档与备份',moduleRow('ownerMemory','查看专库接入状态','memory')+item('restore','迁移与恢复需离线核验','须先确认唯一写入方、独立快照及最新撤回记录。当前页面不导出或还原私人资料。'))
    }
  }
  function character(){
    if(sub===1)return card('人格卡',`<div class="ws-person"><i class="ws-avatar"></i><div><b>肥鱼</b><small>背景与头像同步切换，不会改动角色设定。</small></div>${link('data-bg-open','选择背景')}</div>`+moduleRow('persona','可查看模块状态，私人卡片正文不在此展示','people'))+hint('公开身份和私人关系分开使用。本页未开放改写人格。')
    if(sub===2)return card('成长',moduleRow('reflection','核对自动反思与写入条件','leaf')+item('star','成长候选仍需复核','当前页面还不能查看或采纳候选观察。'))
    if(sub===3)return card('说话习惯',moduleRow('expression','当轮语气与已复核的表达','chat')+moduleRow('voice','语音回复和服务可用情况','moon'),go('daily:6','学到的说法'))
    if(sub===4)return card('世界书',item('memory','尚未接入世界书','角色背景和现实经历分开管理。这里没有开放导入或词条触发。'),go('character:1','人物设定'))
    return card('群设定',moduleRow('group','查看本群回应范围和已启用的可选权限','people')+moduleRow('listener','核对 QQ 通道与接入状态','chat'))+hint('群聊上下文、印象、允许分享与主动转述分别授权。此页不会替群成员授予权限。')
  }
  function daily(){
    if(sub===1)return review('diary','日记','按日期翻看已审核的日记和当日原话。')+card('继续翻阅',item('people','人物印象','查看获准的摘要与更新时间。','','data-go="memory:2"')+item('memory','记忆来源','查看原话并预览遗忘的影响范围。','','data-go="memory:1"'))
    if(sub===2)return card('最近动态',moduleRow('listener',facts.model+' · '+facts.receipt+' · '+facts.note,'chat')+moduleRow('ownerMemory',facts.memory,'memory')+moduleRow('initiative',facts.initiative,'heart'),go('system:1','接入检查'))+hint('这里展示当前模块状态。私人消息时间线尚未接入。')
    if(sub===3)return card('主动开口',moduleRow('initiative','查看是否可以自然续聊、回访到期约定或暂停跟进','heart')+item('clock','自然回访与定时提醒','回访会考虑时间、最近对话和意愿。明确的定时提醒尚未开放设置。'),go('daily:4','日程'))
    if(sub===4)return card('日程',item('daily','还惦记着的事',state.plans?'按时间查看有原话依据的约定。纠正后，先核对暂停中的事项。':'本机尚未授权查看约定。')+moduleRow('initiative','查看自然回访状态与暂停设置','clock'),state.plans?book('agenda','查看约定'):go('system:1','接入检查'))+hint('明确的准点提醒尚未接入。保留一条约定不会开启主动联系。')
    if(sub===5)return card('表情包',moduleRow('stickers','查看表情库是否就绪及临时暂停选项','photo')+item('pen','图库审核','未接入私人图库浏览和纠图功能。此处不显示文件或标注。'))
    return card('学到的说法',moduleRow('expression','核对表达习惯模块','chat')+moduleRow('reflection','核对自动反思状态','leaf'))+hint('这里未开放候选原文浏览与采纳。')
  }
  const platforms=[
    ['QQ','OneBot 接入、私聊和群聊范围。'],
    ['微信','需要独立确认身份、会话与回复去向。'],
    ['抖音','可离线转换已复核的公开视频条目。'],
    ['贴吧','可离线转换已复核的公开主题条目。'],
    ['B站','可离线转换已有的公开视频结果。']
  ]
  function platform(){
    if(sub===1)return card('软件接入',platforms.map(([name,desc],i)=>item('platform',name,desc,i?'未接入':modules.listener?.[1]||'待核对',`data-go="platform:${i+2}"`)).join(''))+hint('模块可用不代表账号在线。此页不发起登录、浏览或消息投递。')
    if(sub===2)return card('QQ',moduleRow('listener',facts.channel+' · '+facts.link+' · '+facts.receipt,'chat')+moduleRow('group',facts.group+'，查看授权范围','people'),go('platform:1','平台总览'))+hint('已确认的请求回执无法证明对方收到或已读。')
    const [title,body]=platforms[sub-2]
    return card(title,item('platform','尚未接入当前插件',body+(sub===3?' 不会按相同昵称合并联系人。':' 离线转换不提供在线抓取、登录或互动。')),go('platform:1','平台总览'))
  }
  function model(){
    if(sub===1)return card('功能分配',moduleRow('guard',facts.model+' · '+facts.budget,'model')+moduleRow('reflection','查看记忆整理模块','leaf')+moduleRow('voice','查看语音回复服务','moon'))+hint('按用途切换模型尚未开放。服务密钥由宿主管理。')
    if(sub===2)return card('语音与视觉',moduleRow('listener',facts.recognition,'photo')+moduleRow('voice',facts.voice,'chat'))+hint('服务是否就绪取决于宿主。这里不会上传附件或主动试音。')
    if(sub===3)return card('用量',moduleRow('guard',facts.budget+' · '+facts.model,'model')+item('clock','明细尚未接入','无法从预算状态计算实际调用次数、令牌或费用。'),go('system:1','接入检查'))
    return card('联网搜索',item('search','尚未接入搜索服务','记忆页的文字搜索只处理授权内容，不会访问互联网。'),go('memory:3','本地检索'))
  }
  function system(){
    if(sub===1)return ''
    if(sub===2)return card('界面',item('photo','首页背景','在 Q 版与拟人版之间选择，头像同步更新。','','data-bg-open')+item('restore','本机偏好','仅保存内置背景编号。浏览器禁用存储时，选择只在本次页面生效。'))
    return card('关于此界面',item('star','Agent Soul 163',demo?'离线示例使用虚构内容，不连接账号或模型。':'当前为插件主界面。状态来自宿主，查看私人资料需要独立授权。')+item('system','模块管理','进入接入检查查看权限、状态及临时暂停选项。','','data-go="system:1"')+item('memory','资料来源','只有通过来源与访问核验的内容才可查看。未接入的功能不使用示例填充。','','data-go="memory:1"'))
  }
  function draw(){
    for(const btn of root.querySelectorAll('[data-nav]'))btn.setAttribute('aria-pressed',String(btn.dataset.nav===page))
    $('.ws-title').textContent=nav[page][0]
    $('.ws-crumb').innerHTML=page==='home'?'':icon('arrow',14)+nav[page][sub]
    $('.ws-indicator').textContent=badge()
    $('.ws-heading').innerHTML=page==='home'?'':`<h1>${nav[page][0]}</h1><nav class="ws-tabs" aria-label="${nav[page][0]}子页">${nav[page].slice(1).map((n,i)=>`<button type="button" data-sub="${i+1}" aria-pressed="${sub===i+1}">${n}</button>`).join('')}</nav>`
    root.classList.toggle('ws-system',page==='system'&&sub===1)
    content.innerHTML=({home,memory,character,daily,platform,model,system})[page]()
    for(const b of root.querySelectorAll('[data-open-book]'))b.disabled=!available
  }
  function sync(s,allowed,labels,writable=false){
    if(closed)return
    const details=summarize(s)
    const next=JSON.stringify([s.phase,s.delivery,allowed,labels,details,writable,s.notebookPlans])
    if(next===snapshot)return
    snapshot=next;facts=details;state={phase:s.phase,delivery:s.delivery,writable:allowed && writable,plans:allowed && s.notebookPlans===true};available=allowed
    modules=Object.fromEntries(labels.map(([key,name,value])=>[key,[name,value]]))
    root.setAttribute('aria-busy','false')
    draw()
  }
  function drawer(open,focus=true){
    root.classList.toggle('ws-open',open)
    menu.setAttribute('aria-expanded',String(open))
    main.inert=open
    if(focus)(open?$('.ws-nav [aria-pressed=true]'):menu).focus({preventScroll:true})
  }
  function change(next,index=1){
    if(!keys.includes(next)||!Number.isInteger(index)||index<1||(next!=='home'&&!nav[next][index]))return
    const wasOpen=root.classList.contains('ws-open')
    drawer(false,false)
    page=next;sub=index
    draw();main.scrollTop=0
    if(wasOpen)menu.focus({preventScroll:true})
  }
  function click(e){
    const button=e.target.closest('button')
    if(!button||button.disabled||runtime.contains(button))return
    const d=button.dataset
    if(d.drawer)return drawer(d.drawer==='open')
    if(d.nav)return change(d.nav)
    if(d.sub){change(page,Number(d.sub));$(`[data-sub="${sub}"]`).focus({preventScroll:true});return}
    if(d.go){const [k,i]=d.go.split(':');return change(k,Number(i))}
    if(d.openBook&&available)return bridge.showBook(d.openBook)
    if(d.module){change('system',1);bridge.showModule(d.module);return}
    if(d.bgOpen!==undefined)bridge.showGallery()
  }
  function keyboard(e){
    if(e.defaultPrevented||!root.getClientRects().length||document.querySelector('dialog[open]'))return
    if(e.key==='Escape'&&root.classList.contains('ws-open')){e.preventDefault();drawer(false);return}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&available&&
        (root.contains(document.activeElement)||document.activeElement===document.body)){
      e.preventDefault();drawer(false,false);bridge.showBook('search')
    }
  }
  draw()
  const dispose=mount(runtime,demo,bridge)
  const resize=new ResizeObserver(()=>{if(root.classList.contains('ws-open')&&!menu.offsetWidth)drawer(false,false)})
  resize.observe(root)
  root.addEventListener('click',click)
  document.addEventListener('keydown',keyboard)
  return ()=>{
    closed=true;resize.disconnect();dispose()
    root.removeEventListener('click',click)
    document.removeEventListener('keydown',keyboard)
    root.replaceChildren();root.classList.remove('as-workspace','ws-open','ws-system')
    root.removeAttribute('aria-busy')
  }
}
