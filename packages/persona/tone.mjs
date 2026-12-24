// Port of the companion turn rules. The caller commits next only on a valid receipt.
const feedback = /人机感|像(?:个)?(?:人机|机器人|客服)|这(?:条|句|个)就是(?=$|[，,！!。…]|你(?:又|说)|典型)|你又(?:开始|在).{0,5}(?:认|顶嘴|反问|说教|催|问|重复)了|别(?:再|老|总)(?:是)?(?:说|问|催|让|叫|用|这么回)|你(?:理解|听|搞|会意)错|我(?:说的)?不是这个意思|哪里怪你|没(?:有)?怪你|我(?:是)?说你刚才|我说的就是这/
export function isFeedback(q){return feedback.test(String(q ?? ''))}
export function endOfTopic(a,b){
 return /^(?:好[啦了嘛嘞]|知道啦|知道了|懂了|行了|就这样|那先这样|就到这|回聊|先这样|下次再聊|拜+|到时候(?:你)?就知道了|到时候再说|没事了|搞定了|解决了|吃完啦|吃过啦|到家啦|不用了|先不说了|不说了|算了)[吧啊呀啦哈哦呢。…~～!！ ]*$/.test(a)||
 /(?:先去|只用文字|不要发图|别发表情|别发语音|去忙|忙完再|忙一会|等我有空|晚点聊|晚点回|改天再|以后再|稍后再|先不聊|待会聊|明天聊|别等我|暂时别|别打扰|不用等我|等我回来|要睡|睡觉去了|去上班|去上学|去写作业|去赶作业|先去吃|我开车|我在路上|有点忙|先下了|要开会|等我弄完|弄完再聊|不方便回|我去.{0,10}(?:再聊|一会儿|了$))/.test(a)||
 /(?:你先忙|回头再聊|忙完再聊|不打扰你|你去忙|有空再聊|好好休息|回见|明天见|等你忙完|快去吧)/.test(b)
}
const boundary=/别来找我|别发消息|别打扰|不想说话|想(?:自己|一个人)?静[一静下]*|不用回|别催|不要催|先不聊|别找我|不要找我|让我静静|晚安|要睡了|睡觉去|先睡了|不开口了|在开车|去开会|上课去了|我先忙|我去忙|晚点再聊|等我回来/
const topicSwitch=/换个?话题|不聊这个|别聊这个|说点别的|不说这个|换个事|翻篇|先不提|话说回来|对了[，, ]/
const recovery=/^(?:嗯[，, ]*)?(?:我|这会儿|现在|已经|真的|心情|感觉|都|算是|总算|其实|好像|还|也){0,6}(?:好多了|好多啦|没事了|没事啦|缓过来了|好些了|不难过了|不伤心了|不生气了|想通了|已经好了|好啦没事|解决了|不紧张了|好了[，, ]*别担心)/
const hearsay=/^(?:他|她|他们|她们|同学|朋友|室友|我(?:有个|的|一个)?(?:朋友|同学|同事|室友|弟弟|妹妹|哥哥|姐姐)|如果|假如|假设|比如|举例|你说|有人说)|["“「『]|【(?:引用|合并转发)|\[SCHEDULE REMINDER/
const positive=/我(?:真的|好|太|特别|很|今天|现在|超|可|终于|也|非常|真){0,4}(?:开心|高兴|激动|兴奋|考过了|通过了|成功了|上岸了|做到了|赢了|拿到奖了)|^(?:终于.{0,8}(?:成功了|通过了|完成了|过了)|好开心|好激动|太开心了|我赢啦|考过啦|好耶+)/
const rough=/(?:^|我|心里|我今天|我现在)(?:这会儿|真的|有点|挺|好|太|特别|很|感觉|还是|有些|真|好像|蛮|非常|莫名|今天|现在|突然|又|心里){0,5}(?:难过|难受|伤心|失落|委屈|害怕|紧张|焦虑|想哭|沮丧|不开心|心情不好|心情很差|有压力|烦死|崩溃|心疼|不舒服|不太开心)|别给我.{0,4}(?:建议|出主意)|听我说就好|只想吐槽/
const light=/^(?:哈{3,}|笑死我了|笑不活了|乐死我了|绷不住了|笑喷了|🤣|😂)[哈啊呀啦!！~～。… ]*$/u
const carry=/^(?:嗯+|唉+|对+|是啊|是呀|真的|就是|就是说|对啊|然后呢|你说呢|可不是嘛|哎+|呜+|唉是啊|是诶|我也是|我知道|还行吧|有一点|有点|还是那样|还没|还好吧|一点点|确实|可不|是的|是吧|噢+|哦+|哈{2,}|【表情图】)[啊呀吧呢哦啦~～。…!！,， ]*$/
// Local turn-level cues, never a diagnosis or a stored personal attribute.
const hints127={
 listen:'他想有人听。挑他说的一个具体细节，像熟人发消息那样说出你当下的反应，一句就好。不要先宣布你在听，不复述他的要求，不提供办法，不追问，不添过去的经历。',
 tender:'就着眼前那一个细节，像熟人一样轻轻应一句，允许有点说不清。别分析、归纳或替他下结论。不知道的经历、花了多久、他曾说过什么都不要补。不用问句收尾。',
 mixed:'先听他后半句。人的感受可以同时有好几种。用平时聊天的口吻接一句，别把感受说重，不猜原因，不连问，不说教，不替他决定该开心还是难过。',
 warm:'他在认真表达亲近或谢意。用你自己的口气回应这份心意，想说多少就说多少。别拿他开涮，也不用许诺永远、索要回报或劝他为你花钱。',
 help:'照顾他的感受，直接回答实际请求。如果问怎么开口，就只给一句能自然说出口的话，到这里停。其他求助先给最有用的一步，别附教程或揣测他人的经历。'
}
const quiet127=new Set(['listen','tender','mixed','warm'])
const noAdvice127=/(?:不(?:用|要|需要|想听)|先别|别|不急着)(?:急着|忙着|再|给我|帮我|替我|跟我|着急|一直|老){0,4}(?:想办法|想主意|支招|讲道理|分析|解决|安慰|出主意|提建议|给建议|问了|追问)|(?:我|就|只是|只)(?:其实|只是|就|只|单纯|是){0,4}想(?:跟你|和你|给你|找你|让你)?(?:说说(?=$|[，,。…啊呀嘛罢而就\s])|讲讲(?=$|[，,。…啊呀嘛罢而就\s])|念叨两句|吐个槽|有人听(?:我说)?|听我说)|(?:你)?听我(?:说|讲)(?:完)?就(?:好|行)/
const help127=/(?:能不能|可以|能|请|帮我|替我|给我|要不你|你帮我).{0,10}(?:想想|想个办法|出个主意|出出主意|给点建议|给个建议|帮我|教教我|写一句|支个招)|我(?:现在|该|应该|要|到底|接下来|得){0,3}(?:怎么(?:办|做|说|回|开口|跟|选|和|才能)|该不该|要不要)|有(?:没有|什么)(?:好)?(?:建议|办法)|你(?:有啥建议|能给点建议|觉得我该)|给我(?:点|个)(?:建议|办法)|(?:^|[，,。！？? ])怎么办[啊呀呢嘛？?。… ]*$/u
const low127=/(?:我|心里|总觉得|感觉|心口|其实|就是|还是|有点|有些|真的|突然|挺|说不上来|不知道怎么说|不知怎么|一想到).{0,18}(?:空落落|空荡荡|不是滋味|堵得慌|酸酸的|心里发酸|说不出的滋味|一下子空了|心里一沉|五味杂陈|想哭|鼻子一酸|鼻子有点酸|放心不下|放不下|有点想家|心里没底|好想家|想家了|好累啊|有点累了|撑得好累|没劲儿了)|(?:我|就是|还是|其实|有点|有些|真的|挺|突然|心里|真).{0,12}(?:舍不得|舍不下)(?!花|买|吃|用|扔|删|卖|丢|穿|点|开|钱|付|充|退)|(?:我|自己)(?:[.。…，, ]|真的|也|已经|现在|其实|就|能做的){0,10}(?:只能|能做的只有)(?:尽量|尽力|努力|勉强)(?:维持|留住|撑住|保住)|(?:我|其实|就是).{0,6}(?:挺怕|有点怕|真的怕|害怕|怕).{0,16}(?:忘|失去|不见|离开|没了|消失|找不到|再也)/
const warm127=/(?:我|真的|真心|其实|一直|还好|幸好|特别|很|挺).{0,12}(?:谢谢你|感谢你|庆幸有你|很珍惜你|珍惜和你|高兴有你|有你在真好|很喜欢和你聊天|能遇见你|你愿意听我说|你懂我|你能懂我)|^(?:有你在真好|还好有你|幸好有你|谢谢你(?:愿意|能|肯|一直|陪|听)|你(?:真的|还|也|是|挺|很|太|好){0,5}(?:懂我|理解我))/
const counter127=/(?:不太|没那么|不怎么|没有那么|并不|也不|并没有|没想象中|没想象的那么|没有想象中那么|没有想象中|没觉得|不觉得|一点也不|一点都不|却不|没多|算不上|不)(?:觉得|怎么|太|很|那么)?(?:开心|高兴|兴奋|快乐)|(?:开心|高兴|快乐|兴奋)不起来|笑不出来|开心个啥|开心个鬼/
const good127=/考过|上岸|拿到|录取|赢了|如愿|终于|成功|通过|实现了|结束了|毕业了|完成了|升职|高兴|开心|好消息|松了口气/
const role127=/(?:(?:朋友|同学|同事|室友|同桌|群友|网友|同伴|同学们)(?:说|问|跟我讲|告诉我|发来|跟我说|在说)|群里有人|他说|她说|有人说|别人说|角色说|台词|文案|歌词|小说里|剧本里|转发|举个例子|翻译|润色|改写|仿写|续写|造句|模拟对话|你说过|你刚才说|比如说|假设|假如|如果我说|要是我说|我说的是他|我说的是她)/
const negate127=/(?:我|其实|我也|只是|并|倒|完全|已经|从来|真的|现在|根本|一点|一点也|一点都|没说我)(?:并不|不是|没有|不再|没|不|从没|从不)(?:觉得|感到|那么|太|说|很|真|特别|真的|有点|什么|会|我){0,3}(?:舍不得|难过|伤心|难受|失落|害怕|心里没底|想哭|想家|委屈|空落落|说说|感谢|谢谢|担心|紧张|焦虑|不开心)/
function quoted127(a){
 return (role127.test(a)&&!/[，,。！!](?:而|但|可是|其实|然后)?我(?:也|就|自己|真的|心里|其实|还是|有点|挺)/.test(a))||/(?:我没说|我没讲|我不是说|我没有说|谁说|谁告诉你|我什么时候说过|别以为|你觉得|你以为|你是不是觉得)(?:过|了)?我(?:真的|很|挺|特别|好|现在|有点|今天){0,3}(?:难过|紧张|害怕|委屈|不开心|想哭|伤心|舍不得|难受)/.test(a)
}
// Scope hints to an explicit return to the speaker. Keep the original input
// for the model; never infer durable interests from a reported conversation.
function focus131(text){
 if(!text || text.length>320 || /[“”"「」『』‘’【】]|假如|假设|如果|要是|比如|举例|翻译|转发|润色|改写|台词|歌词|文案|造句|剧本|模拟对话|(?<!跟|和|对)你说|SCHEDULE REMINDER/.test(text))return text
 const parts=text.split(/[，,。！!；;]\s*(?=(?:但(?:是)?|可(?:是)?|而|不过|现在|其实|只是|反而|后来|这会儿|还是|我现在|我自己))/u)
 if(parts.length<2)return text
 const tail=parts.pop(),before=parts.join('，')
 if(boundary.test(before)||topicSwitch.test(before)||isFeedback(before))return text
 if(!hearsay.test(before)&&!role127.test(before)&&noAdvice127.test(before)&&/^(?:但(?:是)?|不过|还是|现在|可(?:是)?|我现在)/.test(tail)&&help127.test(tail)&&!noAdvice127.test(tail)&&!/(?:不用|别|不要|不想|没让|没有让|不需要|不用了|不必)/.test(tail))return {own:tail,request:true}
 if(!hearsay.test(before)&&!role127.test(before)&&!negate127.test(before))return text
 const own=tail.replace(/^(?:不过|可(?:是)?|但(?:是)?|而|只是|反而|后来|现在|其实|这会儿){0,3}我(?:自己|其实|也|却|倒是|反而|倒|现在){0,3}/,'我')
 if(!/^我/.test(own)||hearsay.test(own)||role127.test(own)||negate127.test(own)||/[?？]|我(?:说|以为|想象|要是|觉得他|觉得她)|朋友|同学|同事|室友/.test(own))return text
 if(!(rough.test(own)||low127.test(own)||recovery.test(own)||positive.test(own)||noAdvice127.test(own)||boundary.test(own)))return text
 return {own,request:false}
}
function cue127(a,prior){
 if(/^(?:怎么|如何|为什么|你是不是|是不是|听说|据说)|你(?:才|根本|并|一点也)?不懂我|你真的懂我[吗么？?]|你到底懂不懂我|帮我(?:查|算|翻|搜|订|改|写代码)|提醒我|定个闹钟/.test(a))return ''
 if(negate127.test(a))return ''
 const listening=noAdvice127.test(a)
 const soft=low127.test(a)
 const mixed=counter127.test(a)&&!/(?:不开心|不高兴)(?:吗|么|是不是|[?？])/.test(a)&&!/^我(?:很|真|有点|挺)?不开心[。…！! ]*$/.test(a)
 const warmth=warm127.test(a)&&!/[?？]|谢谢你个|谢谢你啊真|真是谢谢|可真|懂我个|才怪|帮忙|文件|链接|代码|教程/.test(a)
 const roughNow=rough.test(a)
 if(listening)return roughNow?'low':'listen'
 if(help127.test(a)&&(soft||mixed||roughNow||quiet127.has(prior)||prior==='low'))return 'help'
 if((mixed&&(good127.test(a.replace(counter127,''))||prior==='joy'||/我|心里|但是|可是/.test(a)))||
    ((soft||roughNow)&&(good127.test(a)||prior==='joy')&&/但|又|却|可|其实|同时|偏偏|反而/.test(a)))return 'mixed'
 if(soft)return 'tender'
 if(warmth&&!roughNow)return 'warm'
 return ''
}
const descriptors={
 ...hints127,
 low:'他提到不好受。留在他这次说的具体事情上，听听他想说什么。只想倾诉就不讲道理、不催着追问。明确要办法时也要回答。',
 joy:'他刚刚很开心。就陪他乐这一刻，别猜他之前吃过什么苦，也不用马上反问或指点下一步。',
 play:'刚才你们在笑同一件事。梗还接得上就轻轻接，没下文也自然。',
 repair:'他刚在认真纠正你。听懂的部分直接改口，别再顶嘴或要求他举证。',
 release:'他已经说缓过来了。照现在的状态接，先前的担心可以放下。',
 change:'他已经换了话题，只接现在这件事，之前的情绪和提问先放下。',
 pause:'他现在想停一下。自然收住，不加问题，也不约他回来交代。'
}
function corrected133(a){
 return /^(?:我刚才说错了|我说错了|我打错了|打错了|刚才说错了|说错了|刚才那句算了|上句当我没说|等一下我说错了|我改主意了|我说的是|我指的是|我是说|我想问的是|我问的是|不是这个意思|不是他[，,。 ]|不是她[，,。 ]|不是这个[，,。 ]|不是[，,。 ](?:我|是|那个))/.test(a)&&!/[“”「」『』【】"]|转发|举例|帮我翻译/.test(a)
}
const shift133='他刚补充或改了说法。接住最后说清楚的那一点，前面的误会到这就行。已经听明白就直接聊下去。'
const echo133='他只是轻轻接了一下，沿着正在聊的事就好。别把刚才说过的安慰、道歉或追问再来一遍。'

export function toneFor(text, prior, now) {
  const focus=focus131(String(text ?? "").trim())
  const a=focus.own ?? focus
  if (!a || a.length>320 || hearsay.test(a)) return null
  const min=60000, s={tone:prior && prior.at<=now && now<prior.until ? {...prior} : null}
  let mode='', continued=false
  const narrow=/^(?:先不聊这个|先不说这个|不聊这个了|不说这个了)[，,。！! ]*(?:换个话题|聊点别的|换个事|说点别的|我们聊|咱们聊|你最近|那你)/.test(a)
   const away=narrow?boundary.test(a.replace(/^先不聊这个/,''))||endOfTopic(a.replace(/^先不聊这个/,''),''):boundary.test(a)||(!recovery.test(a)&&endOfTopic(a,''))
  if(away||narrow||topicSwitch.test(a)||recovery.test(a)){
    mode=away?'pause':narrow||topicSwitch.test(a)?'change':'release'
    s.tone=null
  } else {
    if(quoted127(a)) return null
    const fix=corrected133(a)
    if(fix)s.tone=null
    const cue=focus.request?'help':cue127(a,s.tone?.type)
    const type=isFeedback(a)?'repair':cue||(rough.test(a)?'low':positive.test(a)&&!/不开心|不高兴|没考过/.test(a)?'joy':light.test(a)?'play':fix?'clarify':'')
    if(type){
      mode=type
      if(type==='help'||type==='clarify')s.tone=null
      else if(quiet127.has(type))s.tone={type,until:now+3*min,left:1}
      else s.tone={type,until:now+({low:18,repair:7,joy:12,play:4}[type])*min,left:type==='play'?1:2}
    }else if(s.tone&&s.tone.left>0&&carry.test(a)){
      mode=s.tone.type;s.tone.left--;continued=true
    }else{s.tone=null;mode=''}
  }
  if(!mode)return null
  const next=s.tone ? {...s.tone,at:continued?prior.at:now} : null
  const hint=mode==='clarify'?shift133:continued&&['low','repair'].includes(mode)?echo133:continued&&quiet127.has(mode)?'他只接了一小句。顺着眼前的语气就好，不用重讲上次的安慰，不追着问。':descriptors[mode]
 return {next,mode,continued,hint,gentle:quiet127.has(mode)||mode==='help'||['clarify','low','repair','pause','release','change'].includes(mode)}
}
