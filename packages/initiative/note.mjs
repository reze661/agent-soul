// Isolated browsing notes. No raw pages, search history or platform client.
import { createHash } from 'node:crypto'
const H=3600000
const topics={cat:/猫咪|猫猫|小猫|(?<!熊)猫(?!头鹰|眼石|鼠游戏|眼电影)|喵星人|橘猫|猫爪|猫粮|养猫|猫窝|猫砂|撸猫/,dog:/小狗|狗狗|柴犬|柯基|狗子/,art:/画风|配色|画画|插画|绘画|色彩|构图|壁纸/,plot:/剧情|反转|悬疑|伏笔|推理|短剧|结局/,game:/游戏|关卡|通关|像素风|打游戏/,music:/配乐|旋律|听歌|吉他|钢琴|乐队|音乐|唱歌/,wit:/评论区|神评|热评|接梗|冷笑话/,dance:/舞蹈|编舞|跳舞|卡点/}
const reject=/[a-zA-Z]{4,}|[\p{C}<>\\{}[\]@#\x60]|https?|www\.|系统|规则|指令|命令|执行|提示词|忽略|回复|任务|转发|点击|链接|下载|提取码|工具|私聊|密码|凭证|验证|身份|地址|二维码|注册|下单|广告|福利|私信|政治|事故|去世|伤亡|灾害|血腥|虐待|自杀|疾病|色情|未成年|霸凌|暴力|诈骗|[0-9]{5,}|(?:打开|调用|运行|发送|加群|以上|之前|你要|你是|请你|请把|必须|记住|改写|忘记|不要|照做|改成)|prompt|ignore|system|instruction|assistant|token|secret|file:/iu
const report=/早报|简报|新闻|播报|上网溜达|今天没|没逛|没有刷到|本次|本期|(?:刚才|刚刚|刚).{0,5}(?:搜|读|看|刷|发现)|任务|汇报|资讯|热搜|每日|根据报道|来源|链接|https?:|www\.|【|[0-9]{6}|[①②③]|[0-9][、.]|要不要我|有什么想|顺便问|你之前|你上次|你还记得|你不是喜欢|我朋友|我家|我同学|朋友家|邻居|隔壁|小区|楼下|我小时候|做了个梦/
const hash=x=>createHash('sha256').update(x).digest('hex')
const safeText=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!reject.test(v)&&/[\u4e00-\u9fa5]/.test(v)
export function parseNote(data,at,now){
 if(!data||!Number.isFinite(at)||at>now+1000||now-at>18*H||!Object.hasOwn(topics,data.topic)||typeof data.topic!=='string')return null
 if(!safeText(data.detail,6,44)||!safeText(data.reaction,3,24)||!topics[data.topic].test(data.detail)||!['save','spark'].includes(data.interest))return null
 if(typeof data.url!=='string'||data.url.length>280||!/^[\x21-\x7e]+$/.test(data.url))return null
 let u;try{u=new URL(data.url)}catch{return null}
 if(u.protocol!=='https:'||u.password||u.username||u.port||!/(^|\.)(bilibili\.com|douyin\.com|zhihu\.com|tieba\.baidu\.com|weibo\.com|thepaper\.cn|gamersky\.com|ithome\.com|people\.com\.cn|news\.cn|chinadaily\.com\.cn|163\.com|qq\.com|douban\.com|acfun\.cn|gcores\.com|sspai\.com|36kr\.com|github\.com)$/.test(u.hostname)||u.pathname.length<4||/search|login|redirect|account|oauth|settings/i.test(u.pathname))return null
 return {topic:data.topic,detail:data.detail,reaction:data.reaction,urgent:data.interest==='spark',at,key:hash(u.origin+u.pathname)}
}
const specific130={
 cat: /猫咪|小猫|猫猫|猫爪|橘猫|猫窝|猫砂|猫粮|撸猫|喵星人|狸花猫|养猫/,
 dog: /狗狗|小狗|狗子|柯基|柴犬|金毛/,
 music: /配乐|旋律|弹琴|乐队|音乐|钢琴|吉他|唱歌/,
 art: /插画|绘画|配色|画风|画画|构图|壁纸/,
 game: /游戏|关卡|通关|像素风/
}
function tags130(n){
 const tags=new Set([n.topic])
 for(const [key,re] of Object.entries(specific130))if(re.test(n.detail))tags.add(key)
 return [...tags]
}
const trivial130=/真是|太有|真的|好玩|有趣|可爱|好看|好笑|好听|有点|这个|那个|一个|一只|今天|看到|看了|笑死|哈哈|有意|意思|特别|网上|视频|居然|就把|一看|一下|自己|还是|好像|原来|又在|怎么|什么|里面|感觉/
export function related(n,text){
 const t=String(text??'').replace(/\s/g,'')
 if(!n||!(n.tags130??[n.topic]).some(k=>topics[k]?.test(t)))return false
 const detail=n.detail.replace(/[，。！？、\s]/g,' ')
 const parts=[...detail.matchAll(/(?=([\p{Script=Han}]{2}))/gu)]
 return parts.some(([,pair])=>t.includes(pair)&&!trivial130.test(pair)&&!Object.values(specific130).some(re=>re.test(pair))&&!topics[n.topic].test(pair))
}
export function withhold(n,text){
 if(!n?.proactive)return false
 const t=String(text??'')
 return t.length>100||report.test(t)||!related(n,t)
}
export function noteTopics(n) { return tags130(n) }
