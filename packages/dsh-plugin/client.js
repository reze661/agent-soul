// A read-only status surface. Private data, tokens and controls stay out of the Web client.
window.__ModuleLoader__.load({
  id:'dsh-agent-soul',
  factory:function(require){
    var React=require('react'),h=React.createElement
    var labels={listener:'QQ 入口',guard:'模型与急停',ownerMemory:'私聊记忆',reflection:'自动反思',persona:'私人关系卡',
      expression:'表达习惯',stickers:'表情图库',voice:'语音服务',initiative:'主动联系',group:'群聊'}
    var states={off:'未启用',starting:'启动中',running:'运行中',blocked:'启动或交接被阻止',stopped:'已急停',stopping:'停止中'}
    var issues={already_running:'同一数据目录已由另一个实例使用',stop_file:'急停标记写入失败，已暂停投递',port_busy:'QQ 入口端口已被占用',handoff:'旧发送方尚未交接',group_consent:'群聊授权不完整',
      owner_binding:'私聊账号绑定不完整',profile:'请核对私人关系卡',pack:'请核对表情图库',writer_lost:'记忆写入权已失效',
      model:'模型配置不完整',adapter_token:'未设置有效的入口令牌',missing_store:'缺少已交接的记忆库',store_inactive:'私聊记忆库未交接或已回退'}
    function Panel(){
      var state=React.useState(null),data=state[0],set=state[1]
      React.useEffect(function(){
        var current=true,timer
        function read(){
          fetch('/api/agent-soul-runtime/status',{cache:'no-store'}).then(function(r){
            if(!r.ok)throw Error()
            return r.json()
          }).then(function(v){if(current)set(v)}).catch(function(){if(current)set({phase:'unknown'})})
          .finally(function(){if(current)timer=setTimeout(read,10000)})
        }
        read()
        return function(){current=false;clearTimeout(timer)}
      },[])
      if(!data)return h('p',null,'正在读取插件状态…')
      return h('section',{style:{maxWidth:680,padding:'12px 4px'}},
        h('h2',{style:{margin:'0 0 12px'}},'Agent Soul'),
        h('p',null,(states[data.phase]||'状态暂时不可用')+' · '+(data.delivery?'已允许投递':'未开放投递')),
        data.issue?h('p',{role:'alert'},issues[data.issue]||'请核对本地运行配置和交接状态'):null,
        data.phase==='off'?h('p',null,'加载私有运行配置后，模块状态会显示在这里。'):null,
        data.phase==='running'||data.phase==='stopped'?h('dl',{style:{display:'grid',gridTemplateColumns:'1fr auto',gap:'12px',marginTop:'22px'}},
          Object.keys(labels).flatMap(function(k){
            var v=data.modules[k],title=v===true?'已接入':v==='deliver'?'允许主动联系':v==='shadow'?'仅观察':'未启用'
            return [h('dt',{key:k},labels[k]),h('dd',{key:k+'-value',style:{margin:0,opacity:v===true||v==='deliver'?1:0.7}},title)]
          })):null)
    }
    return {name:'dsh-agent-soul',inject:['slots'],apply:function(ctx){
      ctx.slots.inject('settings.section',function(){
        return ctx.slots.register({name:'settings.section',id:'agent-soul-runtime',order:46,label:function(){return 'Agent Soul'}},Panel)
      })
    }}
  }
})