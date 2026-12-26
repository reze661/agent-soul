// Bundled only into the DSH client. No contributor records in the status summary.
export function createShareReview(root,api,demo,css) {
  // Separate from the owner's notebook and the module-management credential.
  const style=document.createElement('style'),panel=document.createElement('dialog')
  style.textContent=css
  panel.className='as-share'
  panel.setAttribute('aria-label','群分享复核')
  root.append(style,panel)
  let revision='',key='',list=null,choice=null,pending=null,expires=0,timer=0,poll=0,deadline=0
  const labels={approve:'同意这份稿件',decline:'不同意',withdraw:'撤销我的同意'}
  const final={approve:'确认同意',decline:'确认不同意',withdraw:'确认撤销'}
  const pick=s=>panel.querySelector(s)
  const add=(parent,tag,text,cls='')=>{
    const el=document.createElement(tag)
    el.className=cls;el.textContent=text;parent.append(el)
    return el
  }
  const button=(parent,label,act,cls='')=>{
    const el=add(parent,'button',label,cls)
    el.type='button';el.dataset.share=act
    return el
  }
  const stamp=at=>new Date(at+28800000).toISOString().slice(0,19).replace('T',' ')
  const time=at=>Number.isSafeInteger(at) && at>0 && at<8640000000000000-28800000
  const validLabel=s=>typeof s==='string' && /^[\p{Script=Han}a-zA-Z0-9·_-]{2,24}$/u.test(s)
  const hex=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
  function validate(v){
    if (v?.schema!==1 || ![v.reviewer,v.group,v.recipient].every(validLabel) || typeof v.canApprove!=='boolean' ||
        !Array.isArray(v.cards) || v.cards.length>32 || new Set(v.cards.map(r=>r.ref)).size!==v.cards.length ||
        v.cards.some(r=>!hex(r.ref) || typeof r.version!=='string' || !/^[a-f0-9]{16}$/.test(r.version) ||
          typeof r.text!=='string' || !r.text.trim() || r.text.length>150 || !r.text.isWellFormed() || !time(r.until) ||
          (!demo && r.until<=Date.now()) || typeof r.active!=='boolean' || typeof r.approved!=='boolean' ||
          !Number.isInteger(r.contributors) || r.contributors<1 || r.contributors>8 || !Array.isArray(r.own) ||
          !r.own.length || r.own.length+r.contributors>9 || !r.own.every(at=>time(at) && at<r.until))) throw Error()
    return v
  }
  function interrupt(){
    clearTimeout(poll);pending?.abort();pending=null
  }
  function clear(){
    interrupt();clearTimeout(timer);clearTimeout(deadline)
    key='';list=null;choice=null;expires=0
    for (const el of panel.querySelectorAll('input')) {el.value='';el.checked=false}
    panel.replaceChildren()
  }
  function close(){
    clear();revision='';panel.close()
  }
  function top(title){
    const head=add(panel,'header','','share-top')
    add(head,'h2',title)
    button(head,'关闭','close')
  }
  function lock(reason=''){
    clear()
    panel.classList.remove('share-open')
    top('群分享复核')
    const form=add(panel,'form','')
    form.autocomplete='off'
    add(form,'p','只看涉及你本人的稿件。请使用本人为这个群保管的复核凭据。不要输入 QQ 密码或主人的密钥。')
    const label=add(form,'label','个人复核凭据')
    const field=add(label,'input','')
    Object.assign(field,{type:'password',autocomplete:'off',spellcheck:false,required:true,maxLength:69})
    add(form,'div',reason,'share-error').setAttribute('role','alert')
    const submit=button(form,'查看我的稿件','unlock','primary')
    submit.type='submit'
    form.onsubmit=e=>{
      e.preventDefault()
      if (pending || demo || !panel.open)return
      key=field.value;field.value=''
      if (!/^asr1_[0-9a-f]{64}$/.test(key)) return lock('请核对本人凭据。')
      field.disabled=true;submit.disabled=true
      expires=Date.now()+90000
      timer=setTimeout(()=>lock('已自动锁定，请重新核对。'),90000)
      void refresh()
    }
    field.focus()
  }
  function describe(parent,r) {
    const header=add(parent,'div','','share-between')
    add(header,'strong',r.approved?'我已同意':'等我核对',r.approved?'share-ok':'share-wait')
    add(header,'small','稿件版本  '+r.version)
    add(parent,'blockquote',r.text)
    const facts=add(parent,'dl','')
    const line=(label,value)=>{add(facts,'dt',label);add(facts,'dd',value)}
    line('收件人',list.recipient+' · 仅好友私聊')
    line('分享范围',r.active?'问起时可以讲，也允许主动讲。两种方式合计一次。':'仅在对方明确问起时讲一次，不主动讲。')
    line('有效至',stamp(r.until)+'  UTC+8')
    line('参与人',r.contributors+' 人须分别同意 · 你提供了 '+r.own.length+' 条来源')
    line('我的发言时间',r.own.map(t=>stamp(t)).join('、')+'  UTC+8')
  }
  function draw(message=''){
    panel.replaceChildren()
    panel.classList.add('share-open')
    top(choice?final[choice.action]:'群分享复核')
    const scroll=add(panel,'div','','share-scroll')
    const intro=add(scroll,'div','','share-intro')
    add(intro,'b',list.group+'  ·  '+list.reviewer)
    add(intro,'small',demo?'只读示例 · 以下均为虚构稿件':'只显示与你有关的定稿，不显示群聊原文或其他人的决定。')
    if (message) add(scroll,'p',message,'share-notice').setAttribute('role','status')
    if (!demo && !list.canApprove) add(scroll,'p','当前不能新增同意，你仍可拒绝稿件或撤销已有同意。','share-notice')
    if (choice) {
      const {row,action}=choice
      const article=add(scroll,'article','','share-card')
      describe(article,row)
      const area=add(article,'div','','share-confirm')
      const approve=action==='approve'
      add(area,'p',approve?'本次只为你本人记录决定。仍需所有参与人同意同一版本，确认时不会发送消息。':
        '你的这些来源将停止用于分享，其他使用相同来源的稿件也会停下。已经发出的内容无法在这里收回。')
      const check=text=>{
        const label=add(area,'label','')
        const box=add(label,'input','')
        box.type='checkbox'
        add(label,'span',text)
        box.onchange=()=>{apply.disabled=checks.some(el=>!el.checked)}
        return box
      }
      const checks=[check(approve?'我是上述参与人，已核对定稿、收件人、期限与分享范围，同意这份定稿。':
        action==='decline'?'我不同意，并停用上述本人来源。':'我要撤销同意，并停用上述本人来源。')]
      if (approve && row.active) checks.push(check('我也同意在时机合适时，主动向这位收件人讲这一次。'))
      const actions=add(area,'div','','share-actions')
      button(actions,'返回核对','back')
      const apply=button(actions,final[action],'apply',approve?'primary':'share-danger')
      apply.disabled=true
    } else {
      if (!list.cards.length) add(scroll,'p','目前没有可以复核的稿件。','share-none')
      for (const [i,row] of list.cards.entries()) {
        const article=add(scroll,'article','','share-card')
        describe(article,row)
        if (demo) {
          const details=add(article,'details','')
          add(details,'summary',row.approved?'如何撤销这份同意？':'同意前要核对什么？')
          add(details,'p',row.approved?'在已授权的本机页面，选择“撤销我的同意”并确认。本人这些来源将不再用于分享，已发出的内容无法收回。':
            '核对本人身份、收件人、文稿、范围和期限。允许主动讲时还需单独勾选。大家同意同一版本后，两种方式合计只能讲一次。')
          continue
        }
        const actions=add(article,'div','','share-actions')
        for (const act of row.approved?['withdraw']:list.canApprove?['decline','approve']:['decline']) {
          const b=button(actions,labels[act],act,act==='approve'?'primary':'share-caution')
          b.dataset.index=String(i)
        }
      }
    }
    const bottom=add(panel,'footer','','share-between')
    add(bottom,'small',demo?'离线演示 · 不产生任何授权':'本机查看 · 90 秒后锁定')
    if (!demo) button(bottom,'锁定','lock')
    else button(bottom,'知道了','close')
    scroll.tabIndex=-1
    scroll.focus({preventScroll:true})
    scroll.scrollTop=0
  }
  function arm() {
    clearTimeout(poll);clearTimeout(deadline)
    if (!list || demo)return
    poll=setTimeout(()=>void refresh(),5000)
    if (list.cards.length) {
      const wait=Math.min(...list.cards.map(r=>r.until))-Date.now()
      deadline=setTimeout(()=>lock('有稿件已到期，请重新查看。'),Math.max(0,Math.min(wait,90000)))
    }
  }
  async function call(kind,body,done){
    if (!panel.open || demo || !key || document.hidden || Date.now()>=expires) return close()
    interrupt()
    const request=pending=new AbortController()
    panel.setAttribute('aria-busy','true')
    try {
      const response=await fetch(new URL(api+'/share/'+kind,location.origin),{method:'POST',mode:'same-origin',
        credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'content-type':'application/json','x-agent-soul':'panel'},
        signal:AbortSignal.any([request.signal,AbortSignal.timeout(4500)]),
        body:JSON.stringify({key,revision,...body})})
      if (!response.ok) throw Error()
      const result=await response.json()
      if (pending!==request || !panel.open)return
      if (document.hidden || Date.now()>=expires)return close()
      done(result)
      if (pending===request)arm()
    } catch {
      if (pending===request)lock(kind==='apply'?'结果未能确认，请重新解锁查看。不会自动重试。':
        '未能核对凭据、稿件或当前权限，请重新查看。')
    } finally {
      if (pending===request)pending=null
      if (!pending)panel.setAttribute('aria-busy','false')
    }
  }
  function refresh(message='') {
    return call('list',{},result=>{
      const next=validate(result)
      if (list && JSON.stringify(list)!==JSON.stringify(next)) throw Error()
      if (!list) {list=next;draw(message)}
    })
  }
  panel.onclick=e=>{
    const button=e.target.closest('button')
    if (!button || button.disabled)return
    const act=button.dataset.share
    if (act==='close')return close()
    if (!list || demo)return
    if (act==='lock')return lock()
    if (panel.dataset.submitting==='true')return
    if (act==='back') {interrupt();choice=null;draw();void refresh();return}
    if (act==='apply' && choice) {
      const {action,row,ticket}=choice
      if (Array.from(panel.querySelectorAll('.share-confirm input')).some(el=>!el.checked))return
      button.disabled=true
      const back=pick('[data-share=back]')
      if (back) back.disabled=true
      panel.dataset.submitting='true'
      void call('apply',{action,ref:row.ref,ticket,confirmed:true},result=>{
        if (result.schema!==1 || result.ok!==true || result.action!==action)throw Error()
        choice=null;list=null;panel.replaceChildren()
        top('正在核对结果')
        void refresh(action==='approve'?'已记录你的同意。此次确认没有发送消息。':
          action==='decline'?'已拒绝，相关本人来源已停用。':'同意已撤销，相关本人来源已停用。')
      }).finally(()=>{delete panel.dataset.submitting})
      return
    }
    if (choice || !Object.hasOwn(labels,act))return
    const row=list.cards[Number(button.dataset.index)]
    if (!row || (row.approved?act!=='withdraw':act==='withdraw') || (act==='approve' && !list.canApprove))return
    void call('review',{action:act,ref:row.ref},result=>{
      if (result?.schema!==1 || result.kind!=='share-review' || result.action!==act || result.ref!==row.ref || !hex(result.ticket)) throw Error()
      choice={action:act,row,ticket:result.ticket};draw()
    })
  }
  panel.oncancel=e=>{e.preventDefault();close()}
  panel.onclose=()=>{if(!panel.open)clear()}
  const hidden=()=>{if (document.hidden && panel.open)close()}
  document.addEventListener('visibilitychange',hidden)
  window.addEventListener('pagehide',close)
  return {
    open(rev){
      if (panel.open || document.hidden) return
      revision=rev
      if (demo) {list=validate(demo.share);draw();panel.showModal()}
      else {panel.showModal();lock()}
    },
    disposeView(){if(panel.open)close()},
    sync(state,enabled){
      if (panel.open && (!enabled || state.revision!==revision || (!demo && list?.canApprove && state.shareApproval!==true))) close()
    },
    dispose(){
      close();panel.remove();style.remove()
      document.removeEventListener('visibilitychange',hidden)
      window.removeEventListener('pagehide',close)
    }
  }
}
