import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { lstatSync,existsSync } from 'node:fs'
import { isStopped,matchStopPhrase,triggerStop } from '../guard-proxy/stop.mjs'
import { createGuardProxyServer } from '../guard-proxy/server.mjs'
import { createOneBotAdapterServer } from '../channels/onebot-qq/server.mjs'
import { ConfigError,readRuntime } from './config.mjs'

const loop='127.0.0.1'
const listen=(server,port)=>new Promise((resolve,reject)=>{
  const fail=e=>{server.off('listening',ok);reject(e)}
  const ok=()=>{server.off('error',fail);resolve(server.address().port)}
  server.once('error',fail)
  server.once('listening',ok)
  server.listen({host:loop,port,exclusive:true})
})
const release=server=>new Promise(resolve=>{
  if (!server?.listening)return resolve()
  server.close(()=>resolve())
  server.closeAllConnections?.()
})

// A transaction on a separate lock file protects the entire data directory,
// including read-only listeners and writers with another configured port.
function lock(dir) {
  const path=join(dir,'dsh-runtime.sqlite')
  if (existsSync(path) && !lstatSync(path).isFile())throw new ConfigError('data_dir')
  const db=new DatabaseSync(path,{allowExtension:false})
  try {
    db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE')
    return db
  } catch {db.close();throw new ConfigError('already_running')}
}

