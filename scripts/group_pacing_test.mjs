// Synthetic turns and deterministic time. No transport, model or live data.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../',import.meta.url))
const {openGroupPacing} = await import(pathToFileURL(join(root,'packages/channels/onebot-qq/group-pacing.mjs')))
const start = Date.UTC(2026,1,12,4), hour = 3600000, day = 24*hour
const selfId = '927321876', groupId = '865427183', userId = '418265733', text = '合成限频文本'
let seq = 353140000
function turn({self=selfId,group=groupId,user=userId,id=String(++seq),bare=false}={}) {
  return { key:JSON.stringify([self,'group',group,id]), bare, target:group,
    event:{isGroup:true,userId:`onebot:${self}:group:${group}:${user}`,text:bare?'':text} }
}

const home = mkdtempSync(join(tmpdir(),'onebot-pacing-'))
const folder = () => mkdtempSync(join(home,'data-'))
const database = dir => join(dir,'onebot-groups.sqlite')
const digest=t=>createHash('sha256').update(t.key).digest('hex')
const handles = []
function fixture(dir=null) {
  let at = start
  const confirmed=new Map()
  const gate = openGroupPacing(dir,{now:()=>at})
  handles.push(gate)
  return {
    gate,
    check(ms,expected,options={},quick=false) {
      at = start + ms
      const t=turn(options), actor=t.event.userId
      const source=quick===true ? confirmed.get(actor) : quick
      assert.equal(gate.reserve(t,source),expected,`at ${ms}ms, quick=${quick}`)
      if (expected && !t.bare) confirmed.set(actor,digest(t))
      return digest(t)
    },
  }
}

try {
  const burst = fixture()
  for (let i=0;i<9;i++) burst.check(i*100,i===0)
  const other = {user:'12'}
  for (const [options,limit] of [[other,15000],[{},45000]]) {
    const run = fixture()
    run.check(0,true)
    run.check(limit-1,false,options)
    run.check(limit,true,options)
  }
  const bare = fixture()
  bare.check(0,true,{bare:true})
  bare.check(1,false,{bare:true})
  bare.check(1,false,other)
  bare.check(1,true)
  bare.check(6001,false,{bare:true},true)
  const quick = fixture()
  quick.check(0,true)
  quick.check(5999,false,{},true)
  quick.check(6000,false)
  quick.check(6000,false,other,true)
  quick.check(6000,true,{},true)
  quick.check(12000,false,{},true)
  quick.check(45000,false,{},true)
  quick.check(51000,true)
  const stale = fixture()
  const older=stale.check(0,true)
  const latest=stale.check(45000,true)
  stale.check(52000,false,{},older)
  stale.check(52000,false,{},'not-a-source')
  stale.check(52000,true,{},latest)
  const interleaved = fixture()
  interleaved.check(0,true)
  interleaved.check(15000,true,other)
  interleaved.check(29999,false,{},true)
  interleaved.check(44999,true,{},true)
  console.log('PASS group pacing: burst, group and actor boundaries, bare handoff, one quick follow-up')

  for (const [window,cap,step] of [[hour,8,45000],[day,30,600000]]) {
    const quota = fixture()
    for (let i=0;i<cap-1;i++) quota.check(i*step,true)
    quota.check((cap-1)*step,false,{bare:true})
    quota.check((cap-1)*step,true)
    quota.check((cap-1)*step+6000,false,{},true)
    quota.check(window-1,false,other)
    quota.check(window,true,other)

    const handoff = fixture()
    for (let i=0;i<cap-2;i++) handoff.check(i*step,true)
    const at = (cap-2)*step
    handoff.check(at,true,{bare:true})
    handoff.check(at+1,true)
    handoff.check(at+6001,false,{},true)
  }
  const scopes = fixture()
  const id = '-728911284'
  scopes.check(0,true,{id})
  scopes.check(0,true,{id,group:'33'})
  scopes.check(0,true,{id,self:'44'})
  scopes.check(45000,false,{id,...other})
  scopes.check(day,true,{id})
  console.log('PASS group pacing: rolling hourly/daily caps, reserved last slot, account/group scope, duplicate expiry')

  const dir = folder(), file = database(dir)
  const first = fixture(dir)
  assert.equal(first.gate.reserve({key:'invalid',event:{},bare:false}),false)
  assert.equal(first.gate.reserve({...turn(),event:{isGroup:false}}),false)
  assert.equal(existsSync(file),false)
  first.check(0,true,{bare:true})
  assert(existsSync(file))
  const source=first.check(1,true,{id})
  const second = fixture(dir)
  second.check(6001,false,other)
  second.check(6001,true,{},source)
  first.check(12001,false,{},true)
  first.gate.close()
  first.gate.close()
  assert.equal(first.gate.reserve(turn()),false)
  second.gate.close()
  const reopened = fixture(dir)
  reopened.check(12001,false,{},true)
  reopened.check(60000,false,{id})
  reopened.check(60000,true)
  reopened.gate.close()
  const bytes = readFileSync(file)
  for (const raw of [selfId,groupId,userId,id,text]) assert(!bytes.includes(Buffer.from(raw)))
  const inspect = new DatabaseSync(file,{readOnly:true})
  try {
    assert.equal(inspect.prepare('SELECT count(*) n FROM attempts WHERE length(room)=32 AND length(actor)=32 AND length(message)=32').get().n,4)
  } finally { inspect.close() }
  const roll = fixture(dir)
  roll.check(59000,false,{group:'33'})
  roll.gate.close()
  fixture(dir).check(day+60000,true,{id})
  console.log('PASS group pacing: lazy storage, cross-handle visibility, restart, hashed records, clock rollback, cleanup')

  const corrupt = folder(), truncated = folder(), unrelated = folder()
  writeFileSync(database(corrupt),'invalid SQLite data')
  writeFileSync(database(truncated),'')
  const foreign = new DatabaseSync(database(unrelated))
  try { foreign.exec('CREATE TABLE other(id INTEGER)') } finally { foreign.close() }
  for (const dataDir of ['',join(home,'missing'),corrupt,truncated,unrelated]) {
    const unavailable = fixture(dataDir)
    unavailable.check(0,false)
    unavailable.check(day,false)
  }
  const locked = folder()
  const active = fixture(locked)
  active.check(0,true)
  const locker = new DatabaseSync(database(locked))
  try {
    locker.exec('BEGIN IMMEDIATE')
    active.check(45000,false)
    locker.exec('ROLLBACK')
  } finally { locker.close() }
  active.check(45000,false)
  fixture(locked).check(45000,true)
  console.log('PASS group pacing: invalid directory, corrupt or truncated database, write contention, no RAM fallback')
} finally {
  for (const gate of handles) gate.close()
  rmSync(home,{recursive:true,force:true})
}
