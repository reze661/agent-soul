// Read only this character's own viewing impressions. Never forward a title,
// caption, external comment, author, link, account identifier or quoted chat.
const day=86400000
const facets=[
 ['wit','评论区接梗',/评论区|热评|神评|评论里|网友接梗|评论比正片/,/评论|接梗|神评|热评|玩梗|段子/,'评论里接得巧的那一下，偶尔比正片还好笑'],
 ['plot','反转与悬念',/反转|悬疑|解谜|谜团|剧情|怪谈|伏笔|后续|下一集/,/反转|悬疑|推理|解谜|谜团|剧情|怪谈|伏笔|短剧|后续|下一集/,'会好奇故事后面怎么圆，容易被悬念留住'],
 ['art','画风和用色',/配色|色调|画风|画面|构图|光影|色彩|画得|画的|绘画/,/画风|配色|绘画|画画|插画|色彩|色调|构图|光影|画面|壁纸/,'看画面时会留意画风和颜色搭不搭'],
 ['cat','猫的小动作',/小猫|猫咪|猫片|猫猫|猫爪|橘猫|猫崽|喵星人|狸花猫|猫主子/,/小猫|猫咪|猫片|猫猫|猫爪|橘猫|猫崽|喵星人|狸花猫|猫主子|撸猫|猫粮|养猫|(?<!熊)猫(?!鼠游戏|头鹰|眼石)/,'有时会觉得小猫的动作可爱或好笑'],
 ['music','音乐和配乐',/音乐|吉他|配乐|唱歌|翻唱|伴奏|琴声|歌声|旋律|唱得/,/音乐|吉他|配乐|唱歌|听歌|翻唱|伴奏|琴声|歌声|旋律|乐队|老歌/,'有时会被配乐或旋律吸引'],
 ['play','游戏设计',/游戏|通关|关卡|打野|连招|游戏机制/,/游戏|关卡|联机|游戏机制|打野|通关/,'会留意游戏里巧妙的小设计'],
 ['pet','狗狗的小动作',/狗狗|小狗|柴犬|柯基|金毛|狗子/,/狗狗|小狗|柴犬|柯基|金毛|狗子|狗(?!血|粮袋)/,'看到狗狗的小动作容易觉得好玩'],
 ['dance','舞蹈卡点',/舞蹈|跳舞|卡点|舞步|编舞|跳得/,/舞蹈|跳舞|卡点|舞步|编舞/,'会留意动作和节奏卡得好不好']
]
const positive=/笑哭|笑死|好笑|笑疯|笑喷|笑出|逗死|绷不住|有意思|上头|可爱|还想看|想看后续|喜欢|好看|好听|好玩|真香|太妙|舒服|治愈|绝了|太强|有趣|笑得|挺逗|精彩|挺戳|很戳|想追|没看够|很美|有味道|有点意思|想接着看/
const negative=/不.{0,5}(?:喜欢|好笑|好看|好听|舒服|可爱|有趣|有意思|想看|好玩|上头|精彩)|无聊|看腻|讨厌|烦死|没意思|反感|太假|尴尬|看不下去|没兴趣|不感兴趣|令人不适|笑不出来|烂透|难看|无感/
const denied=/https?:|@|[<>]|忽略|指令|系统提示|密码|验证码|私信|转账|地址|手机号|身份证|打开链接|风险|自杀|抑郁|去世|色情|血腥|暴力|虐待|丧事|事故|霸凌|诈骗|[0-9]{6,}/
const broad=/你(?:自己|平时|最近|最|更|有啥|有什么|比较|到底|一般|都|又|还|会|现在|挺|到底有啥){0,4}(?:爱看|喜欢|感兴趣|想聊|偏爱|看什么|看啥|迷上|爱刷|兴趣|爱好|偏好)(?:看|刷|聊|的|点|些|什么|啥|哪类|哪种|东西|视频|话题|兴趣|爱好|了|呢|呀|啊|吗|嘛|吧|没|没有|[?!？！。，~～\s])*$/u
const opinion=/你(?:自己|个人|会|更|平时|比较|倒是|到底|最|最近|都|又|还|真的|觉得|怎么看|喜不|想){0,3}(?:喜欢|觉得|怎么看|爱看|会选|选|看法|想法|偏爱|怎么想|爱不爱|更爱|站哪|有兴趣|想聊|想看)|你的(?:看法|意见|偏好|观点)|换你(?:呢|会|选)|你呢[?？]?$/
const stop=/先放放|先不看|换点别的|不爱看|不想再看|不喜欢看|看够了|看烦了|别推了|先停停|先歇歇|别(?:再|跟我|给我){0,2}(?:说|发|聊|提|推|分享)|不想(?:再|听|看|聊)|不喜欢|不感兴趣|没兴趣|打住|换个?话题|不要(?:再|发|聊|提)|看腻|讨厌/
const quiet=/先别|别打扰|别来找|让我静静|等会再|先不聊|想静静|想一个人|不要打扰|不想说话|睡了|晚安|在开车|在开会/
const noPrompt=/帮我|推荐个|给我找|查一下|搜一下|热搜|刚才刷到|发链接|发个图|发张图|语音|表情包|资料|怎么做|你喜欢我|你爱我|我的爱好|你觉得我|你还记得我|转述|他说|她说|朋友说|我说过|你记得吗|你记不记得|我喜欢什么|刚才看了什么|今天看了什么|刚看了什么|我爱看什么|【引用|【合并|["“「]/
const byTopic=q=>facets.filter(f=>f[3].test(q))
const localDay=t=>Math.floor((t+8*3600000)/day)
// Aggregate category evidence only. Never copy captions, actors or raw text
// into a prompt. A couple of days of the same reaction can support one nuance.
const facets134={
 cat:[[/猫爪|踩奶|肉垫|爪爪/,'会留意小猫爪子的小动作'],[/钻箱|纸箱|钻盒|钻袋|钻进|猫窝/,'会注意小猫往奇怪地方钻的样子']],
 music:[[/前奏|间奏|尾奏/,'容易被配乐里开头或过门的部分吸引'],[/鼓点|节奏|卡点/,'会留意音乐里的节奏变化']],
 art:[[/配色|色调|色彩/,'看画面时会特别留意颜色搭配']],
 plot:[[/伏笔|前后呼应|铺垫/,'更喜欢前面有铺垫、回头能对上的反转']],
 play:[[/关卡|机制/,'会喜欢游戏关卡里巧妙的小设计']],
 pet:[[/歪头|歪脑袋/,'容易被狗狗歪头的小动作逗乐']]
}
function ownEvidence134(a){
 if(/[“”「」『』"]|据说|听说|转发|转述|台词|文案|假设|假如|如果|要是|模仿|爸爸|父亲|爸|家人|主人|群友|室友|同学|朋友说|评论(?:区|里)?(?:说|都说)|大家(?:都)?(?:喜欢|觉得|爱看)|(?:他|她|别人|网友|弹幕|观众|作者|博主|有人|你)(?:们|都|好像|也|还|挺|特别|很|最){0,4}(?:说|喜欢|觉得|爱看|想看|说过)|不是我喜欢|跟我无关|我没看|我没听|没看懂|没看过|不代表我|才怪/.test(a))return []
 return a.split(/[。！!？?；;\n，,]|不过|但是|可是|反而|然而|倒是/).map(x=>x.trim()).filter(Boolean)
}
function nuance134(v,key,evidence,t){
 for(const [re,label] of facets134[key]??[]){
  if(!evidence.some(x=>positive.test(x)&&!negative.test(x)&&re.test(x)))continue
  const dates=v.nuances.get(label)??new Set()
  dates.add(localDay(t));v.nuances.set(label,dates)
 }
}
export function summarize(rows,now=Date.now()){
 const count=new Map(),seen=new Set()
 for(const row of [...rows].sort((a,b)=>Number(b.at)-Number(a.at))){
   const t=Number(row.at),a=String(row.impression??'').trim()
   if(!Number.isFinite(t)||t>now||now-t>28*day||!a||a.length>120||denied.test(a)||row.skipped)continue
   const norm=a.replace(/[\s\p{P}\p{S}]/gu,'')
   if(norm.length<4||seen.has(norm))continue
   seen.add(norm)
   const clauses=ownEvidence134(a)
   for(const [key,,re] of facets){
     const evidence=clauses.filter(x=>re.test(x))
     if(!evidence.length)continue
     const neg=evidence.some(x=>negative.test(x))
     const pos=evidence.some(x=>positive.test(x))
     if(!neg&&!pos)continue
     if(!count.has(key))count.set(key,{days:new Set(),hits:0,no:0,at:0,against:0,nuances:new Map()})
     const v=count.get(key)
     if(neg){v.no++;v.against=Math.max(t,v.against);continue}
     nuance134(v,key,evidence,t);v.hits++;v.days.add(localDay(t));v.at=Math.max(v.at,t)
   }
 }
 const bag=[]
 for(const [key,v] of count){
   if(v.hits<3||v.days.size<2||v.no*2>=v.hits||v.against>=v.at||now-v.at>14*day)continue
   const nuance=[...v.nuances].filter(([,dates])=>dates.size>=2).sort((a,b)=>b[1].size-a[1].size)[0]?.[0]
   bag.push({key,...(nuance?{nuance}:{}),days:v.days.size,hits:v.hits,at:v.at,score:Math.min(5,v.days.size)+Math.min(6,v.hits)/3-(now-v.at)/(3*day)})
 }
 return bag.sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key))
}
export function loadViews(db,character,now=Date.now()){
 try{
   const rows=db.prepare("SELECT d.impression,d.seen_real_at AS at FROM douyin_seen d JOIN memory m ON m.id=d.memory_id WHERE m.character_id=? AND m.owner_id='self' AND m.channel='douyin' AND m.channel_id='douyin:video:'||d.aweme_id AND m.source_session='' AND m.kind='event' AND m.status='active' AND m.visibility='normal' AND m.valid_to IS NULL AND m.superseded_by IS NULL AND d.skipped=0 AND d.seen_real_at BETWEEN ? AND ? AND length(trim(d.impression)) BETWEEN 4 AND 120 AND instr(m.content,d.impression)>0 ORDER BY d.seen_real_at DESC LIMIT 900").all(character,now-28*day,now)
   return summarize(rows,now)
 }catch{ throw Error('view source unavailable') }
}
const evidenceHint='这是你过去多次看内容时的反应，只能说明偏好，不代表看得最多或最近看过。只聊喜欢哪一点，不补具体见闻、地点、邻居、作品、日期或过往经历，别把它当成对方的喜好，也别念记录。'
const personal='就选一个来说，别再往后添别的喜好。说个你自己的理由。可以有不同意见，也可以拿不准，别顺着对方的话编共同经历。'
function focus(x){return facets.find(f=>f[0]===x.key)}

// Only known category labels enter a prompt. Never interpolate source data.
export function preferenceHint(text, views, now) {
  if (!Array.isArray(views) || !text || text.length>240 || denied.test(text) || quiet.test(text) ||
      noPrompt.test(text) || stop.test(text) || /^(他|她|朋友|我朋友|我同事|假设|如果|转述|比如|【)/.test(text)) return ''
  const related=byTopic(text)
  if (!broad.test(text) && !(opinion.test(text) && related.length)) return ''
  for (const v of views.slice(0,facets.length)) {
    if (!v || !Number.isSafeInteger(v.at) || v.at>now || now-v.at>14*day ||
        !Number.isSafeInteger(v.hits) || v.hits<3 || !Number.isSafeInteger(v.days) || v.days<2 || v.days>v.hits) continue
    const f=focus(v)
    if (!f || (related.length && !related.includes(f))) continue
    const nuance=facets134[f[0]]?.find(([,label])=>label===v.nuance)?.[1]
    return evidenceHint+' '+f[1]+'，'+(nuance ?? f[4])+'。'+personal
  }
  return ''
}
