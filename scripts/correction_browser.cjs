// Run last in dsh_host_test. The real web host and the packaged writer share
// only this disposable database. No adapter events or model calls are needed.
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {createHash,randomBytes}=require('node:crypto')
const {DatabaseSync}=require('node:sqlite')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {createServer}=require('node:http')

module.exports=async function checkCorrection({folder,fixture,dir,file,cfg,p,host,dispose,state,base}) {
  const {openWriter,ownerLocation}=await import(pathToFileURL(join(folder,'packages/core-memoryd/owner-writer.mjs')))
  const config=structuredClone(cfg), c=config.channels.onebot
  const dataDir=join(dir,'correction-data')
  mkdirSync(dataDir)
  config.dataDir=dataDir
  Object.assign(c,{allowedGroups:[],legacyWriterStopped:true,ownerWriter:'agent-soul',readOwnerStore:true,
    allowReflection:true,deliveryEnabled:true,sendUrlEnv:'FIXTURE_CORRECTION_BRIDGE',handoffId:''})
  Object.assign(c.notebook,{enabled:true,readOwnerStore:true,allowCorrections:true})
  const admin={...config,paths:{dataDir}}, where=ownerLocation(admin)
  const quote='我在窗边种了一盆薄荷', plan='周六去花市买花盆'
  const replacement='窗边那盆是柠檬香蜂草', edit='窗边那盆是柠檬香蜂草，刚长了新叶'
  const at=Date.now()-12000
  const msg=id=>JSON.stringify([c.selfId,'private',c.ownerId,String(id)])
  const seed=openWriter(admin,()=>at)
  try {
    const saved=seed.save([{input:msg(21),output:msg(22),at,text:quote+'，'+plan}],'fixture',
      {items:[{kind:'fact',source:0,quote},{kind:'plan',source:0,quote:plan}]},()=>true)
    assert.equal(saved.fact,1)
    assert.equal(saved.plan,1)
  } finally {seed.close()}
  c.handoffId='correction-browser-fixture'
  const db=new DatabaseSync(where.path)
  const random=()=>randomBytes(32).toString('hex')
  const key=random(), secret=random(), wrong=random()
  const api=base+'/api/agent-soul-runtime/notebook', preview=api+'/correction', apply=preview+'/apply'
  const book=p.locator('dialog.as-book[open]'), workspace=p.locator('.as-workspace[aria-busy=false]')
  const check=book.locator('[data-book=recheck]'), editor=book.locator('.book-draft textarea')
  const confirm=book.locator('.draft-confirm'), password=confirm.locator('input[type=password]')
  const consent=confirm.locator('input[type=checkbox]'), submit=book.locator('[data-book=apply]')
  const changed=()=>db.prepare("SELECT count(*) n FROM memory_events WHERE action='correct'").get().n
  const escaped=[], attempts=[]
  const watch=req=>{
    const url=decodeURIComponent(req.url()), body=req.postData()||''
    if ([key,secret,wrong,quote,replacement].some(word=>url.includes(word))) escaped.push('url')
    if (url===apply) attempts.push(req.method())
    else if ([secret,wrong,quote,replacement].some(word=>body.includes(word))) escaped.push('body')
  }
  const noSecrets=async (locked=false)=>{
    const terms=locked?[key,secret,wrong,quote,replacement]:[key,secret,wrong]
    assert(await p.evaluate(words=>{
      const values=[document.documentElement.innerHTML,...Array.from(document.querySelectorAll('input,textarea'),e=>e.value),
        JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)])]
      return words.every(word=>values.every(v=>!v.includes(word)))
    },terms),'credential or locked content remained in the page')
    if (locked) assert.equal(await book.locator('.book-draft,.draft-confirm,.book-entry,.book-correction').count(),0)
  }
  const load=async()=>{
    await p.goto(base)
    await workspace.locator('[data-open-book=sources]:visible:enabled').first().click()
    await book.locator('input[type=password]').fill(key)
    await book.locator('[type=submit]').click()
    await book.locator('.book-quote > p').first().waitFor()
    assert.equal(await book.locator('.book-quote > p').first().textContent(),quote)
  }
  const inspect=async()=>{
    await book.locator('.book-preview').click()
    await book.locator('[data-mode=correct]').click()
    assert.deepEqual(await book.locator('[data-count]').allTextContents(),['1','2','1','0','0','0'])
  }
  const start=async()=>{
    await load()
    await inspect()
    await book.locator('[data-book=draft]').click()
    await editor.fill(replacement)
  }
  const recheck=async (word,canWrite=true)=>{
    const inputs=book.locator('.draft-checks input[type=checkbox]')
    const n=await inputs.count()
    assert(n>=2)
    for (let i=0;i<n;i++) {
      assert(await check.isDisabled())
      await inputs.nth(i).check()
    }
    const done=p.waitForResponse(r=>r.url()===preview && (canWrite?!!r.request().postDataJSON().draftHash:!!r.request().postDataJSON().digest))
    await check.click()
    const response=await done
    assert.equal(response.status(),200)
    const payload=response.request().postDataJSON()
    assert.equal(payload.draftHash,canWrite?createHash('sha256').update(word).digest('hex'):undefined)
    if (!canWrite) {
      await book.locator('.draft-status').filter({hasText:'未写入'}).waitFor()
      assert.equal(await book.locator('.draft-confirm,[data-book=apply]').count(),0)
      return
    }
    const {ticket}=await response.json()
    assert.match(ticket,/^[0-9a-f]{64}$/)
    await confirm.waitFor()
    assert(await submit.isDisabled())
    assert(!await consent.isChecked())
    assert.equal(await password.inputValue(),'')
    assert(!((await p.content()).includes(ticket)))
    return ticket
  }
  const authorize=async credential=>{
    await password.fill(credential)
    assert(await submit.isDisabled())
    await consent.check()
    assert(await submit.isEnabled())
  }
  const snapshot=async name=>{
    await submit.scrollIntoViewIfNeeded()
    assert(await book.evaluate(b=>[b,b.querySelector('.book-paper'),b.querySelector('.draft-confirm')].every(
      el=>el.scrollWidth<=el.clientWidth+1)),'horizontal overflow in confirmation')
    await noSecrets()
    await p.screenshot({path:join(fixture,name+'.png')})
  }
  let outbound=0
  const sink=createServer((req,res)=>{outbound++;res.writeHead(503).end()})
  const statusPath='**/api/agent-soul-runtime/status'
  try {
    db.exec('CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY,binding TEXT,id TEXT,state TEXT)')
    db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active')").run(where.binding,c.handoffId)
    await dispose()
    await new Promise((accept,reject)=>sink.once('error',reject).listen(0,'127.0.0.1',accept))
    const endpoint='http://127.0.0.1:'+sink.address().port
    config.llm={baseURL:endpoint,model:'fixture',apiKeyEnv:'FIXTURE_CORRECTION_MODEL'}
    Object.assign(process.env,{AGENT_SOUL_NOTEBOOK_KEY:key,AGENT_SOUL_CORRECTION_KEY:secret,
      FIXTURE_CORRECTION_BRIDGE:endpoint,FIXTURE_CORRECTION_MODEL:random()})
    writeFileSync(file,JSON.stringify(config))
    await host()
    const active=await (await state()).json()
    assert.equal(active.notebookApply,true,active.issue)
    assert.equal(active.notebookConfirm,true)
    assert.equal(active.checks.memory,'writer')
    p.on('request',watch)
    // A v161 host can advertise writes without supporting content-bound confirmation.
    const old={...active}
    delete old.notebookConfirm
    const legacy=route=>route.fulfill({json:old})
    await p.route(statusPath,legacy)
    try {
      await start()
      await recheck(replacement,false)
    } finally {await p.unroute(statusPath,legacy)}

    await start()
    await recheck(replacement)
    await snapshot('correction-wide')
    await authorize(secret)
    await editor.fill(edit)
    assert.equal(await book.locator('.draft-checks input:checked').count(),0)
    assert.equal(await confirm.count(),0)
    assert(await check.isDisabled())
    await noSecrets()
    await recheck(edit)
    await authorize(secret)
    const reviewBoxes=book.locator('.draft-checks input[type=checkbox]')
    await reviewBoxes.first().uncheck()
    assert.equal(await confirm.count(),0)
    assert(await check.isDisabled())
    await noSecrets()
    for (let i=1,n=await reviewBoxes.count();i<n;i++) await reviewBoxes.nth(i).uncheck()
    await recheck(edit)
    await authorize(secret)
    await book.locator('[data-book=lock]').click()
    await noSecrets(true)
    assert.equal(changed(),0)
    assert.deepEqual(attempts,[])

    await start()
    await recheck(replacement)
    await authorize(secret)
    const revoked=route=>route.fulfill({json:{...active,notebookConfirm:false}})
    await p.route(statusPath,revoked)
    try {
      const lost=p.waitForResponse(r=>r.url().endsWith('/api/agent-soul-runtime/status'))
      await p.clock.fastForward(10500)
      assert.equal((await lost).status(),200)
      await book.waitFor({state:'hidden'})
      await noSecrets(true)
    } finally {await p.unroute(statusPath,revoked)}
    assert.equal(changed(),0)
    assert.deepEqual(attempts,[])

    await p.setViewportSize({width:375,height:760})
    await start()
    await recheck(replacement)
    await snapshot('correction-narrow')
    await authorize(wrong)
    const denied=p.waitForResponse(r=>r.url()===apply)
    await submit.click()
    assert.equal((await denied).status(),403)
    await book.locator('form:not(.draft-confirm) input[type=password]:enabled').waitFor()
    await noSecrets(true)
    assert.equal(changed(),0)
    assert.deepEqual(attempts,['POST'])

    await start()
    const ticket=await recheck(replacement)
    // Passing through a background refresh must not renew or replace the ticket.
    const poll=p.waitForResponse(r=>r.url()===preview && r.request().postDataJSON().digest && !r.request().postDataJSON().draftHash,{timeout:11000})
    await p.clock.fastForward(5500)
    assert.equal((await poll).status(),200)
    await authorize(secret)
    const committed=p.waitForResponse(r=>r.url()===apply)
    await submit.click()
    const result=await committed
    assert.equal(result.status(),200)
    const payload=result.request().postDataJSON()
    assert(payload.ticket===ticket && payload.key===key && payload.correctionKey===secret)
    assert.equal(payload.replacement,replacement)
    assert.equal(payload.confirmed,true)
    assert.deepEqual(await result.json(),{schema:1,kind:'correction-committed',ok:true})
    const overlay=book.locator('.book-correction')
    await overlay.first().waitFor()
    assert.match(await overlay.first().innerText(),/待核实/)
    assert((await overlay.first().innerText()).includes(replacement))
    assert.equal(changed(),1)
    assert.equal(db.prepare('SELECT content FROM memories').get().content,quote)
    assert.equal(db.prepare('SELECT count(*) n FROM raw_messages WHERE content=?').get(quote).n,1)
    assert.equal(db.prepare('SELECT content FROM owner_corrections').get().content,replacement)
    await noSecrets()
    await load()
    await overlay.first().waitFor()
    await p.screenshot({path:join(fixture,'correction-saved.png')})
    await book.locator('[data-tab=search]').click()
    await book.locator('input.book-search').fill('香蜂草')
    assert.equal(await book.locator('.book-hit.book-quote').count(),1)
    assert((await overlay.first().innerText()).includes(replacement))
    await book.locator('[data-tab=sources]').click()
    await inspect()
    assert.equal(await book.locator('[data-book=draft]:enabled').count(),0)
    await book.locator('[data-book=lock]').click()
    await noSecrets(true)
    assert.equal(await p.evaluate(()=>window.shutdown()),0)
    assert.deepEqual(attempts,['POST','POST'])
    assert.deepEqual(escaped,[])
    assert.equal(outbound,0)
    console.log('PASS packaged correction UI, legacy draft, desktop edit and lock, mobile wrong key, passive poll, one explicit write and persisted overlay')
  } finally {
    p.off('request',watch)
    await dispose()
    db.close()
    if (sink.listening) await new Promise(ok=>sink.close(ok))
  }
}
