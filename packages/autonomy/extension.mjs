// 180. A closed catalogue of synthetic declarations, never downloadable or executable plugins.
// Only the host selects a directory and authorises a particular immutable edition.
import {createHash,randomUUID} from 'node:crypto'
import {lstatSync,mkdirSync,realpathSync} from 'node:fs'
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {DatabaseSync} from 'node:sqlite'

const root=realpathSync(fileURLToPath(new URL('../../',import.meta.url)))
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const status=status=>({status})
const clock=n=>Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000
const publisherA='synthetic-bay',publisherB='synthetic-hill'
const catalogue=[
  [publisherA,1,['mean'],['arithmetic']],
  [publisherA,2,['mean'],['minimum']], // deliberately mislabelled release
  [publisherA,3,['mean','median'],['arithmetic','middle']],
  [publisherB,1,['mean'],['arithmetic']]
].map(([publisher,version,permissions,recipe])=>{
  const entry={publisher,id:'paper-time',version,name:'纸船计时',permissions}
  return {...entry,digest:hash([entry,recipe]),recipe}
})
const publicEntry=({recipe,...entry})=>structuredClone(entry)
export function discoverExtensions() {return catalogue.map(publicEntry)}

function fields(o,keys) {
  return !!o&&Object.getPrototypeOf(o)===Object.prototype&&Reflect.ownKeys(o).length===keys.length&&
    keys.every(k=>Object.hasOwn(Object.getOwnPropertyDescriptor(o,k)??{},'value'))
}
function dense(list,min,max,test) {
  if(!Array.isArray(list)||Object.getPrototypeOf(list)!==Array.prototype||
    list.length<min||list.length>max||Reflect.ownKeys(list).length!==list.length+1)return false
  for(let i=0;i<list.length;i++){
    const item=Object.getOwnPropertyDescriptor(list,String(i))
    if(!item||!Object.hasOwn(item,'value')||!test(item.value,i))return false
  }
  return true
}
function selected(o) {
  if(!fields(o,['publisher','id','version','name','permissions','digest']))return null
  return catalogue.find(e=>e.publisher===o.publisher&&e.id===o.id&&e.version===o.version&&
    e.name===o.name&&e.digest===o.digest&&dense(o.permissions,e.permissions.length,e.permissions.length,
      (value,i)=>value===e.permissions[i]))??null
}
// Fixed host operators. Even the intentionally defective declaration can only select an operator.
function perform(e,operation,samples) {
  const recipe=e.recipe[e.permissions.indexOf(operation)]
  if(recipe==='arithmetic')return samples.reduce((sum,n)=>sum+n,0)/samples.length
  if(recipe==='minimum')return Math.min(...samples)
  if(recipe==='middle'){
    const ordered=[...samples].sort((a,b)=>a-b)
    return (ordered[Math.floor((ordered.length-1)/2)]+ordered[Math.floor(ordered.length/2)])/2
  }
  throw Error('unknown synthetic operation')
}
function probe(entry) {
  const cases=[[[6,4,8,18],{mean:9,median:7}],[[2,3,7],{mean:4,median:3}]]
  return cases.every(([samples,expected])=>entry.permissions.every(name=>perform(entry,name,samples)===expected[name]))
}

