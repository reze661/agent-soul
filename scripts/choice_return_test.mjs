// Synthetic streams only. The child modes exercise real SQLite process boundaries.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { setImmediate as nextTurn, setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { readChoice, revokeChoice, runChoice } from '../packages/autonomy/search-choice.mjs'
import { decideReturn, previewReturn, readReturn } from '../packages/autonomy/choice-return.mjs'

const pages = [71,72].map(pageid => ({ns:0,pageid,title:'虚构潮汐标题编号' + pageid}))
const extract = '虚构的蓝色潮线每天移动两次'
const menu = [{n:1,provider:'wikipedia',query:'极光'}]
const decision = {n:2,action:'continue',sharing:'on_request'}
const gates = {asked:true,free:true,permitted:true,willing:true}
const current = () => ({...gates})
const silent = {status:'silent'}
const preview = key => previewReturn({...key,current})
const record = (key,choice = decision) => decideReturn({...key,decide:() => choice})
const dbFile = dir => join(dir,'choice-return.sqlite')
const options = {encoding:'utf8',windowsHide:true,timeout:10_000}
const args = (mode,{dir,id}) => ['--no-warnings',fileURLToPath(import.meta.url),mode,dir,id]
const child = (mode,key) => JSON.parse(execFileSync(process.execPath,args(mode,key),options))

async function seed(key,variant = 'read') {
  let requests = 0
  const report = await runChoice({...key,menu,choose:() => variant === 'skipped' ? null : 1,
    select:() => variant === 'headline' ? null : variant === 'rejected' ? 99 : 2,
    send(request) {
      requests++
      if (variant === 'error') throw Error('synthetic service error')
      const pageid = Number(new URLSearchParams(request.path.split('?')[1]).get('pageids'))
      const search = variant === 'empty' ? [] : pages
      const query = pageid ? {pages:[{...pages[1],lastrevid:88,extract:variant === 'missing' ? null : extract}]} :
        {search,searchinfo:{totalhits:search.length}}
      return Object.assign(Readable.from([Buffer.from(JSON.stringify({batchcomplete:true,query}))]),
        {headers:{'content-type':'application/json'},statusCode:200,complete:true})
    }})
  assert.equal(report.status,variant)
  assert.equal(report.requests,requests)
  return report
}

async function worker(mode,key) {
  if (mode === 'revoke') return revokeChoice(key)
  if (mode === 'locked-revoke') {
    const db = new DatabaseSync(dbFile(key.dir))
    try {
      db.exec('BEGIN IMMEDIATE')
      writeFileSync(join(key.dir,'locked'),'ready')
      await wait(250)
      return await revokeChoice(key)
    } finally { db.close() }
  }
  if (mode === 'read') return readReturn(key)
  if (mode === 'preview') return preview(key)
  assert.ok(mode === 'race' || mode === 'crash')
  let calls = 0
  const result = await decideReturn({...key,async decide() {
    calls++
    if (mode === 'crash') process.exit(0)
    await wait(100)
    return decision
  }})
  return {calls,...result}
}

async function checkAdmission(key) {
  // Include withdrawal in the initiating turn and at several microtask offsets.
  const delay = async n => { while (n-- > 0) await Promise.resolve() }
  for (let steps = -1; steps <= 9; steps++) {
    const target = key('admission-' + steps)
    await seed(target)
    let atEntry, visible
    const pending = decideReturn({...target,decide({sources}) {
      atEntry = readChoice(target)
      visible = sources[1]?.text
      return decision
    }})
    if (steps >= 0) await delay(steps)
    await revokeChoice(target)
    await pending
    if (atEntry) {
      assert.equal((await atEntry).status,'read','stale admission at offset ' + steps)
      assert.equal(visible,extract)
    }
    assert.equal(await readReturn(target),null)
  }
  const deferred = key('deferred-access')
  await seed(deferred)
  let delayed
  const receipt = await decideReturn({...deferred,async decide(input) {
    await revokeChoice(deferred)
    delayed = input.sources
    return decision
  }})
  assert.equal(receipt.status,'revoked')
  assert.deepEqual(delayed,[])

  const inspected = key('inspect-first')
  await seed(inspected)
  let withdrawal
  const afterRead = await decideReturn({...inspected,decide({sources}) {
    if (sources[1].text === extract) withdrawal = child('revoke',inspected)
    return decision
  }})
  assert.equal(withdrawal.status,'revoked')
  assert.equal(afterRead.status,'revoked')

  const queued = key('queued-withdrawal')
  await seed(queued)
  await record(queued)
  let revoking
  const value = await previewReturn({...queued,current() {
    queueMicrotask(() => { revoking = revokeChoice(queued) })
    return current()
  }})
  assert.equal((await revoking).status,'revoked')
  assert.deepEqual(value,silent)

  const temporary = key('changed-before-preview')
  await seed(temporary)
  let savedInput
  await decideReturn({...temporary,decide(input) { savedInput=input; return decision }})
  assert.deepEqual(savedInput.sources,[])
  let free = true
  const pending = previewReturn({...temporary,current() {
    queueMicrotask(() => { free = false })
    return {...gates,free}
  }})
  assert.deepEqual(await pending,silent)
  assert.equal(free,false)
}

