// Synthetic windows. No OS capture, browser, network or model connection.
// Only revision watermarks and receipts persist. Raw samples and pending work
// belong to the specific handle the host used when it chose this window.
import { createHash, randomUUID } from 'node:crypto'
import { timestamp } from './choice.mjs'

const status=status=>({status})
const digest=values=>createHash('sha256').update(JSON.stringify(values)).digest('hex')
const idOK=id=>typeof id==='string'&&/^window-[a-z][a-z0-9-]{0,39}$/.test(id)
const revisionOK=n=>Number.isSafeInteger(n)&&n>=1
const textOK=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=240&&
  !/[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(s)
const FRESH_MS=30_000,LEASE_MS=10_000,HOUR_MS=3_600_000

// Accept flat data only. Never invoke a caller's getter inside a transaction.
function data(input) {
  try {
    if(!input||Object.getPrototypeOf(input)!==Object.prototype)return null
    const result=Object.create(null)
    for(const key of Reflect.ownKeys(input)) {
      const d=Object.getOwnPropertyDescriptor(input,key)
      if(typeof key!=='string'||!d?.enumerable||!Object.hasOwn(d,'value')||
          !['string','number','boolean'].includes(typeof d.value))return null
      result[key]=d.value
    }
    return result
  } catch {return null}
}
const exact=(o,keys)=>o&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
function sourceKey(o,content) {
  if(!idOK(o.windowId)||typeof o.app!=='string'||!/^synthetic-[a-z][a-z0-9-]{0,31}$/.test(o.app)||
      (content&&!textOK(o.content)))throw Error('invalid synthetic window source')
  return digest(['window-v1',o.windowId,o.app,content?o.content:null])
}

export function windowFingerprint(input) {
  const o=data(input)
  const content=exact(o,['windowId','app','content'])
  if(!content&&!exact(o,['windowId','app']))throw Error('invalid synthetic window source')
  return sourceKey(o,content)
}

function grantOK(g,soulId) {
  const keys=['origin','soulId','windowId','revision','scope','since','until']
  if(!g||g.origin!=='synthetic'||g.soulId!==soulId||!idOK(g.windowId)||!revisionOK(g.revision)||
      !['busy','app','content'].includes(g.scope))return false
  if(g.scope!=='busy') {
    if(typeof g.fingerprint!=='string'||!/^[0-9a-f]{64}$/.test(g.fingerprint))return false
    keys.push('fingerprint')
  }
  try {
    return exact(g,keys)&&timestamp(g.since)<timestamp(g.until)&&g.until-g.since<=HOUR_MS
  } catch {return false}
}

const schema=`
  CREATE TABLE window_control (
    slot INTEGER PRIMARY KEY CHECK(slot=1), enabled INTEGER NOT NULL,
    allowance INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  INSERT INTO window_control VALUES(1,0,0,0);
  CREATE TABLE window_versions (
    source TEXT PRIMARY KEY, revision INTEGER NOT NULL, UNIQUE(source,revision)
  ) STRICT;
  CREATE TABLE window_selection (
    slot INTEGER PRIMARY KEY CHECK(slot=1),
    source TEXT NOT NULL, revision INTEGER NOT NULL,
    receipt TEXT NOT NULL, until_ms INTEGER NOT NULL,
    FOREIGN KEY(source,revision) REFERENCES window_versions(source,revision) ON DELETE CASCADE
  ) STRICT;
  CREATE TRIGGER window_policy AFTER UPDATE OF policy ON space BEGIN
    DELETE FROM window_selection;
    UPDATE window_control SET enabled=0 WHERE NEW.enabled=0;
  END;
`

export function windowStore({db,get,run,transaction,soulId}) {
  // A different handle can revoke access, but cannot read this handle's data.
  // Recheck the durable receipt before every read, including internal timing.
  let live=null
  const dispose=()=>{live=null}
  const installed=()=>!!get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='window_control'")
  const control=()=>installed()?get('SELECT * FROM window_control WHERE slot=1'):null
  const key=id=>digest([soulId,id])
  const last=source=>get('SELECT revision FROM window_versions WHERE source=?',source)?.revision??0
  const advance=(source,rev)=>run('INSERT INTO window_versions VALUES(?,?) ON CONFLICT(source) DO UPDATE SET revision=excluded.revision',source,rev)
  const enabled=state=>!!(state.enabled&&control()?.enabled)

  function current(at) {
    if(!live)return null
    const {grant,receipt}=live
    const row=get('SELECT * FROM window_selection WHERE slot=1')
    if(!row||row.receipt!==receipt||row.source!==key(grant.windowId)||row.revision!==grant.revision||
        row.until_ms!==grant.until||at<grant.since||at>=grant.until||!control()?.enabled) {
      dispose()
      return null
    }
    if(live.sample&&live.sample.observedAt+FRESH_MS<=at)live.sample=null
    if(live.sample?.job?.deadline<=at)live.sample.job=null
    return live
  }
  function expire(at) {
    if(!installed()){dispose();return}
    run('DELETE FROM window_selection WHERE until_ms<=?',at)
    current(at)
  }
  function setWindow(options,now) {
    const o=data(options)
    if(!(exact(o,['enabled'])||exact(o,['enabled','limit']))||typeof o.enabled!=='boolean'||
        !Number.isSafeInteger(o.limit??0)||(o.limit??0)<0||(o.limit??0)>100)
      throw Error('invalid synthetic window policy')
    const limit=o.limit??0
    return transaction(now,state=>{
      if(o.enabled&&!state.enabled)return status('off')
      if(!installed()){
        if(!o.enabled)return status('off')
        db.exec(schema)
      }
      const p=control()
      if(p.enabled!==Number(o.enabled)||p.allowance!==limit){
        run('DELETE FROM window_selection')
        run('UPDATE window_control SET enabled=?,allowance=?',Number(o.enabled),limit)
        dispose()
      }
      return status(o.enabled?'enabled':'off')
    },!o.enabled)
  }
  function shareWindow(input,now) {
    const g=data(input)
    if(!grantOK(g,soulId))return status('rejected')
    return transaction(now,(state,at)=>{
      if(!enabled(state))return status('off')
      if(g.since>at||g.until<=at)return status('rejected')
      const source=key(g.windowId)
      if(last(source)>=g.revision)return status('stale')
      const generation=randomUUID()
      const receipt=digest([source,g.revision,g.scope,g.since,g.until,g.fingerprint??null,generation])
      // One selected window per space. Every replacement needs a fresh revision.
      run('DELETE FROM window_selection')
      advance(source,g.revision)
      run('INSERT INTO window_selection VALUES(1,?,?,?,?)',source,g.revision,receipt,g.until)
      live={grant:g,generation,receipt,opened:at,sample:null,latest:-1}
      return {status:'shared',generation}
    })
  }
  function withdrawWindow(windowId,revision,now) {
    if(!idOK(windowId)||!revisionOK(revision))return status('rejected')
    return transaction(now,()=>{
      if(!installed())return status('off')
      const source=key(windowId),prior=last(source)
      if(revision<prior)return status('stale')
      run('DELETE FROM window_selection WHERE source=?',source)
      if(revision>prior)advance(source,revision)
      if(live?.grant.windowId===windowId)dispose()
      return status('withdrawn')
    },true)
  }
  function observeWindow(input,now) {
    const o=data(input)
    if(!o||o.origin!=='synthetic'||!idOK(o.windowId)||typeof o.generation!=='string'||
        !['busy','free'].includes(o.availability)||!Number.isSafeInteger(o.observedAt))return status('rejected')
    return transaction(now,(state,at)=>{
      if(!enabled(state))return status('off')
      const s=current(at)
      if(!s||o.windowId!==s.grant.windowId||s.generation!==o.generation)return status('stale')
      if(o.observedAt<s.opened||o.observedAt>at||o.observedAt+FRESH_MS<=at||o.observedAt<=s.latest)
        return status('stale')
      const keys=['origin','windowId','generation','observedAt','availability']
      if(s.grant.scope!=='busy')keys.push('app')
      if(s.grant.scope==='content')keys.push('content')
      if(!exact(o,keys))return status('rejected')
      if(s.grant.scope!=='busy'){
        try {if(sourceKey(o,s.grant.scope==='content')!==s.grant.fingerprint)return status('rejected')}
        catch {return status('rejected')}
      }
      s.latest=o.observedAt
      s.sample={...o,job:null,taken:false,note:null}
      return status('observed')
    })
  }

  // Only this coarse signal is intended for a separate timing decision.
  function availability(state,at) {
    if(!state.enabled)return 'unknown'
    return current(at)?.sample?.availability??'unknown'
  }
  function windowPresence(now) {
    return transaction(now,(state,at)=>({status:'ready',availability:availability(state,at)}))
  }
  function windowView(now) {
    return transaction(now,(state,at)=>{
      const s=enabled(state)&&current(at)
      if(!s?.sample)return status('unavailable')
      const {scope}=s.grant,{availability,app,note}=s.sample
      const out={status:'ready',scope,availability}
      if(scope!=='busy')out.app=app
      if(note)out.citation=note.citation
      return out
    })
  }
  function takeWindow(windowId,generation,now) {
    return transaction(now,(state,at)=>{
      const s=enabled(state)&&current(at)
      if(!s?.sample||windowId!==s.grant.windowId||generation!==s.generation)return status('stale')
      if(s.grant.scope!=='content')return status('outside-scope')
      const sample=s.sample
      if(sample.taken)return status(sample.job?'busy':'done')
      const p=control()
      if(!state.budget||p.used>=p.allowance)return status('budget')
      const token=randomUUID()
      run('UPDATE window_control SET used=used+1')
      sample.taken=true
      sample.job={token,deadline:Math.min(at+LEASE_MS,s.grant.until,sample.observedAt+FRESH_MS)}
      return {status:'issued',token,request:{text:sample.content}}
    })
  }
  function finishWindow(token,reply,now) {
    const o=data(reply)
    return transaction(now,(state,at)=>{
      const sample=enabled(state)&&current(at)?.sample
      if(!sample?.job||sample.job.token!==token)return status('stale')
      sample.job=null
      if(exact(o,['decision'])&&o.decision==='pass')return status('pass')
      if(!exact(o,['quote'])||!textOK(o.quote)||!sample.content.includes(o.quote))return status('rejected')
      const citation=randomUUID()
      sample.note={citation,quote:o.quote}
      return {status:'noted',citation}
    })
  }
  function retellWindow(citation,now) {
    return transaction(now,(state,at)=>{
      const note=enabled(state)&&current(at)?.sample?.note
      if(!note||note.citation!==citation)return status('stale')
      return {status:'ready',quote:note.quote}
    })
  }
  return {expire,dispose,availability,api:{setWindow,shareWindow,withdrawWindow,observeWindow,
    windowPresence,windowView,takeWindow,finishWindow,retellWindow}}
}
