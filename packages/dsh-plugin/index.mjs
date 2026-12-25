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
async function readNotebook(req,runtime,impact,correction) {
  if (!sameHost(req) || !runtime.status().notebook) return {code:403}
  if (Number(req.headers['content-length'])>1024) return {code:413}
  let length=0
  const chunks=[]
  try {
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      length+=Buffer.byteLength(chunk)
      if (length>1024) return {code:413}
      chunks.push(Buffer.from(chunk))
    }
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
    const v=JSON.parse(raw)
    if (!v || typeof v.key!=='string' || typeof v.revision!=='string') return {code:400}
    const fields=Object.keys(v).sort().join(',')
    // This protocol has only flat primitive fields. Reject duplicate keys,
    // including escaped names, instead of letting JSON.parse pick a target.
    const pairs=raw.match(/"(?:[^"\\]|\\.)*"\s*:/g)
    if (pairs?.length!==Object.keys(v).length) return {code:400}
    if (correction) {
      const repeat=fields==='digest,key,ref,revision'
      const validRef=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value)
      if ((!repeat && fields!=='key,ref,revision') || !validRef(v.ref) || (repeat && !validRef(v.digest))) return {code:400}
      return runtime.notebook(v.key,v.revision,2,v.ref,true,repeat?v.digest:null)
    }
    if (impact) {
      if (fields!=='key,ref,revision' || typeof v.ref!=='string' || !/^[0-9a-f]{64}$/.test(v.ref)) return {code:400}
      return runtime.notebook(v.key,v.revision,2,v.ref)
    }
    if (fields==='key,revision') return runtime.notebook(v.key,v.revision)
    if (fields==='key,revision,schema' && v.schema===2) return runtime.notebook(v.key,v.revision,2)
    return {code:400}
  } catch { return {code:400} }
}
async function applyCorrection(req,runtime) {
  if (!sameHost(req) || !runtime.status().notebookApply) return {code:404}
  if (Number(req.headers['content-length'])>4096) return {code:413}
  let length=0
  const chunks=[]
  try {
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      length+=Buffer.byteLength(chunk)
      if (length>4096) return {code:413}
      chunks.push(Buffer.from(chunk))
    }
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
    const v=JSON.parse(raw)
    if (!v || typeof v.key!=='string' || typeof v.correctionKey!=='string' || typeof v.revision!=='string' ||
        typeof v.ref!=='string' || typeof v.digest!=='string' || typeof v.replacement!=='string' || v.confirmed!==true) return {code:400}
    const fields=Object.keys(v).sort().join(',')
    if (fields!=='confirmed,correctionKey,digest,key,ref,replacement,revision') return {code:400}
    const pairs=raw.match(/"(?:[^"\\]|\\.)*"\s*:/g)
    if (pairs?.length!==Object.keys(v).length) return {code:400}
    const hex=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value)
    if (!hex(v.ref) || !hex(v.digest)) return {code:400}
    return runtime.applyCorrection(v)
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
      const impact=req.url==='/api/agent-soul-runtime/notebook/impact'
      if (!disposed && req.method==='POST' && correctionApply) {
        const result=await applyCorrection(req,runtime)
        res.setHeader('x-content-type-options','nosniff')
        res.writeHead(result.code)
        res.end(result.data ? JSON.stringify(result.data) : '{"ok":false}')
        return
      }
      if (!disposed && req.method==='POST' && (impact || correction || req.url==='/api/agent-soul-runtime/notebook')) {
        const result=await readNotebook(req,runtime,impact,correction)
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
