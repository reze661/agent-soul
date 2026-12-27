import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {Socket} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createExtensionLab,discoverExtensions,openExtensionLab} from '../packages/autonomy/extension.mjs'
import {demonstrateExtension} from './autonomy_extension_demo.mjs'

const parent=mkdtempSync(join(realpathSync(tmpdir()),'soul-extensions-test-'))
const t=1_700_000_000_000,soul='synthetic-lab'
const [first,broken,upgrade,twin]=discoverExtensions()
const input={origin:'synthetic',samples:[0,8,10]}
const check=(value,expected)=>{assert.equal(value.status,expected);return value}
const grant=(lab,edition,now=t,until=t+60000)=>({
  origin:'synthetic',soulId:soul,edition,epoch:lab.inspect(now).epoch,until})
const ticket=(lab,e,now=t)=>check(lab.approve(grant(lab,e,now),now),'approved').token
const install=(lab,e,now=t)=>check(lab.install(ticket(lab,e,now),e,now),'installed')
let count=0
function fixture(fn) {
  const dir=join(parent,'lab-'+(++count)),lab=createExtensionLab(dir,soul,t)
  try {fn(lab,dir)}
  finally {lab.close()}
}
let calls=0
const connect=Socket.prototype.connect,fetch=globalThis.fetch
try {
  Socket.prototype.connect=globalThis.fetch=()=>{calls++;throw Error('unexpected network')}
  assert.equal(first.name,twin.name)
  assert.notEqual(first.publisher,twin.publisher)
  assert.notEqual(first.digest,twin.digest)
  const list=discoverExtensions()
  list[0].permissions.push('send')
  assert.deepEqual(discoverExtensions()[0],first)
  assert.throws(()=>createExtensionLab(parent,soul,t))
  assert.throws(()=>createExtensionLab(join(parent,'private'),'real',t))
  assert.throws(()=>createExtensionLab(join(parent,'bad.'),soul,t))
  assert.throws(()=>createExtensionLab('relative',soul,t))
  const neighbour=join(parent,'untouched.txt')
  writeFileSync(neighbour,'independent',{flag:'wx'})
  fixture((s,dir)=>{
    assert.throws(()=>openExtensionLab(dir,'synthetic-other'))
    check(s.inspect(t),'inactive')
    for(const entry of [null,{},list[0],{...first,publisher:twin.publisher},{...first,digest:broken.digest},
      {...first,version:3},{...first,permissions:['mean','median']},{...first,permissions:new Array(1)},
      {...first,url:'local'},{...first,recipe:['middle']}])
      check(s.approve(grant(s,entry),t),'denied')
    let getter=false
    const poisoned={...first,get name(){getter=true;return first.name}}
    check(s.approve(grant(s,poisoned),t),'denied')
    assert(!getter)
    for(const patch of [{origin:'external'},{soulId:'synthetic-else'},{epoch:9},{until:t},{role:'owner'}])
      check(s.approve({...grant(s,first),...patch},t),'denied')
    const one=ticket(s,first)
    check(s.install(one,twin,t),'denied')
    check(s.install(one,first,t),'stale')
    check(s.install(ticket(s,broken),broken,t),'probe-failed')
    check(s.inspect(t),'inactive')
    check(s.install(ticket(s,first),first,t+30000),'stale')
    check(s.inspect(t),'clock-rollback')
  })
  console.log('PASS explicit synthetic identity, same-name publisher isolation, per-edition review and first probe failure')
  fixture((s,dir)=>{
    const other=openExtensionLab(dir,soul)
    try{
      const raced=ticket(other,twin)
      install(s,first)
      check(other.install(raced,twin,t),'stale')
      check(s.approve(grant(s,twin),t),'different-or-older')
      check(s.issue(twin,'mean',t),'denied')
      check(s.issue(first,'median',t),'denied')
      const initial=s.issue(first,'mean',t).token
      check(other.use(initial,input,t),'stale')
      assert.equal(check(s.use(initial,input,t),'result').value,6)
      check(s.use(initial,input,t),'stale')
      const late=s.issue(first,'mean',t).token
      const consent=grant(s,upgrade)
      const pending=other.approve(consent,t).token
      const fail=s.install(ticket(s,broken),broken,t)
      assert.deepEqual(fail,{status:'rolled-back',version:1})
      check(s.use(late,input,t),'stale')
      check(other.install(pending,upgrade,t),'stale')
      check(other.approve(consent,t),'denied')
      assert.deepEqual(other.inspect(t).active,first)
      check(s.approve(grant(s,{...upgrade,permissions:['mean']}),t),'denied')
      install(other,upgrade)
      check(s.issue(first,'mean',t),'denied')
      const mid=s.issue(upgrade,'median',t).token
      assert.equal(s.use(mid,input,t).value,8)
      const expiring=s.issue(upgrade,'mean',t).token
      check(s.use(expiring,input,t+10000),'stale')
      const outstanding=other.issue(upgrade,'mean',t+10000).token
      check(s.disable(t),'disabled')
      check(other.use(outstanding,input,t+10000),'stale')
      check(other.inspect(t+10000),'inactive')
      install(other,upgrade,t+10000)
      check(s.withdraw(first,t),'withdrawn')
      check(other.inspect(t+10000),'inactive')
      check(s.approve(grant(s,upgrade,t+10000),t+10000),'denied')
      const reopened=openExtensionLab(dir,soul)
      try {
        check(reopened.inspect(t+10000),'inactive')
        check(reopened.approve(grant(reopened,first,t+10000),t+10000),'denied')
      } finally {reopened.close()}
      install(s,twin,t+10000)
      check(s.withdraw(first,t+10000),'withdrawn')
      assert.deepEqual(s.inspect(t+10000).active,twin)
    }finally{other.close()}
    const db=new DatabaseSync(join(dir,'lab.sqlite'),{readOnly:true})
    try{
      assert.equal(db.prepare('SELECT COUNT(*) n FROM trial').get().n,0)
      assert.deepEqual(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
    }finally{db.close()}
  })
  console.log('PASS competing handles, rollback re-probe, old credentials, added permission, disable and publisher withdrawal')
  fixture((s,dir)=>{
    const consent=grant(s,first,t,t+100)
    const token=s.approve(consent,t).token
    check(s.install(token,first,t),'installed')
    const current=s.issue(first,'mean',t).token
    for(const data of [null,{...input,send:true},{...input,origin:'real'},{...input,samples:[]},
      {...input,samples:new Array(2)},{...input,samples:[NaN]},{...input,samples:[-1]}])
      check(s.use(current,data,t),'rejected')
    check(s.use(current,input,t+100),'stale')
    check(s.inspect(t+100),'inactive')
    const file=readFileSync(join(dir,'lab.sqlite'))
    assert.equal(file.includes(Buffer.from(token)),false)
    assert.equal(file.includes(Buffer.from(current)),false)
  })
  fixture((s,dir)=>{
    install(s,first)
    const db=new DatabaseSync(join(dir,'lab.sqlite'))
    try {db.prepare('UPDATE lab SET digest=?').run(upgrade.digest)}finally{db.close()}
    assert.throws(()=>s.inspect(t),/invalid extension state/)
    assert.throws(()=>openExtensionLab(dir,soul),/invalid extension state/)
  })
  assert.equal(readFileSync(neighbour,'utf8'),'independent')
  assert.equal(readdirSync(parent).length,count+1)
  const report=demonstrateExtension()
  assert.deepEqual(demonstrateExtension(),report)
  assert.equal(report.after,'denied')
  assert.equal(report.reopened.mean,16)
  assert.equal(report.median,10)
  assert.equal(calls,0)
  console.log('PASS expiry, no stored tickets, tamper rejection, independent process readback, repeatable offline trial')
}finally{
  Socket.prototype.connect=connect
  globalThis.fetch=fetch
  rmSync(parent,{recursive:true,force:true})
}
