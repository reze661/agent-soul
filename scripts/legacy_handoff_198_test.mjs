import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate as tick } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { assertLegacyStopped, beginLegacyJob, initializeLegacy, legacyStatus, stopLegacy } from '../packages/core-memoryd/legacy-fence.mjs'
import { legacyMirrorSource, mirrorSHA198, ingestSHA198 } from './legacy_handoff_198.mjs'

const self=fileURLToPath(import.meta.url)
const scratch=fs.realpathSync(process.env.LEGACY_TEST_HOME || tmpdir())
const report={node:process.version,sqlite:process.versions.sqlite,synthetic:true,cases:{}}
const {cases}=report
const sha=x=>createHash('sha256').update(x).digest('hex')
const guard=root=>{
  assert.equal(dirname(fs.realpathSync(root)),scratch)
  assert.match(basename(root),/^legacy198-[a-zA-Z0-9]{6}$/)
}
const fixturePaths=dir=>({
  path:join(dir,'legacy.sqlite'),queuePath:join(dir,'fish-soul','write-queue.jsonl'),
  ownerId:'10',selfId:'2',character:'feiyu',ownerRef:'user:master',bindingVerified:true
})
const item={legacyId:2,kind:'fact',content:'我喜欢在窗台种薄荷',sourceChannel:'qq',sourceChannelId:'private:10'}
function withDb(old,fn) {
  const db=new DatabaseSync(old.path)
  try {return fn(db)} finally {db.close()}
}
function child(mode,dir,code=0) {
  const r=spawnSync(process.execPath,['--no-warnings',self,mode,dir],{windowsHide:true,encoding:'utf8',timeout:15000,
    env:{...process.env,HOME:dir,USERPROFILE:dir,DSH_HOME:dir}})
  assert.equal(r.status,code,r.stderr)
  return r.stdout && JSON.parse(r.stdout)
}
if(process.argv[2]?.startsWith('--child-')) {
  const dir=fs.realpathSync(process.argv[3]), old=fixturePaths(dir)
  guard(dirname(dir))
  assert.equal(homedir(),dir)
  if(process.argv[2]==='--child-crash') {
    beginLegacyJob(old,'mirror')
    process.exit(71) // Skip completion and all caller cleanup.
  }
  if(process.argv[2]==='--child-reopen') {
    process.env.DSH_HOME=dir
    process.env.FISH_SOUL_MEMORYD_WRITE='1'
    globalThis.fetch=()=>{process.exit(91)}
    const m=await import(pathToFileURL(join(dir,'mirror.mjs')))
    assert.equal(m.writeEnabled(),false)
    assert.throws(()=>m.mirrorMemory(item),/admission closed/)
    console.log(JSON.stringify(await m.flushQueue()))
  } else {
    assert.equal(process.argv[2],'--child-frozen')
    assert.throws(()=>withDb(old,d=>d.exec('DELETE FROM memories')),/legacy writes frozen/)
    console.log(JSON.stringify({freezeId:assertLegacyStopped(old)}))
  }
  process.exit(0)
}
const root=fs.mkdtempSync(join(scratch,'legacy198-'))
function fixture(name,ddl,queue='') {
  const dir=join(root,name), old=fixturePaths(dir)
  fs.mkdirSync(dirname(old.queuePath),{recursive:true})
  fs.writeFileSync(old.queuePath,queue)
  withDb(old,d=>d.exec('PRAGMA journal_mode=WAL; '+ddl))
  process.env.HOME=dir
  process.env.USERPROFILE=dir
  assert.equal(homedir(),dir)
  initializeLegacy(old)
  return {dir,old}
}
function standalone() {
  const ddl='CREATE TABLE memories(id INTEGER); INSERT INTO memories VALUES(1); CREATE TABLE "odd "" table"(id)'
  const {old}=fixture('standalone',ddl)
  assert.throws(()=>assertLegacyStopped(old),/not frozen/)
  const prior=new DatabaseSync(old.path)
  try {
    const prepared=prior.prepare('INSERT INTO memories VALUES(?)')
    const job=beginLegacyJob(old,'mirror')
    assert.throws(()=>stopLegacy(old),/jobs unresolved/)
    assert.throws(()=>beginLegacyJob(old,'mirror'),/admission closed/)
    job.finish(true)
    const id=stopLegacy(old)
    assert.equal(assertLegacyStopped(old),id)
    assert.equal(stopLegacy(old),id)
    assert.throws(()=>prepared.run(2),/legacy writes frozen/)
    for(const sql of ['UPDATE memories SET id=2','DELETE FROM memories','INSERT INTO "odd "" table" VALUES(1)',
      'DELETE FROM legacy_fence_198','INSERT INTO legacy_jobs_198 VALUES(1,2,0)'])
      assert.throws(()=>withDb(old,d=>d.exec(sql)),/legacy writes frozen/)
    assert.equal(child('--child-frozen',dirname(old.path)).freezeId,id)
    assert.throws(()=>assertLegacyStopped({...old,ownerId:'other'}),/binding mismatch/)
    const other=join(root,'other-queue')
    fs.writeFileSync(other,'')
    assert.throws(()=>assertLegacyStopped({...old,queuePath:other}),/binding mismatch/)
    assert.throws(()=>initializeLegacy(old),/already exists/)
    const guard=prior.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' AND tbl_name='memories' LIMIT 1").get()
    prior.exec('DROP TRIGGER '+guard.name)
    assert.throws(()=>assertLegacyStopped(old),/guard missing/)
    prior.exec('CREATE TRIGGER '+guard.name+' BEFORE INSERT ON memories BEGIN SELECT 1; END')
    assert.throws(()=>assertLegacyStopped(old),/guard missing/)
    cases.freeze={staleStatementRejected:true,childReopenRejected:true,queueAndOwnerBound:true,guardTamperingRejected:true}
  } finally {prior.close()}
  const crash=fixture('crash',ddl)
  child('--child-crash',crash.dir,71)
  assert.throws(()=>stopLegacy(crash.old),/jobs unresolved/)
  assert.equal(legacyStatus(crash.old).pending,1)
  cases.crash=legacyStatus(crash.old)
  const blocked=fixture('unreadable',ddl,'not valid json\n')
  assert.throws(()=>stopLegacy(blocked.old),/not drained/)
  fs.writeFileSync(blocked.old.queuePath,'')
  assert.throws(()=>stopLegacy(blocked.old),/queue changed/)
  cases.truncationRejected=true
  const swapped=fixture('swapped',ddl)
  stopLegacy(swapped.old)
  fs.renameSync(swapped.old.queuePath,swapped.old.queuePath+'.saved')
  fs.writeFileSync(swapped.old.queuePath,'')
  assert.throws(()=>assertLegacyStopped(swapped.old),/queue changed/)
  cases.emptyReplacementRejected=true
}
async function until(fn) {
  for(let i=0;i<500;i++) {if(fn())return;await tick()}
  assert.fail('fixture did not reach its controlled barrier')
}
async function actual(delivery) {
  const manifest=JSON.parse(fs.readFileSync(join(delivery,'manifest.json'),'utf8').replace(/^\uFEFF/,''))
  function read(name,expected) {
    const bytes=fs.readFileSync(join(delivery,name))
    assert.equal(manifest[name].after,expected)
    assert.equal(sha(bytes),expected)
    return bytes
  }
  const mirrorName='host/lib/memoryd-write.js', ingestName='service/tools/memoryd/ingest.js'
  const mirror=read(mirrorName,mirrorSHA198), service=read(ingestName,ingestSHA198)
  report.sources={mirror:mirrorSHA198,ingest:ingestSHA198}
  assert.throws(()=>legacyMirrorSource(Buffer.concat([mirror,Buffer.from(' ')]),{}),/unexpected legacy mirror bytes/)
  fs.writeFileSync(join(root,'package.json'),'{"type":"module"}')
  fs.writeFileSync(join(root,'ingest.js'),service)
  for(const name of ['segment.js','embedder.js']) {
    const url=new URL('../packages/core-memoryd/'+name,import.meta.url)
    report.sources[name]=sha(fs.readFileSync(url))
    fs.writeFileSync(join(root,name),'export * from '+JSON.stringify(url.href))
  }
  const {ingest}=await import(pathToFileURL(join(root,'ingest.js')))
  let ddl='CREATE TABLE vector_index_meta(id); CREATE TABLE raw_messages(id INTEGER PRIMARY KEY,channel,channel_id,is_self,content,at); CREATE TABLE memory_vectors(memory_id,blob); CREATE TABLE memory_tombstones(legacy_id,memory_id,at,reason);'
  const tag='v2_'+sha('qq/v2/private:10').slice(0,32)+'_open_loops'
  ddl+='CREATE TABLE '+tag+'(id TEXT PRIMARY KEY,source_channel_id TEXT);'+
    'CREATE TABLE qq_turns(turn_key TEXT PRIMARY KEY,user_id TEXT,message_id TEXT,user_raw_id INTEGER,user_at INTEGER,status TEXT);'
  for(const table of ['memories','memory_evidence']) {
    const cols=service.toString('utf8').split('INSERT INTO '+table+' (')[1].split(')')[0]
    assert.match(cols,/^[a-z_,\s]+$/)
    ddl+='CREATE TABLE '+table+'('+cols+');'
  }
  const oldCount=old=>withDb(old,d=>d.prepare('SELECT count(*) n FROM memories WHERE legacy_id=2').get().n)
  const bytes=old=>fs.statSync(old.queuePath).size
  let intercept
  const errors=[]
  globalThis.fetch=async(url,opts)=>{
    try {
      assert.equal(url,'http://127.0.0.1:1/ingest')
      assert.equal(opts.method,'POST')
      return await intercept(JSON.parse(opts.body))
    } catch(e) {errors.push(e);throw e}
  }
  async function send(old,body) {
    const db=new DatabaseSync(old.path)
    try {return Response.json(await ingest(db,body))} finally {db.close()}
  }
  async function setup(label,queue='') {
    const {dir,old}=fixture(label,ddl,queue)
    process.env.DSH_HOME=dir
    process.env.FISH_SOUL_MEMORYD_WRITE='1'
    fs.writeFileSync(join(dir,'fish-soul','memoryd-write.json'),JSON.stringify({url:'http://127.0.0.1:1',timeoutMs:30000}))
    const file=join(dir,'mirror.mjs')
    fs.writeFileSync(file,legacyMirrorSource(mirror,old),{flag:'wx'})
    const url=pathToFileURL(file).href
    const m=await import(url)
    return {dir,old,m,url}
  }
  async function migration(old,dir) {
    assert.equal(homedir(),dir)
    const {stageOwner,transitionOwner}=await import('../packages/core-memoryd/owner-migration.mjs')
    const {openWriter}=await import('../packages/core-memoryd/owner-writer.mjs')
    const db=new DatabaseSync(old.path)
    const text='我喜欢海边的风筝', at=Date.now()-5000
    try {
      db.prepare("INSERT INTO raw_messages VALUES(1,'qq','private:10',0,?,?)").run(text,at)
      db.prepare("INSERT INTO qq_turns VALUES('initial','10','51',1,?,'done')").run(at)
      const first=await ingest(db,{items:[{...item,legacyId:1,content:text,quote:text,messageId:1,visibility:'private'}],now:at})
      assert.equal(first.inserted,1)
    } finally {db.close()}
    function stage(folder) {
      const dataDir=join(dir,folder)
      fs.mkdirSync(dataDir)
      const cfg={paths:{dataDir},persona:{characterId:'demo',ownerId:'owner'},channels:{onebot:{
        selfId:'2',ownerId:'10',sessionId:'fixture',revision:'test',enabled:true,paused:true,backfill:false,
        ownerWriter:'agent-soul',deliveryEnabled:false,legacyWriterStopped:true,readOwnerStore:true,allowOwnerContext:true}}}
      const {id,report}=stageOwner(cfg,old)
      assert.equal(report.facts,1)
      assert.equal(report.completed,1)
      cfg.channels.onebot.handoffId=id
      return {cfg,id,activate:()=>transitionOwner(cfg,old,id,'activate')}
    }
    return {stage,openWriter}
  }
  function host(m) {
    const db=new DatabaseSync(':memory:')
    db.exec('CREATE TABLE memory(id INTEGER PRIMARY KEY,kind,content,owner_id,importance,emotion,evidence,visibility,about,channel,channel_id,created_at)')
    m.installInsertHook(db)
    const stmt=db.prepare("INSERT INTO memory(id,kind,content,channel,channel_id) VALUES(?,'fact',?,'qq','private:10')")
    return {db,insert:id=>stmt.run(id,item.content)}
  }
  for(const label of ['M2','M3','beforeImmediate']) {
    const {dir,old,m,url}=await setup(label)
    const {stage,openWriter}=await migration(old,dir)
    const {db,insert}=host(m)
    const first=Promise.withResolvers(), retry=Promise.withResolvers()
    let calls=0
    intercept=async body=>{
      const n=++calls
      assert.equal(body.items[0].legacyId,2)
      assert.equal(body.source,n===1?'soul-mirror':'soul-mirror-replay')
      await (n===1 ? first.promise : retry.promise)
      if(label==='M3' && n===1)return new Response(null,{status:503})
      return send(old,body)
    }
    try {
      insert(2)
      if(label==='beforeImmediate')assert.equal(calls,0)
      else await until(()=>calls===1)
      assert.equal(bytes(old),0)
      assert.equal(oldCount(old),0)
      const pending=legacyStatus(old)
      assert.equal(pending.pending,1)
      assert.throws(()=>stopLegacy(old),/jobs unresolved/)
      assert.throws(()=>assertLegacyStopped(old),/not frozen/)
      const before=stage('before')
      assert.throws(before.activate,/legacy source not frozen/)
      assert.throws(()=>openWriter(before.cfg),/not active/)
      assert.equal(m.writeEnabled(),false)
      assert.throws(()=>insert(3),/admission closed/)
      assert.throws(()=>m.mirrorMemory(item),/admission closed/)
      assert.equal(db.prepare('SELECT count(*) n FROM memory').get().n,1)
      const hold=await m.flushQueue()
      assert.equal(hold.held,true)
      assert.equal(hold.pending,1)
      assert.equal(hold.left,null)
      first.resolve()
      await until(()=>legacyStatus(old).pending===0)
      const row={earlyActivationRejected:true,pendingAtStop:pending.pending,queueBytesAtStop:pending.queueBytes,closedBeforeResolution:true}
      if(label==='M3') {
        assert.equal(oldCount(old),0)
        row.after503=legacyStatus(old)
        assert(row.after503.queueBytes>0)
        assert.equal(JSON.parse(fs.readFileSync(old.queuePath,'utf8')).legacyId,2)
        assert.throws(()=>stopLegacy(old),/not drained/)
        assert.throws(before.activate,/legacy queue not drained/)
        process.env.FISH_SOUL_MEMORYD_WRITE='0'
        const off=await import(url+'?off')
        assert.equal(off.writeEnabled(),false)
        row.disabled=await off.flushQueue()
        assert.equal(row.disabled.left,1)
        assert.equal(calls,1)
        row.reopened=child('--child-reopen',dir)
        assert.equal(row.reopened.left,1)
        assert.equal(bytes(old),row.after503.queueBytes)
        process.env.FISH_SOUL_MEMORYD_WRITE='1'
        const replay=m.repairLegacyQueue()
        await until(()=>calls===2)
        assert.throws(()=>stopLegacy(old),/jobs unresolved/)
        assert.equal((await m.repairLegacyQueue()).held,true)
        retry.resolve()
        row.repair=await replay
        assert.equal(row.repair.flushed,1)
      }
      assert.equal(bytes(old),0)
      assert.equal(oldCount(old),1)
      const id=stopLegacy(old)
      assert.equal(assertLegacyStopped(old),id)
      assert.throws(before.activate,/source changed/)
      const after=stage('after')
      assert.equal(after.activate().state,'active')
      const writer=openWriter(after.cfg)
      try {
        const key=id=>JSON.stringify(['2','private','10',id])
        const event={input:key('77'),output:key('1077'),text:'我喜欢柔软的书签',at:Date.now()-1}
        row.newFacts=writer.save([event],'fixture',{items:[{kind:'fact',source:0,quote:event.text}]},()=>true).fact
        assert.equal(row.newFacts,1)
      } finally {writer.close()}
      assert.equal(child('--child-reopen',dir).left,0)
      assert.equal(calls,label==='M3'?2:1)
      cases[label]={...row,requests:calls,legacyRows:oldCount(old),frozen:legacyStatus(old)}
    } finally {first.resolve();retry.resolve();db.close()}
  }
  {
    const {old,m,url}=await setup('replay',JSON.stringify(item)+'\n')
    const other=await import(url+'?peer')
    const ack=Promise.withResolvers()
    let calls=0
    intercept=async body=>{calls++;await ack.promise;return send(old,body)}
    const pending=m.flushQueue()
    try {
      await until(()=>calls===1)
      assert.equal((await other.flushQueue()).held,true)
      assert.throws(()=>stopLegacy(old),/jobs unresolved/)
    } finally {ack.resolve()}
    const result=await pending
    assert.equal(result.flushed,1)
    assert.equal(calls,1)
    assert.equal(stopLegacy(old),assertLegacyStopped(old))
    cases.replay={calls,...result}
  }
  {
    const {old,m}=await setup('whitespace','  \n')
    assert.equal((await m.flushQueue()).left,1)
    assert.throws(()=>stopLegacy(old),/not drained/)
    cases.whitespaceRejected=true
  }
  {
    const {old,m}=await setup('unknown-receipt')
    let calls=0
    intercept=async body=>{
      calls++
      await send(old,body)
      return Response.json({ok:true}) // Committed, but the required counts and IDs are absent.
    }
    await m.mirrorMemory(item)
    await new Promise(resolve=>setTimeout(resolve,25))
    assert.equal(calls,1)
    assert.equal(oldCount(old),1)
    assert.equal(legacyStatus(old).queueItems,1)
    assert.throws(()=>stopLegacy(old),/not drained/)
    assert.equal((await m.flushQueue()).left,1)
    assert.equal(calls,1)
    cases.unknownReceipt={calls,legacyRows:oldCount(old),...legacyStatus(old)}
  }
  {
    const {old,m}=await setup('append-failed')
    const original=fs.appendFileSync
    intercept=async()=>new Response(null,{status:503})
    try {
      fs.appendFileSync=(path,...args)=>{
        if(path===old.queuePath)throw Error('simulated queue failure')
        return original(path,...args)
      }
      syncBuiltinESMExports()
      await m.mirrorMemory(item)
    } finally {fs.appendFileSync=original;syncBuiltinESMExports()}
    assert.equal(bytes(old),0)
    assert.equal(legacyStatus(old).failed,1)
    assert.throws(()=>stopLegacy(old),/jobs unresolved/)
    assert.equal((await m.flushQueue()).left,null)
    cases.appendFailure=legacyStatus(old)
  }
  {
    // No host ticket. The service has read its old snapshot and yielded for an embedding.
    const {old}=fixture('embedding',ddl)
    const db=new DatabaseSync(old.path)
    const barrier=Promise.withResolvers()
    let waiting=false
    try {
      const pending=ingest(db,{items:[item],embedder:{embed:async()=>{waiting=true;await barrier.promise;return null}}})
      assert(waiting)
      const id=stopLegacy(old)
      barrier.resolve()
      await assert.rejects(pending,/legacy writes frozen/)
      assert.equal(oldCount(old),0)
      assert.equal(assertLegacyStopped(old),id)
      cases.serviceAwait={legacyRows:oldCount(old),lateWriteRejected:true}
    } finally {barrier.resolve();db.close()}
  }
  assert.deepEqual(errors,[])
  read(mirrorName,mirrorSHA198)
  read(ingestName,ingestSHA198)
}
const originalFetch=globalThis.fetch
const oldEnv={HOME:process.env.HOME,USERPROFILE:process.env.USERPROFILE,DSH_HOME:process.env.DSH_HOME,FISH_SOUL_MEMORYD_WRITE:process.env.FISH_SOUL_MEMORYD_WRITE}
try {
  standalone()
  if(process.argv[2])await actual(resolve(process.argv[2]))
  else report.external='skipped; supply the pinned 138 delivery directory to exercise M2 and M3'
  console.log(JSON.stringify(report,null,2))
} finally {
  globalThis.fetch=originalFetch
  for(const [k,v] of Object.entries(oldEnv)) {
    if(v===undefined)delete process.env[k]
    else process.env[k]=v
  }
  guard(root)
  fs.rmSync(root,{recursive:true,force:true,maxRetries:4})
}
