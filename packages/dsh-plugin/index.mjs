import { timingSafeEqual } from 'node:crypto'
import { createRuntime } from './runtime.mjs'

// Panel control is opt-in, loopback only, and bounded by the existing configuration.
function sameHost(req) {
  const h=req.headers
  if (!h || !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress) ||
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']) ||
      h['x-agent-soul']!=='panel' || (h['sec-fetch-site'] && h['sec-fetch-site']!=='same-origin'))return false
  try {
    const u=new URL(h.origin)
    return ['http:','https:'].includes(u.protocol) && ['127.0.0.1','localhost','[::1]'].includes(u.hostname) &&
      u.origin===h.origin && u.host===h.host
  } catch {return false}
}
async function protectedRequest(req,runtime,impact,correction,commit,kind,share) {
  if (kind==='expressions') {
    if (!sameHost(req) || !runtime.status().expressionReview) return {code:403}
  } else if (share) {
    if (!sameHost(req) || !runtime.status().shareReview) return {code:404}
  } else if (kind) {
    const s=runtime.status()
    if (!sameHost(req) || !s.notebook || (kind==='agenda' ? !s.notebookPlans : !(s.notebookReview || s.notebookForget))) return {code:404}
  } else if (commit) {
    if (!sameHost(req) || !runtime.status().notebookConfirm) return {code:404}
  } else if (!sameHost(req) || !runtime.status().notebook) return {code:403}
  const limit=kind==='expressions'?2048:commit?4096:1024
  if (Number(req.headers['content-length'])>limit) return {code:413}
  let length=0
  const chunks=[]
  try {
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      length+=Buffer.byteLength(chunk)
      if (length>limit) return {code:413}
      chunks.push(Buffer.from(chunk))
    }
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
    const v=JSON.parse(raw)
    if (!v || typeof v.key!=='string' || typeof v.revision!=='string') return {code:400}
    const fields=Object.keys(v).sort().join(',')
    // This protocol has only flat primitive fields. Reject duplicate keys,
    // including escaped names, instead of letting JSON.parse pick a target.
    const strings=raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)
    if (Array.from(strings).filter(m=>m[1]).length!==Object.keys(v).length) return {code:400}
    const hex=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value)
    if (share) {
      if (share==='list') return fields==='key,revision'?runtime.share(v,share):{code:400}
      if (!['approve','decline','withdraw'].includes(v.action) || !hex(v.ref)) return {code:400}
      if (share==='review') return fields==='action,key,ref,revision'?runtime.share(v,share):{code:400}
      if (fields!=='action,confirmed,key,ref,revision,ticket' || v.confirmed!==true || !hex(v.ticket)) return {code:400}
      return runtime.share(v,share)
    }
    if (kind==='expressions') {
      if (!commit && fields==='key,revision,status' && ['all','candidate','active','rejected','retired'].includes(v.status))
        return runtime.expressionReview(v)
      if (!['approve','reject','retire'].includes(v.action) || !hex(v.ref)) return {code:400}
      if (!commit) return fields==='action,key,ref,revision'?runtime.expressionReview(v):{code:400}
      if (fields!=='action,confirmed,correctionKey,digest,key,ref,revision,ticket' ||
          v.confirmed!==true || typeof v.correctionKey!=='string' || !hex(v.digest) || !hex(v.ticket)) return {code:400}
      return runtime.expressionReview(v,true)
    }
    if (kind==='agenda') return fields==='key,revision'?runtime.agenda(v):{code:400}
    if (kind) {
      if (!['pause','keep','cancel','move','forget'].includes(v.action) || !hex(v.ref) ||
          (v.action==='move' ? !Number.isSafeInteger(v.due) : v.due!==null)) return {code:400}
      if (commit) {
        if (fields!=='action,confirmed,digest,due,key,ref,revision,ticket,writeKey' ||
            !hex(v.digest) || !hex(v.ticket) || typeof v.writeKey!=='string' || v.confirmed!==true) return {code:400}
      } else if (fields!=='action,due,guard,key,ref,revision' || !hex(v.guard)) return {code:400}
      return runtime.action(v,commit)
    }
    if (commit) {
      if (fields!=='confirmed,correctionKey,digest,key,ref,replacement,revision,ticket' ||
          typeof v.correctionKey!=='string' || typeof v.replacement!=='string' || v.confirmed!==true ||
          !hex(v.ref) || !hex(v.digest) || !hex(v.ticket)) return {code:400}
      return runtime.applyCorrection(v)
    }
    if (correction) {
      const review=fields==='digest,draftHash,key,ref,revision'
      const repeat=review || fields==='digest,key,ref,revision'
      if ((!repeat && fields!=='key,ref,revision') || !hex(v.ref) || (repeat && !hex(v.digest)) ||
          (review && !hex(v.draftHash))) return {code:400}
      return runtime.notebook(v.key,v.revision,2,v.ref,true,repeat?v.digest:null,review?v.draftHash:null)
    }
    if (impact) {
      if (fields!=='key,ref,revision' || !hex(v.ref)) return {code:400}
      return runtime.notebook(v.key,v.revision,2,v.ref)
    }
    if (fields==='key,revision') return runtime.notebook(v.key,v.revision)
    if (fields==='key,revision,schema' && v.schema===2) return runtime.notebook(v.key,v.revision,2)
    return {code:400}
  } catch { return {code:400} }
}
async function update(req,runtime,secret) {
  if (!runtime.status().control || !sameHost(req) || !secret)return 403
  let length=0
  const chunks=[]
  try {
    for await(const chunk of req) {
      length+=Buffer.byteLength(chunk)
      if (length>1024)return 413
      chunks.push(Buffer.from(chunk))
    }
    const v=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!v || typeof v.key!=='string' || Object.keys(v).sort().join(',')!=='key,module,paused,revision')return 400
    const a=Buffer.from(v.key),b=Buffer.from(secret)
    if (a.length!==b.length || !timingSafeEqual(a,b))return 403
    return runtime.change(v) ? 200 : 409
  } catch {return 400}
}

