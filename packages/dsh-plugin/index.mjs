import { createRuntime } from './runtime.mjs'

export const name='dsh-agent-soul'
export const inject=['webServer']
const mounted=new WeakMap()

export async function apply(ctx,options={}) {
  if (mounted.has(ctx))return mounted.get(ctx).ready
  if (typeof ctx?.effect!=='function' || typeof ctx.webServer?.register!=='function')throw Error('missing plugin lifecycle')
  // Never auto-activate from the standalone CLI config or an existing preset.
  const configPath=options.configPath ?? process.env.AGENT_SOUL_DSH_CONFIG ?? ''
  const runtime=createRuntime({configPath,voice:options.voiceService ?? null})
  let disposed=false
  const entry={ready:null}
  mounted.set(ctx,entry)
  try {
    ctx.effect(()=>()=>{
      disposed=true
      const done=runtime.stop()
      return done.finally(()=>{if(mounted.get(ctx)===entry)mounted.delete(ctx)})
    },'Agent Soul runtime')
    ctx.webServer.register({kind:'prefix',path:'/api/agent-soul-runtime',handler:async(req,res)=>{
      res.setHeader('cache-control','no-store')
      res.setHeader('content-type','application/json; charset=utf-8')
      if (disposed || req.method!=='GET' || req.url?.split('?')[0]!=='/api/agent-soul-runtime/status') {
        res.writeHead(404);res.end('{"ok":false}');return
      }
      res.writeHead(200)
      res.end(JSON.stringify(runtime.status()))
    }})
    entry.ready=runtime.start().then(()=>undefined)
    await entry.ready
  } catch(error) {
    mounted.delete(ctx)
    await runtime.stop()
    throw error
  }
}