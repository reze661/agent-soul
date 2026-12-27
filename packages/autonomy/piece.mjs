// Small, verifiable comparisons. This module has no delivery callback or external channel.
import {randomUUID} from 'node:crypto'
import {quiet} from '../initiative/policy.mjs'
import {fingerprint, timestamp} from './choice.mjs'
import {exact, sha} from './video-evidence.mjs'

const status=status=>({status})
const schema=`
  CREATE TABLE piece_policy (
    slot INTEGER PRIMARY KEY CHECK(slot=1), enabled INTEGER NOT NULL,
    used INTEGER NOT NULL, allowance INTEGER NOT NULL
  ) STRICT;
  INSERT INTO piece_policy VALUES(1,0,0,0);
  CREATE TABLE pieces (
    id TEXT PRIMARY KEY, pair TEXT NOT NULL UNIQUE,
    a TEXT NOT NULL REFERENCES observations(ref) ON DELETE CASCADE,
    b TEXT NOT NULL REFERENCES observations(ref) ON DELETE CASCADE,
    token TEXT UNIQUE, until_ms INTEGER NOT NULL,
    phase TEXT NOT NULL CHECK(phase IN ('open','draft','kept','closed')),
    history TEXT NOT NULL, proof TEXT NOT NULL,
    choice TEXT CHECK(choice IN ('private','asked','later')),
    permit_until INTEGER, offered INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TRIGGER piece_pause AFTER UPDATE OF policy ON space BEGIN
    UPDATE pieces SET token=NULL,phase='closed' WHERE token IS NOT NULL;
    UPDATE pieces SET permit_until=NULL;
    UPDATE piece_policy SET enabled=0 WHERE NEW.enabled=0;
  END;
  CREATE TRIGGER piece_input_pause AFTER UPDATE OF enabled ON inquiry_control WHEN NEW.enabled=0 BEGIN
    UPDATE pieces SET token=NULL,phase='closed' WHERE token IS NOT NULL;
    UPDATE pieces SET permit_until=NULL;
  END;
`

// Only the two explicitly supplied series participate. No extraction from chat or prose.
function series(o) {
  if (!o || o.topic!=='open' || o.kind!=='present' || o.depth!=='read' ||
      o.scope!=='self' || o.actor!=='self' || o.origin!=='synthetic') return null
  if (fingerprint(o)!==o.fingerprint) throw Error('invalid comparison evidence')
  const value=JSON.parse(o.content)
  const match=/^([\p{L}\p{N}]{1,18})[|](秒|毫秒|分钟|厘米|米|次)[|]((?:0|[1-9]\d{0,5})(?:,(?:0|[1-9]\d{0,5})){0,31})$/u.exec(value)
  if (!match) return null
  return {ref:o.ref,revision:o.revision,quote:value,hash:o.fingerprint,
    label:match[1],unit:match[2],samples:match[3].split(',').map(Number)}
}

function calculate(method,[a,b]) {
  const x=a.samples,y=b.samples
  if (method==='paired') {
    if (x.length!==y.length) return {method,error:'different-counts',counts:[x.length,y.length]}
    return {method,differences:y.map((value,i)=>value-x[i])}
  }
  const measure=z=>{
    if (method==='mean') return z.reduce((total,n)=>total+n,0)/z.length
    if (method==='fastest') return Math.min(...z)
    if (method==='range') return Math.max(...z)-Math.min(...z)
    const sorted=[...z].sort((u,v)=>u-v)
    return (sorted[Math.floor((z.length-1)/2)]+sorted[Math.floor(z.length/2)])/2
  }
  const left=measure(x),right=measure(y)
  return {method,left,right,lower:left===right?'tie':left<right?'left':'right'}
}
const methods=['mean','median','range','fastest','paired']
const pairing=sources=>sha(JSON.stringify(sources.map(s=>s.hash).sort()))