export const name='dsh-agent-soul'
export const inject=['webServer']
const mounted=new WeakMap()

export async function apply(ctx,options={}) {
  if (mounted.has(ctx))return mounted.get(ctx).ready
  if (typeof ctx?.effect!=='function' || typeof ctx.webServer?.register!=='function')throw Error('missing plugin lifecycle')
  // Never auto-activate from the standalone CLI config or an existing preset.
  const configPath=options.configPath ?? process.env.AGENT_SOUL_DSH_CONFIG ?? ''
  const runtime=createRuntime({configPath,voice:options.voiceService ?? null,
    vision:options.visionService ?? null,mediaSource:options.mediaSource ?? null})
  const secret=process.env.AGENT_SOUL_PANEL_KEY
  let disposed=false, unregister=null
  const entry={ready:null}
  const release=()=>{
    if (disposed)return entry.closed
    disposed=true
    const closing=runtime.stop()
    entry.closed=closing.finally(()=>{if(mounted.get(ctx)===entry)mounted.delete(ctx)})
    // WebServer.register returns a disposer. A handler returning 404 still
    // occupies the prefix and will prevent the next Cordis fiber from loading.
    if(typeof unregister==='function')unregister()
    return entry.closed
  }
  mounted.set(ctx,entry)
  try {
    ctx.effect(()=>release,'Agent Soul runtime')
    unregister=ctx.webServer.register({kind:'prefix',auth:'required',path:'/api/agent-soul-runtime',handler:async(req,res)=>{
      res.setHeader('cache-control','no-store')
      res.setHeader('content-type','application/json; charset=utf-8')
      if (!disposed && req.method==='POST' && req.url==='/api/agent-soul-runtime/pause') {
        const code=await update(req,runtime,secret)
        res.writeHead(code)
        res.end(code===200?JSON.stringify(runtime.status()):'{"ok":false}')
        return
      }
      const correction=req.url==='/api/agent-soul-runtime/notebook/correction'
      const correctionApply=req.url==='/api/agent-soul-runtime/notebook/correction/apply'
      const share=req.url==='/api/agent-soul-runtime/share/list'?'list':
        req.url==='/api/agent-soul-runtime/share/review'?'review':
        req.url==='/api/agent-soul-runtime/share/apply'?'apply':''
      const impact=req.url==='/api/agent-soul-runtime/notebook/impact'
      const expressionApply=req.url==='/api/agent-soul-runtime/expressions/apply'
      const kind=(expressionApply || req.url==='/api/agent-soul-runtime/expressions')?'expressions':
        req.url==='/api/agent-soul-runtime/notebook/agenda'?'agenda':
        req.url==='/api/agent-soul-runtime/notebook/action'?'review':
        req.url==='/api/agent-soul-runtime/notebook/action/apply'?'apply':''
      if (!disposed && req.method==='POST' && (share || kind || impact || correction || correctionApply || req.url==='/api/agent-soul-runtime/notebook')) {
        const commit=correctionApply || kind==='apply' || expressionApply
        const result=await protectedRequest(req,runtime,impact,correction,commit,kind,share)
        res.setHeader('x-content-type-options','nosniff')
        res.writeHead(result.code)
        res.end(result.data ? JSON.stringify(result.data) : '{"ok":false}')
        return
      }
      if (disposed || req.method!=='GET' || req.url?.split('?')[0]!=='/api/agent-soul-runtime/status') {
        res.writeHead(404);res.end('{"ok":false}');return
      }
      res.writeHead(200)
      res.end(JSON.stringify(runtime.status()))
    }})
    entry.ready=runtime.start().then(()=>undefined)
    await entry.ready
  } catch(error) {
    await release()
    throw error
  }
}
