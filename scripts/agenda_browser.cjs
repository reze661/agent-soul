// Packaged runtime with one synthetic plan, a real correction and no bridge.
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {randomBytes}=require('node:crypto')
const {DatabaseSync}=require('node:sqlite')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {createServer}=require('node:http')
module.exports=async function checkAgenda({folder,fixture,dir,file,cfg,p,host,dispose,state,base}) {
  await dispose()
  const load=name=>import(pathToFileURL(join(folder,'packages/core-memoryd',name+'.mjs')))
  const {openWriter,ownerLocation}=await load('owner-writer')
  const config=structuredClone(cfg), c=config.channels.onebot
  const dataDir=join(dir,'agenda-data')
  mkdirSync(dataDir)
  config.dataDir=dataDir
  Object.assign(c,{allowedGroups:[],legacyWriterStopped:true,ownerWriter:'agent-soul',readOwnerStore:true,
    allowReflection:true,deliveryEnabled:true,sendUrlEnv:'FIXTURE_AGENDA_BRIDGE',handoffId:''})
  Object.assign(c.notebook,{enabled:true,readOwnerStore:true,allowCorrections:true,readPlans:true,
    allowPlanReview:true,allowForgetting:true})
  const admin={...config,paths:{dataDir}}, where=ownerLocation(admin)
  const original='我周六中午去吃火锅', update='我周日中午去吃火锅', sibling='我在画一只小蓝鲸'
  const linked='窗边有一盆薄荷'
  const at=Date.now()-12000
  const msg=id=>JSON.stringify([c.selfId,'private',c.ownerId,String(id)])
  const seed=openWriter(admin,()=>at)
  try {
    const saved=seed.save([original+'，'+linked,sibling].map((text,i)=>({input:msg(21+i*2),output:msg(22+i*2),at,text})),'fixture',
      {items:[{kind:'fact',source:0,quote:original},{kind:'plan',source:0,quote:original,dueAt:at+3600000},
        {kind:'fact',source:0,quote:linked},{kind:'fact',source:1,quote:sibling}]},()=>true)
    assert.equal(saved.fact,3);assert.equal(saved.plan,1)
  } finally {seed.close()}
  c.handoffId='agenda-browser-fixture'
  const db=new DatabaseSync(where.path)
  const random=()=>randomBytes(32).toString('hex')
  const key=random(),secret=random(),forget=random()
  const api=base+'/api/agent-soul-runtime/notebook'
  const book=p.locator('dialog.as-book[open]'), workspace=p.locator('.as-workspace[aria-busy=false]')
  const inspect=async(text=original)=>{
    await book.locator('.book-quote').filter({hasText:text}).locator('.book-preview').click()
    await book.locator('[data-count=plans]').waitFor()
    assert.equal(await book.locator('[data-count=plans]').innerText(),'1')
    assert((await book.locator('.agenda-card').innerText()).includes(original))
  }
  const checkRelated=async parent=>{
    const row=parent.locator('.effect-related')
    assert.equal(await row.locator('p').textContent(),original)
    assert.equal(await row.locator('.book-correction span').textContent(),update)
    assert.match(await row.locator('.book-correction small').textContent(),/人工纠正 · 待核实 · \d{4}-\d\d-\d\d \d\d:\d\d/)
  }
  const unlock=async()=>{
    await book.locator('form:not(.draft-confirm) input[type=password]').fill(key)
    await book.locator('form:not(.draft-confirm) [type=submit]').click()
  }
  const enter=async()=>{
    await p.goto(base)
    await workspace.locator('[data-open-book=sources]:visible:enabled').first().click()
    await unlock()
    await book.locator('.book-quote').first().waitFor()
  }
  const escaped=[],writes=[]
  const watch=req=>{
    const url=decodeURIComponent(req.url()), body=req.postData()||''
    if ([key,secret,forget,original,update,sibling].some(word=>url.includes(word))) escaped.push('url')
    if (url===api+'/action/apply') writes.push(req.postDataJSON().action)
    if (![api+'/action/apply',api+'/correction/apply'].includes(url) && [secret,forget,original,update,sibling].some(word=>body.includes(word))) escaped.push('body')
  }
  const decision=book.locator('.book-decision')
  const submit=book.locator('[data-book=apply-decision]')
  const review=async()=>{
    await decision.locator('> .confirm-check input').check()
    await decision.locator('[data-book=review-decision]').click()
    await decision.locator('input[type=password]').waitFor()
    assert(await submit.isDisabled())
  }
  const sign=async(token,code=200)=>{
    await decision.locator('input[type=password]').fill(token)
    assert(await submit.isDisabled())
    await decision.locator('.decision-confirm [type=checkbox]').check()
    const done=p.waitForResponse(r=>r.url()===api+'/action/apply')
    await submit.click()
    const r=await done
    assert.equal(r.status(),code)
    if(code===200) await book.locator('.agenda-feedback').waitFor()
  }
  const shot=async name=>{
    assert(await book.evaluate(b=>[b,...b.querySelectorAll('.book-paper,.book-decision,.agenda-card,.draft-confirm')].every(
      el=>el.scrollWidth<=el.clientWidth+1)),'horizontal overflow in '+name)
    await p.mouse.move(0,0)
    await p.screenshot({path:join(fixture,name+'.png')})
  }
  let outbound=0
  const sink=createServer((req,res)=>{outbound++;res.writeHead(503).end()})
  try {
    db.exec('CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY,binding TEXT,id TEXT,state TEXT)')
    db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active')").run(where.binding,c.handoffId)
    await new Promise((accept,reject)=>sink.once('error',reject).listen(0,'127.0.0.1',accept))
    const endpoint='http://127.0.0.1:'+sink.address().port
    config.llm={baseURL:endpoint,model:'fixture',apiKeyEnv:'FIXTURE_AGENDA_MODEL'}
    Object.assign(process.env,{AGENT_SOUL_NOTEBOOK_KEY:key,AGENT_SOUL_CORRECTION_KEY:secret,AGENT_SOUL_FORGET_KEY:forget,
      FIXTURE_AGENDA_BRIDGE:endpoint,FIXTURE_AGENDA_MODEL:random()})
    writeFileSync(file,JSON.stringify(config))
    await host()
    const active=await (await state()).json()
    assert(active.notebookReview && active.notebookForget && active.notebookPlans,active.issue)
    p.on('request',watch)
    await p.setViewportSize({width:1250,height:910})
    await p.goto(base)
    await workspace.locator('.ws-cover [data-open-book=journal]').click()
    await unlock()
    await workspace.locator('[data-journal=lock]').waitFor()
    assert.equal((await workspace.locator('.ws-content').innerText()).split(original).length-1,1)
    assert((await workspace.locator('.ws-trace').filter({hasText:original}).count())<=1)
    await p.screenshot({path:join(fixture,'journal-home.png')})
    await workspace.locator('.ws-tile[data-open-book=agenda]').click()
    await book.locator('.agenda-card:focus').waitFor()
    assert.equal(await workspace.locator('[data-journal=lock]').count(),0)
    await book.locator('[data-book=close]').click()
    await enter()
    await inspect()
    await book.locator('[data-mode=correct]').click()
    await book.locator('[data-book=draft]').click()
    await book.locator('.book-draft textarea').fill(update)
    for(const el of await book.locator('.draft-checks input').all()) await el.check()
    await book.locator('[data-book=recheck]').click()
    await book.locator('.draft-confirm [type=password]').fill(secret)
    await book.locator('.draft-confirm [type=checkbox]').check()
    await book.locator('[data-book=apply]').click()
    await book.locator('.book-correction').waitFor()
    await book.locator('[data-tab=agenda]').click()
    await book.locator('.agenda-held').waitFor()
    await shot('agenda-held')
    await book.locator('[data-plan=move]').click()
    const date=decision.locator('.decision-time')
    const dateAt=new Date(Date.now()+8*3600000)
    const sunday=Date.UTC(dateAt.getUTCFullYear(),dateAt.getUTCMonth(),dateAt.getUTCDate()+7-dateAt.getUTCDay(),12)
    const time=new Date(sunday).toISOString().slice(0,16)
    await date.fill(new Date(sunday+86400000).toISOString().slice(0,16))
    await decision.locator('> .confirm-check input').check()
    assert(await decision.locator('[data-book=review-decision]').isDisabled())
    assert.match(await decision.innerText(),/星期或时段与新说法不符/)
    await date.fill(time)
    await review()
    await decision.locator('input[type=password]').fill(secret)
    await date.fill(new Date(sunday+3600000).toISOString().slice(0,16))
    assert.equal(await submit.count(),0)
    await date.fill(time)
    await review()
    await shot('agenda-move')
    await sign(secret)
    await book.locator('.agenda-moved').waitFor()
    assert.equal(await book.locator('.agenda-title').textContent(),update)
    assert.equal(db.prepare('SELECT title FROM open_loops').get().title,original)
    await book.locator('[data-book=close]').click()
    await workspace.locator('[data-nav=daily]').click()
    await workspace.locator('[data-sub="4"]').click()
    await workspace.locator('[data-open-book=agenda]').click()
    await unlock()
    await book.locator('.agenda-moved').waitFor()
    await p.setViewportSize({width:320,height:740})
    await shot('agenda-mobile')
    await book.locator('[data-plan=pause]').click()
    await review()
    await sign(secret)
    await book.locator('.agenda-held').waitFor()
    await book.locator('[data-tab=sources]').click()
    // Start with the *other* fact in the message. Its sibling's correction
    // will also be removed and must remain visible during both review steps.
    await inspect(linked)
    await checkRelated(book)
    await book.locator('[data-mode=correct]').click()
    await book.locator('[data-book=draft]').click()
    assert.equal(await book.locator('.draft-checks .book-correction span').textContent(),update)
    await book.locator('[data-book=discard]').click()
    await book.locator('[data-mode=forget]').click()
    await book.locator('[data-book=forget-source]').click()
    await checkRelated(decision)
    await decision.locator('.effect-related').scrollIntoViewIfNeeded()
    await shot('agenda-related-mobile')
    await review()
    await checkRelated(decision)
    assert.deepEqual(await decision.locator('.decision-confirm .forget-edits p').allTextContents(),[update])
    await decision.locator('input[type=password]').fill(forget)
    await book.locator('[data-book=return-decision]').click()
    assert.equal(await decision.count(),0)
    await checkRelated(book)
    assert.equal(db.prepare('SELECT content FROM owner_corrections').get().content,update)
    assert.equal(db.prepare('SELECT count(*) n FROM owner_revoked').get().n,0)
    await book.locator('[data-book=forget-source]').click()
    await review()
    await sign(secret,403)
    await book.locator('form:not(.draft-confirm) [type=password]').waitFor()
    assert.equal(db.prepare('SELECT count(*) n FROM owner_revoked').get().n,0)
    await p.setViewportSize({width:1250,height:910})
    await enter();await inspect(linked)
    await checkRelated(book)
    await book.locator('[data-book=forget-source]').click()
    await checkRelated(decision)
    await decision.locator('.effect-related').scrollIntoViewIfNeeded()
    await shot('agenda-related')
    await review()
    await checkRelated(decision)
    assert.match(await decision.locator('.forget-edits strong').innerText(),/1 条人工纠正/)
    assert.deepEqual(await decision.locator('.forget-edits p').allTextContents(),[update])
    await shot('agenda-forget')
    await sign(forget)
    assert.deepEqual(await book.locator('.book-quote > p').allTextContents(),[sibling])
    assert.equal(db.prepare('SELECT count(*) n FROM owner_revoked').get().n,1)
    assert.equal(db.prepare('SELECT count(*) n FROM owner_plan_reviews').get().n,0)
    assert.equal(db.prepare('SELECT count(*) n FROM owner_corrections').get().n,0)
    await book.locator('[data-tab=agenda]').click()
    await book.locator('.book-empty').filter({hasText:'目前没有'}).waitFor()
    await book.locator('[data-book=lock]').click()
    assert(await p.evaluate(terms=>terms.every(t=>![document.documentElement.innerHTML,
      JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)])].some(v=>v.includes(t))),
      [key,secret,forget,sibling,original,update,linked]))
    await book.locator('[data-book=close]').click()
    await workspace.locator('.ws-cover [data-open-book=journal]').click()
    await unlock()
    await workspace.locator('[data-journal=lock]').waitFor()
    const home=await workspace.locator('.ws-content').innerText()
    assert(home.includes(sibling) && !home.includes(original) && !home.includes(update) && !home.includes(linked))
    assert.equal(await workspace.locator('.trace-plan').count(),0)
    await p.keyboard.press('Escape')
    assert(!(await workspace.locator('.ws-content').innerText()).includes(sibling))
    assert.deepEqual(escaped,[])
    assert.deepEqual(writes,['move','pause','forget','forget'])
    assert.equal(outbound,0)
    assert.equal(await p.evaluate(()=>window.shutdown()),0)
    console.log('PASS real isolated UI: correction → paused schedule → move, edit invalidation, mobile pause, abandon, wrong key and source-only forgetting')
  } finally {
    p.off('request',watch)
    await dispose();db.close()
    if (sink.listening) await new Promise(ok=>sink.close(ok))
    delete process.env.AGENT_SOUL_FORGET_KEY
  }
}
