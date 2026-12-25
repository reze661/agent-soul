// Embedded by build_client. Only the offline preview supplies sample records.
export function createNotebook(root,api,demo,css) {
  const panel=document.createElement('dialog')
  panel.className='as-book'
  panel.setAttribute('aria-label','日记与人物印象')
  const style=document.createElement('style')
  style.textContent=css
  root.append(style,panel)
  const pick=s=>panel.querySelector(s)
  const days=['周日','周一','周二','周三','周四','周五','周六']
  const pretty=day=>{
    const d=new Date(day+'T00:00:00Z')
    return d.getUTCFullYear()+' 年 '+(d.getUTCMonth()+1)+' 月 '+d.getUTCDate()+' 日  ·  '+days[d.getUTCDay()]
  }
  const stamp=at=>new Date(at+480*60000).toISOString().slice(0,16).replace('T',' ')
  const dayOf=r=>stamp(r.at).slice(0,10)
  const dayOK=d=>typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().startsWith(d)
  const rowOK=r=>typeof r?.text==='string' && r.text.trim() && Number.isSafeInteger(r.at) && r.at>0 && r.at<8640000000000000-480*60000
  function validate(v) {
    if (v?.schema!==1 || v.offsetMinutes!==480 || !dayOK(v.today) || typeof v.truncated!=='boolean' ||
        !Array.isArray(v.memories) || v.memories.length>200 ||
        !v.memories.every(r=>rowOK(r) && r.text.length<=240 && ['native','migration'].includes(r.source)) ||
        !Array.isArray(v.diary) || v.diary.length>2000 || !v.diary.every(r=>rowOK(r) && dayOK(r.day) && r.day<=v.today) ||
        !Array.isArray(v.people) || v.people.length>1 || !v.people.every(rowOK)) throw Error()
    return v
  }
  let data=null,revision='',key='',tab='diary',day='',expires=0,poll=0,timeout=0,pending=null
  function clear() {
    clearTimeout(timeout)
    clearTimeout(poll)
    pending?.abort()
    pending=null
    key=''; day=''; tab='diary'; data=null; expires=0
    for (const el of panel.querySelectorAll('input')) el.value=''
    panel.replaceChildren()
  }
  function close() {
    clear()
    revision=''
    panel.close()
  }
  const heading='<div class="book-top"><h2>日记与人物印象</h2><button type="button" data-book="close">关闭</button></div>'
  function lock(reason='') {
    clear()
    panel.classList.remove('book-open')
    panel.innerHTML=heading+'<form autocomplete="off"><p>仅供已绑定的主人在本机查看。离开页面或打开满 90 秒后自动锁定。</p>'+
      '<label>本机查看密钥<input type="password" autocomplete="off" spellcheck="false" required maxlength="128"></label>'+
      '<div role="alert"></div><button type="submit" class="primary wide">解锁查看</button></form>'
    pick('[role=alert]').textContent=reason
    pick('form').onsubmit=e=>{
      e.preventDefault()
      if (pending) return
      const field=pick('input')
      key=field.value
      field.value=''
      field.disabled=true
      pick('button[type=submit]').disabled=true
      pick('[role=alert]').textContent='正在核对权限…'
      expires=Date.now()+90000
      timeout=setTimeout(()=>lock('已自动锁定。'),90000)
      read()
    }
    pick('input').focus()
  }
  function add(parent,tag,cls,text) {
    const el=document.createElement(tag)
    el.className=cls
    el.textContent=text
    parent.append(el)
    return el
  }
  function entry(parent,label,text,kind) {
    const card=add(parent,'article','book-entry '+kind,'')
    add(card,'small','',label)
    add(card,'p','',text)
    return card
  }
  function source(r,full) {
    return (full?stamp(r.at):stamp(r.at).slice(11))+' · '+(r.source==='native'?'主人私聊原话':'已核验的迁入原话')
  }
  function paint() {
    const paper=pick('.book-paper')
    paper.replaceChildren()
    for (const el of panel.querySelectorAll('[data-tab]')) el.setAttribute('aria-pressed',String(el.dataset.tab===tab))
    const empty=s=>add(paper,'p','book-empty',s)
    if (tab==='people') {
      add(paper,'h3','','关于主人')
      for (const r of data.people) entry(paper,'旧版人物印象 · 已人工复核 · '+stamp(r.at),r.text,'book-profile')
      if (!data.people.length) empty('还没有经过复核的主人印象。')
      add(paper,'p','book-note','这里只展示旧版留下的印象，未从私聊原话推断新的人物特征。')
    } else if (tab==='sources') {
      add(paper,'h3','','主人原话')
      add(paper,'p','book-note',data.truncated?'按原话时间排列，仅显示最近 200 条可核验摘录。':'按原话时间排列。每条摘录都能在专库中核对来源。')
      if (!data.memories.length) empty('当前没有可核验的主人原话。')
      for (const r of data.memories) {
        const card=entry(paper,source(r,true),r.text,'book-quote')
        const b=add(card,'button','','看这一天  ›')
        b.type='button'
        b.dataset.day=dayOf(r)
      }
    } else {
      const nav=add(paper,'div','book-days','')
      nav.innerHTML='<button data-step="-1" aria-label="前一天">‹</button><input type="date" aria-label="选择日期"><button data-step="1" aria-label="后一天">›</button><button data-book="today">今天</button>'
      const picker=nav.querySelector('input')
      picker.min='0001-01-01'; picker.max=data.today; picker.value=day
      nav.firstElementChild.disabled=day===picker.min
      nav.querySelector('[data-step="1"]').disabled=day>=data.today
      picker.onchange=()=>{if (picker.value && picker.validity.valid) {day=picker.value; paint()} else picker.value=day}
      const linked=[...new Set([...data.diary.map(r=>r.day),...data.memories.map(dayOf)])].sort().reverse()
      if (linked.length) {
        const select=add(nav,'select','','')
        select.setAttribute('aria-label','跳到有记录的日期')
        select.add(new Option('有记录的日期',''))
        for (const d of linked) select.add(new Option(d,d))
        select.onchange=()=>{if (select.value) {day=select.value; paint()}}
      }
      add(paper,'h3','',pretty(day))
      const entries=data.diary.filter(r=>r.day===day)
      for (const r of entries) entry(paper,'旧版日记 · 已人工复核',r.text,'book-diary')
      if (!entries.length) empty('这一天没有可展示的日记。')
      const notes=data.memories.filter(r=>dayOf(r)===day)
      if (notes.length) {
        add(paper,'h4','','当日原话摘录')
        for (const r of notes) entry(paper,source(r,false),r.text,'book-quote')
      } else if (data.truncated) add(paper,'p','book-note','此页只包含最近 200 条可核验摘录。')
    }
  }
  function show(v) {
    const first=!data
    data=v
    if (first) {
      day=v.diary.map(r=>r.day).sort().at(-1) || (v.memories[0]?dayOf(v.memories[0]):v.today)
      panel.classList.add('book-open')
      panel.innerHTML=heading+'<div class="book-nav"><button data-tab="diary">日记</button><button data-tab="people">人物印象</button><button data-tab="sources">记忆来源</button></div>'+
        '<section class="book-paper"></section><div class="book-bottom"><span></span>'+
        (demo?'':'<button data-book="reload">刷新</button><button data-book="lock">锁定</button>')+'</div>'
      pick('.book-bottom span').textContent=demo?'离线示例 · 虚构内容 · UTC+8':'本机只读 · UTC+8 · 90 秒后锁定'
    }
    paint()
    if (first) pick('[data-tab=diary]').focus()
  }
  async function read() {
    if (pending || !panel.open || demo) return
    clearTimeout(poll)
    const req=pending=new AbortController()
    let reason='读取失败，已锁定。请核对权限和查看密钥。'
    try {
      const r=await fetch(new URL(api+'/notebook',location.origin),{
        method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'content-type':'application/json','x-agent-soul':'panel'},body:JSON.stringify({key,revision}),
        signal:AbortSignal.any([req.signal,AbortSignal.timeout(4500)])})
      if (r.status===409) reason='运行状态或审核资料已变化。请关闭并刷新面板。'
      if (!r.ok) throw Error()
      const value=validate(await r.json())
      if (pending!==req || !panel.open) return
      if (document.hidden || Date.now()>=expires) return close()
      if (JSON.stringify(data)!==JSON.stringify(value)) show(value)
      poll=setTimeout(read,5000)
    } catch {
      if (pending===req && panel.open) lock(reason)
    } finally { if (pending===req) pending=null }
  }
  function open(rev) {
    if (panel.open || document.hidden) return
    revision=rev
    panel.showModal()
    if (demo) show(validate(demo.notebook))
    else lock()
  }
  panel.onclick=e=>{
    const el=e.target.closest('button')
    if (!el || el.disabled) return
    const a=el.dataset.book
    if (a==='close') return close()
    if (!data) return
    if (a==='lock') return lock()
    if (a==='reload') return void read()
    if (el.dataset.tab) tab=el.dataset.tab
    else if (el.dataset.day) {day=el.dataset.day; tab='diary'}
    else if (a==='today') day=data.today
    else if (el.dataset.step) day=new Date(Date.parse(day)+Number(el.dataset.step)*86400000).toISOString().slice(0,10)
    else return
    paint()
    pick('.book-paper').scrollTop=0
  }
  panel.oncancel=e=>{e.preventDefault();close()}
  panel.onclose=()=>{if (!panel.open) clear()}
  const hidden=()=>{if (document.hidden && panel.open) close()}
  document.addEventListener('visibilitychange',hidden)
  window.addEventListener('pagehide',close)
  return {
    open,
    sync(s){if (panel.open && (s?.notebook!==true || s.phase!=='running' || s.revision!==revision)) close()},
    dispose(){
      close()
      window.removeEventListener('pagehide',close)
      document.removeEventListener('visibilitychange',hidden)
      panel.remove();style.remove()
    },
  }
}