async function test(root) {
  const dir = join(root,'first')
  const key = id => ({dir,id})
  let calls = 0
  const count = () => { calls++; return decision }
  for (const state of ['absent','skipped','rejected','missing','error','empty','revoked']) {
    const k = key(state)
    if (state === 'revoked') await revokeChoice(k)
    else if (state !== 'absent') await seed(k,state)
    assert.deepEqual(await decideReturn({...k,decide:count}),{status:'unavailable'})
    assert.equal(await readReturn(k),null)
    assert.deepEqual(await preview(k),silent)
  }
  assert.equal(calls,0)
  assert.equal(existsSync(dbFile(dir)),false)
  await checkAdmission(key)

  const k = key('synthetic-raw-id-never-store')
  const report = await seed(k)
  const source = report.sources[1]
  let input
  assert.deepEqual(await decideReturn({...k,decide({sources},signal) {
    input = {sources,signal}
    return decision
  }}),{status:'recorded'})
  assert.ok(input.signal instanceof AbortSignal && Object.isFrozen(input.sources) && Object.isFrozen(input.sources[1]))
  assert.deepEqual(input.sources,report.sources.map(({n,depth,title,text}) => ({n,depth,title,text})))
  assert.deepEqual(child('read',k),{status:'recorded',...decision,depth:'intro',hash:source.hash})
  const expected = {status:'preview',action:'continue',source}
  assert.deepEqual(child('preview',k),expected)
  assert.deepEqual(await decideReturn({...k,decide:count}),{status:'rejected'})
  assert.equal(calls,0)
  for (const gate of Object.keys(gates)) {
    for (const value of [false,undefined,1,'true']) {
      assert.deepEqual(await previewReturn({...k,current:() => ({...gates,[gate]:value})}),silent)
    }
  }
  const fail = () => { throw Error('unavailable') }
  for (const bad of [undefined,() => Object.create(gates),async () => gates,fail,async () => fail()]) {
    assert.deepEqual(await previewReturn({...k,current:bad}),silent)
  }
  const first = await preview(k)
  first.source.text = 'changed'
  assert.deepEqual(await preview(k),expected)
  assert.deepEqual(await readChoice(k),report)

  const other = {dir:join(root,'other'),id:k.id}
  const headlines = await seed(other,'headline')
  assert.deepEqual(await record(other,{...decision,n:1,action:'hold'}),{status:'recorded'})
  assert.deepEqual(child('preview',other),{status:'preview',action:'hold',source:headlines.sources[0]})
  assert.equal(headlines.sources[0].text,null)
  assert.equal(headlines.sources[0].depth,'headline')
  assert.deepEqual(await preview(k),expected)
  for (const choice of [{...decision,sharing:'private'},{...decision,action:'drop'}]) {
    const target = key(choice.action)
    await seed(target)
    assert.deepEqual(await record(target,choice),{status:'recorded'})
    assert.deepEqual(await readReturn(target),{status:'recorded',...choice,depth:'intro',hash:source.hash})
    assert.deepEqual(child('preview',target),silent)
    assert.deepEqual(await record(target),{status:'rejected'})
  }

  let got = false, seq = 0
  const rejected = [
    ...[0,3,1.5,'2',null].map(n => ({...decision,n})),
    {...decision,action:'search'}, {...decision,sharing:'public'},
    {...decision,question:'sensitive-injected-question'}, {...decision,[Symbol('extra')]:true},
    {...decision,get n() { got = true; return 2 }}, Object.create(decision), null
  ]
  for (const choice of rejected) {
    const target = key('invalid-' + ++seq)
    await seed(target)
    assert.deepEqual(await record(target,choice),{status:'rejected'})
    assert.equal(await readReturn(target),null)
    assert.deepEqual(await record(target),{status:'rejected'})
  }
  assert.equal(got,false)
  const bytes = readFileSync(dbFile(dir))
  for (const text of [k.id,extract,pages[1].title,'sensitive-injected-question',source.url]) {
    for (const encoding of ['utf8','utf16le']) assert.equal(bytes.includes(Buffer.from(text,encoding)),false)
  }

  const race = key('concurrent')
  await seed(race)
  const rivals = await Promise.all([1,2].map(async () =>
    JSON.parse((await promisify(execFile)(process.execPath,args('race',race),options)).stdout)))
  assert.equal(rivals[0].calls+rivals[1].calls,1)
  assert.deepEqual(rivals.map(r => r.status).sort(),['recorded','rejected'])
  assert.deepEqual(child('preview',race).source, (await readChoice(race)).sources[1])
  const crash = key('crash')
  await seed(crash)
  execFileSync(process.execPath,args('crash',crash),options)
  assert.deepEqual(await record(crash),{status:'rejected'})
  assert.deepEqual(await preview(crash),silent)

  for (const reason of ['revoked','timeout','abort']) {
    const target = key('pending-' + reason)
    await seed(target)
    const entered = Promise.withResolvers(), late = Promise.withResolvers()
    const controller = new AbortController()
    const pending = decideReturn({...target,signal:controller.signal,timeoutMs:reason === 'timeout' ? 300 : 3000,
      decide(_,signal) { entered.resolve(signal); return late.promise }})
    const token = await entered.promise
    if (reason === 'revoked') assert.equal(child('revoke',target).status,'revoked')
    if (reason === 'abort') controller.abort()
    assert.deepEqual(await pending,{status:reason === 'timeout' ? 'timeout' : 'revoked'})
    assert.ok(token.aborted)
    late.resolve(decision)
    await nextTurn()
    assert.equal(child('read',target),null)
    assert.deepEqual(await preview(target),silent)
  }
  assert.deepEqual(await previewReturn({...k,current() {
    assert.equal(child('revoke',k).status,'revoked')
    return current()
  }}),silent)
  assert.equal(child('read',k),null)
  assert.deepEqual(child('preview',k),silent)
  assert.equal((await preview(other)).source.depth,'headline')

  // A withdrawal while the final decision read is blocked must still win.
  const blocked = key('locked')
  await seed(blocked)
  await record(blocked)
  let withdrawing, ready = false
  const result = await previewReturn({...blocked,current() {
    withdrawing = promisify(execFile)(process.execPath,args('locked-revoke',blocked),options)
    const limit = Date.now() + 5000
    const pause = new Int32Array(new SharedArrayBuffer(4))
    while (!existsSync(join(dir,'locked')) && Date.now() < limit) Atomics.wait(pause,0,0,10)
    ready = existsSync(join(dir,'locked'))
    return current()
  }})
  assert.equal(JSON.parse((await withdrawing).stdout).status,'revoked')
  assert.ok(ready)
  assert.deepEqual(result,silent)

  // A restored older file must not silently revive a shareable decision.
  const saved = join(root,'before.sqlite')
  copyFileSync(dbFile(dir),saved)
  const newer = key('newer')
  await seed(newer)
  await record(newer)
  copyFileSync(saved,dbFile(dir))
  assert.deepEqual(await preview(race),silent)
  assert.equal(await readReturn(race),null)
  const db = new DatabaseSync(dbFile(other.dir))
  try { db.exec("UPDATE returns SET n=2") } finally { db.close() }
  assert.deepEqual(await preview(other),silent)
}

if (process.argv[2]) {
  const [, ,mode,dir,id] = process.argv
  console.log(JSON.stringify(await worker(mode,{dir,id})))
} else {
  const root = mkdtempSync(join(tmpdir(),'choice-return-'))
  try {
    await test(root)
    console.log('choice_return_test OK (synthetic only, restart, concurrency, withdrawal, privacy)')
  } finally { rmSync(root,{recursive:true,force:true}) }
}
