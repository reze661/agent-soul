// Bundled only into the DSH workspace. Private rows live in the open dialog.
export function createExpressionReview(root,api,demo,css) {
  const style=document.createElement('style'),panel=document.createElement('dialog')
  style.textContent=css
  panel.className='as-expression-review'
  panel.setAttribute('aria-label','学到的说法')
  root.append(style,panel)
  const pick=s=>panel.querySelector(s)
  const names={candidate:'待复核',active:'已采纳',rejected:'已拒绝',retired:'已撤销'}
  const actions={approve:'采纳',reject:'拒绝',retire:'撤销'}
  const targets={approve:'active',reject:'rejected',retire:'retired'}
  const hex=v=>typeof v==='string' && /^[0-9a-f]{64}$/.test(v)
  const stamp=t=>new Date(t+28800000).toISOString().slice(0,16).replace('T',' ')
  const validRow=r=>r && hex(r.ref) && r.kind==='style' && Object.hasOwn(names,r.status) &&
    typeof r.content==='string' && r.content.trim() && r.content.length<=240 &&
    [r.situation,r.meaning,r.example].every((v,i)=>v===null || (typeof v==='string' && v.length<=(i===0?200:240))) &&
    [r.sourceAt,r.createdAt,r.updatedAt].every(t=>Number.isSafeInteger(t) && t>0 && t<8640000000000000-28800000)
  function validate(v) {
    if (v?.schema!==1 || !Array.isArray(v.items) || v.items.length>200 || !v.items.every(validRow) ||
        new Set(v.items.map(r=>r.ref)).size!==v.items.length) throw Error()
    return v.items
  }
  let revision='',key='',rows=[],choice=null,pending=null,timer=0,poll=0,openedAt=0,started=0
  const live=()=>panel.open && !document.hidden && Date.now()>=openedAt &&
    Date.now()-openedAt<90000 && performance.now()-started<90000
  function interrupt(){
    clearTimeout(poll)
    pending?.ac.abort();pending=null
  }
  function wipe(){
    for(const input of panel.querySelectorAll('input')){input.checked=false;input.value=''}
    panel.replaceChildren()
  }
  function clear(){
    interrupt();clearTimeout(timer);wipe()
    rows=[];choice=null;key='';started=openedAt=0
  }
  function close(){clear();revision='';panel.close()}
  function add(parent,tag,text,cls=''){
    const el=document.createElement(tag)
    el.textContent=text;el.className=cls;parent.append(el)
    return el
  }
  function button(parent,label,act,cls=''){
    const b=add(parent,'button',label,cls)
    b.type='button';b.dataset.er=act
    return b
  }
  function layout(locked=false){
    wipe()
    panel.classList.toggle('er-locked',locked)
    const wrap=add(panel,'div','','er-wrap'),top=add(wrap,'header','','er-top')
    const heading=add(top,'h2','学到的说法')
    heading.tabIndex=-1
    button(top,'关闭','close')
    return wrap
  }
  function field(parent,title,type='password'){
    const label=add(parent,'label',title,type==='checkbox'?'er-check':'')
    const input=document.createElement('input')
    Object.assign(input,{type,required:true,autocomplete:'off',maxLength:128,spellcheck:false})
    if(type==='checkbox')label.prepend(input)
    else label.append(input)
    return input
  }
  function lock(reason=''){
    clear()
    const wrap=layout(true)
    add(wrap,'p','只查看有主人私聊原话为证的说法。切到别处或满 90 秒后自动锁定。')
    const input=field(wrap,'本机查看密钥')
    add(wrap,'p',reason,'er-error').setAttribute('role','alert')
    button(add(wrap,'div','','er-actions'),'解锁查看','unlock','primary')
    input.focus()
  }
  function card(parent,row,editable){
    const entry=add(parent,'article','','er-card')
    entry.dataset.erRef=row.ref
    const head=add(entry,'div','','er-row')
    add(head,'span',names[row.status],'er-tag').dataset.state=row.status
    add(head,'small','私聊原话 · '+stamp(row.sourceAt))
    add(entry,'b',row.content)
    for(const [label,value] of [['适用场合',row.situation],['含义',row.meaning],['例句',row.example]])
      if(value)add(entry,'small',label+' · '+value)
    if(!editable || !['candidate','active'].includes(row.status))return
    const controls=add(entry,'div','','er-actions')
    for(const action of row.status==='candidate'?['reject','approve']:['retire']){
      const b=button(controls,actions[action],'choose',action==='approve'?'primary':'risky')
      b.dataset.erAction=action
    }
  }
  function draw(notice=''){
    const wrap=layout()
    add(wrap,'p',demo?'离线示例 · 以下说法均为虚构，仅供查看。':'仅显示最近 200 条有来源的说法。采纳后会保留记录，暂不影响聊天。')
    if(notice)add(wrap,'p',notice,'er-notice').setAttribute('role','status')
    const list=add(wrap,'div','','er-list')
    if(!rows.length)add(list,'p','暂时没有可以核对的说法。','er-empty')
    for(const row of rows)card(list,row,!demo)
    pick('h2').focus({preventScroll:true})
  }
  function confirm(){
    const {action,row,proof}=choice
    const wrap=layout(),box=add(wrap,'section','','er-confirm')
    add(box,'h3',(proof?'最后确认 · ':'核对原话 · ')+actions[action])
    card(box,row,false)
    add(box,'p',({approve:'采纳后会标为已采纳。你可以随时撤销，暂不影响聊天。',reject:'拒绝后会保留原话和审核记录。这条说法不能再采纳。',retire:'撤销后会保留原话和审核记录。这条说法不能再次启用。'})[action])
    if(proof)field(box,'独立维护密钥')
    field(box,proof?'我确认只提交这一次审核。':'我已核对原话和本次状态变化。','checkbox')
    add(box,'p','','er-error').setAttribute('role','alert')
    const bar=add(box,'div','','er-actions')
    button(bar,'取消','cancel')
    button(bar,proof?'确认提交':'复核本次操作',proof?'apply':'review','primary')
    pick('input').focus()
  }
  function schedule(){
    clearTimeout(poll)
    if(!demo && key && panel.open)poll=setTimeout(()=>load(true),5000)
  }
  async function call(path,body,accept,reason,background=false){
    if(demo || pending || !key)return
    if(!live())return lock('已自动锁定。')
    clearTimeout(poll)
    const ac=new AbortController()
    pending={ac,background}
    try{
      const response=await fetch(api+path,{method:'POST',mode:'same-origin',credentials:'same-origin',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'content-type':'application/json','x-agent-soul':'panel'},
        body:JSON.stringify({key,revision,...body}),signal:AbortSignal.any([ac.signal,AbortSignal.timeout(4500)])})
      if(!response.ok)throw Error()
      const value=await response.json()
      if(pending?.ac!==ac)return
      if(!live())return lock('已自动锁定。')
      accept(value)
      pending=null
      schedule()
    }catch{
      if(pending?.ac===ac)lock(reason)
    }
  }
  function load(polling=false){
    void call('/expressions',{status:'all'},v=>{
      const next=validate(v)
      if(polling && JSON.stringify(next)!==JSON.stringify(rows))return lock('说法或来源已变化，请重新解锁查看。')
      if(!polling){rows=next;draw()}
    },'无法读取说法，请核对查看密钥和本机权限。',polling)
  }
  function submit(final){
    const {row,action,proof}=choice
    if(final!==!!proof)return
    const pass=pick('input[type=password]')
    if(!pick('input[type=checkbox]').checked || (final && !pass?.value)){
      pick('[role=alert]').textContent=final?'请输入维护密钥并完成最终确认。':'请先核对这条说法。'
      return
    }
    const body={ref:row.ref,action}
    if(final){
      Object.assign(body,{correctionKey:pass.value,digest:proof.digest,ticket:proof.ticket,confirmed:true})
      pass.value=''
    }
    for(const el of panel.querySelectorAll('input,[data-er=apply],[data-er=review]'))el.disabled=true
    if(final)pick('[data-er=cancel]').disabled=true
    void call(final?'/expressions/apply':'/expressions',body,result=>{
      if(result?.schema!==1 || result.action!==action || !validRow(result.expression) || result.expression.ref!==row.ref)throw Error()
      if(!final){
        if(result.kind!=='expression-review' || result.ref!==row.ref || !hex(result.ticket) || !hex(result.digest) ||
            JSON.stringify(result.expression)!==JSON.stringify(row))throw Error()
        choice.proof={ticket:result.ticket,digest:result.digest}
        confirm()
        return
      }
      if(result.kind!=='expression-review-committed' || result.ok!==true || result.expression.status!==targets[action])throw Error()
      choice=null
      rows=[result.expression,...rows.filter(r=>r.ref!==row.ref)]
      draw('这条说法'+names[targets[action]]+'。原话已保留。')
    },final?'未能确认提交结果。请重新解锁核对，系统不会自动重试。':'来源或权限已变化，请重新解锁核对。')
  }
  panel.onclick=e=>{
    const b=e.target.closest('button')
    if(!b || b.disabled)return
    const act=b.dataset.er
    if(act==='close')return close()
    if(demo)return
    if(act==='cancel' && choice){interrupt();choice=null;draw();schedule();return}
    // A slow read may be superseded by a deliberate action, never by a second write.
    if(pending?.background){interrupt();schedule()}
    if(pending)return
    if(act==='unlock'){
      const input=pick('input')
      if(!input.value){pick('[role=alert]').textContent='请输入本机查看密钥。';return}
      key=input.value;input.value='';b.disabled=true
      openedAt=Date.now();started=performance.now()
      timer=setTimeout(()=>lock('已自动锁定。'),90000)
      load()
      return
    }
    if(!live())return lock('已自动锁定。')
    if(act==='choose' && !choice){
      const row=rows.find(r=>r.ref===b.closest('[data-er-ref]')?.dataset.erRef)
      if(!row || !Object.hasOwn(actions,b.dataset.erAction))return
      choice={row,action:b.dataset.erAction,proof:null};confirm();schedule()
    }else if(choice && (act==='review' || act==='apply'))submit(act==='apply')
  }
  panel.onkeydown=e=>{if(e.key==='Enter' && e.target.matches('input[type=password]') && !choice)pick('[data-er=unlock]')?.click()}
  panel.onchange=e=>{if(e.target.type==='checkbox' && !e.target.checked && choice){interrupt();choice=null;draw();schedule()}}
  panel.oncancel=e=>{e.preventDefault();close()}
  panel.onclose=()=>{if(!panel.open)clear()}
  const hidden=()=>{if(document.hidden && panel.open)close()}
  window.addEventListener('pagehide',close)
  document.addEventListener('visibilitychange',hidden)
  return {
    open(rev){
      if(panel.open || document.hidden)return
      revision=rev
      panel.showModal()
      if(demo){rows=validate(demo.expressions);draw()}else lock()
    },
    disposeView(){if(panel.open)close()},
    sync(s,enabled){if(panel.open && (!enabled || s.revision!==revision || s.phase!=='running'))close()},
    dispose(){
      close();panel.remove();style.remove()
      window.removeEventListener('pagehide',close)
      document.removeEventListener('visibilitychange',hidden)
    }
  }
}
