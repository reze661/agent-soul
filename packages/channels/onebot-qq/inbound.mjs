// Owner-only input. Resolve opaque references on the authenticated transport.
// Nothing here follows a message URL, opens a path or consults an archive.
import { recognize } from './recognize.mjs'
import { isTicket } from '../core-protocol/ingress.mjs'
import { matchStopPhrase } from '../../guard-proxy/stop.mjs'
const max = 6 * 1024 * 1024
const noImage='这张图我没看清，能再发一次吗？'
const noSound='这段语音我没听清，能再说一遍或打字告诉我吗？'

async function fetchMedia(base,action,params,signal) {
  const endpoint=new URL(base)
  if (!['http:','https:'].includes(endpoint.protocol) || !['127.0.0.1','[::1]'].includes(endpoint.hostname) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return null
  const res=await fetch(base+'/'+action,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(params),redirect:'error',signal})
  if (!res.ok || !res.body || Number(res.headers.get('content-length'))>2*max) {
    await res.body?.cancel()
    return null
  }
  let n=0
  const chunks=[]
  for await (const chunk of res.body) {
    n+=chunk.length
    if (n>2*max) return null
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
function decode(r) {
  if (r?.status!=='ok' || r.retcode!==0) return null
  const file=r.data?.file
  const b=r.data?.base64 ?? (typeof file==='string' && file.startsWith('base64://') ? file.slice(9) : '')
  if (typeof b!=='string' || !b.length || b.length>4*max/3 || b.length%4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(b)) return null
  const bytes=Buffer.from(b,'base64')
  return bytes.toString('base64')===b ? bytes : null
}
export function canHear(voice) {
  try {
    if (typeof voice?.transcribe!=='function' || voice.readyFor?.('stt')!==true) return false
    const remaining=voice.quotaLeft?.('stt')
    return Number.isFinite(remaining) && remaining>0
  } catch {return false}
}
function available(kind,services) {
  return kind==='record' ? canHear(services.voice) : typeof services.vision==='function'
}
async function bytesFor(turn,part,services,signal) {
  const {file,kind}=part
  const [selfId,,ownerId,messageId]=JSON.parse(turn.key)
  if (services.mediaSource) {
    const b=await services.mediaSource(Object.freeze({kind,file,selfId,ownerId,messageId,signal}))
    return Buffer.isBuffer(b) && b.length>0 && b.length<=max ? b : null
  }
  const image=kind==='image', action=image?'get_image':'get_record', params=image?{file}:{file,out_format:'mp3'}
  const r=services.forward ? await services.forward.media(action,params,signal) :
    await fetchMedia(services.url,action,params,signal)
  if ((r?.self_id!=null && String(r.self_id)!==selfId) || (r?.data?.self_id!=null && String(r.data.self_id)!==selfId)) return null
  return decode(r)
}
// A non-cooperative decoder can outlive its deadline. Until it settles, do
// not start another one on this adapter or let its late result reach chat.
export function openInbound({voice,vision,mediaSource,forward,timeoutMs=12000}) {
  let busy=null
  async function receive(turn,quote,{url,current,running,generate,phrases}) {
    if (!isTicket(turn,turn?.event) || turn.event.isGroup || !(turn.attachments || turn.replyRef) ||
        (turn.replyRef && !quote) || !current() || !await running() || !current()) return null
    const services={voice,vision,mediaSource,forward,url}
    const parts=turn.attachments??[], results=[], seen=new Map()
    const timeout=AbortSignal.timeout(timeoutMs)
    const signal=AbortSignal.any([turn.signal,timeout])
    const text=turn.event.text
    let total=0
    for (const part of parts) {
      if (!current() || !await running() || !current()) return null
      const id=part.kind+':'+part.file
      if (seen.has(id)) { results.push(seen.get(id)); continue }
      if (busy || signal.aborted || !available(part.kind,services)) { results.push(null); continue }
      const run=async()=>{
        try {
          const bytes=await bytesFor(turn,part,services,signal)
          if (!bytes || signal.aborted || !current() || (total+=bytes.length)>2*max ||
              !await running() || signal.aborted || !current()) return null
          const before=async()=>!signal.aborted && current() && await running() && !signal.aborted && current()
          return await recognize(part.kind,bytes,{voice,vision,signal,before})
        } catch {return null}
      }
      let stop
      const aborted=new Promise(resolve=>{
        stop=()=>resolve(null)
        signal.addEventListener('abort',stop,{once:true})
      })
      const job=busy=run()
      job.finally(()=>{if (busy===job) busy=null})
      try { results.push(await Promise.race([job,aborted])) }
      finally { signal.removeEventListener('abort',stop) }
      seen.set(id,results.at(-1))
      if (!current()) return null
    }
    if (!current() || !await running() || !current()) return null
    // Never interpret recognized speech, text in a picture, or an old quote
    // as an administrative request. Only current typed text can trigger STOP.
    if (parts.some((p,i)=>p.kind==='record' && results[i] && matchStopPhrase(results[i],phrases))) return null
    if (!text && parts.length && !results.some(Boolean)) {
      const missing=new Set(parts.map(p=>p.kind))
      return {mode:'local',reply:missing.size===2?'图片和语音我都没弄清，能打字告诉我吗？':missing.has('record')?noSound:noImage}
    }
    const segments=[]
    let cursor=0
    for (const [i,p] of parts.entries()) {
      if (cursor<p.offset) segments.push({文字:text.slice(cursor,p.offset)})
      cursor=p.offset
      segments.push(p.kind==='record'?{语音转写:results[i]||null}:{图片描述:results[i]||null})
    }
    if (cursor<text.length) segments.push({文字:text.slice(cursor)})
    const evidence=JSON.stringify({...(quote?{引用:{来源:quote.role==='user'?'对方之前说':'你之前说',原文:quote.text}}:{}),本次消息:segments})
    if (!current()) return null
    const reply=await generate(evidence)
    return current() && reply ? {mode:'llm',reply} : null
  }
  return {receive}
}
