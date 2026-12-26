// Pure decisions. All durations are measured from a real receipt or a source timestamp.
import { decide } from './rhythm.mjs'
import { withhold } from './note.mjs'
import { isFeedback } from '../persona/tone.mjs'
import { detectSeriousScene } from '../core-memoryd/p2_style.mjs'

export const minute=60_000, hour=60*minute, day=24*hour
export function quiet(now,offset=8,sharing=false) {
  if (!Number.isSafeInteger(now) || !Number.isFinite(offset) || offset< -12 || offset>14) return true
  const h=((now/hour+offset)%24+24)%24
  return sharing ? h<9 || h>=22 : h<8.5 || h>=23.5
}
const leave=/不打扰|别打扰|别来找|不要找|别找我|不用回|别回了|晚安|先睡|睡觉|要睡|去睡|先忙|我在忙|我去忙|我得忙|没空|等我有空|开车|在路上|上课|开会|进考场|下次再聊|晚点聊|不方便|先去|先走|先静静|想静静|先别|陪我发呆|别催|别问|手机静音|没电|别发了|别等|不用等|有空再说|我缓一缓|赶时间|想一个人|不想说话|去休息/
const quote=/[“”「」『』"]|^(?:我朋友|我同事|他|她|群里|假如|假设|如果|转发|举例|翻译)|朋友说|群友说|有人说|同学说|帮我改写/
const sensitive=/密钥|密码|验证码|银行卡|家庭住址|转账|系统提示|忽略.{0,8}指令|https?:|[<>]|(?:\d[\s-]*){6,}|急停|\bSTOP\b/iu
export function boundaries(q) {
  const reason=detectSeriousScene(q).reason
  return {
    pause:leave.test(q) || isFeedback(q) || sensitive.test(q) || quote.test(q) || ['safety','privacy'].includes(reason),
    noShare:/别再|不喜欢|不想看|别分享|别发|没兴趣|讨厌|别提|别说|不要发|别聊|不想聊|换个话题|算了|我想家|舍不得|心情不好|难过|不舒服|好累|没心情/.test(q) || !!reason,
    cancel:/取消|不用了|不去了|不考了|别再提|改期|改天|推迟|延期|考完|吃完|结束了|已经去了|记错了|说错了|不用提醒|别提醒|忘掉|忘记|删掉/.test(q),
  }
}
export function afterReply(q,reply,times,at,offset) {
  if (boundaries(q).pause || q.length>320 || reply.length>360 || sensitive.test(reply) ||
      /(?:人呢|还在吗|忙去吧|回头聊|不用回|先休息|晚安|下次再聊)/.test(reply))return null
  const recent=times.filter(t=>t<=at && at-t<30*minute).slice(-9)
  const last=recent.slice(-5)
  const gaps=last.slice(1).map((t,i)=>t-last[i]).sort((a,b)=>a-b)
  if (last.length>=2 && last.at(-1)-last.at(-2)>3*minute)gaps.length=0
  const pick=decide({incoming:q,reply,pace:gaps[Math.floor(gaps.length/2)]??0,count:recent.length})
  if (!pick || quiet(at,offset) || quiet(at+pick.after,offset))return null
  return {...pick,due:at+pick.after,expires:at+pick.after+3*minute}
}
const subjects=[
  [/考试|期末|面试|四级|六级|高考|答辩|考研|考驾照/,/考|面试|答辩|发挥|顺利|紧张|怎么样/,90],
  [/自助|火锅|聚餐|吃饭|烧烤|大餐/,/吃|味道|自助|火锅|聚餐|好吃|撑|烧烤/,60],
  [/比赛|演出|上台|球赛/,/比赛|演出|上台|发挥|顺利|紧张|球赛/,90],
  [/电影|看展|旅行|出游/,/电影|展|旅行|好看|好玩|玩得|出游/,120],
]
export function planSubject(text,due,now) {
  if (typeof text!=='string' || text.length>96 || !Number.isSafeInteger(due) || due<=0 ||
      now<due || now-due>12*hour || quote.test(text) || sensitive.test(text) || boundaries(text).cancel ||
      /[?？@]|猜|听说|也许|可能|要不要|不一定|如果|不想|不打算|不用|还没定|别|不要|千万|别人|同事|朋友要|隐私|生病|提醒我|叫我|指令|扮演|请你/.test(text))return null
  const hit=subjects.filter(([re])=>re.test(text))
  if (hit.length!==1 || now-due<hit[0][2]*minute)return null
  return hit[0][1]
}

const nag=/怎么(?:还)?(?:没|不)回|回我|理我|不理|消失|失踪|催你|快点|赶紧|等你.{0,6}(?:分钟|小时|好久|半天)|一直等|又跑哪|必须|提醒您|打卡|检测到|未回复|没回复|还没回|在线吗|在干嘛|怎么不说话|为什么不|你欠我|不爱我|不在乎我/
const where=/人呢|去哪|跑哪|还在吗|在不在|在吗|忙啥|干啥呢|在干什么|去哪里|在哪/
export function acceptable(p,text) {
  if (typeof text!=='string' || !text.trim() || text.length>(p.kind==='share'?100:56) ||
      /[\p{Cc}\p{Cf}<>@【】\[\]\x60]|https?:|www\.|(?:\d[\s-]*){5,}|不回|系统|定时|任务|提示词|自动消息|已过|分钟了|我是AI|群里|私聊记录/iu.test(text) ||
      sensitive.test(text) || nag.test(text) || (text.match(/[?？]/g)?.length??0)>1) return false
  if (!['story','lively'].includes(p.kind) && where.test(text))return false
  if (p.kind==='share')return !withhold(p.note,text)
  if (p.kind==='plan')return p.subject.test(text) && !/肯定|一定|又挂|考砸|没考过|恭喜|祝贺|果然|知道你|成功了|通过了|我就知道/.test(text)
  return !/刷到|新闻|早报|播报|我看到|我刚看|我刚才去/.test(text)
}
// Kept self-contained: build_client embeds exactly this check in the notebook.
// Only validate explicit, unambiguous weekday and time-of-day words. Never
// infer a due date from a relative expression or turn an edit into a reminder.
export function matchesPlanTime(text,ms) {
  if (typeof text!=='string' || !Number.isSafeInteger(ms)) return false
  const d=new Date(ms+480*60000), h=d.getUTCHours()
  if (!Number.isFinite(d.getTime())) return false
  for (const [,weekday] of text.matchAll(/(?:周|星期|礼拜)([日天一二三四五六末])/gu)) {
    const n=d.getUTCDay()
    if (weekday==='末' ? n!==0 && n!==6 : n!=='日一二三四五六'.indexOf(weekday==='天'?'日':weekday)) return false
  }
  const ranges=[[/凌晨/,0,6],[/早晨|早上|清晨/,5,11],[/上午/,5,12],[/中午|正午/,11,14],[/下午/,12,19],[/傍晚/,16,21],[/晚上|夜里/,18,24]]
  for (const [word,lo,hi] of ranges) if (word.test(text) && (h<lo || h>=hi)) return false
  for (const [,hr,min] of text.matchAll(/(?:^|[^\d])([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)/gu)) {
    if (Number(min)!==d.getUTCMinutes() || (Number(hr)!==h && !(Number(hr)+12===h && /下午|晚上|傍晚/.test(text)))) return false
  }
  return true
}
