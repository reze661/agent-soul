// One private, synthetic HTTP fixture. Abruptly exit only our own child
// between external submission and receipt. No installed host or real credentials.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(import.meta.url)
const root = process.argv[2] && !process.argv[2].startsWith('--') ? resolve(process.argv[2]) : resolve(here,'../..')
const load = path => import(pathToFileURL(join(root,'packages',path)))
const {createRuntime} = await load('dsh-plugin/runtime.mjs')
const {readRuntime} = await load('dsh-plugin/config.mjs')
const {openInboxJournal} = await load('channels/onebot-qq/journal.mjs')
if (process.send && process.argv.includes('--worker')) {
  const [options] = await once(process,'message')
  const runtime = createRuntime(options)
  process.on('disconnect',()=>process.exit(2))
  process.once('message',()=>process.exit(73)) // Intentionally bypass runtime.stop().
  process.send(await runtime.start())
} else {
  await run()
}

async function run() {
  const full = process.argv.includes('--full-lease')
  const home = mkdtempSync(join(tmpdir(),'soul-recovery-'))
  process.env.HOME=process.env.USERPROFILE=home
  const dataDir = join(home,'runtime'), configPath = join(home,'fixture.json')
  const loop = '127.0.0.1'
  const listen = async (s, port=0) => {
    s.listen(port,loop)
    await once(s,'listening')
    return s.address().port
  }
  const close = async s => {
    if (!s.listening) return
    const done = once(s,'close')
    s.close()
    s.closeAllConnections()
    await done
  }
  const port = async () => {
    const probe = createServer(), p = await listen(probe)
    await close(probe)
    return p
  }
  const check = (file,sql,params=[]) => {
    const db = new DatabaseSync(file,{readOnly:true})
    try { return db.prepare(sql).get(...params) } finally { db.close() }
  }
  const sends = [], prompts = []
  let sent, problem, cut = true, runtime, child
  const submitted = new Promise(done=>{sent=done})
  const model = createServer(async (req,res)=>{
    try {
      const chunks = []
      for await (const part of req) chunks.push(part)
      assert.equal(req.url,'/v1/chat/completions')
      const input = JSON.parse(Buffer.concat(chunks))
      prompts.push(input.messages)
      const content = input.response_format ? '{"items":[]}' : '模拟答复'
      res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content}}]}))
    } catch(e) { problem=e;res.destroy() }
  })
  const bridge = createServer(async (req,res)=>{
    try {
      assert.equal(req.url,'/send_private_msg')
      const chunks = []
      for await (const part of req) chunks.push(part)
      sends.push(JSON.parse(Buffer.concat(chunks)))
      if (cut) return sent()
      res.end(JSON.stringify({status:'ok',retcode:0,data:{message_id:-100-sends.length}}))
    } catch(e) { problem=e;res.destroy() }
  })
  try {
    mkdirSync(dataDir)
    // Replay and recall limits use synthetic clocks. No change to the device clock.
    const small = join(home,'small')
    mkdirSync(small)
    let j = openInboxJournal(small,2)
    assert(j.reserve('a',100,false))
    assert(j.attempt('a',101))
    assert(j.reserve('b',102,true))
    assert(!j.reserve('c',103,true))
    j.close()
    j = openInboxJournal(small,2)
    assert(!j.reserve('a',105,false))
    assert(j.recalled('b',105))
    assert(j.recalled('d',105))
    assert(!j.reserve('c',106,false))
    assert(j.reserve('a',400000,false))
    assert(!j.reserve('d',399000,false))
    assert(!j.healthy())
    j.close()
    console.log('PASS durable pre-send claim, tombstone capacity, expiry and fail-closed clock rollback')

    const modelPort = await port(), base = 'http://'+loop+':'
    const env = { ADAPTER:'MOCK-ADAPTER-ONLY-151', SEND:base+await listen(bridge), MODEL:'MOCK-MODEL-ONLY' }
    const cfg = { version:1, dshRuntime:{enabled:true}, dataDir, ports:{onebot:await port()},
      llm:{baseURL:base+modelPort+'/v1',apiKeyEnv:'MODEL',model:'test'},
      channels:{onebot:{enabled:true,allowOwnerContext:true,allowedPrivateUsers:['10'],selfId:'22',ownerId:'10',
        revision:'v1',sessionId:'demo',tokenEnv:'ADAPTER',sendUrlEnv:'SEND',deliveryEnabled:true,
        legacyWriterStopped:true,readOwnerStore:true,ownerWriter:'agent-soul',allowReflection:true}} }
    const save = (v=cfg) => writeFileSync(configPath,JSON.stringify(v))
    const post = async e => {
      const res = await fetch(base+cfg.ports.onebot+'/onebot/event',{ method:'POST',body:JSON.stringify(e),
        headers:{authorization:'Bearer '+env.ADAPTER},signal:AbortSignal.timeout(8000) })
      return res.json()
    }
    const event = (n,text,time=Math.floor(Date.now()/1000)+1) => ({
      post_type:'message',message_type:'private',sub_type:'friend',self_id:22,user_id:10,sender:{user_id:10},
      message_id:n,message:text,time,
    })
    const options = {configPath,env}
    const broken = structuredClone(cfg)
    broken.channels.onebot.transport='ws'
    save(broken)
    for (const value of ['','ws://other.invalid/','ws://127.0.0.1/api','ws://127.0.0.1/?x=1',
      'http://127.0.0.1/','ws://a@127.0.0.1/','ws://127.0.0.1/#test']) {
      assert.throws(()=>readRuntime(configPath,{...env,ONEBOT_WS_URL:value}),/ws_url/)
    }
    broken.channels.onebot.transport='typo'
    save(broken)
    assert.throws(()=>readRuntime(configPath,env),/transport/)
    const bad = join(home,'bad')
    mkdirSync(bad)
    writeFileSync(join(bad,'onebot-inbox.sqlite'),'synthetic invalid database')
    save({...cfg,dataDir:bad})
    runtime = createRuntime(options)
    assert.equal((await runtime.start()).issue,'journal')
    await runtime.stop()
    console.log('PASS invalid endpoint, mode and damaged journal stop startup without fallback')
    save()
    const dbPath = readRuntime(configPath,env).cfg.paths.memorydDb
    const journalPath = join(dataDir,'onebot-inbox.sqlite')
    child = fork(here,[root,'--worker'],{windowsHide:true,execArgv:['--no-warnings']})
    const started = once(child,'message',{signal:AbortSignal.timeout(10000)})
    child.send(options)
    assert.equal((await started)[0].checks.memory,'writer')
    // First request encounters a real connection refusal. Only new work may resume.
    assert.equal((await post(event(1,'服务还未就绪'))).delivered,false)
    await listen(model,modelPort)
    assert.equal((await post(event(1,'服务还未就绪'))).skipped,'duplicate_or_capacity')
    assert.equal(prompts.length,0)
    assert.equal((await post({post_type:'notice',notice_type:'friend_recall',self_id:22,user_id:10,message_id:2})).skipped,'recall')
    const pending = post(event(3,'未确认的合成消息')).catch(()=>null)
    await Promise.race([submitted,pending.then(()=>assert.fail('expected a held send'))])
    assert.equal(check(journalPath,"SELECT COUNT(*) n FROM inbox WHERE state='attempted'").n,1)
    assert.equal((await runtime.start()).issue,'already_running')
    if (['win32','linux'].includes(process.platform)) {
      const other = join(home,'other')
      mkdirSync(other)
      save({...cfg,dataDir:other,ports:{onebot:await port()}})
      assert.equal((await runtime.start()).issue,'sender_busy')
      save()
      console.log('PASS separate process, different port and profile cannot become a second live sender')
    }
    const exited = once(child,'exit')
    child.send('cut')
    assert.equal((await exited)[0],73)
    await pending
    assert.equal(sends.length,1)
    assert.equal(prompts.length,1)
    assert(!readFileSync(journalPath).includes(Buffer.from('未确认的合成消息')))
    assert.equal(check(dbPath,"SELECT COUNT(*) n FROM owner_processed").n,0)
    assert.equal(check(dbPath,"SELECT COUNT(*) n FROM memories").n,0)
    console.log('PASS delayed model, old instance exclusion, abrupt exit between send and receipt, zero unconfirmed writes')
    cut = false
    const remaining = check(dbPath,'SELECT until_ms FROM owner_writer').until_ms-Date.now()
    assert(remaining>0)
    if (!full) {
      // Shorten only the synthetic, abandoned lease for the everyday test suite.
      const db = new DatabaseSync(dbPath)
      try { db.prepare('UPDATE owner_writer SET until_ms=?').run(Date.now()+1200) } finally { db.close() }
    }
    cfg.ports.onebot=await port()
    cfg.channels.onebot.revision='v2'
    save()
    const waiting = await runtime.start()
    assert.equal(waiting.issue,'writer_busy')
    assert(!waiting.delivery && !waiting.modules.listener)
    await runtime.stop()
    assert.equal(runtime.status().phase,'off')
    assert.equal((await runtime.start()).issue,'writer_busy')
    const other = createRuntime(options)
    try { assert.equal((await other.start()).issue,'already_running') } finally { await other.stop() }
    const start = Date.now()
    while (runtime.status().phase==='starting' && Date.now()-start<remaining+5000) await sleep(50)
    assert.equal(runtime.status().checks.memory,'writer')
    assert.equal(runtime.status().phase,'running')
    assert.equal(runtime.status().transport.receipt,'none')
    assert.equal((await post(event(9,'启动前一秒',Math.floor(Date.now()/1000)-1))).skipped,'before_connection')
    for (const n of [1,2,3]) assert.equal((await post(event(n,'不应重放'))).skipped,'duplicate_or_capacity')
    assert.equal((await post(event(4,'停机期间',Math.floor(start/1000)-1))).delivered,false)
    assert.equal(prompts.length,1)
    assert.equal(sends.length,1)
    assert((await post(event(5,'恢复之后的新消息'))).delivered)
    assert.equal(prompts.length,2)
    assert.equal(prompts.at(-1).length,2)
    assert.equal(sends.length,2)
    assert.equal(runtime.status().transport.receipt,'confirmed')
    assert.equal(runtime.status().transport.model,'responded')
    assert.equal(check(dbPath,'PRAGMA integrity_check').integrity_check,'ok')
    assert.equal(check(journalPath,'PRAGMA integrity_check').integrity_check,'ok')
    console.log('PASS lease recovery in',Date.now()-start,'ms, port and revision change, no old/recalled sends, new turn confirmed')
    await close(model)
    assert(!(await post(event(7,'模拟上游离线'))).delivered)
    assert.equal(runtime.status().transport.model,'failed')
    await listen(model,modelPort)
    assert.equal((await post(event(7,'模拟上游离线'))).skipped,'duplicate_or_capacity')
    assert.equal(runtime.status().transport.receipt,'confirmed')
    const lock = new DatabaseSync(journalPath)
    try {
      lock.exec('BEGIN IMMEDIATE')
      assert(!(await post(event(6,'不可写'))).delivered)
      assert.equal(runtime.status().issue,'journal')
      assert.equal(runtime.status().transport.journal,'failed')
      assert(!runtime.status().delivery)
    } finally {lock.close()}
    assert.equal(sends.length,2)
    await runtime.stop()
    assert.equal(check(dbPath,'SELECT token FROM owner_writer').token,null)
    if (problem) throw problem
    console.log('PASS journal lock contention blocks delivery, private store lease released on stop')
  } finally {
    if (child?.connected) { const done=once(child,'exit'); child.disconnect(); await done }
    await runtime?.stop()
    await close(model)
    await close(bridge)
    rmSync(home,{recursive:true,force:true})
  }
}
