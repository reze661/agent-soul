import { readFileSync,lstatSync,realpathSync,existsSync } from 'node:fs'
import { basename,dirname,isAbsolute,join,relative,resolve,sep } from 'node:path'
import { deepMerge,REPO_ROOT } from '../shared/config.mjs'
import { ownerLocation,writerIdentity } from '../core-memoryd/owner-writer.mjs'
import { readProfile } from '../persona/profile.mjs'
import { readPack } from '../expression/pack.mjs'
import { DEFAULT_STOP_PHRASES } from '../guard-proxy/stop.mjs'

export class ConfigError extends Error {}
const need=(ok,code)=>{if(!ok)throw new ConfigError(code)}
function outside(path) {
  need(typeof path==='string' && isAbsolute(path) && !/^[/\\]{2}/.test(path),'local_path')
  const real=realpathSync(path), rel=relative(realpathSync(REPO_ROOT),real)
  need(isAbsolute(rel) || rel.startsWith('..'+sep),'private_path')
  return real
}
function json(file) {
  const st=lstatSync(file)
  need(st.isFile() && st.size<=131072,'config_file')
  return JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''),(key,v)=>{
    need(!['constructor','prototype','__proto__'].includes(key),'config_key')
    return v
  })
}
const envKey=(env,name)=>{
  need(typeof name==='string' && /^[A-Z_][A-Z0-9_]{1,79}$/.test(name),'env_name')
  const value=env[name]
  return typeof value==='string'?value.trim():''
}
function endpoint(s,local) {
  let u
  try {u=new URL(s)}catch{throw new ConfigError(local?'send_url':'model_url')}
  const loop=['127.0.0.1','[::1]'].includes(u.hostname)
  need(!u.username && !u.password && !u.hash && !u.search && (!local || loop) &&
    (u.protocol==='https:' || loop && u.protocol==='http:'),local?'send_url':'model_url')
  return u.href.replace(/\/+$/,'')
}
function websocket(s) {
  let u
  try { u=new URL(s) } catch { throw new ConfigError('ws_url') }
  need(u.protocol==='ws:' && ['127.0.0.1','[::1]'].includes(u.hostname) &&
    u.pathname==='/' && !u.username && !u.password && !/[?#]/.test(s) && u.port!=='0','ws_url')
  return u.href
}
const ids=list=>Array.isArray(list) && list.every(x=>typeof x==='string' && /^[1-9]\d{0,15}$/.test(x) && Number.isSafeInteger(Number(x)))
const str=v=>typeof v==='string' && !!v.trim()
export function readRuntime(path,env=process.env) {
  const file=outside(path)
  const user=json(file)
  need(user.version===1 && user.dshRuntime?.enabled===true,'not_enabled')
  const cfg=deepMerge(json(resolve(REPO_ROOT,'soul.config.example.json')),user)
  const dataDir=outside(user.dataDir)
  need(lstatSync(dataDir).isDirectory(),'data_dir')
  const c=cfg.channels.onebot
  need(c.enabled===true && c.backfill===false && c.paused===false && c.host==='127.0.0.1','listener')
  need(['http','ws'].includes(c.transport),'transport')
  if (c.transport==='http') need(Number.isInteger(cfg.ports.onebot) && cfg.ports.onebot>=1024 && cfg.ports.onebot<=65535,'port')
  need(str(c.sessionId) && str(c.revision) && c.allowOwnerContext===true && ids(c.allowedPrivateUsers) &&
    c.allowedPrivateUsers.length===1 && c.allowedPrivateUsers[0]===c.ownerId,'owner_binding')
  try {writerIdentity(cfg)} catch {throw new ConfigError('owner_binding')}
  need(ids(c.allowedGroups) && (!c.allowedGroups.length ||
    (c.participantsInformed===true && c.allowModelProcessing===true)),'group_consent')
  need([true,false].includes(c.deliveryEnabled),'delivery')
  const live=c.deliveryEnabled
  need(!live || c.legacyWriterStopped===true,'handoff')
  need(['disabled','agent-soul'].includes(c.ownerWriter),'writer')
  const writer=c.ownerWriter==='agent-soul'
  need(!writer || (live && c.allowReflection===true && c.readOwnerStore===true),'writer')
  need(writer || c.allowReflection===false,'reflection')
  need(typeof c.recoverReflection==='boolean' && (!c.recoverReflection || writer),'reflection_recovery')
  need(['off','shadow','deliver'].includes(c.initiative?.mode) &&
    (c.initiative.mode==='off' || live) && (!c.initiative.plans || c.readOwnerStore===true),'initiative')
  need(typeof c.initiative.reviewedPlans==='boolean' && (!c.initiative.reviewedPlans ||
    (c.initiative.plans===true && c.readOwnerStore===true && writer && str(c.handoffId))),'initiative')
  need(c.inbound && Object.keys(c.inbound).sort().join(',')==='images,quotes,records' &&
    Object.values(c.inbound).every(v=>typeof v==='boolean'),'inbound')
  need(['never','requested','sometimes'].includes(c.expression?.voice),'voice')
  need(Number.isInteger(cfg.guard.dailyTokenCap) && cfg.guard.dailyTokenCap>0 &&
    Number.isFinite(cfg.guard.outboundCooldownMs) && cfg.guard.outboundCooldownMs>=0 &&
    Array.isArray(cfg.guard.stopPhrases) && cfg.guard.stopPhrases.every(str),'guard')
  cfg.guard.stopPhrases=[...new Set([...DEFAULT_STOP_PHRASES,...cfg.guard.stopPhrases])]
  cfg.paths={configPath:file,dataDir,logsDir:join(dataDir,'logs'),backupDir:join(dataDir,'backups'),
    stopFile:join(dataDir,'STOP'),guardLog:join(dataDir,'guard.log'),budgetState:join(dataDir,'budget.json')}
  const location=ownerLocation(cfg)
  cfg.paths.memorydDb=location.path
  need(typeof c.readOwnerStore==='boolean' && typeof c.handoffId==='string','handoff')
  const notebook=c.notebook
  need(notebook && typeof notebook==='object' && typeof notebook.enabled==='boolean' &&
    typeof notebook.readOwnerStore==='boolean' && typeof notebook.legacyDbPath==='string' &&
    typeof notebook.legacyReviewPath==='string' && typeof notebook.legacyReviewSha256==='string','notebook')
  if (!Object.hasOwn(notebook,'allowCorrections')) notebook.allowCorrections=false
  need(typeof notebook.allowCorrections==='boolean' &&
    (!notebook.allowCorrections || (writer && notebook.enabled && notebook.readOwnerStore)),'notebook')
  for (const key of ['readPlans','allowPlanReview','allowForgetting','allowExpressionReview']) {
    if (!Object.hasOwn(notebook,key)) notebook[key]=false
    need(typeof notebook[key]==='boolean','notebook')
  }
  need(!notebook.readPlans || (notebook.enabled && notebook.readOwnerStore),'notebook')
  need(!notebook.allowPlanReview || (writer && notebook.readPlans),'notebook')
  need(!notebook.allowExpressionReview || (writer && notebook.enabled && notebook.readOwnerStore),'notebook')
  need(!notebook.allowForgetting || (writer && notebook.enabled && notebook.readOwnerStore),'notebook')
  if (notebook.enabled) {
    need(c.allowOwnerContext===true && c.readOwnerStore===true && notebook.readOwnerStore===true &&
      c.legacyWriterStopped===true && str(c.handoffId) && (writer || !live),'notebook')
    need(Object.keys(notebook).sort().join(',')==='allowCorrections,allowExpressionReview,allowForgetting,allowPlanReview,enabled,legacyDbPath,legacyReviewPath,legacyReviewSha256,readOwnerStore,readPlans','notebook')
    if (notebook.legacyDbPath || notebook.legacyReviewPath || notebook.legacyReviewSha256) {
      need(/^[0-9a-f]{64}$/i.test(notebook.legacyReviewSha256) &&
        notebook.legacyDbPath!==notebook.legacyReviewPath,'notebook')
      for (const path of [notebook.legacyDbPath,notebook.legacyReviewPath]) {
        need(isAbsolute(path) && !/^[/\\]{2}/.test(path),'notebook')
        const parent=outside(dirname(path))
        const rel=relative(dataDir,resolve(path))
        need(resolve(parent,basename(path))===resolve(path) &&
          (isAbsolute(rel) || rel.startsWith('..'+sep)) && resolve(path)!==file,'notebook')
      }
    }
  }
  if (c.readOwnerStore && existsSync(location.path))need(lstatSync(location.path).isFile(),'missing_store')
  if (c.readOwnerStore && (!writer || c.handoffId))need(existsSync(cfg.paths.memorydDb),'missing_store')
  need(typeof c.quickFollow==='boolean' && typeof c.socialPolicyPath==='string','group_consent')
  if (!Object.hasOwn(c,'individualReview')) c.individualReview=false
  need(typeof c.individualReview==='boolean' && (!c.individualReview ||
    (live && c.allowedGroups.length>0 && !!c.socialPolicyPath)),'group_consent')
  if (c.socialPolicyPath) {
    const path=c.socialPolicyPath
    need(isAbsolute(path) && !/^[/\\]{2}/.test(path) && /\.json$/i.test(path),'group_consent')
    const parent=outside(dirname(path))
    need(lstatSync(parent).isDirectory() && resolve(parent,basename(path))===resolve(path),'group_consent')
    const rel=relative(dataDir,resolve(path))
    need((isAbsolute(rel) || rel.startsWith('..'+sep)) && resolve(path)!==file,'group_consent')
    if (existsSync(path)) need(lstatSync(path).isFile(),'group_consent')
  }
  if (c.ownerProfilePath) {
    try {readProfile(c)} catch {throw new ConfigError('profile')}
  }
  if (c.expression.enabled && c.expression.packDir) {
    try {readPack(c)} catch {throw new ConfigError('pack')}
  }
  if (c.initiative.discoveryDir)need(lstatSync(outside(c.initiative.discoveryDir)).isDirectory(),'discovery')
  const token=envKey(env,c.tokenEnv)
  need(token.length>=16,'adapter_token')
  const wsUrl=c.transport==='ws'?websocket(envKey(env,c.wsUrlEnv)):''
  if (wsUrl) need(/^[!-~]{16,512}$/.test(token),'adapter_token')
  const sendUrl=live && !wsUrl?endpoint(envKey(env,c.sendUrlEnv),true):''
  const key=live?envKey(env,cfg.llm.apiKeyEnv):''
  if(live) {
    need(key && str(cfg.llm.model) && Number.isInteger(cfg.llm.timeoutMs) &&
      cfg.llm.timeoutMs>0 && cfg.llm.timeoutMs<=120000,'model')
    cfg.llm.baseURL=endpoint(cfg.llm.baseURL,false)
  }
  return {cfg,token,sendUrl,wsUrl,key,handoff:{binding:location.binding,id:c.handoffId}}
}
