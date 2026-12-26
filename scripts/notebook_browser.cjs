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
  const proposed='风车移到了向阳的书架上'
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
  const leaked=[]
  const observe=req=>{
    if(req.url().startsWith(base+'/api/agent-soul-runtime/notebook'))requests++
    const payload=decodeURIComponent(req.url())+' '+(req.postData()||'')
    if(['小风车','窗台边','未获同意','纸模型',proposed].some(word=>payload.includes(word)))leaked.push(req.method())
    if(req.url().startsWith(base+'/api/agent-soul-runtime/notebook/correction')){
      // Only opaque references may travel to the server, including during the background refresh.
      const body=req.postDataJSON()
      const fields=Object.keys(body).sort().join(',')
      if(req.method()!=='POST' || !req.url().endsWith('/notebook/correction') ||
         !['key,ref,revision','digest,key,ref,revision'].includes(fields) ||
         body.key!==credential || body.revision!==status.revision || !/^[0-9a-f]{64}$/.test(body.ref) ||
         ('digest' in body && !/^[0-9a-f]{64}$/.test(body.digest)))leaked.push('unexpected correction payload')
    }
  }
  p.on('request',observe)
  const workspace=p.locator('.as-workspace[aria-busy=false]')
  const book=p.locator('dialog.as-book[open]')
  const search=book.locator('input.book-search')
  const hits=book.locator('.book-results .book-hit')
  async function openBook(section='diary'){
    const before=requests
    await workspace.locator('[data-open-book="'+section+'"]:visible:enabled').first().click()
    await book.locator('input[type=password]:enabled').waitFor()
    assert.equal(await book.locator('.book-search,.book-entry').count(),0)
    assert.equal(requests,before)
  }
  const press=act=>book.locator('[data-book='+act+']').click()
  const tab=t=>book.locator('[data-tab='+t+']').click()
  const unlock=async value=>{
    await book.locator('input[type=password]').fill(value)
    const response=p.waitForResponse(r=>r.url().endsWith('/notebook'))
    await book.locator('[type=submit]').click()
    return response
  }
  const clean=async()=>{
    const cleared=await p.evaluate(secrets=>{
      const contents=document.querySelector('#app').textContent
      const fields=Array.from(document.querySelectorAll('input,textarea'),el=>el.value)
      return secrets.every(s=>!contents.includes(s)&&!fields.some(value=>value.includes(s)))
    },[credential,quote,diary,impression,hidden,proposed,'小风车','窗台边','纸模型'])
    assert(cleared)
    assert.equal(await p.locator('.book-entry,.book-search,.book-results,.book-hit,.book-draft,.draft-status').count(),0)
  }
  // Older runtimes still serve a v1 notebook without references or preview controls.
  const oldState={...status,version:157}
  delete oldState.notebookImpact
  delete oldState.notebookCorrection
  delete oldState.notebookApply
  delete oldState.notebookConfirm
  const statusPath='**/api/agent-soul-runtime/status'
  const legacyStatus=route=>route.fulfill({json:oldState})
  await p.route(statusPath,legacyStatus)
  await p.goto(base)
  await openBook()
  const classic=await unlock(credential)
  assert.deepEqual(Object.keys(classic.request().postDataJSON()).sort(),['key','revision'])
  const oldView=await classic.json()
  assert.equal(oldView.schema,1)
  assert(!('ref' in oldView.memories[0]))
  await book.locator('.book-quote').waitFor()
  assert.equal(await book.locator('.book-preview').count(),0)
  await tab('search')
  await search.fill('窗台边')
  await book.locator('.book-hit.book-quote').waitFor()
  assert.equal(await book.locator('.book-preview').count(),0)
  await press('close')
  await p.unroute(statusPath,legacyStatus)
  await p.reload()
  requests=0
  await p.clock.install()
  await workspace.waitFor()
  await clean()
  assert.equal(requests,0)
  const journal=workspace.locator('[data-journal=lock]')
  const history=workspace.locator('.ws-timeline')
  const unlockJournal=async()=>{
    await openBook('journal')
    assert.equal((await unlock(credential)).status(),200)
    await journal.waitFor()
    assert.equal(await book.count(),0)
    assert.equal(await workspace.locator('.ws-content [data-module]').count(),0)
    const web=await workspace.locator('.ws-content').innerText()
    for (const secret of [hidden,plan,credential,where.binding]) assert(!web.includes(secret))
  }
  await openBook('journal')
  assert.equal((await unlock('incorrect')).status(),403)
  await book.locator('input[type=password]:enabled').waitFor()
  await clean()
  await press('close')
  await unlockJournal()
  assert.equal(await workspace.locator('.ws-duo .ws-trace').count(),0)
  assert.match(await workspace.locator('.ws-duo').innerText(),/没有可展示/)
  assert((await workspace.locator('.ws-tiles').innerText()).includes(impression))
  await workspace.locator('.ws-duo [data-go="daily:2"]').click()
  await workspace.locator('.ws-calendar [data-show-day="'+day+'"]').first().click()
  await history.locator('.trace-diary').waitFor()
  assert.equal(await history.locator('img').count(),0)
  assert((await history.textContent()).includes(diary))
  assert((await history.textContent()).includes(quote))
  assert(!(await history.textContent()).includes(hidden))
  assert(!(await history.textContent()).includes(plan))
  await p.screenshot({path:join(fixture,'journal-history.png')})
  await history.locator('.trace-quote').click()
  await book.locator('.book-quote:focus').waitFor()
  assert.equal(await journal.count(),0)
  assert(!(await workspace.locator('.ws-content').textContent()).includes(quote))
  await press('close');await clean()
  await workspace.locator('[data-go="home:1"]').click()
  await unlockJournal()
  await workspace.locator('.ws-recent [data-go="memory:1"]').click()
  await clean()
  await workspace.locator('[data-nav=home]').click()
  await unlockJournal()
  await journal.click()
  await clean()
  await unlockJournal()
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
  await clean()
  await unlockJournal()
  await p.clock.fastForward(91000)
  await journal.waitFor({state:'detached'})
  await clean()
  await unlockJournal()
  await p.clock.fastForward(60000)
  await workspace.locator('.ws-tile[data-open-book=people]').click()
  await book.locator('.book-profile').waitFor()
  await p.clock.fastForward(31000)
  await book.locator('[role=alert]').filter({hasText:'已自动锁定'}).waitFor()
  await clean()
  await press('close')
  // Previous-day correction. The heading "你说过" needs verbatim evidence,
  // even when the same row also has a more recent manual assertion.
  const withCorrection=async route=>{
    const records=await (await route.fetch()).json()
    assert.equal(records.memories.length,1)
    records.memories[0].correction={at:spoken+1000,text:proposed}
    await route.fulfill({json:records})
  }
  await p.route(post,withCorrection)
  try {
    await unlockJournal()
    const sourceTile=workspace.locator('.ws-tile[data-open-book=sources]')
    assert.equal(await sourceTile.locator('strong').textContent(),quote)
    assert.match(await sourceTile.locator('small').textContent(),/原话.*纠正/)
    assert(!(await sourceTile.innerText()).includes(proposed))
    await sourceTile.screenshot({path:join(fixture,'journal-original.png')})
    await sourceTile.click()
    await book.locator('.book-quote:focus').waitFor()
    assert.equal(await book.locator('.book-quote > p').textContent(),quote)
    assert.equal(await book.locator('.book-correction span').textContent(),proposed)
    await press('close');await clean()
  } finally {await p.unroute(post,withCorrection)}
  const simulated=async route=>{
    const response=await route.fetch()
    const records=await response.json()
    await route.fulfill({json:{...records,memories:[],people:[],diary:[]}})
  }
  await unlockJournal()
  await p.route(post,simulated)
  try {
    await p.clock.fastForward(5100)
    await workspace.locator('.ws-tiles').filter({hasText:'没有可核验的原话'}).waitFor()
    await clean()
    await journal.click()
  } finally {await p.unroute(post,simulated)}
  console.log('PASS opt-in daybook, hidden group and unapproved entries, literal markup, exact source, navigation, revocation and shared 90 s lifetime')
  for(const [section,selector,text] of [['sources','.book-quote p',quote],['people','.book-profile p',impression]]){
    await openBook(section)
    assert.equal((await unlock(credential)).status(),200)
    assert.equal(await book.locator('[data-tab][aria-pressed=true]').getAttribute('data-tab'),section)
    assert.equal(await book.locator(selector).textContent(),text)
    await press('close')
    await clean()
  }
  await openBook('search')
  assert.equal((await unlock('incorrect')).status(),403)
  await book.locator('input[type=password]:enabled').waitFor()
  await clean()
  assert.equal((await unlock(credential)).status(),200)
  await search.waitFor()
  assert.equal(await book.locator('[data-tab][aria-pressed=true]').getAttribute('data-tab'),'search')
  assert.equal(await search.inputValue(),'')
  assert.equal(await hits.count(),0)
  const beforeSearch=requests
  await search.fill('小风车')
  assert.equal(await hits.count(),2)
  assert((await book.locator('.book-hit.book-diary').innerText()).includes(diary))
  assert((await book.locator('.book-hit.book-quote').innerText()).includes(quote))
  assert.equal(await book.locator('img,script,a').count(),0)
  await book.locator('.book-hit.book-diary [data-day]').click()
  assert.equal(await book.locator('input[type=date]').inputValue(),day)
  await tab('search')
  await search.fill('未获同意')
  assert.equal(await hits.count(),0)
  await search.fill('纸模型')
  assert.equal(await hits.count(),1)
  await book.locator('.book-hit [data-book=profile]').click()
  assert.equal(await book.locator('.book-profile p').textContent(),impression)
  await tab('search')
  await search.fill('窗台边')
  assert.equal(await hits.count(),1)
  await press('clear-search')
  assert.equal(await search.inputValue(),'')
  assert.equal(await hits.count(),0)
  assert.equal(requests,beforeSearch)
  await search.fill('小风车')
  await press('close')
  await clean()
  await openBook()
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
  const draft=book.locator('.book-draft')
  const recheck=book.locator('[data-book=recheck]')
  const correctionResponse=checking=>p.waitForResponse(r=>r.url().endsWith('/notebook/correction') &&
    Object.hasOwn(r.request().postDataJSON(),'digest')===checking)
  async function prepareDraft(){
    await book.locator('[data-mode=correct]').click()
    assert.match(await book.locator('.effect-note').innerText(),/逐项核对/)
    const started=correctionResponse(false)
    await press('draft')
    const received=await started
    assert.equal(received.status(),200)
    assert.equal(received.headers()['cache-control'],'no-store')
    assert.equal(received.request().postDataJSON().ref,ref)
    const fields=draft.locator('input[type=checkbox]')
    const editor=draft.locator('textarea')
    await editor.waitFor()
    assert(await recheck.isDisabled())
    assert.equal(await draft.locator('input:checked').count(),0)
    await editor.fill(proposed)
    const count=await fields.count()
    assert(count>=2)
    for(let i=0;i<count;i++){
      assert(await recheck.isDisabled())
      await fields.nth(i).check()
    }
    assert(await recheck.isEnabled())
    assert(!(await p.content()).includes(ref))
    assert(!(await p.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]))).includes(proposed))
    return (await received.json()).digest
  }
  const digest=await prepareDraft()
  assert.match(digest,/^[0-9a-f]{64}$/)
  const checked=correctionResponse(true)
  await press('recheck')
  const verified=await checked
  assert.equal(verified.status(),200)
  assert.equal(verified.request().postDataJSON().digest,digest)
  await book.locator('.draft-status').filter({hasText:'未写入'}).waitFor()
  assert.equal(await book.locator('.draft-confirm,[data-book=apply]').count(),0)
  assert(!(await p.content()).includes(digest))
  await press('lock')
  await clean()
  assert.equal((await unlock(credential)).status(),200)
  assert.equal(await book.locator('.book-quote p').textContent(),quote)
  await inspect()
  await book.locator('.effect-grid').waitFor()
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
  await tab('search')
  assert.equal(await search.inputValue(),'')
  await search.fill('窗台边')
  await book.locator('.book-hit .book-preview').click()
  await book.locator('.effect-grid').waitFor()
  // Revocation while editing must erase both the original quote and its unsent draft.
  await prepareDraft()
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
  await tab('search')
  assert.equal(await search.inputValue(),'')
  await search.fill('窗台边')
  assert.equal(await hits.count(),0)
  await search.fill('小风车')
  assert.equal(await hits.count(),1)
  assert.equal(await book.locator('.book-hit.book-diary').count(),1)
  await press('lock')
  await clean()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  await p.keyboard.press('Escape')
  await clean()
  await openBook()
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
  await openBook()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
  await clean()
  await openBook()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  await p.clock.fastForward(91000)
  await book.locator('[role=alert]').filter({hasText:'已自动锁定'}).waitFor()
  await clean()
  await press('close')
  // A changed review must clear already displayed records, even if the owner DB is intact.
  await openBook()
  assert.equal((await unlock(credential)).status(),200)
  await book.locator('.book-diary').waitFor()
  writeFileSync(n.legacyReviewPath,'{}')
  await press('reload')
  await book.locator('[role=alert]').filter({hasText:'已变化'}).waitFor()
  await clean()
  assert.equal(await p.evaluate(()=>window.shutdown()),0)
  assert.deepEqual(await p.evaluate(()=>[Object.entries(localStorage),Object.entries(sessionStorage)]),[[['agent-soul.cover.v1','portrait']],[]])
  p.off('request',observe)
  assert.deepEqual(leaked,[])
  console.log('PASS correction draft stays local, explicit checks, authenticated recheck, lock and withdrawal cleanup')
  console.log('PASS DSH home shortcuts, local authorized search and navigation, v1 and v2, impact counts, escaped text, withdrawal lock, late reply, stale review and unmount')
}
