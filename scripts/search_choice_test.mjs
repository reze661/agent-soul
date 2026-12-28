// Only synthetic streams. Count at the fixture boundary, including child processes.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { readChoice, revokeChoice, runChoice } from '../packages/autonomy/search-choice.mjs'

const menu = [{n:1, provider:'wikipedia', query:'极光'}, {n:2, provider:'europepmc', query:'birdsong'}]
const titles = ['合成标题甲', '合成标题乙', '合成标题丙']
const pages = titles.map((title,i) => ({ns:0, pageid:71+i, title, snippet:'HIDDEN INDEX SNIPPET'}))
const excerpt = '虚构观察者记下三次蓝色闪光'
const abstract = 'A synthetic observer counted three brief flashes.'
const response = data => Object.assign(Readable.from([Buffer.from(JSON.stringify(data))]), {
  headers:{'content-type':'application/json'}, statusCode:200, complete:true
})
function wire(request, variant) {
  const params = new URL(request.path, 'https://fixture.invalid').searchParams
  if (request.hostname === 'www.ebi.ac.uk') {
    const resultType = params.get('resultType')
    const row = {source:'MED', id:'801', isOpenAccess:'Y', title:'Synthetic field notes',
      abstractText:resultType === 'lite' ? 'HIDDEN INDEX SNIPPET' : abstract}
    return response({request:{queryString:params.get('query'), resultType, pageSize:Number(params.get('pageSize'))},
      hitCount:1, resultList:{result:[row]}})
  }
  const pageid = Number(params.get('pageids'))
  const list = variant === 'empty' ? [] : pages
  const detail = {...pages.find(p => p.pageid === pageid), lastrevid:301,
    extract:variant === 'missing' ? null : excerpt + '，HIDDEN SUFFIX。'}
  if (variant === 'swapped') detail.pageid = 999
  if (variant === 'error') throw Error('HIDDEN SERVICE MESSAGE')
  return response({batchcomplete:true, query:pageid ? {pages:[detail]} : {search:list, searchinfo:{totalhits:list.length}}})
}
const expected = (id,status,requests) => ({id, mode:'replay', status, requests, sources:[]})
const options = (dir,id) => ({dir,id,menu,choose:() => 1,select:() => 2,send:wire})

// A barrier lets the parent start two independent claimants together or kill
// a child after the second actual send, before it has any publishable result.
async function child(action,dir,id) {
  const go = once(process, 'message')
  process.send('ready')
  await go
  const paths = [], key = {dir,id}
  const send = request => {
    paths.push(request.path)
    if (action === 'hold' && paths.length === 2) {
      process.send({holding:paths})
      return new Promise(() => {})
    }
    return wire(request)
  }
  const result = action === 'read' ? await readChoice(key) :
    action === 'revoke' ? await revokeChoice(key) : await runChoice({...options(dir,id), send})
  process.send({result, paths})
  process.disconnect()
}

async function worker(action,key) {
  const proc = fork(fileURLToPath(import.meta.url), [action,key.dir,key.id], {execArgv:['--no-warnings']})
  const exit = once(proc, 'exit')
  const message = () => Promise.race([once(proc, 'message').then(([data]) => data),
    exit.then(([code]) => { throw Error('early child exit ' + code) })])
  assert.equal(await message(), 'ready')
  return {
    start() {
      const reply = message()
      proc.send('go')
      return reply
    },
    async finish(reply) {
      const data = await reply
      assert.equal((await exit)[0], 0)
      return data
    },
    async kill() {
      assert.equal(proc.kill('SIGKILL'), true)
      const [code,signal] = await exit
      assert.ok(signal === 'SIGKILL' || code !== 0)
    },
    message
  }
}
async function restart(action,key) {
  const proc = await worker(action,key)
  return proc.finish(proc.start())
}