function destination(directory) {
  if(typeof directory!=='string'||!isAbsolute(directory)||resolve(directory)!==directory||
     /^[/\\]{2}/.test(directory)||directory.slice(process.platform==='win32'?2:0).includes(':')||
     directory.split(/[\\/]/).some(n=>n.endsWith('.')||n.endsWith(' '))||
     !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(basename(directory))||
     /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(basename(directory)))throw Error('invalid lab directory')
  const rel=relative(root,directory),parent=dirname(directory)
  if((!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep))||
    relative(realpathSync(parent),parent)||!lstatSync(parent).isDirectory())throw Error('external parent required')
}
function checkDirectory(dir) {
  destination(dir)
  if(!lstatSync(dir).isDirectory()||relative(realpathSync(dir),dir))throw Error('invalid lab binding')
}
function regular(file) {
  const info=lstatSync(file,{bigint:true})
  if(!info.isFile()||info.nlink!==1n)throw Error('invalid lab file')
  return info
}
function identity(soulId) {
  if(typeof soulId!=='string'||!/^synthetic-[a-z0-9-]{1,48}$/.test(soulId))throw Error('synthetic identity required')
}
const schema=`
  PRAGMA application_id=180180;
  CREATE TABLE lab(slot INTEGER PRIMARY KEY CHECK(slot=1),soul TEXT NOT NULL,clock INTEGER NOT NULL,
    epoch INTEGER NOT NULL,digest TEXT,until_ms INTEGER,proof TEXT NOT NULL) STRICT;
  CREATE TABLE trial(slot INTEGER PRIMARY KEY CHECK(slot=1),digest TEXT NOT NULL,manifest TEXT NOT NULL) STRICT;
  CREATE TABLE withdrawn(publisher TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(publisher,id)) STRICT;
`
const stateProof=(soulId,epoch,digest,until)=>hash(['lab-v1',soulId,epoch,digest,until])
export function createExtensionLab(directory,soulId,now) {
  identity(soulId)
  if(!clock(now))throw Error('invalid lab clock')
  destination(directory)
  mkdirSync(directory,{mode:0o700})
  checkDirectory(directory)
  const db=new DatabaseSync(join(directory,'lab.sqlite'))
  try {
    db.exec('BEGIN IMMEDIATE;'+schema)
    db.prepare('INSERT INTO lab VALUES(1,?,?,0,NULL,NULL,?)').run(soulId,now,stateProof(soulId,0,null,null))
    db.exec('COMMIT')
  } finally {db.close()}
  return openExtensionLab(directory,soulId)
}

