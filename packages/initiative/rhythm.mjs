// Owner follow-up classification and pace from the companion's conversation rules.
import { isFeedback,endOfTopic } from '../persona/tone.mjs'
const audition = /(?:挑|选|找|翻|举|发|给).{0,25}(?:最僵|最像人机|哪句|病句|[一两几\d]+(?:个)?(?:例子|示例|句|条).{0,12}(?:我看|看看|给我|瞧瞧|改|评|举例))|(?:挑|找|举).{0,8}(?:例子|最僵)|(?:要求|让|请|叫|等)他.{0,16}(?:挑|选|翻|找).{0,10}(?:句|条|例子)/
export function holdFollowUp(q,r){
  return isFeedback(q) || audition.test(r) || /(?:已经|早就|早)(?:安全)?(?:到家|吃完|解决|弄好|搞定)|(?:这事|事情)(?:过去了|结束了)/.test(q) || /(?:别|不要)(?:问|再追问|再提|再说|再催)|换个话题/.test(q)
}
export function followTiming(kind,pace,count){
 if(kind==='story')return Math.max(4,Math.min(12,Math.ceil(3*pace/60000)))
 if(kind==='care')return Math.max(15,Math.min(40,Math.ceil(4*pace/60000)))
 if(kind==='question')return Math.max(25,Math.min(55,Math.ceil(5*pace/60000)))
 return Math.min(18,Math.max(6,Math.round(6+pace/12000+(count<6?1:0))))
}
const minute=60000
const leaving=/晚安|睡了|去睡|先忙|忙去了|开会|洗澡|在开车|开车呢|上课|回头聊|别催|不要催|别找我|先走|不用回|等会[儿再]?聊|没空|不聊了|先去|待会[儿再]?说|打住|别发了/
const distress=/难受|崩溃|想哭|低落|很差|心情不好|生病|不舒服|委屈|焦虑|抑郁|绝望|压力大|难过/
const unfinished=/我想到个事|我有个事|给你讲个|有件事想|你知道吗|话说回来|等我找|我找给你|我发给你看|跟你(?:讲|说)|给你看|猜猜|你猜|离谱的事|还有件事|等我发|告诉你个|然后呢|说到一半/
const question=/你说吧|快讲|我听着|等你发|让我看看|快发|[?？]\s*$|吗[啊呀呢]?$|啥事|说来听听|然后呢|怎么了|快说|哪一个|哪件事|咋了|什么事/
// Short social check-ins are optional and subject to all existing timers.
// Keep room for a natural pause. Do not turn every question into a check-in.
function pause137(a,b){
 return /先静静|陪我(?:待|呆|发呆|安静)|别追问|别等我|不用等我|先别问|给我点时间|晚些时候|有事先走|回头告诉你|有空告诉你|下次告诉你|等我有空|不方便打字|不想被打扰|我在忙|不许催|别催我|先别回|我缓一缓|想一个人|手机要没电|得去忙|我去忙|我去睡|手机静音|赶时间|待会儿?见|没事不用回/.test(a)||
 /慢慢来|不急|等你回来|想说再说|你去吧|等你想说|我陪你(?:待|呆|发呆|安静)|不用急着回|不催|不用回我|怎么没回|咋不说话|你还在吗/.test(b)
}
function hanging137(a,b){
 return a.length<68&&!/[“”「」『』"]|群里|同事|室友|朋友说|他说|她说|(?:明天|过几天|改天|晚些|晚点|到时|以后|等下次)/.test(a)&&
 /(?:我(?:给你)?(?:截个图|翻下相册|找下照片|翻一下聊天记录|找一下原图|找找那张图)|刚才发生了件事|这事还有后续|后面还有更离谱的|你猜最后咋了|你猜结果咋样|结果你猜怎么着|先听我说完|我跟你说个好笑的|有个东西给你看|先别笑我还没讲完|还有后半段|让我组织一下语言)[呀啊哦啦哈嘛呢吧，。！？?!…~～ ]*$/.test(a)&&
 /等着|蹲|快|快讲|你说|我听|继续|后来|然后|给我看|想看|好奇|啥|怎么|结果|[?？]/.test(b)
}
function finished132(a,b){
 if(/^(?:我刚才说错了|我说错了|我打错了|刚才说错了|说错了|打错了|更正|上句当我没说|刚才那句算了|我问的是|我想问的是|我说的是|我指的是|我改主意了|我不是这个意思|不是这个意思|撤回上句|不用发了|别发了|不要发了)/.test(a))return true
 return /不用等|别等啦|不回了|先到这|就这些|没下文|没后续|说完了|讲完了|改天说|下次说|不说啦|一会再看|(?:等|待)会儿?再(?:说|聊|发)|先不发了|先去忙|有空再说|真没事了|先缓缓|正在忙|去休息|要出门|进考场|手机快没电/.test(a)||
 /人呢|去哪[儿了]|怎么不回|还在不在|怎么不说话|你先去|不着急回|等你有空|不用回复|回头再看|不催你|说完啦/.test(b)||
 /^(?:晚点|回头|等我忙完|有空|下次|明天|改天|周末|过几天|过两天).{0,16}(?:讲|说|给你|发|聊)/.test(a)||
 /^(?:行|好|好呀|好嘞|知道了|嗯嗯|了解|收到|行叭|行啦|那就这样|就酱|没事啦|不用啦|好滴|欧了|ok|okk)[呀啊啦哦哈~～。！!… ]*$/i.test(a)
}
function thread132(a,b){
 return /^(?:诶|哎|欸|老实说|对了|哈哈+|你等下|等等|等下|我|刚刚|刚才|突然|我刚|我刚才|我刚刚|给你|跟你|我跟你|先|再|还|有个|有件|[，,！! ])[^\n]{0,32}(?:你猜怎么着|猜我(?:今天|刚才|刚刚)?(?:碰到|看见|遇到|抽到|发现)了?谁|我有个瓜|吃到个瓜|给你看(?:个|张|样)|发(?:张|个|给你)|跟你说个|给你讲个|我发现个|还有个事|说个离谱的|有个好消息|我想到个|有个秘密|等我找(?:张|下|一下)|我翻翻|我找找)|^(?:你猜怎么着|猜猜我遇见谁了|给你看个东西|有个瓜|有个好消息|有件趣事|有个事儿|等我翻翻|等我找找|先卖个关子)/.test(a)
 && /快[点说讲发]|我听|洗耳恭听|我看|给我瞅|好奇|等着呢|坐等|蹲一个|蹲蹲|展开|然后|说来|细说|什么瓜|谁呀|谁啊|咋啦|怎么着|拿来|放马过来|继续|[？?]/.test(b)
}
export function decide({incoming='',reply='',pace=0,count=1,closed=false,proactive=false,ok=true}){
  const a=incoming.trim(),b=reply.trim()
  if(!ok||closed||proactive||!a||!b||leaving.test(a)||leaving.test(b)||/^(?:嗯+|好[的吧]?|行吧|拜拜|收到|谢谢|哦+)[。！!~～]*$/.test(a))return null
  if(holdFollowUp(a,b)||endOfTopic(a,b)||finished132(a,b)||pause137(a,b))return null
  const hot=count>=4&&pace>0&&pace<90000
  const kind=distress.test(a)?'care':(unfinished.test(a)&&question.test(b)||thread132(a,b)||hanging137(a,b))?'story':hot?'lively':question.test(b)?'question':null
  if(!kind)return null
  const mins=followTiming(kind,pace,count)
  const waiting=kind==='story'&&(thread132(a,b)||hanging137(a,b))
  const reason={
    story:waiting?'他自己起了个头，你已经接住了，后半截还没来。真等得好奇，可以像熟人一样短短地探个头，接着那个没讲完的细节，或只问人呢。也可以继续等。不要把这段说明当台词。':'刚才聊到一半，对方似乎还有下文。可以好奇地接一句，也可以只发个疑惑的表情。',
    care:'对方刚才似乎不好受。可以轻轻关心一句，不追问去向，不催回复。',
    lively:'你们刚才聊得起劲。如果确实想续上刚才的玩笑或话题，可以随口探个头，短到一个问号也行。对方说过要忙、话题已结束、你已经问过人在哪时就写[不回]。',
    question:'先看前面那句是不是随口一问。闲聊收尾、已得到答案或他在忙时只写[不回]。真有后续才接着聊，不问去向。'
  }[kind]
  return {kind,after:mins*minute,reason:reason+' 不要指责或施压。没必要就只写[不回]。'}
}
