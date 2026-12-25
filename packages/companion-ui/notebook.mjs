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
    if (v?.schema!==schema || v.offsetMinutes!==480 || !dayOK(v.today) || typeof v.truncated!=='boolean' ||
        !Array.isArray(v.memories) || v.memories.length>200 ||
        !v.memories.every(r=>rowOK(r) && r.text.length<=240 && ['native','migration'].includes(r.source)) ||
        !Array.isArray(v.diary) || v.diary.length>2000 || !v.diary.every(r=>rowOK(r) && dayOK(r.day) && r.day<=v.today) ||
        !Array.isArray(v.people) || v.people.length>1 || !v.people.every(rowOK)) throw Error()
    for (const r of v.memories) {
      if (!Object.hasOwn(r,'correction')) continue
      const c=r.correction
      if (schema!==2 || !rowOK(c) || c.text.length>240 || c.text.length<2 ||
          !c.text.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(c.text) || c.text!==c.text.trim() ||
          c.text===r.text || dayOf(c)>v.today) throw Error()
    }
    if (schema===2 && (!v.memories.every(r=>refOK(r.ref)) ||
        new Set(v.memories.map(r=>r.ref)).size!==v.memories.length)) throw Error()
    return v
  }
  let data=null,revision='',key='',tab='diary',day='',expires=0,poll=0,timeout=0,pending=null
  const tabs=['diary','people','sources','search'], batch=30
  let query='',limit=batch
  function clear() {
    clearTimeout(timeout)
    clearTimeout(poll)
    pending?.abort()
    pending=null
    key=''; day=''; tab='diary'; data=null; expires=0
    query=''; limit=batch
    discardDraft()
    selected=''; impact=null; mode='forget'; scroll=0
    for (const el of panel.querySelectorAll('input,textarea')) el.value=''
    panel.replaceChildren()
  }
  function close() {
    clear()
    revision=''
    canDraft=false; canApply=false
    panel.close()
  }
  const heading='<div class="book-top"><h2>日记与人物印象</h2><button type="button" data-book="close">关闭</button></div>'
  function lock(reason='') {
    // Keep the requested destination through an unsuccessful first unlock.
    const next=data?'diary':tab
    clear()
    tab=next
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
  // Keep opaque references in memory only. Never put a source ID into the DOM.
  const targets=new WeakMap(), jumps=new WeakMap()
  const refOK=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s)
  let schema=1,selected='',impact=null,mode='forget',scroll=0
  function verifyImpact(result,index,ref) {
    const count=n=>Number.isSafeInteger(n) && n>=0
    const c=result?.counts, old=result?.legacy, links=result?.related
    const visible=new Set(index.memories.map(r=>r.ref))
    if (result?.schema!==1 || result.ref!==ref || !visible.has(ref) ||
        !c || !['facts','plans','closedPlans','quotes','expressions','minds'].every(k=>count(c[k])) ||
        c.facts<1 || c.quotes<1 || typeof result.unlisted!=='boolean' ||
        !Array.isArray(links) || new Set(links).size!==links.length ||
        !links.every(item=>item!==ref && visible.has(item)) ||
        c.facts<links.length+1 || (c.facts>links.length+1)!==result.unlisted ||
        typeof old?.configured!=='boolean' || old.diary!==index.diary.length || old.people!==index.people.length ||
        (!old.configured && (old.diary || old.people))) throw Error()
    return result
  }
  function quote(paper,r,full) {
    const card=entry(paper,source(r,full),r.text,'book-quote')
    showCorrection(card,r)
    if (schema===2) {
      const b=add(card,'button','book-preview','预览影响')
      b.type='button'
      targets.set(b,r.ref)
    }
    if (full) {
      const b=add(card,'button','','看这一天  ›')
      b.type='button'
      b.dataset.day=dayOf(r)
      jumps.set(b,r)
    }
    return card
  }
  function showCorrection(card,r) {
    if (!r.correction) return
    const note=add(card,'div','book-correction','')
    add(note,'small','','人工纠正 · 待核实 · '+stamp(r.correction.at))
    add(note,'span','',r.correction.text)
  }
  // Only search the current validated snapshot. Rebuild hits when a poll changes it.
  function searchResults() {
    const results=pick('.book-results'), status=pick('.book-search-count')
    results.replaceChildren()
    pick('[data-book=clear-search]').disabled=!query
    const term=query.trim().toLowerCase()
    if (!term) {
      status.textContent='输入关键词，查找日记、人物印象、原话和纠正记录。'
      return
    }
    const hits=[]
    for (const [kind,rows] of [['diary',data.diary],['profile',data.people],['quote',data.memories]]) {
      for (const r of rows) {
        const original=r.text.toLowerCase().indexOf(term)
        const edited=kind==='quote' && original<0 && r.correction
        const index=edited?r.correction.text.toLowerCase().indexOf(term):original
        if (index>=0) hits.push({kind,r,index,edited})
      }
    }
    hits.sort((a,b)=>b.r.at-a.r.at)
    status.textContent='找到 '+hits.length+' 条记录'+(data.truncated?' · 原话仅含最近 200 条可核验摘录':'')
    if (!hits.length) add(results,'p','book-empty','当前可见内容中没有匹配的记录。')
    for (const {kind,r,index,edited} of hits.slice(0,limit)) {
      let card
      if (kind==='quote') card=quote(results,r,true)
      else if (kind==='diary') {
        card=entry(results,r.day+' · 日记',r.text,'book-diary')
        const b=add(card,'button','','查看日记  ›')
        b.dataset.day=r.day
        jumps.set(b,r)
      } else {
        card=entry(results,stamp(r.at)+' · 人物印象',r.text,'book-profile')
        add(card,'button','','查看人物印象  ›').dataset.book='profile'
      }
      card.classList.add('book-hit')
      const content=edited?r.correction.text:r.text
      const match=content.slice(index,index+term.length)
      if (match.toLowerCase()===term) {
        const p=card.querySelector(edited?'.book-correction span':'p')
        p.textContent=content.slice(0,index)
        add(p,'mark','',match)
        p.append(content.slice(index+match.length))
      }
    }
    if (hits.length>limit) add(results,'button','book-more','显示更多').dataset.book='more-search'
  }
  function paintSearch(paper) {
    const bar=add(paper,'div','book-search-bar','')
    bar.setAttribute('role','search')
    const input=add(bar,'input','book-search','')
    input.type='search'
    input.placeholder='搜索日记、人物印象和原话'
    input.setAttribute('aria-label',input.placeholder)
    input.autocomplete='off'
    input.autocapitalize='off'
    input.setAttribute('autocorrect','off')
    input.spellcheck=false
    input.maxLength=120
    input.value=query
    add(bar,'button','','清空').dataset.book='clear-search'
    add(paper,'p','book-note book-search-count','').setAttribute('role','status')
    add(paper,'div','book-results','')
    // A populated search input can consume Escape before the dialog can close.
    input.onkeydown=e=>{
      if (e.key==='Escape' && !e.isComposing) {e.preventDefault(); close()}
    }
    input.oninput=()=>{
      query=input.value
      limit=batch
      searchResults()
      paper.scrollTop=0
    }
    searchResults()
  }
  // A manual recheck can authorize one exact wording. Polls only check the source.
  let canDraft=false,canApply=false,draft=null,ticket='',approvedText='',submitting=false
  async function sha256(text) {
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
    return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
  }
  function discardConfirmation() {
    ticket=''
    approvedText=''
    const box=pick('.draft-confirm')
    if (!box) return
    const pass=box.querySelector('input[type=password]')
    const consent=box.querySelector('input[type=checkbox]')
    if (pass) pass.value=''
    if (consent) consent.checked=false
    box.replaceChildren()
    box.remove()
  }
  function discardDraft() {
    discardConfirmation()
    submitting=false
    const editor=pick('.book-draft textarea')
    if (editor) editor.value=''
    for (const check of panel.querySelectorAll('.book-draft input')) check.checked=false
    draft=null
  }
  function draftMatches(v,previous) {
    return v?.schema===1 && v.kind==='correction-draft' && v.ref===selected &&
      v.revision===revision && refOK(v.digest) && typeof v.writerActive==='boolean' &&
      !impact.unlisted && impact.counts.facts===impact.related.length+1 &&
      JSON.stringify(v.related)===JSON.stringify(impact.related) &&
      Object.keys(impact.counts).every(k=>v.counts?.[k]===impact.counts[k]) &&
      v.rechecked===!!previous && (!previous ||
        (previous.digest===v.digest && previous.writerActive===v.writerActive))
  }
  function paintDraft(paper) {
    const r=data.memories.find(row=>row.ref===selected)
    const box=add(paper,'section','book-draft','')
    const top=add(box,'div','effect-head','')
    add(top,'button','','‹  放弃草稿').dataset.book='discard'
    add(top,'strong','','纠正草稿')
    add(top,'small','',canApply?'尚未提交':'仅此窗口')
    const original=add(box,'div','draft-original','')
    add(original,'small','',source(r,true))
    add(original,'p','',r.text)
    const label=add(box,'label','draft-label','')
    const row=add(label,'span','draft-title','')
    add(row,'strong','','我想更正为')
    const count=add(row,'small','','')
    const field=add(label,'textarea','','')
    field.rows=2
    field.placeholder='写下现在准确的说法，原话会保留'
    field.autocomplete='off'
    field.setAttribute('autocorrect','off')
    field.spellcheck=false
    field.autocapitalize='off'
    field.maxLength=240
    const scope=add(box,'div','draft-checks','')
    const c=impact.counts
    const labels=['我已对照原话，核实说话人和时间。']
    for (const ref of impact.related) {
      const item=data.memories.find(m=>m.ref===ref)
      labels.push('保留同源记忆「'+item.text+'」')
    }
    const summary=[['plans','条未结约定'],['closedPlans','条已结约定'],['expressions','条表达'],['minds','条心境']]
      .filter(([k])=>c[k]).map(([k,name])=>c[k]+' '+name).join('、')
    if (summary) labels.push('我知道还有 '+summary+'，需要另行核对。')
    if (impact.legacy.configured) labels.push('旧日记和人物印象要单独核对。')
    labels.push(canApply?'只纠正选中的一条，保留原话和其他记录。':'只核对这份草稿，保留原话和其他记录。')
    const checks=labels.map(text=>{
      const line=add(scope,'label','','')
      const input=add(line,'input','','')
      input.type='checkbox'
      input.autocomplete='off'
      add(line,'span','',text)
      return input
    })
    const foot=add(box,'div','draft-actions','')
    const status=add(foot,'div','draft-status','')
    status.setAttribute('role','status')
    const next=add(foot,'button','primary','复核来源')
    next.dataset.book='recheck'
    const message=demo?'离线练习 · 仅使用虚构资料':canApply?
      '复核时只发送文字摘要。确认提交后才会发送新说法。':'草稿文字留在这里，关闭后清空。'
    function update(edited) {
      discardConfirmation()
      if (edited) for (const check of checks) check.checked=false
      const value=field.value.trim()
      count.textContent=field.value.length+' / 240'
      const same=value===r.text.trim()
      const invalid=value.length<2 || value.length>240 || same || !value.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(value)
      next.disabled=invalid || checks.some(check=>!check.checked)
      status.textContent=same?'请写下与原话不同的内容。':value && invalid?'请填写至少两个字符，使用单行文字。':message
      status.classList.remove('checked')
    }
    field.oninput=()=>update(true)
    for (const check of checks) check.onchange=()=>update(false)
    update(false)
    paper.scrollTop=0
    field.focus({preventScroll:true})
  }
  function checkedDraft() {
    const status=pick('.draft-status')
    status.textContent=(demo?'离线复核完成':draft.writerActive?'来源一致，当前写入租约有效':'来源一致，当前为只读模式')+(canApply && draft.writerActive?' · 尚未写入':' · 未写入')
    status.classList.add('checked')
    pick('[data-book=recheck]').disabled=true
  }
  function showConfirmation(r,wording,issued) {
    discardConfirmation()
    const draftBox=pick('.book-draft')
    if (!draftBox || !canApply || !refOK(issued)) return
    ticket=issued
    approvedText=wording
    const box=add(draftBox,'form','draft-confirm','')
    box.autocomplete='off'
    const head=add(box,'div','confirm-head','')
    add(head,'strong','','确认提交本次纠正')
    add(head,'small','','保留原话，新增一条待核实覆盖记录（每条仅一次）')
    const compare=add(box,'div','confirm-compare','')
    const before=add(compare,'div','confirm-before','')
    add(before,'small','','保留的原话')
    add(before,'p','',r.text)
    const after=add(compare,'div','confirm-after','')
    add(after,'small','','提交的新说法')
    add(after,'p','',wording)
    const keyLabel=add(box,'label','confirm-key','独立纠正密钥')
    const pass=add(keyLabel,'input','','')
    pass.type='password'
    pass.autocomplete='off'
    pass.spellcheck=false
    pass.required=true
    pass.maxLength=128
    pass.placeholder='输入本机独立纠正密钥'
    const checkLine=add(box,'label','confirm-check','')
    const consent=add(checkLine,'input','','')
    consent.type='checkbox'
    consent.autocomplete='off'
    add(checkLine,'span','','我已对照原话与新说法，确认只提交这一次人工纠正。')
    const actions=add(box,'div','confirm-actions','')
    const note=add(actions,'span','confirm-note','仅发送给本机宿主，提交后清空密钥。')
    note.setAttribute('role','status')
    const submit=add(actions,'button','primary','确认提交纠正')
    submit.type='submit'
    submit.dataset.book='apply'
    submit.disabled=true
    const syncSubmit=()=>{
      submit.disabled=submitting || !ticket || !pass.value || !consent.checked
    }
    pass.oninput=syncSubmit
    consent.onchange=syncSubmit
    box.onsubmit=e=>{
      e.preventDefault()
      void submitCorrection()
    }
    pass.focus({preventScroll:true})
  }
  async function submitCorrection() {
    if (!canApply || submitting || !draft || !ticket || !selected || !panel.open) return
    const box=pick('.draft-confirm'), field=pick('.book-draft textarea')
    const pass=box?.querySelector('input[type=password]'), consent=box?.querySelector('input[type=checkbox]')
    if (!pass || !consent || !field || !consent.checked || !pass.value || field.value.trim()!==approvedText) return
    const correctionKey=pass.value, currentTicket=ticket, replacement=approvedText, target=selected, digest=draft.digest
    pass.value=''
    consent.checked=false
    ticket=''
    approvedText=''
    submitting=true
    for (const el of panel.querySelectorAll('.book-draft textarea,.book-draft input,.book-draft button')) el.disabled=true
    const note=box.querySelector('.confirm-note')
    if (note) note.textContent='正在提交纠正…'
    interrupt()
    const req=pending=new AbortController()
    const current=()=>pending===req && panel.open
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(4500)])
    let reason='结果未确认，请重新解锁核对。'
    try {
      const r=await fetch(new URL(api+'/notebook/correction/apply',location.origin),{
        method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'content-type':'application/json','x-agent-soul':'panel'},
        body:JSON.stringify({key,correctionKey,revision,ref:target,digest,replacement,confirmed:true,ticket:currentTicket}),signal})
      if (!current()) return
      if (!r.ok) {
        reason=r.status===403?'纠正密钥或权限无效，已锁定。请重新解锁核对。':
          r.status===409?'来源、租约或复核票据已失效，已锁定。请重新解锁核对。':
          '当前无法提交纠正，已锁定。请重新解锁核对。'
        throw Error()
      }
      const result=await r.json()
      if (!current()) return
      if (result?.schema!==1 || result.kind!=='correction-committed' || result.ok!==true) throw Error()
      if (document.hidden || Date.now()>=expires) return close()
      reason='纠正已提交，但刷新显示失败，已锁定。请重新解锁核对。'
      const fresh=await fetch(new URL(api+'/notebook',location.origin),{
        method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'content-type':'application/json','x-agent-soul':'panel'},
        body:JSON.stringify({key,revision,schema:2}),signal})
      if (!current()) return
      if (!fresh.ok) throw Error()
      const value=validate(await fresh.json())
      if (!current()) return
      if (document.hidden || Date.now()>=expires) return close()
      discardDraft()
      selected=''; impact=null; mode='forget'; submitting=false
      show(value)
      poll=setTimeout(read,5000)
    } catch {
      if (current()) lock(reason)
    } finally {
      if (pending===req) pending=null
      submitting=false
    }
  }
  function draftAction(recheck) {
    if (submitting || !canDraft || !selected || mode!=='correct' || !impact || impact.unlisted || recheck!==!!draft) return
    interrupt()
    if (demo) {
      if (recheck) return checkedDraft()
      draft={writerActive:false}
      return paint()
    }
    if (recheck) {
      discardConfirmation()
      for (const el of panel.querySelectorAll('.book-draft textarea,.book-draft input,[data-book=recheck]')) el.disabled=true
      pick('.draft-status').textContent='正在复核来源和关联记录…'
    } else {
      const trigger=pick('[data-book=draft]')
      trigger.textContent='正在核对…'
      trigger.disabled=true
    }
    void read(recheck?'recheck':'draft')
  }
  function paintImpact(paper) {
    if (draft) return paintDraft(paper)
    const heading=add(paper,'div','effect-head','')
    add(heading,'button','','‹  返回').dataset.book='back'
    add(heading,'strong','','影响预览')
    add(heading,'small','','只读 · 未改动')
    if (!impact) {
      add(paper,'p','book-empty','正在核对原话和关联记录…').setAttribute('role','status')
      return
    }
    const r=data.memories.find(row=>row.ref===selected)
    showCorrection(entry(paper,source(r,true),r.text,'book-selected'),r)
    const choices=add(paper,'div','effect-modes','')
    for (const [id,text] of [['forget','遗忘预览'],['correct','纠正预览']]) {
      const b=add(choices,'button','',text)
      b.dataset.mode=id
      b.setAttribute('aria-pressed',String(mode===id))
    }
    const correcting=mode==='correct'
    const note=correcting
      ? '只纠正这条记忆时，需逐项核对同一来源的其他记录。这里不会改写原话，也不会替换其他内容。'
      : '按现有遗忘规则，整条来源消息下的记忆会一起失效。下方统计包含你选中的这一条。'
    add(paper,'p','book-note effect-note',note)
    if (correcting && canDraft) {
      const launch=add(paper,'div','draft-launch','')
      if (r.correction) add(launch,'small','','这条原话已有一次人工纠正，不能重复提交。')
      else if (impact.unlisted) add(launch,'small','','有同源记忆暂不可见，无法起草。')
      else {
        add(launch,'small','',canApply?'先起草，再用独立纠正密钥确认。每条仅能提交一次。':'草稿仅在本窗口保留，关闭后清空。')
        add(launch,'button','primary','起草纠正').dataset.book='draft'
      }
    }
    const c=impact.counts
    const grid=add(paper,'dl','effect-grid','')
    for (const [k,label] of [['facts','记忆'],['quotes','原话片段'],['plans','未结约定'],['closedPlans','已结约定'],['expressions','表达习惯'],['minds','心境记录']]) {
      const box=add(grid,'div',c[k]?'affected':'','')
      add(box,'dt','',label)
      add(box,'dd','',String(c[k])).dataset.count=k
    }
    const effects=[]
    if (c.plans) effects.push(correcting?'核对约定的内容、时间和跟进意愿。':'未结约定会关闭，不再用于后续跟进。')
    if (c.closedPlans) effects.push(correcting?'已结约定也需要复核。':'已结约定的标题与摘录也会被清空。')
    if (c.expressions) effects.push(correcting?'核对原话中学到的表达。':'同源的表达记录会被移除。')
    if (c.minds) effects.push(correcting?'核对这一批对话共同形成的心境。':'同批对话共同形成的心境也会被移除。')
    if (!correcting) effects.push('专库里的同源摘录会被清除，平台聊天记录不受影响。')
    if (effects.length) add(paper,'p','book-note',effects.join(''))
    if (c.facts>1) {
      add(paper,'h4','',correcting?'还需核对的同源记忆':'会同时失效的其他记忆')
      for (const other of data.memories) if (impact.related.includes(other.ref))
        add(paper,'p','effect-related',other.text)
      if (impact.unlisted) add(paper,'p','book-note','还有同源记忆不在当前可见列表内，只计入数量。')
    }
    const manual=add(paper,'section','effect-manual','')
    add(manual,'strong','','旧日记与人物印象 · 需人工核对')
    if (!impact.legacy.configured) {
      add(manual,'p','','未接入旧资料，无法核对历史引用。')
      return
    }
    // Text matches in already approved records are navigation aids, never proof.
    const days=[...new Set(data.diary.filter(d=>d.text.includes(r.text)).map(d=>d.day))].sort().reverse()
    const profile=data.people.some(p=>p.text.includes(r.text))
    add(manual,'p','','已审核范围内有 '+data.diary.length+' 篇日记、'+data.people.length+' 条人物印象。旧资料缺少来源记录，不计入上方数量。')
    if (days.length || profile) {
      add(manual,'p','','以下内容含有相同文字，需自行确认是否相关。')
      for (const d of days.slice(0,5)) add(manual,'button','','查看 '+d).dataset.day=d
      if (days.length>5) add(manual,'p','','还有 '+(days.length-5)+' 个日期含有相同文字。')
      if (profile) add(manual,'button','','查看人物印象').dataset.book='profile'
    } else if (data.diary.length || data.people.length) {
      add(manual,'p','','没有找到完全相同的文字，仍可能有转述。')
    }
  }
  function paint(jump) {
    let reading
    const paper=pick('.book-paper')
    paper.replaceChildren()
    for (const el of panel.querySelectorAll('[data-tab]')) el.setAttribute('aria-pressed',String(el.dataset.tab===tab))
    if (selected) return paintImpact(paper)
    if (tab==='search') return paintSearch(paper)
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
      for (const r of data.memories) quote(paper,r,true)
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
      for (const r of entries) {
        const card=entry(paper,'旧版日记 · 已人工复核',r.text,'book-diary')
        if (r===jump) reading=card
      }
      if (!entries.length) empty('这一天没有可展示的日记。')
      const notes=data.memories.filter(r=>dayOf(r)===day)
      if (notes.length) {
        add(paper,'h4','','当日原话摘录')
        for (const r of notes) {
          const card=quote(paper,r,false)
          if (r===jump) reading=card
        }
      } else if (data.truncated) add(paper,'p','book-note','此页只包含最近 200 条可核验摘录。')
    }
    return reading
  }
  function show(v) {
    const first=!data
    data=v
    if (first) {
      day=v.diary.map(r=>r.day).sort().at(-1) || (v.memories[0]?dayOf(v.memories[0]):v.today)
      panel.classList.add('book-open')
      panel.innerHTML=heading+'<div class="book-nav"><button data-tab="diary">日记</button><button data-tab="people">人物印象</button><button data-tab="sources">记忆来源</button><button data-tab="search">搜索</button></div>'+
        '<section class="book-paper"></section><div class="book-bottom"><span></span>'+
        (demo?'':'<button data-book="reload">刷新</button><button data-book="lock">锁定</button>')+'</div>'
      pick('.book-bottom span').textContent=demo?'离线示例 · 虚构内容 · UTC+8':canApply?'可逐条纠正 · 90 秒后锁定':'本机只读 · UTC+8 · 90 秒后锁定'
    }
    if (!first && !selected && tab==='search') searchResults()
    else paint()
    if (first) pick(tab==='search'?'.book-search':'[data-tab][aria-pressed=true]').focus()
  }
  function interrupt() {
    clearTimeout(poll)
    pending?.abort()
    pending=null
  }
  function inspect(ref) {
    if (!data?.memories.some(m=>m.ref===ref) || schema!==2) return
    interrupt()
    const paper=pick('.book-paper')
    scroll=paper.scrollTop
    selected=ref; impact=null; mode='forget'
    if (demo) impact=verifyImpact(demo.impact(ref),data,ref)
    paint()
    paper.scrollTop=0
    pick('[data-book=back]').focus({preventScroll:true})
    if (!demo) void read()
  }
  async function read(action='refresh') {
    if (pending || submitting || !panel.open || demo) return
    clearTimeout(poll)
    const req=pending=new AbortController()
    const target=selected
    let reason='读取失败，已锁定。请核对权限和查看密钥。'
    const current=()=>pending===req && panel.open
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(4500)])
    const post=async (suffix,extra)=>{
      const r=await fetch(new URL(api+'/notebook'+suffix,location.origin),{
        method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'content-type':'application/json','x-agent-soul':'panel'},body:JSON.stringify({key,revision,...extra}),signal})
      if (r.status===409) reason='运行状态或审核资料已变化。请关闭并刷新面板。'
      if (!r.ok) throw Error()
      return r.json()
    }
    try {
      const value=validate(await post('',schema===2?{schema}:{}))
      if (!current()) return
      let result=null
      if (target) {
        reason='原话或关联记录已变化，请重新解锁核对。'
        if (!value.memories.some(m=>m.ref===target)) throw Error()
        result=verifyImpact(await post('/impact',{ref:target}),value,target)
      }
      if (!current()) return
      if (document.hidden || Date.now()>=expires) return close()
      const changed=JSON.stringify(data)!==JSON.stringify(value) || JSON.stringify(impact)!==JSON.stringify(result)
      if (draft || action==='draft') {
        if (changed) throw Error()
        const previous=draft
        const wantTicket=canApply && action==='recheck'
        const field=wantTicket?pick('.book-draft textarea'):null
        const wording=wantTicket?field?.value.trim():''
        const row=wantTicket?value.memories.find(m=>m.ref===target):null
        if (wantTicket && (!row || wording.length<2 || wording.length>240 || wording===row.text.trim() ||
            !wording.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(wording))) throw Error()
        const draftHash=wantTicket?await sha256(wording):null
        if (!current()) return
        const check=await post('/correction',{ref:target,...(previous?{digest:previous.digest}:{}),...(draftHash?{draftHash}:{})})
        if (!current()) return
        if (document.hidden || Date.now()>=expires) return close()
        if (!draftMatches(check,previous)) throw Error()
        if (wantTicket && (!check.writerActive || !refOK(check.ticket))) throw Error()
        if (!wantTicket && Object.hasOwn(check,'ticket')) throw Error()
        const issued=wantTicket?check.ticket:''
        const {ticket:_,...snapshot}=check
        draft=snapshot
        if (!previous) paint()
        if (action==='recheck') {
          for (const el of panel.querySelectorAll('.book-draft textarea,.book-draft input')) el.disabled=false
          checkedDraft()
          if (wantTicket) showConfirmation(row,wording,issued)
        }
      } else if (changed) {
        const focus=document.activeElement?.dataset?.book==='back'
        impact=result
        show(value)
        if (focus && target) pick('[data-book=back]').focus({preventScroll:true})
      }
      poll=setTimeout(read,5000)
    } catch {
      if (current()) lock(reason)
    } finally { if (pending===req) pending=null }
  }
  function open(rev,enabled=false,start='diary',corrections=false,apply=false) {
    if (panel.open || document.hidden) return
    tab=tabs.includes(start)?start:'diary'
    revision=rev
    schema=enabled?2:1
    canDraft=enabled && (corrections || !!demo)
    canApply=canDraft && !demo && apply===true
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
    if (submitting) return
    if (a==='reload') return void read()
    if (a==='apply') return
    if (a==='draft' || a==='recheck') return draftAction(a==='recheck')
    if (a==='discard') {
      interrupt()
      discardDraft()
      paint()
      pick('[data-book=draft]').focus()
      if (!demo) void read()
      return
    }
    if (a==='clear-search') {
      const input=pick('.book-search')
      input.value=query=''
      limit=batch
      searchResults()
      input.focus()
      return
    }
    if (a==='more-search') {
      const next=limit
      limit+=batch
      searchResults()
      const hit=panel.querySelectorAll('.book-hit')[next]
      if (hit) {hit.tabIndex=-1; hit.focus({preventScroll:true})}
      return
    }
    if (targets.has(el)) return inspect(targets.get(el))
    if (el.dataset.mode && impact) {
      interrupt()
      mode=el.dataset.mode
      if (!demo) void read()
      paint()
      pick('[data-mode="'+mode+'"]').focus({preventScroll:true})
      return
    }
    const previous=selected
    if (previous) {
      interrupt()
      discardDraft()
      selected=''; impact=null
    }
    if (a==='back') {
      paint()
      const paper=pick('.book-paper')
      paper.scrollTop=scroll
      Array.from(paper.querySelectorAll('.book-preview')).find(b=>targets.get(b)===previous)?.focus({preventScroll:true})
      if (!demo) void read()
      return
    }
    if (a==='profile') tab='people'
    else if (tabs.includes(el.dataset.tab)) tab=el.dataset.tab
    else if (el.dataset.day) {day=el.dataset.day; tab='diary'}
    else if (a==='today') day=data.today
    else if (el.dataset.step) day=new Date(Date.parse(day)+Number(el.dataset.step)*86400000).toISOString().slice(0,10)
    else return
    const reading=paint(jumps.get(el))
    pick('.book-paper').scrollTop=0
    if (tab==='search') pick('.book-search').focus()
    if (reading) {
      reading.tabIndex=-1
      reading.focus({preventScroll:true})
      reading.scrollIntoView({block:'nearest'})
    }
    if (previous && !demo) void read()
  }
  panel.oncancel=e=>{e.preventDefault();close()}
  panel.onclose=()=>{if (!panel.open) clear()}
  const hidden=()=>{if (document.hidden && panel.open) close()}
  document.addEventListener('visibilitychange',hidden)
  window.addEventListener('pagehide',close)
  return {
    open,
    sync(s,writable){
      if (panel.open && (![157,161].includes(s?.version) || s.notebook!==true || s.phase!=='running' ||
          s.revision!==revision || (schema===2 && s.notebookImpact!==true) ||
          (canDraft && !demo && s.notebookCorrection!==true) || (canApply && !writable))) close()
    },
    dispose(){
      close()
      window.removeEventListener('pagehide',close)
      document.removeEventListener('visibilitychange',hidden)
      panel.remove();style.remove()
    },
  }
}