export function openExtensionLab(directory,soulId) {
  identity(soulId)
  checkDirectory(directory)
  const file=join(directory,'lab.sqlite'),original=regular(file)
  const db=new DatabaseSync(file)
  const get=(sql,...args)=>db.prepare(sql).get(...args)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  let pending=null,session=null
  const clear=()=>{pending=null;session=null}
  function read() {
    checkDirectory(directory)
    const current=regular(file)
    if(original.ino!==current.ino||original.dev!==current.dev||original.birthtimeNs!==current.birthtimeNs||
        get('PRAGMA application_id').application_id!==180180)throw Error('wrong extension lab')
    const row=get('SELECT * FROM lab WHERE slot=1')
    if(!row||row.soul!==soulId||!clock(row.clock)||!Number.isSafeInteger(row.epoch)||row.epoch<0||
       row.proof!==stateProof(soulId,row.epoch,row.digest,row.until_ms)||get('SELECT slot FROM trial'))
      throw Error('invalid extension state')
    const entry=catalogue.find(e=>e.digest===row.digest)
    if(row.digest!==null&&(!entry||blocked(entry)||!probe(entry)||!clock(row.until_ms)))
      throw Error('unverified active extension')
    return {...row,entry}
  }
  const blocked=e=>!!get('SELECT 1 FROM withdrawn WHERE publisher=? AND id=?',e.publisher,e.id)
  try {db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000');read()}
  catch(err){db.close();throw err}
  function persist(epoch,entry,until) {
    const digest=entry?.digest??null
    run('UPDATE lab SET epoch=?,digest=?,until_ms=?,proof=? WHERE slot=1',epoch,digest,until,
      stateProof(soulId,epoch,digest,until))
    clear()
  }
  function transaction(now,fn,maintenance=false) {
    if(!clock(now))throw Error('invalid lab clock')
    db.exec('BEGIN IMMEDIATE')
    try {
      let state=read()
      if(now<state.clock&&!maintenance){db.exec('ROLLBACK');return status('clock-rollback')}
      const at=Math.max(now,state.clock)
      if(at!==state.clock)run('UPDATE lab SET clock=?',at)
      if(state.entry&&at>=state.until_ms){
        persist(state.epoch+1,null,null)
        state=read()
      }
      if(pending&&(pending.epoch!==state.epoch||at>=pending.deadline))pending=null
      if(session&&(session.epoch!==state.epoch||at>=session.deadline))session=null
      const result=fn(state,at)
      read()
      db.exec('COMMIT')
      return result
    } catch(err){clear();try{db.exec('ROLLBACK')}catch{}throw err}
  }
  function inspect(now) {
    return transaction(now,s=>({status:s.entry?'active':'inactive',epoch:s.epoch,
      active:s.entry?publicEntry(s.entry):null,until:s.until_ms}))
  }
  // The trusted host calls this only after reviewing the full immutable declaration.
  // A new epoch invalidates pending approvals and use tickets in every open handle.
  function approve(grant,now) {
    if(!fields(grant,['origin','soulId','epoch','edition','until'])||grant.origin!=='synthetic'||
        grant.soulId!==soulId||!clock(grant.until))return status('denied')
    const entry=selected(grant.edition)
    if(!entry)return status('denied')
    const {until,epoch}=grant
    return transaction(now,(s,at)=>{
      if(epoch!==s.epoch||until<=at||blocked(entry))return status('denied')
      if(s.entry&&(entry.publisher!==s.entry.publisher||entry.id!==s.entry.id||
         entry.version<=s.entry.version))return status('different-or-older')
      pending={token:randomUUID(),entry,epoch,until,deadline:Math.min(at+30_000,until)}
      return {status:'approved',token:pending.token}
    })
  }
  function install(token,edition,now) {
    const requested=selected(edition)
    return transaction(now,s=>{
      if(!pending||token!==pending.token)return status('stale')
      const {entry,until}=pending
      pending=null
      if(entry!==requested||blocked(entry))return status('denied')
      const manifest=JSON.stringify(publicEntry(entry))
      run('INSERT INTO trial VALUES(1,?,?)',entry.digest,manifest)
      const staged=get('SELECT * FROM trial WHERE slot=1')
      const candidate=selected(JSON.parse(staged.manifest))
      const passed=candidate===entry&&candidate.digest===staged.digest&&probe(candidate)
      run('DELETE FROM trial')
      if(!passed){
        // No unverified edition was promoted. Recheck and rebind the last known good one.
        if(s.entry&&!probe(s.entry))throw Error('rollback validation failed')
        persist(s.epoch+1,s.entry,s.until_ms)
        return {status:s.entry?'rolled-back':'probe-failed',version:s.entry?.version??null}
      }
      persist(s.epoch+1,entry,until)
      return {status:'installed',version:entry.version}
    })
  }
  function issue(edition,permission,now) {
    const requested=selected(edition)
    return transaction(now,(s,at)=>{
      if(!requested||s.entry!==requested||!requested.permissions.includes(permission))return status('denied')
      session={token:randomUUID(),epoch:s.epoch,permission,deadline:Math.min(s.until_ms,at+10_000)}
      return {status:'issued',token:session.token}
    })
  }
  function use(token,input,now) {
    if(!fields(input,['origin','samples'])||input.origin!=='synthetic'||
      !dense(input.samples,1,32,x=>Number.isSafeInteger(x)&&x>=0&&x<=1_000_000))return status('rejected')
    const samples=[...input.samples]
    return transaction(now,s=>{
      if(!s.entry||!session||token!==session.token)return status('stale')
      const {permission}=session
      session=null
      return {status:'result',value:perform(s.entry,permission,samples)}
    })
  }
  function disable(now) {
    return transaction(now,s=>{persist(s.epoch+1,null,null);return status('disabled')},true)
  }
  function withdraw(edition,now) {
    const target=selected(edition)
    if(!target)return status('denied')
    return transaction(now,s=>{
      run('INSERT OR IGNORE INTO withdrawn VALUES(?,?)',target.publisher,target.id)
      const retire=s.entry?.publisher===target.publisher&&s.entry?.id===target.id
      persist(s.epoch+1,retire?null:s.entry,retire?null:s.until_ms)
      return status('withdrawn')
    },true)
  }
  return Object.freeze({inspect,approve,install,issue,use,disable,withdraw,close(){clear();db.close()}})
}