async function test(root) {
  const dir = join(root, 'regular')
  assert.equal(await readChoice({dir,id:'unknown'}), null)
  let seq = 0
  async function trial(status,count,overrides = {}) {
    const id = 'attempt-' + ++seq, sent = []
    const result = await runChoice({...options(dir,id), ...overrides, send:request => {
      sent.push(request)
      return (overrides.send ?? wire)(request)
    }})
    assert.equal(sent.length, count, id)
    assert.equal(result.requests, sent.length)
    assert.equal(result.status, status, id)
    assert.equal(result.mode, 'replay')
    assert.deepEqual(Object.keys(result).sort(), ['id','mode','requests','sources','status'])
    assert.doesNotMatch(JSON.stringify(result), /HIDDEN/)
    if (!['headline','read'].includes(status)) assert.deepEqual(result, expected(id,status,count))
    assert.deepEqual(await readChoice({dir,id}), result)
    return {result, sent}
  }
  await trial('skipped',0,{choose:() => null})
  const stop = await trial('headline',1,{select:() => null})
  assert.ok(stop.result.sources.every(s => s.depth === 'headline' && s.text === null && s.quote === s.title))
  const mutable = structuredClone(menu)
  const {result,sent} = await trial('read',2,{
    menu:mutable,
    choose(input,signal) {
      assert.deepEqual(input,{menu})
      assert.ok(Object.isFrozen(input.menu) && Object.isFrozen(input.menu[0]))
      assert.ok(signal instanceof AbortSignal)
      mutable[0].query = 'HIDDEN UNAPPROVED'
      return 1
    },
    select(input,signal) {
      assert.deepEqual(input,{titles:titles.map((title,i) => ({n:i+1,title}))})
      assert.ok(signal instanceof AbortSignal)
      return 2
    }
  })
  assert.equal(new URLSearchParams(sent[0].path.split('?')[1]).get('srsearch'),'极光')
  assert.match(sent[1].path,/pageids=72/)
  assert.deepEqual(result.sources.map(s => s.depth),['headline','intro','headline'])
  assert.equal(result.sources[1].text,excerpt)
  assert.equal(result.sources[1].hash,createHash('sha256').update(excerpt).digest('hex'))
  assert.match(result.sources[1].url,/curid=72&oldid=301$/)
  const paper = await trial('read',2,{choose:() => 2,select:() => 1})
  assert.equal(paper.result.sources[0].depth,'abstract')
  assert.equal(paper.result.sources[0].text,abstract)
  const old = structuredClone(result)
  result.sources[1].text = 'HIDDEN MODIFICATION'
  assert.deepEqual(await runChoice(options(dir,result.id)),expected(result.id,'rejected',0))
  assert.deepEqual(await readChoice({dir,id:result.id}),old)

  for (const bad of [undefined,0,-1,1.5,4,'1',[1],{n:1,query:'HIDDEN'},true,NaN,Infinity]) {
    await trial('rejected',0,{choose:() => bad})
    await trial('rejected',1,{select:() => bad})
  }
  for (const bad of [[],Array(1),[menu[1]],[menu[0],menu[0]],
    [{...menu[0],query:'HIDDEN'}],[{...menu[0],provider:'europepmc'}],
    [{...menu[0],url:'https://fixture.invalid'}],[{...menu[0],provider:'private'}],
    [{...menu[0],get query() { throw Error('HIDDEN') }}]]) await trial('rejected',0,{menu:bad})
  for (const timeoutMs of [0,0.5,30_001,Infinity]) await trial('rejected',0,{timeoutMs})
  await trial('rejected',0,{live:true})
  await trial('rejected',0,{choose() { throw Error('HIDDEN') }})
  await trial('rejected',1,{select() { throw Error('HIDDEN') }})
  assert.deepEqual(await runChoice({...options(dir,'no-transport'),send:undefined}),expected('no-transport','rejected',0))
  for (const [variant,status,count] of [['empty','empty',1],['missing','missing',2],['swapped','error',2],['error','error',1]])
    await trial(status,count,{send:req => wire(req,variant)})

  await trial('revoked',0,{signal:AbortSignal.abort('HIDDEN')})
  for (const mode of ['timeout','signal','explicit']) {
    for (const [stage,total] of [['choose',0],['index',1],['select',1],['detail',2]]) {
      const gate = Promise.withResolvers(), entered = Promise.withResolvers(), controller = new AbortController()
      const key = {dir,id:mode+'-'+stage}, paths = []
      function hold(phase,value) {
        if (stage !== phase) return value
        entered.resolve()
        return gate.promise.then(() => value)
      }
      const job = runChoice({...options(dir,key.id), signal:controller.signal, timeoutMs:mode === 'timeout' ? 100 : 2000,
        choose:() => hold('choose',1), select:() => hold('select',2),
        send(req) {
          paths.push(req.path)
          return hold(paths.length === 1 ? 'index' : 'detail',wire(req))
        }
      })
      await Promise.race([entered.promise, job.then(() => assert.fail('stage not reached ' + key.id))])
      if (mode === 'signal') controller.abort('HIDDEN')
      if (mode === 'explicit') await revokeChoice(key)
      const status = mode === 'timeout' ? 'timeout' : 'revoked'
      assert.deepEqual(await job,expected(key.id,status,total))
      gate.resolve()
      await nextTurn()
      assert.equal(paths.length,total)
      assert.deepEqual(await readChoice(key),expected(key.id,status,total))
    }
  }
  // Synchronous work can starve the timer queue. A late selection must still fail.
  await trial('timeout',1,{timeoutMs:100,select() {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,120)
    return 2
  }})
  // Force the request reservation's disk flush to cross the deadline. No
  // fixture call may follow, and the reservation must not inflate the count.
  const exec = DatabaseSync.prototype.exec
  let stall = false, stalled = false
  try {
    DatabaseSync.prototype.exec = function(sql) {
      const result = exec.call(this,sql)
      if (stall && sql === 'COMMIT') {
        stall = false
        stalled = true
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,120)
      }
      return result
    }
    await trial('timeout',0,{timeoutMs:100,choose() { stall = true; return 1 }})
    assert.ok(stalled)
  } finally { DatabaseSync.prototype.exec = exec }
  const together = {dir,id:'both'}, control = new AbortController(), calls = []
  const outcome = await runChoice({...options(dir,together.id),signal:control.signal,
    send(req) { calls.push(req.path); return wire(req) },
    async select() {
      control.abort()
      await Promise.all([revokeChoice(together),revokeChoice(together)])
      return 2
    }
  })
  assert.deepEqual(outcome,expected('both','revoked',1))
  assert.equal(calls.length,1)
  // Re-enter before accessing even a single request field. The already
  // admitted first request counts, and no second request may start.
  const reentrant = {dir,id:'inside-send'}
  let receipt, enteredCount = 0
  const interrupted = await runChoice({...options(dir,reentrant.id),send(req) {
    enteredCount++
    receipt = revokeChoice(reentrant)
    assert.equal(req.method,'GET')
    return wire(req)
  }})
  assert.deepEqual(await receipt,{id:reentrant.id,status:'revoked'})
  assert.equal(enteredCount,1)
  assert.deepEqual(interrupted,expected(reentrant.id,'revoked',1))
  // Simulate a competing writer between the durable reservation and final
  // admission. Do not interfere with the SQLite query's value.
  for (const target of [1,2]) {
    const key = {dir,id:'between-'+target}, prepare = DatabaseSync.prototype.prepare
    let reserved = 0, sent = 0, peer
    try {
      DatabaseSync.prototype.prepare = function(sql) {
        const stmt = prepare.call(this,sql)
        if (sql.startsWith('UPDATE choices SET requests=requests+1')) reserved++
        if (sql.startsWith('SELECT 1 FROM choices WHERE id=') && !this.isTransaction &&
            !peer && reserved === target) {
          const get = stmt.get
          stmt.get = function(...args) {
            const value = get.apply(this,args)
            peer = revokeChoice(key)
            return value
          }
        }
        return stmt
      }
      const r = await runChoice({...options(dir,key.id),send(req) { sent++; return wire(req) }})
      assert.deepEqual(await peer,{id:key.id,status:'revoked'})
      assert.equal(sent,target-1)
      assert.deepEqual(r,expected(key.id,'revoked',sent))
    } finally { DatabaseSync.prototype.prepare = prepare }
  }
  const early = {dir,id:'before'}
  await revokeChoice(early)
  assert.deepEqual(await runChoice(options(dir,early.id)),expected(early.id,'rejected',0))
  assert.deepEqual(await readChoice(early),expected(early.id,'revoked',0))

  const shared = {dir:join(root,'parallel'), id:'shared'}
  const pair = await Promise.all([worker('run',shared),worker('run',shared)])
  const attempts = await Promise.all(pair.map(proc => proc.finish(proc.start())))
  assert.deepEqual(attempts.map(x => x.result.status).sort(),['read','rejected'])
  assert.deepEqual(attempts.map(x => x.paths.length).sort(),[0,2])
  const accepted = attempts.find(x => x.result.status === 'read').result
  assert.deepEqual(await restart('read',shared),{result:accepted,paths:[]})
  const db = join(shared.dir,'search-choice.sqlite'), backup = join(root,'before.sqlite')
  copyFileSync(db,backup)
  assert.deepEqual(await restart('revoke',shared),{result:{id:'shared',status:'revoked'},paths:[]})
  assert.deepEqual(await restart('read',shared),{result:expected('shared','revoked',2),paths:[]})
  assert.deepEqual(await restart('run',shared),{result:expected('shared','rejected',0),paths:[]})
  assert.ok(!readFileSync(db).includes(Buffer.from(excerpt)))
  copyFileSync(backup,db)
  await assert.rejects(readChoice(shared),/retention mismatch/)

  for (const kill of [false,true]) {
    const key = {dir:join(root,'interrupt'),id:kill ? 'killed' : 'other-process'}
    const proc = await worker('hold',key)
    assert.equal((await proc.start()).holding.length,2)
    if (kill) {
      await proc.kill()
      assert.deepEqual(await restart('read',key),{result:expected(key.id,'error',2),paths:[]})
    } else {
      const reply = proc.message()
      await revokeChoice(key)
      assert.deepEqual((await proc.finish(reply)).result,expected(key.id,'revoked',2))
    }
    assert.deepEqual(await restart('run',key),{result:expected(key.id,'rejected',0),paths:[]})
    await revokeChoice(key)
    assert.deepEqual(await restart('read',key),{result:expected(key.id,'revoked',2),paths:[]})
  }
  console.log('search choice OK: offline 0/1/2 sends, boundaries, races, kill, restart, revocation, rollback')
}

if (process.send && process.argv.length === 5) await child(...process.argv.slice(2))
else {
  const root = mkdtempSync(join(tmpdir(),'soul-choice-'))
  try { await test(root) } finally { rmSync(root,{recursive:true,force:true}) }
}