// DSH owns a single lifecycle. No detached CLI processes or global agent hooks.
export function createRuntime({configPath='',env=process.env,voice=null}={}) {
  let phase='off', issue='', active=null, starting=null, stopping=null, epoch=0
  const status=()=>{
    const c=active?.cfg.channels.onebot, ready=phase==='running' && !!c
    const stopped=ready && isStopped(active.cfg.paths.stopFile)
    const writing=ready && !!active.adapter.reflection?.active()
    const invalid=ready && active.adapter.orchestrator.ownerContext.store?.authorized?.()===false
    const stale=invalid || (ready && !!active.adapter.reflection && !writing)
    let speech=false
    try {speech=ready && c.expression.enabled===true && c.expression.voice!=='never' &&
      voice?.readyFor?.('tts')===true && typeof voice.synthesize==='function' && voice.getConfig?.()?.speak!=='never' && (voice.quotaLeft?.('tts')??1)>0}catch{}
    const voiceRequested=ready && c.expression.enabled===true && c.expression.voice!=='never'
    const listening=ready && active.adapter.server.listening && active.guard.listening
    let budget='unchecked'
    if (ready) {
      try {budget=active.budgetBlocked()?'exhausted':'available'}catch{budget='unavailable'}
    }
    const delivery=!!(listening && !stopped && !stale && c.deliveryEnabled && budget==='available')
    const reason=invalid?'store_inactive':stale?'writer_lost':issue
    return {version:148,
      checks:{
        configuration:ready?'loaded':phase==='off'?'off':phase==='blocked'?'invalid':'pending',
        ingress:listening?'listening':ready?'unavailable':'unchecked',
        model:ready?(c.deliveryEnabled?'configured':'skipped'):'unchecked',
        memory:!ready?'unchecked':invalid?'inactive':stale?'lost':writing?'writer':
          active.adapter.orchestrator.ownerContext.store?'reader':'disabled',
        voice:!ready?'unchecked':!voiceRequested?'disabled':speech?'ready':'missing',
        budget,
        delivery:stopped?'stopped':stale || phase==='blocked'?'blocked':!ready?'unchecked':
          !c.deliveryEnabled?'preview':delivery?'permitted':'blocked'
      },
      control:ready && !stale && !stopped && active.canManage,
      revision:ready?active.revision:'',
      paused:ready?[...active.paused]:[],
      voiceRequested,phase:stopped?'stopped':stale?'blocked':phase,
      issue:reason,delivery,
      modules:{listener:ready && active.adapter.server.listening,
        guard:ready && active.guard.listening,ownerMemory:ready && !invalid && !!active.adapter.orchestrator.ownerContext.store,
        reflection:writing,persona:ready && !!c.ownerProfilePath,expression:ready && c.expression.enabled===true,
        stickers:ready && c.expression.enabled===true && !!c.expression.packDir,voice:!!speech,
        initiative:ready && active.adapter.initiative?.active() ? c.initiative.mode : 'off',
        group:ready && c.allowedGroups.length>0}}
  }
  function invalidate(r) {
    if (!r || r.aborted)return
    r.aborted=true
    r.cfg.channels.onebot.paused=true
    r.cfg.channels.onebot.deliveryEnabled=false
    r.controller.abort()
    r.adapter?.dispose()
  }
  async function cleanup(r) {
    if (!r)return
    try {invalidate(r)} finally {
      try {await Promise.all([release(r.adapter?.server),release(r.guard)])}
      finally {r.lock.close()}
    }
  }
  async function open(generation) {
    let r
    try {
      const {cfg,token,key,sendUrl,handoff}=readRuntime(configPath,env)
      const controller=new AbortController(),prefix='/'+randomBytes(32).toString('hex')
      const secret=env.AGENT_SOUL_PANEL_KEY
      const canManage=typeof secret==='string' && /^[!-~]{32,128}$/.test(secret) && ![token,key].includes(secret)
      r={cfg,controller,canManage,paused:new Set(),revision:randomBytes(16).toString('hex'),lock:lock(cfg.paths.dataDir)}
      const check=()=>{if(generation!==epoch)throw new ConfigError('cancelled')}
      check()
      const proxy=createGuardProxyServer(cfg,{prefix,key,signal:controller.signal})
      r.guard=proxy.server
      r.budgetBlocked=proxy.budgetBlocked
      const port=await listen(r.guard,0)
      check()
      const guardUrl='http://'+loop+':'+port+prefix
      const emergencyStop=q=>{
        if (!matchStopPhrase(q,cfg.guard.stopPhrases))return false
        triggerStop('owner_phrase',{},cfg.paths.stopFile)
        if (!isStopped(cfg.paths.stopFile)) {
          cfg.channels.onebot.paused=true
          cfg.channels.onebot.deliveryEnabled=false
          phase='blocked';issue='stop_file'
        }
        return true
      }
      r.adapter=createOneBotAdapterServer(cfg,{token,sendUrl,guardUrl,voice,emergencyStop,handoff,paused:r.paused})
      await listen(r.adapter.server,cfg.ports.onebot)
      check()
      active=r
      phase='running'
    } catch(error) {
      await cleanup(r)
      if (generation===epoch) {
        phase='blocked'
        issue=error instanceof ConfigError ? error.message : error.message==='owner handoff not active' ? 'store_inactive' : error.code==='EADDRINUSE' ? 'port_busy' : 'startup'
      }
    }
    return status()
  }
  function start() {
    if (stopping)return stopping.then(start)
    if (starting)return starting
    if (active || !configPath)return Promise.resolve(status())
    phase='starting';issue=''
    starting=open(++epoch).finally(()=>{starting=null})
    return starting
  }
  function stop() {
    if (stopping)return stopping
    epoch++
    phase='stopping'
    const current=active
    active=null
    stopping=Promise.all([starting,cleanup(current)]).then(()=>{
      phase='off';issue='';return status()
    }).finally(()=>{stopping=null})
    return stopping
  }
  function change({revision,module,paused}={}) {
    const info=status()
    if (!info.control || info.revision!==revision || typeof paused!=='boolean' ||
        !['group','initiative','voice','stickers'].includes(module) ||
        (!active.paused.has(module) && (!info.modules[module] || info.modules[module]==='off')))return false
    if (paused)active.paused.add(module)
    else active.paused.delete(module)
    active.adapter.invalidateModule(module)
    active.revision=randomBytes(16).toString('hex')
    return true
  }
  return Object.freeze({start,stop,status,change})
}