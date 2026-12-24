import { intent,expressiveCue,voiceMoment,correction,rank,sensitive,stripForSpeech } from './rules.mjs'
import { readPack,saveChanges,digest,imageOf } from './pack.mjs'
import { detectSeriousScene } from '../core-memoryd/p2_style.mjs'
import { styleHint } from './style.mjs'
import { isFeedback } from '../persona/tone.mjs'
import { isTicket } from '../channels/core-protocol/ingress.mjs'

const minute=60000
const marker=/\[(?:贴图|语音|鱼图)\]/g
const plain=raw=>raw.replace(marker,'').trim()
const textOnly=text=>({message:text,history:text,kind:'text'})
const privateConfig=c=>JSON.stringify([c.selfId,c.ownerId,c.revision,c.sessionId,c.ownerProfilePath,c.expression])
const caution=/不开心|不想笑|别笑|别开玩笑|不好笑|笑不出来|不想聊|不要建议|说正事|心情不好|认真说|别逗我|没心情/
const quiet=/室友睡了|旁边有人|在上课|在开会|图书馆|自习室|没法外放|不方便听|耳机没带|没戴耳机|(?:暂时|这会儿?|现在|接下来|先|今晚).{0,4}(?:别发语音|不要语音|只打字|先文字|纯文字|别出声)/
const release=/^(?:我)?(?:已经|现在|终于|可以|刚|刚刚|好啦|好了|行了|，|,| )*(?:能听语音了|可以发语音了|方便听了|下课了|散会了|开完会了|戴上耳机了|能外放了|可以听语音了)/
const reported=/^(?:他|她|朋友|假如|如果|有人|我朋友|同事|转述)|[「」“”"]/
const noSpeech=/唱歌|唱一|唱首|歌词|音乐|朗诵全文|声音克隆|模仿声音|[<>]|https?:|验证码|密码|身份证|\d{6}/i
function ready(voice) {
  try {
    return voice?.readyFor?.('tts')===true && typeof voice.synthesize==='function' &&
      voice.getConfig?.()?.speak!=='never' && (voice.quotaLeft?.('tts')??1)>0
  } catch { return false }
}
async function renderVoice(voice,words,signal) {
  let timer, cancel
  try {
    if (signal?.aborted) return null
    const bytes=await Promise.race([voice.synthesize(words),new Promise(resolve=>{
      cancel=()=>resolve(null)
      timer=setTimeout(cancel,6500)
      signal?.addEventListener('abort',cancel,{once:true})
      if (signal?.aborted) cancel()
    })])
    if (Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=4*1024*1024)
      return [{type:'record',data:{file:'base64://'+bytes.toString('base64')}}]
  } catch { /* one text fallback before any send */ }
  finally {clearTimeout(timer); if(cancel) signal?.removeEventListener('abort',cancel)}
  return null
}

export class OwnerExpression {
  #plans=new WeakMap()
  #seen=new WeakMap()
  #scope=''
  #recent=[]
  #receipts=[]
  #hush=0
  #sequence=0
  #blockVoice=0
  #blockImage=0
  #anchor=null
  #lastTime=0
  invalidateMedia(module) {
    if (module==='voice')this.#blockVoice=++this.#sequence
    if (module==='stickers')this.#blockImage=++this.#sequence
  }
  constructor(cfg,voice=null,now=Date.now,paused=new Set()) {
    this.paused=paused
    this.config=cfg
    this.voice=voice
    this.now=now
  }
  get c(){return this.config.channels.onebot}
  #bound(t) {
    const c=this.c
    return c.expression?.enabled===true && c.sessionId?.trim() && isTicket(t,t?.event) && !t.event.isGroup &&
      t.valid() && t.matches(c)
  }
  #sync() {
    const key=privateConfig(this.c), now=this.now()
    if (this.#scope!==key || now<this.#lastTime) {
      this.#scope=key
      this.#recent=[]
      this.#receipts=[]
      this.#anchor=null
      this.#hush=0
      this.#blockVoice=this.#blockImage=++this.#sequence
    }
    this.#lastTime=now
    return now
  }
  // A later request for quiet must also reach an earlier generation in flight.
  observe(t) {
    if (!this.#bound(t) || this.#seen.has(t)) return
    const now=this.#sync(), q=t.event.text, pref=intent(q), seq=++this.#sequence
    this.#seen.set(t,seq)
    if (!reported.test(q)) {
      if (quiet.test(q)) this.#hush=now+30*minute
      else if (release.test(q) && !/不方便|不能|不可以|还没|别发|不要/.test(q)) this.#hush=0
    }
    if (pref.blockVoice || sensitive(q) || caution.test(q) || now<this.#hush) this.#blockVoice=seq
    if (pref.blockImage || sensitive(q) || caution.test(q)) this.#blockImage=seq
  }
  #allowed(t,kind) {
    if (this.paused.has(kind==='voice'?'voice':'stickers'))return false
    const seq=this.#seen.get(t)
    return this.#bound(t) && this.#scope===privateConfig(this.c) && this.now()>=this.#lastTime &&
      (kind==='voice'?seq>=this.#blockVoice && this.now()>=this.#hush:seq>=this.#blockImage)
  }
  #reference(t) {
    if (!t.correctionRef) return this.#anchor
    const output=JSON.stringify([this.c.selfId,'private',this.c.ownerId,t.correctionRef])
    return this.#receipts.findLast(r=>r.keys[1]===output && this.now()-r.at<=1440*minute)
  }
  acceptsReference(t) {
    if (!this.#bound(t) || !t.correctionRef) return false
    this.#sync()
    const ref=this.#reference(t), fix=correction(t.event.text)
    return !!(ref && fix && !fix.unknown && !reported.test(t.event.text) && !ref.keys.some(t.wasRecalled))
  }
  recall(key) {
    if (!this.c?.expression?.packDir) return
    try {
      const [self,kind,owner]=JSON.parse(key)
      if (self!==this.c.selfId || kind!=='private' || owner!==this.c.ownerId) return
    } catch { return }
    if (this.#anchor?.keys.includes(key)) this.#anchor=null
    this.#receipts=this.#receipts.filter(r=>!r.keys.includes(key))
    this.#recent=this.#recent.filter(r=>!r.keys.includes(key))
    try {
      const pack=readPack(this.c)
      const edits=pack.edits.filter(e=>!e.refs.includes(digest(key)))
      if (edits.length!==pack.edits.length) saveChanges(this.c,pack,edits)
    } catch { /* inaccessible packs cannot be used */ }
  }
  plan(t,tone,history=[]) {
    if (!this.#bound(t)) return null
    this.observe(t)
    const now=this.#sync(), q=t.event.text, pref=intent(q), conf=this.c.expression
    const plan={hint:'',pref}
    this.#plans.set(t,plan)
    const fix=correction(q)
    const addressed=fix && (t.correctionRef || /这张|上一张|那张|刚才.{0,6}图|刚刚.{0,6}图|这个表情|那个表情/.test(q)) && !reported.test(q)
    let pack
    if (this.paused.has('stickers') && (pref.asking || pref.wants) && !addressed) {
      plan.hint='表情发送暂时关闭了，用文字回应，不要说已经发图。'
      return plan
    }
    if (conf.packDir && (addressed || !pref.blockImage)) {
      try {pack=readPack(this.c)} catch { /* text only */ }
    }
    if (addressed) {
      const ref=this.#reference(t)
      if (!ref || now-ref.at>(t.correctionRef?1440:10)*minute || !pack?.all.some(x=>x.id===ref.id) || ref.keys.some(t.wasRecalled)) {
        plan.local='我没认准你说的是哪张，先不改啦。'
      } else if (fix.unknown) plan.local='这张你想叫它什么呀？换个短一点的词试试。'
      else {
        const change=fix.undo && /恢复|重新启用/.test(q)?{reset:true}:fix
        plan.edit={change,ref,revision:pack.revision}
        plan.local=fix.undo?'好，撤回这次标注。':fix.hold?'好，这张先不用了。':'哦，这张是「'+fix.tags[0]+'」啊。'
      }
      return plan
    }
    if (pref.plain) {plan.hint='这轮只用文字，不加表情或语音。';return plan}
    if (pref.asking && !pref.wants && /你有|有没有|能发吗|会发吗|有多少|多少张|几张|装了没|有新的/.test(q)) {
      plan.hint=pack?.items.length?'当前私聊表情库有 '+pack.items.length+' 张通过复核。对方在问能力，照实际回答。这轮不发图。':'当前没有读到可用的表情。'
      return plan
    }
    const serious=detectSeriousScene(q).serious || (!pref.asking && !pref.voiceAsked && tone?.gentle) || sensitive(q) || caution.test(q) || isFeedback(q)
    const cue=expressiveCue(q)
    const recent=this.#recent.some(x=>now-x.at<2*minute)
    const lastVoice=this.#recent.some(x=>x.kind==='voice' && now-x.at<15*minute)
    const moment=pref.occasion137 || voiceMoment(q) || cue==='好耶' ||
      /^(?:轮到我上场了|我马上上场了|我要上台了|明天就要比赛了|给我壮壮胆|给我鼓鼓劲|我终于做到了)[啊啦呀哦吧！!。… ]*$/.test(q)
    const canSpeak=!pref.blockVoice && !noSpeech.test(q) && this.#allowed(t,'voice') &&
      ['requested','sometimes'].includes(conf.voice) && ready(this.voice)
    if (canSpeak && (pref.voiceAsked || (conf.voice==='sometimes' && this.voice.getConfig?.()?.speak!=='mirror' && !serious && !recent && !lastVoice && !pref.asking && moment))) {
      plan.voice=true
      plan.hint=pref.voiceAsked?'他想听你说话。写一小句，用[语音]开头。':'如果语气比打字更贴切，可以用[语音]开头说一小句。想打字就打字。'
    } else if (pref.voiceAsked) plan.hint='现在只能打字，不要声称发了语音。'
    else if (!serious && !pref.blockImage && (!recent || pref.asking) && this.#allowed(t,'image')) {
      const recentIds=this.#recent.map(x=>x.id).filter(Boolean)
      const pool=rank(pack?.items??[],!pref.asking && cue?cue:q,recentIds,pref.asking)
      for (const x of pool.slice(0,4)) {
        if (!pref.asking && ((cue==='探头' && !/在不|在吗|人呢/.test(q) && /人呢|在吗|探问/.test(x.tags.join(''))) ||
            (x.mood==='sleepy' && /喝趴|醉倒/.test(x.tags.join('')) && !/喝|酒|醉/.test(q)))) continue
        if (!imageOf(pack,x)) continue
        plan.pick=x
        plan.revision=pack.revision
        plan.hint=(pref.asking?'私聊有 '+pack.items.length+' 张已复核的表情可选。':'')+
          '这张图的意思是「'+x.tags.join('、')+'」。'+(pref.wants?'对方想看图，合适就单发[贴图]。':'贴切才单发[贴图]或在短句末尾加[贴图]，也可以只打字。')
        break
      }
      if (!plan.pick && pref.asking) plan.hint=pack?'有表情库，暂时没选到合适的图。别编发送结果。':'暂时读不到表情库，直接用文字回答。'
    }
    if (!serious && !pref.asking && !pref.voiceAsked) {
      const style=styleHint(q,tone,history)
      if (style) plan.hint=[style,plan.hint].filter(Boolean).join('\n')
    }
    return plan
  }
  async render(t,raw) {
    const p=this.#plans.get(t), text=plain(raw), fallback=textOnly(text)
    if (!p || !this.#bound(t)) return fallback
    if (p.local) return textOnly(p.local)
    const marks=raw.match(marker)??[]
    if (marks.length!==1) return fallback
    if (p.pick && /\[(?:贴图|鱼图)\]\s*$/.test(raw) && !sensitive(text) && this.#allowed(t,'image')) {
      const history=(text?text+' ':'')+'（发了表情，图意是'+p.pick.tags.join('、')+'）'
      return {kind:'image',history,text}
    }
    if (p.voice && /^\s*\[语音\]/.test(raw) && this.#allowed(t,'voice') && ready(this.voice)) {
      const words=stripForSpeech(text).text
      if (words && words.length<=100 && !noSpeech.test(words) && /[\p{L}\p{N}]/u.test(words)) {
        const message=await renderVoice(this.voice,words,t.signal)
        if (message) return {kind:'voice',message,history:words,text}
      }
    }
    return fallback
  }
  // Synchronous final check after the asynchronous outbound gate.
  finish(t,result) {
    const p=this.#plans.get(t)
    if (!p) return result
    if (p.edit || result.kind==='image') {
      try {
        const pack=readPack(this.c)
        if (p.edit) {
          if (pack.revision!==p.edit.revision || this.#reference(t)!==p.edit.ref || p.edit.ref.keys.some(t.wasRecalled)) return null
        } else if (this.#allowed(t,'image') && p.revision===pack.revision) {
          const image=imageOf(pack,p.pick)
          if (image) return {...result,message:[...(result.text?[{type:'text',data:{text:result.text}}]:[]),image]}
        }
      } catch { if (p.edit) return null }
      if (result.kind==='image') return textOnly(result.text || (p.pref.wants?'这张图没发出来。':''))
    }
    if (result.kind==='voice' && (!this.#allowed(t,'voice') || this.voice?.getConfig?.()?.speak==='never')) return textOnly(result.text)
    return result
  }
  failed(t) {
    if (this.#plans.get(t)?.pick) this.#anchor=null
  }
  confirmed(t,result,receipt) {
    const p=this.#plans.get(t)
    if (!p || !this.#bound(t)) return
    const now=this.#sync(), keys=[t.key,JSON.stringify([this.c.selfId,'private',this.c.ownerId,String(receipt)])]
    if (p.edit && this.#reference(t)===p.edit.ref && !p.edit.ref.keys.some(t.wasRecalled)) {
      try {
        const pack=readPack(this.c)
        if (pack.revision!==p.edit.revision) return
        const entry={id:p.edit.ref.id,refs:[...p.edit.ref.keys,...keys].map(digest),change:p.edit.change}
        saveChanges(this.c,pack,[...pack.edits,entry])
      } catch { return false }
    }
    if (!['image','voice'].includes(result.kind)) return true
    const row={keys,at:now,kind:result.kind,id:p.pick?.id}
    if (row.kind==='image') {
      this.#anchor=row
      this.#receipts=[...this.#receipts.filter(r=>now-r.at<1440*minute),row].slice(-20)
    }
    this.#recent=[...this.#recent,row].slice(-8)
    return true
  }
}