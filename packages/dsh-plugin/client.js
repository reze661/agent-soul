// The main companion and the compact settings slot use one module controller per mount.
window.__ModuleLoader__.load({
  id:'dsh-agent-soul',
  factory:function(require){
    const React=require('react'), h=React.createElement
    const id='dsh-agent-soul', api='/api/agent-soul-runtime'
    const icons={
      book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
      initiative:'M3 12 21 3l-6 18-4-7-8-2Zm8 2L21 3',
      group:'M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a4 4 0 0 1 0 7m1 3a5 5 0 0 1 5 5',
      stickers:'M20 13V8a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v8a5 5 0 0 0 5 5h5l7-8Zm-7 8v-4a4 4 0 0 1 4-4h3 M8 9h.1m5 0h.1M7 13q2 2 4 1',
      voice:'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
      persona:'M20 21v-2c0-4-4-6-8-6s-8 2-8 6v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
      ownerMemory:'M4 5c0-4 16-4 16 0s-16 4-16 0v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0',
      reflection:'M3 10a9 9 0 0 1 16-4l2 3m0-6v6h-6M21 14a9 9 0 0 1-16 4l-2-3m0 6v-6h6',
      expression:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 10h.1m7.8 0h.1M8 14q4 5 8 0',
      listener:'M4 16H3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4h-7l-6 4v-6Zm4-7h8m-8 4h5',
      guard:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6L12 2Zm-4 9 3 3 5-5',
      refresh:'M3 11a9 9 0 1 1 2 7M3 4v7h7',arrow:'m9 6 6 6-6 6',check:'m5 12 4 4 10-10',
      pause:'M8 5v14M16 5v14',play:'M6 4v16l14-8z',info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v5m0-9v.1'
    }
    const icon=(key,size=20)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[key]+'"/></svg>'
    const tabs=['全部','互动','记忆与人格','接入与保护']
    const rows=[
      ['initiative','主动联系',1,'在合适的时候，接着之前的话题聊。','仅限已绑定的私聊。会考虑安静时段、消息间隔和你最近说过的话。','暂停会取消正在等候的跟进。恢复后，从下一轮私聊重新判断。'],
      ['group','群聊回应',1,'在已授权的群里，只回应明确的 @。','群聊无法读取私聊记忆和私人关系卡。','暂停会拦下还没发送的群回复，私聊照常。恢复后只处理新消息。'],
      ['stickers','表情包',1,'根据语境，从已复核的图库里挑选。','仅用于绑定的私聊。不会把图片、文件路径或标注内容带到管理页。','暂停后继续用文字回复，保留已有表情和标注。'],
      ['voice','语音回复',1,'合适时用声音回应，也可以只打字。','语音依赖宿主提供的合成服务。服务不可用时，仍然可以发文字。','暂停后不再合成新语音，未发出的语音会退回文字。'],
      ['expression','表达习惯',1,'让措辞和语气贴合当下的对话。','私聊中的语气和表达偏好不参与群聊。','由本地配置管理。暂停图片和语音不会关掉文字表达。'],
      ['persona','私人关系卡',2,'保留熟悉的称呼和相处方式。','按账号绑定，仅在相应的私聊生效。管理页不展示关系卡原文。','更新关系卡后，在本机核对角色和绑定账号。'],
      ['ownerMemory','私聊记忆',2,'需要时找回相关的旧事和约定。','只读取已绑定的专库。交接未完成或发生回退时停止读取。','只读接入与自动反思分别管理，避免多个实例同时写入。'],
      ['reflection','自动反思',2,'从 OneBot 确认发送的私聊中提取记忆。','需要有效的专库写入权。群聊和其他会话不参与这份记忆。','交接写入权前，应先停用原写入方并验证备份。'],
      ['listener','QQ 消息入口',3,'接收通过本机校验的消息。','HTTP 只显示本机监听状态。WebSocket 连接后还需核对登录账号。','仅在本地配置中管理账号、回调地址和令牌。'],
      ['guard','预算与急停',3,'控制模型用量，保留紧急暂停能力。','启用投递后，绑定账号可以私聊发送“急停”。重载不会清除急停标记。','请在本机确认暂停原因。管理页无法清除急停或扩大投递权限。']
    ]
    const issues={notebook:'请核对专库交接、只读权限和旧资料审核设置。',inbound:'请检查私聊引用、图片理解和语音转写三个开关。',authorization:'宿主尚未授权。请从已登录的宿主内打开管理台。',unavailable:'宿主服务暂未就绪，请稍后刷新。',version:'管理页和插件版本不匹配，请重新加载同一版插件。',model_url:'请核对模型地址。',send_url:'请使用本机回环发送地址。',listener:'请核对 QQ 启用状态、监听地址和回填开关。',transport:'请核对本地配置中的 QQ 接入方式。',ws_url:'请使用本机回环 WebSocket 地址。',journal:'本地去重库不可用，请检查数据目录。',writer_busy:'原实例的写入租约尚未释放，正在自动等待。',port:'请检查 QQ 监听端口。',config_file:'请检查配置文件。',guard:'请核对预算和急停设置。',writer:'请核对专库写入权限。',sender_busy:'无法独占此账号的发送权，请核对是否有其他插件实例运行。',already_running:'数据目录正被另一个实例使用。',port_busy:'QQ 入口端口已被占用。',handoff:'请核对旧发送方的交接状态。',group_consent:'群聊授权不完整。',owner_binding:'请核对私聊账号绑定。',profile:'请核对私人关系卡。',pack:'请核对表情图库。',writer_lost:'记忆写入权已失效。',model:'模型配置不完整。',adapter_token:'请检查入口令牌。',missing_store:'缺少已交接的记忆库。',store_inactive:'记忆库未激活或已回退。',not_enabled:'本地配置尚未启用。',stop_file:'急停标记写入失败，投递已暂停。'}
    const mountWorkspace=/* EMBED_WORKSPACE */ null
    const mountNotebook=/* EMBED_NOTEBOOK */ null
    const mountShare=/* EMBED_SHARE */ null
    const mountExpression=/* EMBED_EXPRESSION */ null
    const backgrounds=/* EMBED_GALLERY */ null
    const css=`
    .as148{--ink:#203832;--sub:#63746f;--muted:#73857f;--line:#e1e8e4;--teal:#146d62;--mint:#e4f3ed;--card:#fff;--bg:#f6f8f6;--wash:#edf2ef;--gold:#925a20;--sand:#fff0dd;container:agent / inline-size;display:block;color:var(--ink);background:var(--bg);font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;letter-spacing:0;text-align:left;color-scheme:light;min-height:100%;isolation:isolate}
    .as148 *{box-sizing:border-box}.as148 svg{display:block;flex-shrink:0}.as148 button,.as148 input{font:inherit;color:inherit;border:0;margin:0}.as148 button{display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;background:none;border-radius:9px;padding:7px 11px;min-height:36px;line-height:1.45;transition:background .15s}.as148 button:hover{background:var(--wash)}.as148 :focus-visible{outline:3px solid #55aba2;outline-offset:2px}.as148 button:disabled{opacity:.55;cursor:wait}
    .as148 .wrap{margin:auto;max-width:1112px;padding:26px 36px 40px}.as148 .bar,.as148 .brand,.as148 .actions,.as148 .line,.as148 .metrics,.as148 .title,.as148 .tag,.as148 .foot{display:flex;align-items:center;gap:10px}.as148 .bar,.as148 .line,.as148 .title,.as148 .foot{justify-content:space-between}
    .as148 .brand{font-size:21px;font-weight:700;letter-spacing:-.6px}.as148 .brand small{font-size:11px;letter-spacing:.4px;color:var(--sub);font-weight:500}.as148 .logo{background:#16675e;border-radius:12px;display:grid;place-items:center;width:37px;height:37px}
    .as148 .actions{gap:8px;font-size:13px}.as148 .refresh{border:1px solid var(--line);background:var(--card)}.as148 .demo{color:var(--gold);background:var(--sand);padding:4px 10px;border-radius:20px;font-size:12px}
    .as148 .hero{margin:24px 0 26px;position:relative;background:linear-gradient(110deg,#e1f2e9,#d9f0ee);border-radius:20px;overflow:hidden;color:#194c44;padding:24px 30px;min-height:172px;display:flex;align-items:center}.as148 .heroCopy{position:relative;max-width:61%}.as148 .kicker{font-size:12px;display:flex;align-items:center;gap:8px;color:#356a60}.as148 .dot{width:8px;height:8px;background:#22967d;border-radius:50%;box-shadow:0 0 0 4px #21856f17}.as148 .dot.warn{background:#c28437}
    .as148 h1,.as148 h2,.as148 h3,.as148 p{color:inherit;margin:0;padding:0;line-height:1.45}.as148 h1{font-size:28px;letter-spacing:-.8px;font-weight:650;margin:5px 0 14px}.as148 .metrics{font-size:13px;gap:0;flex-wrap:wrap}.as148 .metrics span+span{border-left:1px solid #94bfb5;padding-left:16px;margin-left:16px}.as148 .metrics b{font-size:17px;font-weight:600;margin-right:4px}
    .as148 h2{font-size:19px;font-weight:650}.as148 h3{font-size:20px;font-weight:650}.as148 .title small,.as148 .foot{font-size:12px;color:var(--sub)}
    .as148 .tabs{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin:13px 0 17px}.as148 .tabs button{font-size:13px;color:var(--sub);font-weight:500;padding:6px 14px}.as148 .tabs button[aria-pressed=true]{background:var(--ink);color:var(--card)}
    .as148 .columns{display:grid;grid-template-columns:minmax(0,1.37fr) minmax(280px,1fr);gap:20px;align-items:start}
    .as148 .list,.as148 .detail{background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden}.as148 .list{padding:7px}.as148 .row{display:flex;width:100%;min-height:64px;border-radius:11px;text-align:left;padding:10px 12px;gap:13px}
    .as148 .row[aria-pressed=true]{background:var(--mint)}.as148 .row[aria-pressed=true] .glyph{background:var(--card)}
    .as148 .row .label{flex:1;font-weight:550;font-size:14px}.as148 .glyph{display:grid;place-items:center;height:37px;width:37px;background:var(--wash);color:var(--teal);border-radius:11px;flex-shrink:0}
    .as148 .g2{color:#76669d;background:#8874bf15}.as148 .g3{color:#536e93;background:#517cb811}.as148 .row>svg{color:var(--muted)}
    .as148 .tag{font-size:12px;gap:6px;color:var(--teal);font-weight:500;white-space:nowrap}.as148 .tag:before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}.as148 .attention{color:var(--gold)}.as148 .muted{color:var(--muted)}
    .as148 .detail{padding:23px;position:sticky;top:12px}.as148 .detail .glyph{width:46px;height:46px;border-radius:14px;background:var(--mint)}.as148 .detail h3{margin:16px 0 5px}.as148 .detail p{font-size:13px;color:var(--sub);line-height:1.8}.as148 .section{border-top:1px solid var(--line);margin-top:19px;padding-top:17px}.as148 .section strong{display:block;font-weight:600;font-size:13px;margin-bottom:5px}
    .as148 .social-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;flex-wrap:wrap}
    .as148 .social dl{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:7px 10px;font-size:13px;margin:6px 0 10px}
    .as148 .social dt,.as148 .social dd{margin:0}.as148 .social .muted{color:var(--sub)}.as148 .social p{font-size:12px;line-height:1.7}
    .as148 .primary{background:var(--teal);color:var(--card);font-weight:550;padding:11px 12px}.as148 .primary:hover{background:var(--ink)}.as148 .wide{width:100%;margin-top:22px}.as148 .hint{background:var(--wash);font-size:12px;line-height:1.7;color:var(--sub);padding:12px;border-radius:10px;margin-top:15px;display:flex;gap:8px;align-items:flex-start}.as148 .hint svg{margin-top:2px}.as148 .notice{color:var(--gold);background:var(--sand);padding:12px 16px;margin-bottom:18px;border-radius:11px;font-size:13px}
    .as148 .foot{margin-top:20px;gap:14px;flex-wrap:wrap}.as148 .flash{font-size:13px;color:var(--teal);margin-top:14px}.as148 .flash:empty{margin:0}
    .as148 dialog{background:var(--card);color:var(--ink);width:min(380px,90vw);margin:auto;border:1px solid var(--line);padding:24px;border-radius:18px;box-shadow:0 20px 70px #132c3040}.as148 dialog::backdrop{background:#122a3266}.as148 dialog p{color:var(--sub);font-size:14px;line-height:1.7;margin:14px 0}.as148 dialog label{font-size:13px}.as148 dialog input{width:100%;background:var(--bg);border:1px solid var(--line);padding:9px;border-radius:8px;margin:6px 0 10px}.as148 dialog .actions{justify-content:flex-end;margin-top:20px}
    .as148 .inline{display:none}.as148 .as-scroll{overflow:auto;height:100%}
    @container agent (max-width:720px){.as148 .wrap{padding:18px 15px 26px}.as148 .columns{display:block}.as148 .side{display:none}.as148 .inline{display:block}.as148 .detail{padding:15px;border:0;position:static}.as148 .detail .line{display:none}.as148 .detail h3{display:none}.as148 .hero{padding:20px;min-height:145px}.as148 h1{font-size:23px}.as148 .heroCopy{max-width:70%}.as148 .metrics span+span{margin-left:10px;padding-left:10px}.as148 .tabs button{padding:5px 10px}.as148 .hero{margin:18px 0}.as148 .brand small{display:none}.as148 .kicker{font-size:11px}}
    @container agent (max-width:490px){.as148 .brand{font-size:17px;gap:7px}.as148 .logo{height:31px;width:31px}.as148 .refresh span,.as148 .title small{display:none}.as148 .heroCopy{max-width:100%}.as148 .hero{align-items:flex-end;padding:18px 15px;min-height:158px}.as148 h1{font-size:20px;max-width:59%;margin:10px 0 22px}.as148 .metrics{font-size:12px}.as148 .metrics b{font-size:15px}.as148 .tabs{gap:1px}.as148 .tabs button{font-size:12px;padding:4px 8px}.as148 .row{gap:9px;padding:9px;min-height:58px}.as148 .row .label{font-size:13px}.as148 .kicker{max-width:60%}}
    .as148 .checklist{border:1px solid var(--line);border-radius:14px;margin:0 0 22px;background:var(--card);overflow:hidden}
    .as148 .checktop{width:100%;padding:14px 17px;gap:10px;color:var(--teal)}.as148 .checktop b{color:var(--ink);font-size:15px}.as148 .chip{background:var(--mint);padding:3px 9px;font-size:12px;border-radius:16px}.as148 .amber{background:var(--sand);color:var(--gold)}.as148 .more{margin-left:auto;font-size:13px}
    .as148 .checktop[aria-expanded=true] svg:last-child{transform:rotate(90deg)}.as148 .checks{display:grid;gap:1px;grid-template-columns:1fr 1fr;background:var(--line);border-top:1px solid var(--line)}.as148 .checkline{display:block;padding:14px 18px;text-align:left;background:var(--card);border-radius:0;height:100%}.as148 .checkline:focus-visible,.as148 .checktop:focus-visible{outline-offset:-3px}.as148 .checkhead{display:flex;align-items:center;gap:12px;justify-content:space-between}.as148 .desc,.as148 .checknote{display:block;color:var(--sub);font-size:12px;line-height:1.7;margin-top:6px}.as148 .checknote{margin:0;padding:10px 18px;background:var(--wash)}
    @container agent (max-width:620px){.as148 .checks{grid-template-columns:1fr}.as148 .checktop{padding:12px;gap:7px}.as148 .checkline{padding:12px 14px}}
    @media(prefers-color-scheme:dark){.as148{--ink:#e4ede9;--sub:#a8bab5;--muted:#9aada8;--line:#324542;--teal:#85d7c3;--mint:#213f39;--card:#192b29;--bg:#10201e;--wash:#253936;--gold:#f4c18b;--sand:#453829;color-scheme:dark}.as148 .hero{background:linear-gradient(110deg,#234841,#285953);color:#e2f7ee}.as148 .kicker{color:#c7e3db}.as148 .g2{color:#c1abf4}.as148 .g3{color:#a4bcde}}
    .as148[data-bg-current] .logo{border-radius:50%;background-size:auto 147%;background-position:78% 22%;box-shadow:0 0 0 1px #d4c4bc}
    .as148[data-bg-current] .hero{background-color:#fff2dd;background-position:66% 43%;background-repeat:no-repeat;background-size:cover;min-height:205px;aspect-ratio:3/1;width:100%;isolation:isolate;color:#372d3a}
    .as148[data-bg-current] .hero:before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,#fff2dfed 0%,#fff2dfc7 25%,#fff2df00 56%)}
    .as148[data-bg-current] .kicker{color:#604e44}
    .as148[data-bg-current] .metrics span+span{border-color:#9c827b70}
    .as148[data-bg-current] .heroCopy{max-width:55%}
    .as148 button.as-art-open,.as148 button.as-art-open:hover{position:absolute;right:14px;top:13px;min-height:33px;border:1px solid #ffffffbf;border-radius:11px;padding:6px 11px;box-shadow:0 2px 9px #583b2621;color:#563e32;background:#fffaf0eb;font-size:13px;font-weight:550}
    .as148 button.as-art-open:hover{background:#fff}
    @container agent (max-width:760px){
      .as148[data-bg-current] .hero{background-position:67% center;padding:22px}
      .as148[data-bg-current] .hero:before{background:linear-gradient(90deg,#fff2df 0%,#fff2dfde 32%,transparent 70%)}
      .as148[data-bg-current] .metrics{flex-wrap:wrap;gap:4px 0}
    }
    @container agent (max-width:560px){
      .as148[data-bg-current] .hero{display:flex;aspect-ratio:auto;align-items:flex-end;padding:17px;min-height:clamp(225px,60cqw,270px);background-size:auto 79%;background-position:74% 0}
      .as148[data-bg-current] .hero:before{background:linear-gradient(0deg,#fff2dd 0%,#fff2dd 22%,transparent 49%),linear-gradient(90deg,#fff2dfe8 0%,#fff2dfa6 36%,transparent 66%)}
      .as148[data-bg-current] .heroCopy{max-width:100%;width:100%}
      .as148[data-bg-current] .kicker{max-width:53%;font-size:11px}
      .as148[data-bg-current] h1{max-width:59%;margin:8px 0 26px;font-size:21px}
      .as148 button.as-art-open,.as148 button.as-art-open:hover{bottom:auto;top:11px;right:10px;font-size:12px;min-height:30px;padding:5px 9px}
      .as148[data-bg-current] .metrics{font-size:12px}
      .as148[data-bg-current] .metrics span+span{padding-left:8px;margin-left:8px}
    }
    `
    function mount(root,demo=null,workspace=null) {
      const local=['127.0.0.1','localhost','[::1]'].includes(window.location.hostname)
      let data=null,tab=0,selected='initiative',timer=0,disposed=false,busy=false,expanded=false,serial=0,notice=''
      const ctrl=new AbortController()
      const paused=k=>data.paused.includes(k)
      const usable=k=>!!data.modules[k] && data.modules[k]!=='off'
      const loaded=()=>['running','stopped','blocked'].includes(data.phase) && !!data.revision
      const text=(key)=>{
        if(!loaded())return ['未读取','muted']
        if(key==='group' && data.transport?.pacing==='failed')return ['限频异常','attention']
        if(paused(key))return ['已暂停','attention']
        if(data.phase==='stopped' && usable(key))return ['急停中','attention']
        if(data.phase==='blocked')return ['待检查','attention']
        if(key==='voice' && data.voiceRequested && !usable(key))return ['缺少服务','attention']
        if(key==='initiative' && data.modules[key]==='shadow')return ['仅观察','muted']
        if(!usable(key))return ['未启用','muted']
        return [data.delivery?'已接入':'已配置','']
      }
      function tag(key){
        const [label,style]=text(key)
        return '<span class="tag '+style+'">'+label+'</span>'
      }
      const glyph=(row,n=20)=>'<span class="glyph g'+row[2]+'">'+icon(row[0],n)+'</span>'
      const controllable=k=>['group','initiative','voice','stickers'].includes(k) && (usable(k)||paused(k))
      const can=k=>controllable(k) && data.control && (demo||local) && data.phase==='running'
      function inboundScope(){
        const s=data.inbound
        if(!s)return ''
        const label=v=>v==='missing'?'服务不可用':v==='configured'?'已配置':v==='off'?'未开启':'未检查'
        return '<section class="section social inbound" aria-label="私聊输入"><div class="social-head"><strong>'+(demo?'示例 · ':'')+'主人私聊输入</strong></div><dl>'+
          '<dt>引用近期文字</dt><dd>'+(s.quotes===true?'已开启':s.quotes===false?'未开启':'未检查')+'</dd>'+
          '<dt>图片理解</dt><dd>'+label(s.images)+'</dd><dt>语音转写</dt><dd>'+label(s.records)+'</dd></dl>'+
          '<p>只在本轮使用，回复为文字。已配置表示宿主提供了识别接口，实际读取还需要消息桥交付文件内容。</p></section>'
      }
      function socialScope(){
        const s=data.social
        const hold=data.transport?.pacing==='failed'?'限频异常':paused('group') || s?.state==='paused'?'已暂停':
          data.phase==='stopped'?'急停中':s?.state==='unavailable' || data.phase==='blocked'?'暂不可用':''
        const ready=!hold && loaded() && usable('group') && s?.state==='ready'
        const permissions=[
          ['context','同群同一人近 60 秒的前文'],
          ['impression','仅记发言者本人的兴趣类别'],
          ['share','主人问起时分享'],
          ['proactive','主动向主人转述']
        ].map(([key,label])=>{
          const enabled=ready && s[key]===true
          return '<dt>'+label+'</dt><dd class="tag '+(enabled?'':'muted')+'">'+(enabled?'已授权':'未启用')+'</dd>'
        }).join('')
        return '<section class="section social" aria-label="群聊可选授权"><div class="social-head"><strong>'+(demo?'示例 · ':'')+'可选授权（只读）</strong>'+
          (hold?'<span class="tag attention">'+hold+'</span>':'')+'</div><dl>'+permissions+'</dl>'+
          (data.transport?.pacing==='failed'?'<p>群回复已停用。请检查限频库和系统时间，排除故障后重载。私聊仍可用。</p>':'')+
          '<p>默认关闭，仅在本机按群和成员授权。分享和转述须逐条审核，已授权也可能没有可发内容。</p></section>'
      }
      function detail(row){
        const [k,label,,brief,scope,effect]=row
        let tip=''
        if(k==='voice' && data.voiceRequested && !usable(k))tip='已设置语音偏好，但宿主没有提供可用的语音合成服务。当前使用文字。'
        else if(!loaded())tip='读取到运行配置后，这里会显示模块状态。'
        else if(!usable(k))tip='请先在本地配置中接入这项能力。'
        else if(k==='initiative' && data.modules[k]==='shadow')tip='当前只观察适合联系的时机，不会主动发消息。'
        else if(controllable(k) && !can(k))tip='当前为只读模式。临时控制需要本机面板和单独的管理密钥。'
        else if(can(k))tip=demo?'演示操作只在本页生效，关闭页面即恢复。':'临时调整只在本次运行期间生效，重载后恢复本地配置。'
        const summary=k==='group'?'<p>'+brief+scope+'</p>'+socialScope():
          '<p>'+brief+'</p><div class="section"><strong>生效范围</strong><p>'+scope+'</p></div>'+(k==='listener'?inboundScope():'')
        return '<section class="detail" aria-label="模块详情"><div class="line">'+glyph(row,25)+tag(k)+'</div><h3>'+label+'</h3>'+summary+'<div class="section"><strong>管理说明</strong><p>'+effect+'</p></div>'+
          (can(k)?'<button class="primary wide" data-act="change">'+icon(paused(k)?'play':'pause',16)+(paused(k)?'恢复':'暂停')+label+'</button>':'')+
          (tip?'<div class="hint">'+icon('info',16)+'<span>'+tip+'</span></div>':'')+'<div class="flash" role="status"></div></section>'
      }
      const logo='<span class="logo" aria-hidden="true"></span>'
      root.classList.add('as148')
      root.innerHTML='<style>'+css+'</style><div class="wrap"><header class="bar"><div class="brand">'+logo+'Agent Soul <small>v168</small></div><div class="actions">'+(demo?'<span class="demo">离线演示</span>':'')+'<button class="refresh" data-act="refresh" aria-label="刷新状态">'+icon('refresh',16)+'<span>刷新</span></button></div></header><div class="body" aria-busy="true"><p style="margin:28px 0">正在读取模块状态…</p></div></div><dialog aria-labelledby="as148-confirm"></dialog>'
      const body=root.querySelector('.body'), dialog=root.querySelector('dialog')
      const gallery=demo?.embedded?null:backgrounds?.(root,{frame:workspace?.frame})
      const picker=gallery?'<button type="button" class="as-art-open" data-bg-open aria-haspopup="dialog"><svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 18 6-5 3 2 4-5 4 5"/></svg>换背景</button>':''
      const notebook=mountNotebook?.(root,api,demo,workspace)
      const share=workspace?mountShare?.(root,api,demo):null
      const expressions=workspace?mountExpression?.(root,api,demo):null
      const shareAllowed=()=>!!(share && data?.version===161 && data.phase==='running' &&
        (demo ? demo.share : local && data.shareReview===true && ['ready','paused'].includes(data.social?.state)))
      const expressionAllowed=()=>!!(expressions && data?.version===161 && data.phase==='running' &&
        (demo ? demo.expressions : local && data.expressionReview===true && data.notebook===true && data.modules?.reflection===true))
      // v161 originally exposed only the apply route. Require text-bound confirmation too.
      const writable=()=>!demo && local && data?.version===161 && data.notebookApply===true &&
        data.notebookConfirm===true && data.notebookCorrection===true && data.notebookImpact===true &&
        data.modules?.reflection===true && !!window.crypto?.subtle
      const openNotebook=(start,target)=>{
        if(!disposed && entry())notebook.open(data.revision,data.notebookImpact===true,start,data.notebookCorrection===true,writable(),data,target)
      }
      function entry(){
        if (!notebook || ![157,161].includes(data?.version) || data.phase!=='running' || data.notebook!==true ||
            (demo ? !demo.notebook : !local)) return ''
        return '<button type="button" aria-haspopup="dialog" class="book-link" data-act="notebook">'+
          icon('book',21)+'<b>日记与人物印象</b><small>'+(demo?'离线示例':writable()?'可逐条纠正':'本机只读')+'</small>'+icon('arrow',15)+'</button>'
      }
      if(workspace){
        workspace.showBook=openNotebook
        workspace.showReview=()=>{if(!disposed && shareAllowed())share.open(data.revision)}
        workspace.hideReview=()=>share?.disposeView()
        workspace.showExpression=()=>{if(!disposed && expressionAllowed())expressions.open(data.revision)}
        workspace.hideExpression=()=>expressions?.disposeView()
        workspace.hideJournal=()=>notebook?.hideJournal()
        workspace.showGallery=()=>gallery?.open()
        workspace.showModule=key=>{
          if(!data || !rows.some(r=>r[0]===key))return
          selected=key;tab=0;notice='';expanded=false
          render(key)
          body.querySelector('[data-act="'+key+'"]')?.scrollIntoView({block:'nearest'})
        }
      }
      function diagnostics(){
        const c=data.checks||{}
        const t=['http','ws'].includes(data.transport?.kind)?data.transport:null
        const ws=t?.kind==='ws'
        // The v148 contract also permits older hosts without transport details.
        const transport=t?[
          ['link',ws?'WebSocket 账号核验':'账号核验','listener',ws?{
            connecting:['连接中','连接 OneBot 后将核对登录账号。'],
            verifying:['核验中','已连接，正在核对 OneBot 登录账号。'],
            ready:['账号匹配','本次连接的登录账号与本地配置一致。'],
            offline:['已断开','请检查本机 OneBot 服务与连接配置。',1],
            mismatch:['账号不符','请核对 OneBot 登录账号和本地绑定。',1],
            inactive:['未连接','WebSocket 入口尚未启动。']
          }:{
            listening:['不适用','HTTP 回调不建立 WebSocket 会话，无法据此判断 QQ 是否在线。'],
            inactive:['未启用','HTTP 入口尚未启动。']
          },t.link],
          ['modelResult','最近模型调用','guard',{
            untried:['尚未调用','本次运行还没有模型调用结果。'],
            responded:['已响应','最近一次模型调用收到响应，发送结果见 OneBot 回执。'],
            failed:['调用失败','请核对模型服务、凭证和可用额度。',1]
          },t.model],
          ['receipt','最近 OneBot 回执','listener',{
            none:['暂无回执','本次运行还没有发送记录。'],
            pending:['等待回执','发送请求已发出，正在等待 OneBot 返回结果。'],
            confirmed:['已确认','OneBot 已确认发送请求，无法据此判断对方是否收到或阅读。'],
            unknown:['结果未知','未能确认发送结果，请先核实，避免重复发送。',1]
          },t.receipt],
          ['journal','重启去重','listener',{
            ready:['已启用','使用同一数据目录重启后，仍可识别近期重复事件和撤回标记。仅保存事件标识的摘要、时间和处理状态。'],
            failed:['不可用','本地去重库读写失败，请检查数据目录。',1],
            inactive:['未启用','当前未启用跨重启的事件去重。']
          },t.journal]
        ]:[]
        const list=[
          ['configuration','本地配置','persona',{loaded:['已载入','已读取专用配置，页面不会显示账号、目录或密钥。'],off:['未指定','请在宿主设置运行配置路径，再重新加载插件。'],invalid:['需核对','请按上方提示修复启动问题，再重新加载插件。',1]}],
          ['ingress',ws?'WebSocket 入口':t?'HTTP 入口':'消息入口','listener',ws?{
            listening:['已就绪','通过 WebSocket 接收 OneBot 事件，未开启 HTTP 回调监听。'],
            unavailable:['未就绪','连接与账号核验完成后才能接收事件。']
          }:{listening:['监听中','QQ 入口与模型代理已在本机监听，外部连通性尚未验证。'],unavailable:['未监听','检查端口占用与插件运行状态。',1]}],
          ['model','模型配置','guard',{configured:['配置齐全','启动时已核对模型与凭证配置，未向服务发送探测请求。'],skipped:['预览跳过','预览模式不会向模型发消息。']}],
          ...transport,
          ['memory','私聊记忆','ownerMemory',{writer:['可读写','已取得专库写入权，自动反思仅处理 OneBot 确认发送的私聊。'],reader:['只读','允许读取专库，自动反思没有写入权。'],lost:['写入权失效','请核对是否有别的实例在写入，确认交接后再恢复。',1],inactive:['交接失效','请核对交接编号、账号绑定与回退状态。',1],disabled:['未启用','尚未接入专库，不影响普通文字对话。']}],
          ['voice','语音服务','voice',{ready:['服务就绪','语音服务已就绪，本次检查没有生成音频。'],missing:['暂不可用','请检查语音服务、朗读开关和剩余额度。暂时使用文字回复。',1],disabled:['未启用','当前配置不使用语音。']}],
          ['budget','模型预算','guard',{available:['未达上限','按本地用量记录判断，不代表上游账户余额。'],exhausted:['已达上限','已达到当日用量上限，等待下一预算日再检查。',1],unavailable:['无法确认','请在本机核对预算记录。',1]}],
          ['delivery','消息投递','listener',{permitted:['允许投递','本地条件已满足，不代表消息已经送达。'],preview:['仅预览','真实投递保持关闭，本次检查不会发信。'],stopped:['急停中','急停标记仍在，请先确认原因。',1],blocked:['已阻止','请先处理上方提示，检查预算、入口和记忆交接。',1]}],
          ['panel','面板权限','guard',{open:['临时控制','只可暂停或恢复已授权的模块。'],readonly:['只读','临时控制需要本机同源页面、独立管理密钥和可用的运行状态。']}]
        ]
        let attention=0
        const items=list.map(([key,name,target,states,value=c[key]])=>{
          const state=key==='panel'?(data.control && (local||demo)?'open':'readonly'):value
          const [label,desc,bad]=typeof state==='string' && Object.hasOwn(states,state)?states[state]:['未检查','运行环境就绪后再检查。']
          if(bad)attention++
          return '<button class="checkline" data-act="inspect-'+target+'" data-check="'+key+'"><span class="checkhead"><strong>'+name+'</strong><span class="tag '+(bad?'attention':'')+'">'+label+'</span></span><span class="desc">'+desc+'</span></button>'
        }).join('')
        const summary=!loaded()?(data.phase==='blocked'?'启动受阻':'等待载入'):attention?attention+' 项需留意':'已完成'
        return '<section class="checklist"><button class="checktop" data-act="checks" aria-expanded="'+expanded+'">'+icon('guard',19)+'<b>接入检查</b><span class="chip '+(attention?'amber':'')+'">'+summary+'</span><span class="more">'+(expanded?'收起':'展开')+'</span>'+icon('arrow',15)+'</button>'+
          (expanded?'<div class="checks">'+items+'</div><div class="checknote">仅显示本机记录，刷新不会调用模型或试发消息。点击检查项可查看相关模块。</div>':'')+'</section>'
      }
      function render(focus){
        if(disposed || !data)return
        notebook?.sync(data,writable())
        share?.sync(data,shareAllowed())
        expressions?.sync(data,expressionAllowed())
        if(workspace)workspace.sync(data,!!entry(),rows.map(([key,name])=>[key,name,text(key)[0]]),writable(),shareAllowed(),expressionAllowed())
        const selectedRow=rows.find(r=>r[0]===selected)
        const count=rows.filter(r=>usable(r[0]) && !paused(r[0])).length
        const running=data.phase==='running'
        const headline=running?(data.delivery?'插件运行中':data.checks?.delivery==='preview'?'正在预览':data.checks?.budget==='exhausted'?'今日预算已用完':'投递已暂停') : ({off:'尚未启用',starting:'正在启动',stopping:'正在关闭',stopped:'已紧急暂停',blocked:'需要检查配置',unknown:'暂时无法连接'}[data.phase]||'状态未知')
        const hint=running?(data.delivery?'允许投递':'未开放投递'):'未确认可投递'
        const warning=data.phase==='unknown'?(Object.hasOwn(issues,data.issue)?issues[data.issue]:'无法读取插件状态，请检查宿主后重试。'):data.phase==='stopped'?'急停标记仍在。请先在本机确认原因，所有投递已暂停。':data.issue?(Object.hasOwn(issues,data.issue)?issues[data.issue]:'请核对本地配置和交接状态。'):data.phase==='off'?'请在宿主中指定本地运行配置后重新加载插件。':''
        const show=rows.filter(r=>!tab || r[2]===tab)
        const details=detail(selectedRow)
        body.innerHTML='<div class="hero">'+picker+'<div class="heroCopy"><div class="kicker"><i class="dot '+(running?'':'warn')+'"></i>'+(demo?'模拟状态':'本机插件')+' · '+hint+'</div><h1>'+headline+'</h1><div class="metrics"><span><b>'+rows.length+'</b> 个模块</span><span><b>'+(loaded()?count:'—')+'</b> 已接入</span><span><b>'+(loaded()?data.paused.length:'—')+'</b> 已暂停</span></div></div></div>'+
          (warning?'<div class="notice" role="alert">'+warning+'</div>':'')+
          entry()+diagnostics()+'<div class="title"><h2>模块管理</h2><small>'+(demo?'示例数据 · 不连接 QQ':data.control && local?'临时控制已开放':'只读状态')+'</small></div><nav class="tabs" aria-label="筛选模块">'+tabs.map((t,i)=>'<button data-act="tab'+i+'" aria-pressed="'+(tab===i)+'">'+t+'</button>').join('')+'</nav>'+
          '<div class="columns"><div class="list">'+show.map(r=>'<button class="row" data-act="'+r[0]+'" aria-pressed="'+(selected===r[0])+'">'+glyph(r)+'<span class="label">'+r[1]+'</span>'+tag(r[0])+icon('arrow',15)+'</button>'+(selected===r[0]?'<div class="inline">'+details+'</div>':'')).join('')+'</div><div class="side">'+details+'</div></div>'+
          '<div class="foot"><span>'+(demo?'此处的状态和操作均为模拟。':'状态页不展示私聊原文。')+'</span><span>'+(demo?'刷新可重置演示':'每 10 秒自动更新')+'</span></div>'
        body.setAttribute('aria-busy','false')
        for(const el of body.querySelectorAll('.flash'))el.textContent=notice
        if(focus)body.querySelector('[data-act="'+focus+'"]')?.focus({preventScroll:true})
      }
      async function refresh(reset=false){
        if(disposed || busy || dialog.open)return
        const request=++serial
        const btn=root.querySelector('.refresh')
        if(reset)btn.disabled=true
        let next
        try{
          if(demo)next=demo.read(reset)
          else {
            const r=await fetch(api+'/status',{cache:'no-store',redirect:'error',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(6000)])})
            if(!r.ok)throw Error([401,403].includes(r.status)?'authorization':r.status===503?'unavailable':'connection')
            next=await r.json()
          }
          if(![148,157,161].includes(next?.version) || !next.modules || !next.checks || !Array.isArray(next.paused))throw Error('version')
        }catch(error){next={phase:'unknown',issue:error.message,modules:{},paused:[]}}
        if(disposed || request!==serial)return
        btn.disabled=false
        if(reset)notice=demo?'已恢复演示初始状态。':'已更新状态。'
        if(reset || JSON.stringify(data)!==JSON.stringify(next)){
          const focus=body.contains(document.activeElement)?document.activeElement.dataset.act:null
          data=next;render(focus==='change'?selected:focus)
        }
      }
      function confirmChange(){
        if(!can(selected) || busy || dialog.open)return
        const [k,label,,,,effect]=rows.find(r=>r[0]===selected)
        const pause=!paused(k),revision=data.revision
        const verb=pause?'暂停':'恢复'
        dialog.innerHTML='<form><h3 id="as148-confirm">'+verb+label+'？</h3><p>'+(pause?effect:'恢复到本地配置允许的范围，已取消的任务不会补发。')+'</p>'+
          (demo?'<p>只改变演示状态，不会影响实际对话。</p>':'<label>本机管理密钥<input required type="password" autocomplete="off" maxlength="128" /></label>')+
          '<div role="alert" class="flash"></div><div class="actions"><button type="button" data-act="cancel">取消</button><button type="submit" class="primary">确认'+verb+'</button></div></form>'
        const form=dialog.querySelector('form')
        form.onsubmit=async e=>{
          e.preventDefault()
          if(busy)return
          busy=true;serial++;root.querySelector('.refresh').disabled=false
          for(const b of form.querySelectorAll('button'))b.disabled=true
          const input=form.querySelector('input'),payload={module:k,paused:pause,revision,key:input?.value}
          if(input)input.value=''
          let error=''
          try{
            if(demo)data=demo.write(payload)
            else {
              const r=await fetch(api+'/pause',{method:'POST',headers:{'content-type':'application/json','x-agent-soul':'panel'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(6000)])})
              if(!r.ok){error=r.status===409?'状态已变化，请取消并刷新。':'未能操作，请核对本机权限与管理密钥。';throw Error()}
              data=await r.json()
            }
            if(disposed)return
            notice='已'+verb+label+'。'
            dialog.close()
            render(k)
          }catch{
            form.querySelector('[role="alert"]').textContent=error||'操作结果未确认，请取消并刷新状态。'
          }finally{busy=false;for(const b of form.querySelectorAll('button'))b.disabled=false}
        }
        dialog.showModal()
      }
      function click(e){
        if(e.target.closest('[data-bg-open]')){gallery?.open();return}
        const act=e.target.closest('button')?.dataset.act
        if(!act || busy)return
        if(act==='refresh'){refresh(true);return}
        if(act==='cancel'){dialog.close();return}
        if(!data)return
        if(act==='checks'){expanded=!expanded;render('checks');return}
        if(act==='notebook')return openNotebook('diary')
        if(act.startsWith('inspect-')){
          const row=rows.find(r=>r[0]===act.slice(8))
          if(!row)return
          selected=row[0];tab=row[2];expanded=false;notice=''
          render(selected)
          body.querySelector('.title').scrollIntoView({block:'start'})
          return
        }
        if(act==='change'){confirmChange();return}
        notice=''
        if(act.startsWith('tab')){
          tab=Number(act.slice(3))
          if(tab && !rows.some(r=>r[0]===selected && r[2]===tab))selected=rows.find(r=>r[2]===tab)[0]
        }else selected=act
        render(act)
        const item=body.querySelector('[data-act="'+selected+'"]')
        if(!act.startsWith('tab') && body.querySelector('.inline').offsetWidth)item.scrollIntoView({block:'nearest'})
      }
      dialog.oncancel=e=>{if(busy)e.preventDefault()}
      dialog.onclose=()=>{if(!dialog.open)dialog.replaceChildren()}
      root.addEventListener('click',click)
      refresh()
      if(!demo)timer=setInterval(()=>refresh(),10000)
      return ()=>{disposed=true;notebook?.dispose();share?.dispose();expressions?.dispose();gallery?.dispose();ctrl.abort();clearInterval(timer);root.removeEventListener('click',click);dialog.close();root.replaceChildren();root.classList.remove('as148')}
    }
    function Panel(){
      const ref=React.useRef(null)
      React.useEffect(()=>mount(ref.current),[])
      return h('div',{ref})
    }
    function Page(){
      const ref=React.useRef(null)
      React.useEffect(()=>mountWorkspace(ref.current),[])
      return h('div',{ref,style:{height:'100%',minWidth:0}})
    }
    function Mark({size=16}={}){
      return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'currentColor','aria-hidden':true},
        h('path',{d:'M10 2 12.9 9.1 20 12l-7.1 2.9L10 22l-2.9-7.1L0 12l7.1-2.9ZM19 0l1.45 3.55L24 5l-3.55 1.45L19 10l-1.45-3.55L14 5l3.55-1.45Z'}))
    }
    function apply(ctx){
      const settings=()=>ctx.slots.inject('settings.section',()=>ctx.slots.register({name:'settings.section',id:'agent-soul-runtime',order:46,label:()=>'Agent Soul'},Panel))
      if(!ctx.effect)return settings()
      ctx.effect(settings,'Agent Soul settings')
      ctx.effect(()=>ctx.slots.inject('main',function*(){
        yield ctx.slots.register({name:'main',key:id},Page)
        yield ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id,order:46,label:()=>'Agent Soul'},Mark))
        yield ()=>{const layout=ctx.get?.('layout');if(layout?.panelInfo?.getSnapshot()?.activePanelId===id)layout.selectPanel(null)}
      }),'Agent Soul page')
    }
    return {name:id,inject:['slots'],apply,mount,mountWorkspace,backgrounds}
  }
})