export function pieceStore({db,get,run,transaction,soulId,inquiry,presence=()=> 'unknown'}) {
  const installed=()=>!!get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='piece_policy'")
  const policy=()=>installed()?get('SELECT * FROM piece_policy'):null
  const allowed=state=>state.enabled && policy()?.enabled && inquiry.canObserve()
  const read=ref=>series(get('SELECT * FROM observations WHERE ref=?',ref))
  const proof=(id,sources,history,choice)=>sha(JSON.stringify([soulId,id,sources,history,choice]))
  const permissionKey=row=>sha(JSON.stringify([row.proof,row.permit_generation]))
  function load(row) {
    const sources=[read(row.a),read(row.b)]
    if (!sources.every(Boolean)||pairing(sources)!==row.pair||
        proof(row.id,sources,row.history,row.choice)!==row.proof) throw Error('invalid comparison record')
    const steps=JSON.parse(row.history)
    if (!Array.isArray(steps)||steps.some(step=>!methods.includes(step.method)||
        JSON.stringify(step)!==JSON.stringify(calculate(step.method,sources))))
      throw Error('invalid comparison steps')
    return {sources,steps}
  }
  function expire(at) {
    if (!installed()) return
    // Older disposable spaces had no distinct permission generation. Revoke
    // their previews before the first read and require a fresh host decision.
    if (!get("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='piece_invalidate_permit'")) {
      db.exec(`
        ALTER TABLE pieces ADD COLUMN permit_generation INTEGER NOT NULL DEFAULT 0;
        UPDATE pieces SET permit_until=NULL;
        CREATE TRIGGER piece_invalidate_permit AFTER UPDATE OF permit_until ON pieces
        WHEN NEW.permit_until IS NULL BEGIN
          UPDATE pieces SET permit_generation=permit_generation+1 WHERE id=OLD.id;
        END;
      `)
    }
    run("UPDATE pieces SET phase='closed',token=NULL WHERE token IS NOT NULL AND until_ms<=?",at)
    run('UPDATE pieces SET permit_until=NULL WHERE permit_until<=?',at)
  }
  function setPieces({enabled,limit=0},now) {
    if (typeof enabled!=='boolean'||!Number.isSafeInteger(limit)||limit<0||limit>100)
      throw Error('invalid piece policy')
    return transaction(now,state=>{
      if (enabled && (!state.enabled||!inquiry.canObserve())) return status('off')
      if (!installed()) {
        if (!enabled) return status('off')
        db.exec(schema)
      }
      const p=policy()
      if (p.enabled!==Number(enabled)||p.allowance!==limit) {
        run("UPDATE pieces SET phase='closed',token=NULL WHERE token IS NOT NULL")
        run('UPDATE pieces SET permit_until=NULL')
        run('UPDATE piece_policy SET enabled=?,allowance=?',Number(enabled),limit)
      }
      return status(enabled?'enabled':'off')
    },!enabled)
  }
  function startPiece(input,now) {
    let refs
    try {refs=structuredClone(input)} catch {return status('invalid')}
    return transaction(now,(state,at)=>{
      if (!allowed(state)) return status('off')
      if (!Array.isArray(refs)||refs.length!==2||!Array.from(refs).every(i=>
        exact(i,['ref','revision'])&&typeof i.ref==='string'&&Number.isSafeInteger(i.revision))||
        refs[0].ref===refs[1].ref)return status('invalid')
      const sources=refs.map(i=>read(i.ref))
      if(sources.some((s,i)=>!s||s.revision!==refs[i].revision)||sources[0].unit!==sources[1].unit||
        sources[0].label===sources[1].label)return status('incomplete')
      const pair=pairing(sources)
      if(get('SELECT 1 FROM pieces WHERE pair=?',pair))return status('already-considered')
      const p=policy()
      if(!state.budget||p.used>=p.allowance)return status('budget')
      const id=randomUUID(),token=randomUUID()
      run(`INSERT INTO pieces(id,pair,a,b,token,until_ms,phase,history,proof)
        VALUES(?,?,?,?,?,?,'open','[]',?)`,id,pair,refs[0].ref,refs[1].ref,token,at+120000,
        proof(id,sources,'[]',null))
      run('UPDATE piece_policy SET used=used+1')
      return {status:'issued',id,token,request:sources.map(({label,unit,samples})=>({label,unit,samples}))}
    })
  }
  function attemptPiece(token,method,now) {
    return transaction(now,state=>{
      if (!allowed(state)||typeof token!=='string') return status('stale')
      const row=get("SELECT * FROM pieces WHERE token=? AND phase='open'",token)
      if(!row)return status('stale')
      if(method==='pass'){
        run("UPDATE pieces SET phase='closed',token=NULL WHERE id=?",row.id)
        return status('pass')
      }
      if(!methods.includes(method))return status('invalid')
      const {sources,steps}=load(row)
      if (steps.some(s=>s.method===method))return status('duplicate')
      const result=calculate(method,sources)
      const history=JSON.stringify([...steps,result]),next=randomUUID()
      run('UPDATE pieces SET token=?,phase=?,history=?,proof=? WHERE id=?',next,result.error?'open':'draft',
        history,proof(row.id,sources,history,null),row.id)
      return {status:result.error?'retry':'draft',token:next,result}
    })
  }
  function finishPiece(token,choice,now) {
    return transaction(now,state=>{
      if(!allowed(state)||typeof token!=='string')return status('stale')
      const row=get("SELECT * FROM pieces WHERE token=? AND phase='draft'",token)
      if(!row)return status('stale')
      if(choice==='discard'){
        run("UPDATE pieces SET token=NULL,phase='closed' WHERE id=?",row.id)
        return status('discarded')
      }
      if(!['private','asked','later'].includes(choice))return status('invalid')
      const {sources}=load(row)
      run("UPDATE pieces SET token=NULL,phase='kept',choice=?,proof=? WHERE id=?",
        choice,proof(row.id,sources,row.history,choice),row.id)
      return {status:'kept',id:row.id}
    })
  }
  // Self-only, never exposed to the owner channel. A grant is pinned to this work and both revisions.
  function ownPiece(id,now) {
    return transaction(now,state=>{
      if(!allowed(state))return status('off')
      const row=typeof id==='string'&&get("SELECT * FROM pieces WHERE id=? AND phase='kept'",id)
      return row?{status:'ready',...load(row),choice:row.choice,digest:permissionKey(row)}:status('missing')
    })
  }
  function permitPiece(id,grant,now) {
    try{grant=structuredClone(grant)}catch{return status('invalid')}
    return transaction(now,(state,at)=>{
      if(!installed()||typeof id!=='string')return status('off')
      if(grant===null){
        run('UPDATE pieces SET permit_until=NULL WHERE id=?',id)
        return status('revoked')
      }
      if(!allowed(state))return status('off')
      const row=get("SELECT * FROM pieces WHERE id=? AND phase='kept'",id)
      if(!row||row.choice==='private'||!exact(grant,['soulId','audience','digest','until'])||
         grant.soulId!==soulId||grant.audience!=='owner'||grant.digest!==permissionKey(row)||
         !Number.isSafeInteger(grant.until)||grant.until<=at)return status('denied')
      load(row)
      run('UPDATE pieces SET permit_until=? WHERE id=?',timestamp(grant.until),id)
      return status('permitted')
    },grant===null)
  }
  // There is no outbox. A busy or unobserved moment cannot schedule a later send.
  function presentPiece(id,context,now) {
    try{context=structuredClone(context)}catch{return status('silent')}
    return transaction(now,(state,at)=>{
      const silent=status('silent')
      if(!allowed(state)||typeof id!=='string'||!exact(context,['origin','audience','trigger','availability'])||
        context.origin!=='synthetic'||context.audience!=='owner'||!['asked','idle'].includes(context.trigger))
        return silent
      const observed=presence(state,at)
      if(observed==='busy')return silent
      const activity=context.availability==='window'?observed:context.availability
      if(activity!=='free')return silent
      const row=get("SELECT * FROM pieces WHERE id=? AND phase='kept' AND permit_until>?",id,at)
      if(!row||row.choice==='private')return silent
      if(context.trigger==='idle'&&(row.choice!=='later'||row.offered||quiet(at,8,true)))return silent
      const piece=load(row)
      run('UPDATE pieces SET offered=1 WHERE id=?',id)
      return {status:'preview',...piece}
    })
  }
  return {expire,api:{setPieces,startPiece,attemptPiece,finishPiece,ownPiece,permitPiece,presentPiece}}
}
