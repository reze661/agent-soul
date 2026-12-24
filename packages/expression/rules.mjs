// Pure expression rules ported from the existing companion adapter.
import { createHash } from 'node:crypto'
import { readFileSync,lstatSync } from 'node:fs'
import { basename,join } from 'node:path'
import { isFeedback } from '../persona/tone.mjs'
export function voiceRequest(s){
 return /(?:想听|听听|让我听|给我听).{0,6}(?:你的声音|你声音|语音|你(?:说话|说一句|说声|念|读|唱)|嗓音)|(?:来|发|录|回|用|说)(?:给我)?(?:一|个|条|段|一下|句|个短){0,4}语音|语音(?:说|念|读|回|聊)|读给我听|说给我听|用声音(?:说|念|读)/.test(s)&&!/(?:不是|并非|没说|从没说过|并没有|没)(?:我)?想听|(?:想听|听听).{0,6}(?:意见|观点|看法|建议|解释|怎么想|怎么说|道理)|(?:怎么|为何|为什么).{0,8}(?:发|用)语音|语音(?:功能|插件|识别|转文字|设置)/.test(s)
}
export function expressiveCue(s){
 const t=s.trim()
 if(/不想|别发|不许|不要|难过|太累|难受|烦死|生气|不高兴|不开心|不舒服|伤心|担心|害怕|生病|走开|真烦|讨厌|不对劲|正经|认真|不喜欢/.test(t)||isFeedback(t))return ''
 const patterns=[
 [/^(?:我?来(?:了|啦)|我回来了|回来啦|在嘛|在不|冒个泡|冒泡|早呀|早哇|早安|早啊|戳戳)[呀啊呢啦哦~～!?！？。… ]*$/,'探头'],
 [/^(?:啥|什么话|你说啥|啊|哈|诶|嗯|咦|不是吧|真的假的)[呀啊呢嘛！!？?~～… ]+$/,'疑惑'],
 [/^(?:好家伙|哇塞|哇+|牛哇|这么猛|这么强|太牛了|绝了)[啊呀！!？?~～… ]*$/,'震惊'],
 [/^(?:笑喷了|笑不活了|乐死我了|笑晕了|蚌埠住了|绷不住了|笑发财了|🤣|😂)+[啊呀！!？?~～… ]*$/u,'大笑'],
 [/^(?:来贴贴|求抱|抱一下|蹭蹭|贴一下|🫂)[呀啊吧嘛！!~～… ]*$/u,'抱抱'],
 [/^(?:过啦|考过了|上岸啦|我上岸了|成功啦|我赢啦|终于搞定啦|好耶+)[呀啊啦！!~～… ]*$/,'好耶']
 ]
 return patterns.find(([re])=>re.test(t))?.[1]??''
}
export function voiceMoment(s){
 return /想你|抱抱|好开心|太棒了|撒娇|好耶|晚安|好想听你|叫声(?:爸爸|爸)|哄我睡|给我加个油|祝我好运|祝我生日快乐|我上岸了|我考过了|给我打打气|说声早安|说句晚安/.test(s)&&!/(?:不想|别|不要|不许|没有|不好|不太|并不|没说|不开心|为什么|怎么|不能|不准|不方便|开会|图书馆|上课|教室|地铁|静音|耳机|睡着了|吵醒)/.test(s)
}
const rules=[
 ['ironic','反讽',/反讽|阴阳怪气|讽刺|假笑|敷衍|又开始了|嘲讽/],
 ['resigned','勉强答应',/好吧|勉强答应|妥协/],
 ['deadpan','无语',/无语|无奈|说不出话|一言难尽|沉默|嫌弃|白眼/],
 ['think','思考',/思考|沉思|琢磨|想一想|想想|托腮/],
 ['angry','生气',/气鼓鼓|生气|红温|气死|恼火|愤怒|不满/],
 ['sad','委屈',/委屈|哭泣|流泪|伤心|难过|失落|呜呜/],
 ['thanks','感谢',/感谢|谢谢|多谢|谢啦/],
 ['warm','拥抱',/抱抱|拥抱|贴贴|想你|辛苦了|安慰/],
 ['greeting','探头',/人呢|在吗|在不在|探头|打招呼|你好呀|早上好|hello/i],
 ['eat','吃饭',/开饭|饿了|干饭|饺子|吃饭|好吃|吃东西|捧碗|端碗|面包/],
 ['sleepy','困了',/困了|晚安|睡觉|瞌睡|累瘫|躺平|犯困/],
 ['watch','围观',/围观|吃瓜|看戏/],
 ['praise','夸赞',/夸赞|佩服|厉害|太强|真棒|好棒|好牛|666|六六六|星星眼/],
 ['laugh','大笑',/哈哈|笑死|绷不住|笑哭|大笑|好笑|笑疯/],
 ['smug','得意',/得意|坏笑|偷笑|傲娇/],
 ['shocked','震惊',/震惊|惊呆|惊讶|卧槽|居然|不会吧|离谱/],
 ['cute','撒娇',/撒娇|可爱|摸摸|害羞|对手指|乖巧|卖萌|不好意思/],
 ['excited','期待',/期待|跃跃欲试|想试/],
 ['happy','开心',/开心|高兴|好耶|太好了|快乐|微笑|欣喜/],
 ['playful','调皮',/被拍|被打|嘿嘿|调皮|玩闹|整活|搞怪|逗你|转圈|拍脸|被敲头|狗头/],
 ['ok','收到',/收到|同意|没问题|^好[的呀啊哦]?[。！!~～]?$/],
 ['confused','疑惑',/疑惑|问号|困惑|不懂|迷惑|咋回事|懵|好奇|怎么回事|不晓得|不知道|说来听听|装傻|^[？?]+$/]
]
const cat=s=>rules.find(([,label,re])=>label===s||re.test(s))
const aliases=['假笑','反讽','阴阳怪气','敷衍','嘲讽','装傻','被敲头','打闹','委屈','抱抱','害羞','生气','白眼','嫌弃','勉强答应','得意','无奈','无语','思考','疑惑','开心','撒娇','调皮','坏笑','大笑','偷笑','震惊','吃瓜','难过','哭泣','尴尬','困了','安慰','期待','感谢','可爱','敲头','拍脸','好吧','打招呼','拥抱','开心大笑','害羞了','困惑','讽刺','不满','伤心','得意','搞怪','认同','生无可恋','失落','惊讶','笑哭','同意','佩服','哭笑不得','哭','笑','高兴','不懂','嘚瑟']
const extra={'尴尬':'deadpan','敲头':'playful','打闹':'playful','认同':'ok','生无可恋':'deadpan','哭':'sad','笑':'laugh','哭笑不得':'laugh','嘚瑟':'smug'}
const valid=new Set(rules.map(x=>x[0]))
export function correction(text){
 const fine=feedback137(text);if(fine)return fine
 const s=text.trim().replace(/[。！!～~呀啊啦哦呢]+$/u,'')
 if(s.length>84||/[\n?？]/.test(s))return null
 const head='(?:你)?(?:刚才|刚刚|之前|上次)?(?:你发的|发的|那个|那张|这张|这个|上一张|刚那张|刚才那张|最后那张|刚发的){0,3}(?:表情包|表情|图|动图|梗图)?(?:的意思|的含义|的标签)?'
 const form=s.replace(new RegExp('^'+head),'')
 if(form===s&&!/^(?:不是.{1,8}[，, ]*而?是|应该标|改成|标成|纠正为)/.test(s))return null
 if(/^(?:别再用|不要再用|以后别发|别再发|禁用|不要再发)(?:了)?$/.test(form)&&form!==s)return {hold:true}
 if(/^(?:恢复默认|恢复原标签|恢复原标注|撤销纠正|撤销修改|重新启用)$/.test(form)&&form!==s)return {undo:true}
 const m=form.match(/^(?:[，, ]*)?(?:不是[^，,。]{1,10}[，, ]*而?是|应该(?:是|叫|标成|标为)|表示的是|表示|意思是|其实是|改成|标成|纠正为|是)([\p{Script=Han}]{1,8})$/u)
 if(!m)return null
 const label=m[1],mood=extra[label]??cat(label)?.[0]
 if(!aliases.includes(label)||!valid.has(mood))return {unknown:true}
 return {mood,tags:[label],hold:false}
}
const optOut=/(?:别|勿|不(?:要|用|许|准|想|需要)|禁止|取消|别再).{0,5}(?:发图|图了|发.{0,3}图|表情|图片|动图|斗图|贴纸)|不要图|别刷屏|别闹|不发表情|不发图/
const noVoice=/(?:别|勿|不要|不用|不想|不许|不方便|(?<!能)不能|禁止|不需要|不准).{0,7}(?:发语音|语音|听|出声|说话)|没戴耳机|在开会|上课中|静音|在图书馆|在上课|在教室|旁边有人|别吵醒|不要出声|不发语音|别吵/
const topic=/(?:表情包|动图|梗图|贴纸|新图|斗图|发.{0,5}表情|个表情|张表情|新版表情|贴图|sticker|gif)/i
const direct=/(发|整|来|挑|给|展示|试试|看看|瞅瞅|换一|秀一|丢一|甩一|康康)/
function ambient137(s){
 return /旁边(?:睡|有人|有同事)|(?:室友|舍友|孩子|家人|宝宝|小孩).{0,4}(?:在睡|睡着|睡了)|耳机.{0,4}(?:没带|掉了|连不上|找不到|不在|丢了)|(?:不方便|不能|没法|不适合|不让)(?:开)?(?:外放|放音|播音|播放)|(?:正在|还在|我在|进了)(?:排队面试|上自习|听课|听讲|查房|值班室)|别弄出声|别出声|安静一下|先文字|文字就行/.test(s)
}
function preference137(s){
 if(reported132(s)||ambient137(s)||quiet132(s)||noVoice.test(s)||s.length>60||/别|不要|没让|不想|不是|并非|没说|不需要|不必|不许|语音包|录音机|设置|操作|翻译|是什么|怎么|为什么|转文字|文字版|听不清/.test(s))return false
 return /想听你(?:亲口)?(?:说|喊|叫|念|读|唱|讲)|(?:能不能|可不可以|给我|想|好想|让我)听(?:一听|听|一下)?(?:你|你的)(?:的)?声音|(?:用语音|语音)(?:跟我|给我|来|和我)?(?:说|念|读|回|叫|喊|讲|哄)|(?:亲口|出声)(?:对我|跟我|给我)?(?:说|念|叫|喊)|(?:给我|再来|来)(?:一条|段|个|一句)?语音/.test(s)&&!/唱/.test(s)
}
function extraMoment137(s){
 return s.length<=36&&!reported132(s)&&!ambient137(s)&&!/(?:别|不要|没过|不想|失败|不开心|反话|为什么|怎么|假如|如果|不方便|不可以|没法)/.test(s)&&
 /^(?:哈哈+|家人|我|刚刚|刚才|终于|这次|今天|，|！|!| )*(?:答辩过了|拿到录取通知了|收到录取通知书了|面试通过了|拿下了|拿到驾照了|顺利毕业了|比赛赢了|马上要上台了|给我加加油|祝我一切顺利|生日到了|今天生日|过生日啦|到家啦|真的好想你)[啊呀啦喽嘛呢哦~～!！。… ]*$/.test(s.trim())
}
const finer137=[
 ['反讽',/假笑|反讽|敷衍|嘲讽|阴阳怪气|皮笑肉不笑|笑里藏刀|阴阳一下|讽刺/,'ironic'],
 ['笑哭',/笑哭|笑出眼泪|笑到流泪|笑到飙泪|哭笑不得/,'laugh'],
 ['委屈',/委屈|真哭|泪汪汪|眼泪汪汪|可怜巴巴|伤心|快哭了/,'sad'],
 ['无语',/无语|一脸问号都没有|无话可说|无奈|生无可恋|翻白眼|嫌弃/,'deadpan'],
 ['抱抱',/求抱|贴贴|抱一抱|安慰|拥抱|抱抱/,'warm'],
 ['害羞',/脸红|害羞|不好意思|扭扭捏捏/,'cute'],
 ['敲头',/敲头|敲脑袋|敲一下|拍脑袋|打脑壳/,'playful'],
 ['吃瓜',/吃瓜|围观|看热闹/,'watch'],
 ['问号',/满脸问号|黑人问号|一头雾水|迷惑|疑惑|懵圈/,'confused']
]
function focus137(s){
 const hits=finer137.filter(f=>f[1].test(s))
 return hits.length===1?hits[0]:null
}
function feedback137(text){
 const s=text.trim().replace(/[。！!～~呀啊啦哦呢]+$/u,'')
 if(s.length>80||reported132(s)||/[?？\n]/.test(s))return null
 const m=s.match(/^(?:(?:刚才|刚刚|你发的|你刚发的|我说的)?(?:这|那|上|刚刚那)一?张(?:图|表情包|表情)?[，, ]*)?(?:不是.{1,12}[，, ]*(?:而是|是)|应该叫|其实是在|表达的是|这个是|改成|标成|准确说是|是在)(?:在|表达|那种)?([\p{Script=Han}]{2,10})$/u)
 if(!m)return null
 const hit=focus137(m[1])
 if(!hit||!/^(?:皮笑肉不笑|笑里藏刀|笑到飙泪|泪汪汪|眼泪汪汪|可怜巴巴|快哭了|无话可说|翻白眼|求抱|贴贴|抱一抱|脸红|扭扭捏捏|敲脑袋|看热闹|一头雾水|懵圈|假笑|反讽|阴阳怪气|无语|委屈|嘲讽|笑哭|害羞|敷衍|抱抱|吃瓜|疑惑|嫌弃)$/.test(m[1]))return null
 return {mood:hit[2],tags:[m[1],hit[0]].slice(0,hit[0]===m[1]?1:2),hold:false}
}
function reported132(s){
 return /^(?:我(?:的|有个|一个)?(?:朋友|同学|同事|室友|弟弟|妹妹|哥|姐)|他|她|群里|朋友|别人|假如|假设|如果|举例|转述|转发|帮我(?:翻译|改写|润色)|翻译|改写|润色)|[「」『』“”"]|(?:说过|说的是|有人说|台词|歌词|举个例子|怎么设置|语音转文字)/.test(s.trim())
}
function quiet132(s){
 return /(?:不方便|没法|(?<!能)不能|不想|不可以|不要|不用|别|先别|不需要).{0,8}(?:听|语音|声音|开外放|出声)|闭麦|在(?:公司开会|图书馆|自习室|考场|地铁上|上课|开会)|(?:耳机|蓝牙)(?:没电|坏了|忘带|断了|落在)|(?:人多|周围有人|身边有人|旁边有人)|(?:打字|文字)(?:吧|就好|就行|回复|回我)|不出声|别吵|没法放声音/.test(s)
}
function hear132(s){
 if(/怎么|为什么|没有|没说|没让|不必|不许|不准|并非|并不|不要|不想|别|不方便|设置|功能|识别|意见|建议|看法|想法|解释|语音包|语音条是/.test(s))return false
 return /(?:能不能|可以|想|让我|给我|好想|好久没|好久没听到|想再|能让我)?(?:听听|听一下|听一听|听到|听下|听见)(?:你|你的)(?:的)?(?:声音|嗓音|嗓子|说声|说句|叫我|喊我|念一句|读一句)|(?:发|回|录|来|整)(?:我|给我)?(?:一|个|条|段|句|一下|几秒|很短的|小){0,5}(?:语音|语音条)|用(?:你的|你自己(?:的)?)?声音.{0,7}(?:喊|叫|念|读|回|讲)|(?:念|读|喊|叫)(?:一遍|一下|出来|一声|一段|两句|几句)?给我听/.test(s)
}
function meaning132(s){
 // Preserve only explicit corrections to an expression. Unclear corrections abstain.
 const c=s.match(/(?:不要|不是|别发|不用|不想要)([^，,。；;]{1,20})[，,。；;]\s*(?:而是|是要|我要|换成|要|来|发|想要|是)(.+)$/u)
 return c?c[2]:s
}
function conflict132(x,s){
 const t=x.tags.join(' ')
 if(/笑哭|哭笑不得|笑到流泪|笑出眼泪/.test(s))return x.mood==='sad'||/委屈|悲伤|伤心/.test(t)
 if(/(?:真哭|大哭|伤心|委屈|流泪|哭泣|泪奔)/.test(s)&&/笑哭|哭笑不得|笑出眼泪|大笑|坏笑/.test(t))return true
 if(/假笑|讽刺|阴阳怪气|敷衍/.test(s)&&['happy','laugh','warm'].includes(x.mood))return true
 if(/拥抱|抱抱|安慰|贴贴/.test(s)&&/光波|拍脸|出拳|被打|被敲|打人|敲头|假笑|嘲讽/.test(t))return true
 if(/开心|真心笑|开怀大笑/.test(s)&&/反讽|假笑|嘲讽|阴阳怪气|勉强|敷衍/.test(t))return true
 return false
}
export function intent(text,voiceIn=false){
 const plain=/纯文字|只(?:想看|发|要|用|回|能发)?(?:文字|文本)|打字就好|不要多媒体/.test(text)
 const reported=reported132(text),quiet=quiet132(text)||ambient137(text)||/(?:并非|不是|没让|没叫|没说|不必|不需要|不打算|并不|没有说).{0,8}(?:想听|语音|出声|声音)/.test(text)
 const voiceAsked=!reported&&!quiet&&!plain&&!noVoice.test(text)&&(voiceRequest(text)||hear132(text)||preference137(text))
 const asking=!reported&&topic.test(text),wants=asking&&direct.test(text)&&!/(?:能发吗|会发吗|为什么|怎么发|没发|发不了|不会发|发过|发的是什么|有没有|你有)/.test(text)
 return {plain,occasion137:extraMoment137(text),blockVoice:reported||quiet||plain||noVoice.test(text)||wants&&!voiceAsked,blockImage:reported||plain||optOut.test(text)||voiceAsked,asking,wants,voiceAsked,voiceIn}
}
export function reviewed(items,labels,state){
 return items.flatMap(x=>{
  if(x.blocked)return []
  const manual=state?.data.edited[x.id],v=manual??labels[x.id]
  if(!v||v.hold||!valid.has(v.mood)||!Array.isArray(v.tags))return []
  const tags=v.tags.filter(t=>typeof t==='string'&&/^[\p{L}\p{N}]{1,10}$/u.test(t)).slice(0,4)
  if(!tags.length)return []
  return [{...x,tags,mood:v.mood,manual:!!manual}]
 })
}
export function rank(items,text,recent=[],asking=false){
 if(reported132(text))return []
 const clean=meaning132(text).replace(/[？?]/g,'')
 const fine=asking?focus137(clean):null
 const mood=fine?.[2]??(asking&&/笑哭|哭笑不得|笑到流泪|笑出眼泪/.test(clean)?'laugh':asking&&/真哭|哭的|大哭|泪奔/.test(clean)&&!clean.includes('笑哭')?'sad':cat(clean)?.[0])??(/^[?？]+$/.test(text.trim())?'confused':null)
 if(!asking&&['angry','sad','ironic','resigned','deadpan'].includes(mood)&&!/(无语|又开始了|好吧|反讽)/.test(clean))return []
 if(!asking&&!mood)return []
 if(!asking&&/(?:不开心|笑不出来|不好笑|不高兴|别笑|不想笑|不想吃|不困|不饿|难受|别生气|没有生气)/.test(text))return []
 const candidates=[]
 for(const x of items){
  if(asking&&/动图|gif/i.test(clean)&&!x.file?.endsWith('.gif'))continue
  if(asking&&/静态图|静图/.test(clean)&&x.file?.endsWith('.gif'))continue
  if(x.blocked||x.avoid?.some(w=>w&&text.includes(w))||conflict132(x,clean))continue
  const tag=x.tags.filter(t=>t.length>1&&clean.includes(t)).reduce((a,t)=>Math.max(a,t.length),0)
  const match=mood===x.mood
  if(asking&&/皮笑肉不笑|假笑/.test(clean)&&!/皮笑肉不笑|假笑|又开始了/.test(x.tags.join(' ')))continue
  if(fine&&!match)continue
  if(fine&&['敲头','害羞','笑哭','反讽'].includes(fine[0])&&!fine[1].test(x.tags.join(' '))&&!x.tags.includes(fine[0])&&!(fine[0]==='反讽'&&x.tags.includes('又开始了')))continue
  if(!match&&!(asking&&(tag||!mood&&['cute','happy','playful'].includes(x.mood))))continue
  if(!asking&&recent.slice(-4).includes(x.id))continue
  if(!asking&&x.mood==='playful'&&!tag&&/出拳|拍脸|被敲头|光波/.test(x.tags.join('')))continue
  if(asking&&!mood&&!tag&&/出拳|拍脸|被敲头|光波/.test(x.tags.join('')))continue
  if(asking&&/被敲|被拍|被打/.test(clean)&&!/被/.test(x.tags.join('')))continue
  if(asking&&/敲头|打你|打人/.test(clean)&&!/被/.test(clean)&&/被/.test(x.tags.join('')))continue
  const pos=recent.lastIndexOf(x.id),penalty=pos<0?0:pos===recent.length-1?90:10+pos
  const score=(match?36:0)+tag*18+(x.manual?5:0)+(x.mood==='cute'?2:0)-penalty
  candidates.push({score,x})
 }
 return candidates.sort((a,b)=>b.score-a.score).map(t=>t.x)
}
const digest=b=>createHash('sha256').update(b).digest('hex')
export function sensitive(s){return /难过|低落|难受|伤心|抑郁|失眠|崩溃|心情[差很不]|压力|不舒服|委屈|哀悼|去世|焦虑|失恋|别闹|别发图|不要表情|说正事|严肃|报警|隐私|密码|转账|身份证|诈骗|验证码|想哭|不想活|撑不住|好累|吵架|后悔|烦死|提不起劲|手机号|住址|刷单|开盒/.test(s)}
function meaningConflict137(v){
 const tags=[v.intent,v.emotion,...(v.scenes??[])].join(' ')
 const kind=v.intent+' '+v.emotion
 const avoid=(v.avoid??[]).filter(t=>typeof t==='string'&&t.length>=2)
 if(avoid.some(t=>v.intent===t||v.emotion===t))return true
 if(/假笑|敷衍|阴阳|嘲讽|讽刺|反讽|皮笑肉不笑/.test(tags)&&/真心|开心|高兴|感谢|真诚|祝福|温暖|夸奖/.test(tags))return true
 if(/笑哭|爆笑|大笑|笑死|哭笑不得/.test(tags)&&/伤心|难过|痛哭|真哭|悲痛|悲伤|安慰/.test(tags))return true
 if(/安慰|抱抱|拥抱|贴贴/.test(tags)&&/嫌弃|打人|敲头|掌掴|嘲笑|翻白眼|威胁/.test(tags))return true
 if(/被敲|被拍|挨打|被打/.test(kind)&&v.direction==='我对你')return true
 if(/敲你|打你|拍你/.test(kind)&&v.direction==='你对我')return true
 return false
}
export function interpret(raw){
 try{
 const v=JSON.parse(String(raw).replace(/^```(?:json)?\s*|\s*```$/g,''))
 const valid=s=>typeof s==='string'&&/^[\p{L}\p{N}]{1,4}$/u.test(s)
 if(!Number.isFinite(v.confidence)||v.confidence<.8||v.confidence>1||v.ambiguous!==false||!valid(v.intent)||!valid(v.emotion))return null
 if(v.direction==='不确定'||(v.direction!=null&&!['我对你','你对我','自身','无对象'].includes(v.direction)))return null
 if(/拍头|摸头|敲头|打脸|拍脸|扇脸|喂食|递给|打人/.test(v.intent+v.emotion+String(v.visual??''))&&!['我对你','你对我'].includes(v.direction))return null
 if(!Array.isArray(v.scenes??[])||!Array.isArray(v.avoid??[])||meaningConflict137(v))return null
 return {direction:v.direction??'未注明',tags:[...new Set([v.intent,v.emotion,...(v.scenes??[]).filter(valid)])].slice(0,4),visual:String(v.visual??'').slice(0,80),avoid:(v.avoid??[]).filter(valid).slice(0,4),confidence:v.confidence}
 }catch{return null}
}
export function verifiedImage(root,item){
 if(!item||basename(item.file)!==item.file||!/^[\w-]+\.(gif|webp|jpg|png)$/i.test(item.file))return null
 const p=join(root,item.file)
 const s=lstatSync(p)
 if(!s.isFile()||s.isSymbolicLink()||s.size>6*1024*1024)return null
 const b=readFileSync(p)
 if(digest(b)!==item.id)return null
 return {type:'image',data:{file:'base64://'+b.toString('base64'),sub_type:1}}
}
const EMOJI_CODE_RE = /\[([\u4e00-\u9fa5A-Za-z0-9]{1,8})\]/g;

const PLACEHOLDER_RE = /[\[【](?:图片|图|表情|表情包|动画表情|附件|文件|视频|语音消息|图片消息)[\]】]/g;

const SINGLE_CHAR_EMOJI = new Set(['嗨']);
const looksLikeCitation = (inner) =>
	/^\d+$/.test(inner) ||
	/^[A-Za-z]{1,2}\d*$/.test(inner) ||
	(inner.length === 1 && !SINGLE_CHAR_EMOJI.has(inner));

export function stripForSpeech(text) {
	const removed = [];
	let t = String(text ?? '');
	if (t === '') return { text: '', removed };

	t = t.replace(PLACEHOLDER_RE, (m) => {
		removed.push(m);
		return '';
	});

	t = t.replace(EMOJI_CODE_RE, (m, inner) => {
		// [语音] 是协议标记（调用方通常已经剥过，这里兜一层）
		if (inner === '语音') { removed.push(m); return ''; }
		if (looksLikeCitation(inner)) return m; // 引用标记留着
		removed.push(m);
		return '';
	});

	// 剥完可能留下多余空格 / 空段，收一下（但别把段落结构压平 —— 调用方按 \n\n 分段）
	t = t.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/gm, '').replace(/^[ \t]+/gm, '');
	t = t.replace(/\n{3,}/g, '\n\n').trim();

	return { text: t, removed };
}
