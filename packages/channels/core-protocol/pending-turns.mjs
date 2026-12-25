// Reimplement the local 138 conversation117 / group-route123 rules on live
// adapter tickets. This state is connection-local and never a chat archive.
import { setTimeout as sleep } from 'node:timers/promises'
const fragment=/^(?:我(?:现在|今天|刚刚|刚才)?(?:觉得|感觉|好像|有点|有些|想说|本来想|其实想)|有点儿?|有些|就是说|然后我|因为我|主要是|我跟你说|其实我|但是我|刚想说)[，,、…\s]*$/u
const reaction=/^(?:啊+|哈+|嘿+|哼+|哎+|咦+|诶+|嗷+|不是吧|什么话|啥意思|啥呀|好家伙|你猜|救命|真的假的|好嘛|气死我了|好耶|可恶|你小子|你这家伙|哇+|好好好|好哇|你干嘛)[呀啊呢嘛啦哦吧！!？?~～…。，, ]*$/u
const emoji=/^(?:(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Emoji_Modifier}]*){1,5}|\[表情\])$/u
const cancelOnly=/^(?:等一下|等等|先别|算了别|(?:先)?(?:别|不要|不用)(?:再)?(?:发|回|回复|回答|说)(?:了|啦)?|上句当我没说|撤回上句|刚才那句算了)[呀啊吧哈。！!，, …]*$/u
const repair=/^(?:(?:我)?(?:刚才|刚刚|上面|刚)?(?:说错了|记错了|打错了|说反了|改口|更正)|等等|等一下|我改主意了|算了别|先别|不是[，,]|刚才那句算了|上句当我没说|我(?:想)?(?:问|指|说)的是|不聊这个了|(?:我们|咱们)?换个?话题|不用发了|别发了|不要发了|先不说这个|撤回上句|你(?:理解|听|搞|会意)错|我(?:说的)?不是这个意思|我(?:是)?说你刚才|我说的就是这|你又(?:开始|在).{0,5}(?:认|顶嘴|反问|说教|催|问|重复)了|别(?:再|老|总)是?(?:说|问|催|让|叫|用|这么回)|你(?:好)?像(?:个)?(?:人机|机器人|客服))/u
// An ordinary question about the wording of a command is not that command.
const discussing=/^[^，,。！？!?、；;\r\n]{1,18}(?:是什么意思|是什么含义|怎么理解|怎么翻译|怎么说|是啥意思|这句话|这个词|这几个字)/u
// A media preference still permits the pending text fallback.
const mediaOnly=/^先别(?:再)?(?:发|用|回|给我发)?(?:语音|表情包?|贴图|图片|图|声音|出声)/u
const joined=new WeakMap()
export const joinedInput=t=>joined.get(t)

// Keep independent questions ordered. A correction can invalidate both a
// running answer and queued drafts, never a request submitted for delivery.
export function openPendingTurns(now=Date.now) {
  const active=new Map()
  function cancel(t) {
    const job=active.get(t)
    if (!job || job.submitted) return
    active.delete(t)
    job.controller.abort()
  }
  function start(t,controller,reserveGroup,sticker=!!t.correctionRef,reference=null) {
    if (!t.valid()) return false
    const {channelId,userId,at,text,isGroup}=t.event, time=now()
    const correction=!isGroup && !mediaOnly.test(text) && !discussing.test(text) && (cancelOnly.test(text) || repair.test(text))
    let previous=null
    for (const [old,job] of active) {
      if (old.event.channelId!==channelId || !old.valid()) continue
      if (isGroup) {
        // A submitted greeting keeps its receipt. Queue the real question behind it.
        if (!old.bare || t.bare || old.event.userId!==userId || old.event.at>at) return false
      } else if (job.submitted || sticker || job.sticker || old.event.userId!==userId ||
          old.revision!==t.revision || old.event.at>at || time<job.time || (!correction && time-job.time>=30000)) continue
      previous={old,age:time-job.time}
      if (correction) cancel(old)
    }
    if (isGroup) {
      if (!reserveGroup()) return false
      if (previous) cancel(previous.old)
    } else if (!sticker) {
      if (cancelOnly.test(text)) return false
      if (previous && !correction && !t.replyRef && !t.attachments && !previous.old.replyRef && !previous.old.attachments) {
        const {old,age}=previous, prefix=old.event.text
        if (prefix.length<=32 && (fragment.test(prefix) || (age<=6000 && reaction.test(prefix) && emoji.test(text)))) {
          // Only a short, narrowly classified prefix may accompany the new
          // user input. Never join the discarded text of a correction.
          joined.set(t,Object.freeze({key:old.key,text:prefix}))
          cancel(old)
        }
      }
    }
    active.set(t,{controller,time,submitted:false,sticker,reference})
    return true
  }
  return {
    start,
    async settle(t) {
      // Only an unfinished opener gets a brief opportunity to be completed.
      const job=active.get(t)
      if (job && !t.event.isGroup && !t.correctionRef && !t.attachments && !t.replyRef && t.event.text.length<=32 && fragment.test(t.event.text)) {
        const remaining=job.time+800-now()
        if (remaining>0) await sleep(remaining,undefined,{signal:job.controller.signal}).catch(()=>{})
      }
    },
    submit(t) { const job=active.get(t); if (job) job.submitted=true },
    finish(t) { active.delete(t) },
    recall(key) {
      // The owner window has already removed recalled sources and dependants.
      for (const [t,job] of active) if (t.key===key || joined.get(t)?.key===key ||
          (job.reference && !job.reference.valid())) cancel(t)
    },
    reset() { for (const t of active.keys()) cancel(t); active.clear() },
  }
}
