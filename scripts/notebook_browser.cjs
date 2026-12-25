// Run inside dsh_host_test's admitted, loopback-only Cordis fixture.
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs')
const {DatabaseSync}=require('node:sqlite')
const {createHash,randomBytes}=require('node:crypto')

module.exports=async function checkNotebook({folder,fixture,dir,file,cfg,p,host,dispose,state,base}) {
  const load=name=>import(pathToFileURL(join(folder,'packages/core-memoryd/'+name+'.mjs')))
  const {openWriter,ownerLocation}=await load('owner-writer')
  const {inspectLegacyNotebookCandidates}=await load('legacy-notebook')
  const now=Date.now()-12000
  const spoken=now-86400000
  const day=new Date(spoken+480*60000).toISOString().slice(0,10)
  const quote='我把小风车放在窗台边了'
  const plan='周六去公园放风车'
  const diary='今天我看见一只小风车。 <img src=x onerror=alert(1)>'
  const impression='喜欢做纸模型，也愿意慢慢教人。'
  const hidden='这条未获同意的记录不应出现'
  const credential=randomBytes(32).toString('hex')
  const config=structuredClone(cfg)
  const dataDir=join(dir,'book-data')
  mkdirSync(dataDir)
  config.dataDir=dataDir
  const c=config.channels.onebot
  const n={enabled:true,readOwnerStore:true,legacyDbPath:join(dir,'copy.sqlite'),legacyReviewPath:join(dir,'check.json')}
  Object.assign(c,{allowedGroups:[],readOwnerStore:true,legacyWriterStopped:true,notebook:n})
  const admin={...config,paths:{dataDir},channels:{onebot:{...c,ownerWriter:'agent-soul'}}}
  const where=ownerLocation(admin), msg=id=>JSON.stringify([c.selfId,'private',c.ownerId,String(id)])
  const writer=openWriter(admin,()=>now)
  try {
    assert.equal(writer.save([{input:msg(9),output:msg(10),text:quote+'，'+plan,at:spoken}],'fixture',
      {items:[{source:0,kind:'fact',quote},{source:0,kind:'plan',quote:plan},{source:0,kind:'expression',quote}],
       mind:'这段合成对话与小风车有关。'},()=>true).fact,1)
  } finally {writer.close()}
  c.handoffId=admin.channels.onebot.handoffId='fixture-handoff'
  const db=new DatabaseSync(where.path)
  try {
    db.exec('CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY,binding TEXT,id TEXT,state TEXT)')
    db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active')").run(where.binding,c.handoffId)
  } finally {db.close()}
  const old=new DatabaseSync(n.legacyDbPath)
  try {
    old.exec("CREATE TABLE memory(id INTEGER PRIMARY KEY,character_id TEXT,owner_id TEXT,channel TEXT,channel_id TEXT,kind TEXT,content TEXT,created_at INTEGER,updated_at INTEGER,valid_to INTEGER,superseded_by INTEGER,status TEXT,visibility TEXT,about TEXT,invalid_kind TEXT);"+
      "CREATE TABLE person(canonical_id TEXT PRIMARY KEY,qq_uin TEXT,deleted_at INTEGER); CREATE TABLE kv(key TEXT PRIMARY KEY,value TEXT)")
    const add=old.prepare("INSERT INTO memory VALUES(?,'feiyu','self','self','','diary',?,?,?,NULL,NULL,'active','private',NULL,NULL)")
    add.run(1,day+' 的日记：'+diary,now,now)
    add.run(2,day+' 的日记：'+hidden,now,now)
    old.prepare("INSERT INTO person VALUES('synthetic-person',?,NULL)").run(c.ownerId)
    old.prepare("INSERT INTO kv VALUES('profile.user:synthetic-person',?)").run(JSON.stringify({text:impression,updatedAt:now}))
  } finally {old.close()}
  const review=inspectLegacyNotebookCandidates(admin)
  assert.equal(review.items.length,3)
  for (const r of review.items) Object.assign(r,r.id==='diary:2'?{selected:false}:
    {selected:true,ownerChecked:true,privacyChecked:true,revocationChecked:true,dateChecked:true})
  writeFileSync(n.legacyReviewPath,JSON.stringify(review))
  n.legacyReviewSha256=createHash('sha256').update(readFileSync(n.legacyReviewPath)).digest('hex')
  await dispose()
  process.env.AGENT_SOUL_NOTEBOOK_KEY=credential
  writeFileSync(file,JSON.stringify(config))
  await host()
  const status=await (await state()).json()
  assert.equal(status.notebook,true,status.issue)
  assert.equal(status.notebookImpact,true)
  assert.equal(status.checks.memory,'reader')
  assert.equal(status.delivery,false)
  assert.equal((await fetch(base+'/api/agent-soul-runtime/notebook',{method:'POST'})).status,401)
  const post='**/api/agent-soul-runtime/notebook'
  let requests=0
  p.on('request',req=>{if(req.url().endsWith('/notebook'))requests++})
  await p.goto(base)
  const link=p.locator('[data-act=notebook]')
  const book=p.locator('dialog.as-book[open]')
  const press=act=>book.locator('[data-book='+act+']').click()
  const tab=t=>book.locator('[data-tab='+t+']').click()
  const unlock=async value=>{
    await book.locator('input[type=password]').fill(value)
    const response=p.waitForResponse(r=>r.url().endsWith('/notebook'))
    await book.locator('[type=submit]').click()
    return response
  }
  const clean=async()=>{
    const visible=await p.content()
    for (const secret of [credential,quote,diary,impression,hidden]) assert(!visible.includes(secret))
    assert.equal(await p.locator('.book-entry').count(),0)
  }
  // Older runtimes still serve a v1 notebook without references or preview controls.
  const oldState={...status}
  delete oldState.notebookImpact
  const statusPath='**/api/agent-soul-runtime/status'
  const legacyStatus=route=>route.fulfill({json:oldState})
  await p.route(statusPath,legacyStatus)
  await p.reload()
  await link.click()
  const classic=await unlock(credential)
  assert.deepEqual(Object.keys(classic.request().postDataJSON()).sort(),['key','revision'])
  const oldView=await classic.json()
  assert.equal(oldView.schema,1)
  assert(!('ref' in oldView.memories[0]))
  await book.locator('.book-quote').waitFor()
  assert.equal(await book.locator('.book-preview').count(),0)
  await press('close')
  await p.unroute(statusPath,legacyStatus)
  await p.reload()
  requests=0
  await p.clock.install()
  await link.click()
  await clean()
  assert.equal(requests,0)
  assert.equal((await unlock('incorrect')).status(),403)
  await book.locator('input:enabled').waitFor()
  await clean()
  const response=await unlock(credential)
  assert.equal(response.status(),200)
  assert.equal(response.headers()['cache-control'],'no-store')
  const raw=await response.text()
  for(const secret of [credential,'synthetic-person',where.binding,hidden,n.legacyReviewPath])assert(!raw.includes(secret))
  assert.equal(await book.locator('.book-diary p').textContent(),diary)
  assert.equal(await book.locator('img,script,a').count(),0)
  assert.equal(await book.locator('input[type=date]').inputValue(),day)
  assert.equal(await book.locator('.book-quote p').textContent(),quote)
  const index=JSON.parse(raw)
  assert.equal(index.schema,2)
  const ref=index.memories[0].ref
  assert.match(ref,/^[0-9a-f]{64}$/)
  const inspect=()=>book.locator('.book-preview').click()
  const result=p.waitForResponse(r=>r.url().endsWith('/notebook/impact'))
  await inspect()
  const response2=await result
  assert.equal(response2.status(),200)
  assert.equal(response2.headers()['cache-control'],'no-store')
  assert.deepEqual(Object.keys(response2.request().postDataJSON()).sort(),['key','ref','revision'])
  const details=await response2.text()
  for(const secret of [quote,diary,impression,credential,hidden,plan,where.binding,'synthetic-person'])assert(!details.includes(secret))
  assert.equal(JSON.parse(details).ref,ref)
  await book.locator('.effect-grid').waitFor()
  assert.deepEqual(await book.locator('[data-count]').allTextContents(),['1','3','1','0','1','1'])
  assert.match(await book.locator('.effect-manual').innerText(),/1 篇日记、1 条人物印象/)
  assert(!(await p.content()).includes(ref))
  await book.locator('[data-mode=correct]').click()
  assert.match(await book.locator('.effect-note').innerText(),/逐项核对/)
  await press('back')
  assert.equal(await book.locator('input[type=date]').inputValue(),day)
  await tab('people')
  assert.equal(await book.locator('.book-profile p').textContent(),impression)
  await tab('sources')
  // Returning to the list must invalidate an in-flight impact reply.
  {
    let complete,release,settle
    const started=new Promise(ok=>complete=ok), gate=new Promise(ok=>release=ok), ended=new Promise(ok=>settle=ok)
    const path=post+'/impact'
    const hold=async route=>{
      const r=await route.fetch()
      complete()
      await gate
      await route.fulfill({response:r}).catch(()=>{})
      settle()
    }
    await p.route(path,hold)
    try {
      await inspect()
      await Promise.race([started,new Promise((_,fail)=>setTimeout(()=>fail(Error('missing impact request')),6000).unref())])
      await press('back')
    } finally {release();await p.unroute(path,hold)}
    await ended
    await book.locator('[data-day]').waitFor()
    assert.equal(await book.locator('.effect-grid,.book-selected').count(),0)
  }
  await book.locator('[data-day]').click()
  await press('today')
  await book.locator('.book-empty').waitFor()
  assert.equal(await book.locator('.book-entry').count(),0)
  await book.locator('select').selectOption(day)
  await book.locator('.book-diary').waitFor()
  await p.screenshot({path:join(fixture,'notebook-wide.png')})
  await inspect()
  await book.locator('.effect-grid').waitFor()
  const revoke=openWriter(admin)
  try {assert(revoke.revokeMessage(msg(9)))} finally {revoke.close()}
  await book.locator('input[type=password]').waitFor({timeout:11000})
  await clean()
  assert.equal(await book.locator('.effect-grid,.book-selected').count(),0)
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  assert.equal(await book.locator('.book-quote').count(),0)
  assert.equal(await book.locator('.book-diary p').textContent(),diary)
  await tab('sources')
  await book.locator('.book-empty').waitFor()
  await press('lock')
  await clean()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  await p.keyboard.press('Escape')
  await clean()
  await link.click()
  // Even an otherwise valid late response must not resurrect a closed dialog.
  let complete, release
  const began=new Promise(ok=>complete=ok), gate=new Promise(ok=>release=ok)
  const hold=async route=>{
    const r=await route.fetch()
    complete()
    await gate
    await route.fulfill({response:r}).catch(()=>{})
  }
  await p.route(post,hold)
  await book.locator('input[type=password]').fill(credential)
  await book.locator('[type=submit]').click()
  await Promise.race([began,new Promise((_,fail)=>setTimeout(()=>fail(Error("missing request")),6000).unref())])
  await press('close')
  release()
  await p.unroute(post,hold)
  await clean()
  await link.click()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
  await clean()
  await link.click()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  await p.clock.fastForward(91000)
  await book.locator('[role=alert]').filter({hasText:'已自动锁定'}).waitFor()
  await clean()
  await press('close')
  // A changed review must clear already displayed records, even if the owner DB is intact.
  await link.click()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  writeFileSync(n.legacyReviewPath,'{}')
  await press('reload')
  await book.locator('[role=alert]').filter({hasText:'已变化'}).waitFor()
  await clean()
  assert.equal(await p.evaluate(()=>window.shutdown()),0)
  assert.deepEqual(await p.evaluate(()=>[Object.entries(localStorage),Object.entries(sessionStorage)]),[[['agent-soul.cover.v1','portrait']],[]])
  console.log('PASS notebook in real DSH, reviewed diary and profile, v1 compatibility, impact counts, escaped text, lock on withdrawal, lock, late reply, stale review and unmount')
}
