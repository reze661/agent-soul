// Exercise the packaged owner panel against synthetic writer evidence. The
// loopback sink must see neither a model request nor a delivery attempt.
const assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto')
const {mkdirSync,writeFileSync}=require('node:fs')
const {createServer}=require('node:http')
const {join}=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {pathToFileURL}=require('node:url')

module.exports=async function checkExpressions({folder,fixture,dir,file,cfg,p,host,dispose,state,base}) {
  await dispose()
  const {openWriter,ownerLocation}=await import(pathToFileURL(join(folder,'packages/core-memoryd/owner-writer.mjs')))
  const config=structuredClone(cfg), c=config.channels.onebot
  const dataDir=join(dir,'expression-data')
  mkdirSync(dataDir)
  config.dataDir=dataDir
  Object.assign(c,{allowedGroups:[],legacyWriterStopped:true,ownerWriter:'agent-soul',readOwnerStore:true,
    allowReflection:true,deliveryEnabled:true,sendUrlEnv:'FIXTURE_EXPRESSION_BRIDGE',handoffId:''})
  Object.assign(c.notebook,{enabled:true,readOwnerStore:true,allowCorrections:false,allowExpressionReview:true})
  const admin={...config,paths:{dataDir}}, where=ownerLocation(admin)
  const quotes=['那就慢悠悠地来吧','嘿呀，真有你的']
  const at=Date.now()-12000, msg=id=>JSON.stringify([c.selfId,'private',c.ownerId,String(id)])
  const seed=openWriter(admin,()=>at)
  try {
    const rows=quotes.map((text,i)=>({input:msg(41+i*2),output:msg(42+i*2),at,text}))
    const items=quotes.map((quote,source)=>({kind:'expression',source,quote}))
    assert.equal(seed.save(rows,'fixture',{items},()=>true).expression,2)
  } finally {seed.close()}
  c.handoffId='expression-browser-fixture'
  const db=new DatabaseSync(where.path)
  const audit=()=>db.prepare('SELECT action FROM expression_reviews ORDER BY id').all().map(row=>row.action)
  const random=()=>randomBytes(32).toString('hex')
  const key=random(),secret=random(),wrong=random(),tickets=[]
  const api=base+'/api/agent-soul-runtime/expressions', apply=api+'/apply'
  const workspace=p.locator('.as-workspace[aria-busy=false]')
  const entry=workspace.locator('[data-open-expression]')
  const dialog=p.locator('dialog.as-expression-review[open]')
  const button=name=>dialog.locator('[data-er='+name+']')
  const card=text=>dialog.locator('.er-card').filter({hasText:text})
  const confirm=dialog.locator('.er-confirm')
  const password=confirm.locator('input[type=password]')
  const checkbox=confirm.locator('input[type=checkbox]')
  const writes=[],leaks=[]
  let outbound=0,requests=0
  const sink=createServer((req,res)=>{outbound++;res.writeHead(503).end()})
  const watch=req=>{
    const url=decodeURIComponent(req.url()),body=req.postData()||''
    const privateWords=[key,secret,wrong,...quotes,...tickets]
    if (privateWords.some(w=>url.includes(w))) leaks.push('url')
    if (quotes.some(w=>body.includes(w))) leaks.push('candidate in request')
    if (url===api || url===apply) {
      requests++
      if (req.method()!=='POST') leaks.push('method')
      if (url===apply) writes.push(req.postDataJSON().action)
      else if (body.includes(secret) || tickets.some(w=>body.includes(w))) leaks.push('write credential on read')
    } else if (privateWords.some(w=>body.includes(w))) leaks.push('wrong endpoint')
  }
  const clean=async(locked=true)=>{
    assert(await p.evaluate(words=>{
      const values=[document.documentElement.innerHTML,...Array.from(document.querySelectorAll('input,textarea'),e=>e.value),
        JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)])]
      return words.every(w=>values.every(v=>!v.includes(w)))
    },[key,secret,wrong,...tickets,...(locked?quotes:[])]),'credential or locked expression remained')
  }
  const enter=async()=>{
    const before=requests
    await p.goto(base)
    await workspace.locator('[data-nav=daily]').click()
    await workspace.locator('[data-sub="6"]').click()
    await entry.waitFor()
    await clean()
    await entry.click()
    await button('unlock').waitFor()
    assert.equal(requests,before)
  }
  const unlock=async(credential=key)=>{
    if(!await dialog.count()) await entry.click()
    const field=dialog.locator('input[type=password]')
    await field.fill(credential)
    const done=p.waitForResponse(r=>r.url()===api && !!r.request().postDataJSON().status)
    await button('unlock').click()
    const response=await done
    assert.equal(response.headers()['cache-control'],'no-store')
    if(credential!==key) {
      assert.equal(response.status(),403)
      await clean()
      return
    }
    assert.equal(response.status(),200)
    const data=await response.json()
    assert.equal(data.items.length,2)
    assert(!('ticket' in data))
    for(const row of data.items) {
      assert.match(row.ref,/^[0-9a-f]{64}$/)
      for(const field of ['id','sourceMessageId','sourceChannelId','sourceText','ticket']) assert(!(field in row))
    }
    await card(quotes[0]).waitFor()
    await clean(false)
  }
  const prepare=async(text,action,credential=secret)=>{
    await card(text).locator('[data-er-action='+action+']').click()
    await confirm.waitFor()
    assert.equal(await password.count(),0)
    await checkbox.check()
    const done=p.waitForResponse(r=>r.url()===api && r.request().postDataJSON().action===action)
    await button('review').click()
    const response=await done
    assert.equal(response.status(),200)
    const data=await response.json()
    assert.equal(data.action,action)
    assert.match(data.ticket,/^[0-9a-f]{64}$/)
    assert(!tickets.includes(data.ticket))
    tickets.push(data.ticket)
    await button('apply').waitFor()
    assert(!await checkbox.isChecked())
    await password.fill(credential)
  }
  const commit=async(text,action,expected)=>{
    await checkbox.check()
    const done=p.waitForResponse(r=>r.url()===apply)
    await button('apply').click()
    const result=await done, payload=result.request().postDataJSON()
    assert.equal(result.status(),expected?200:403)
    assert(payload.key===key && payload.correctionKey===(expected?secret:wrong) && payload.ticket===tickets.at(-1))
    assert.equal(payload.action,action)
    assert.equal(payload.confirmed,true)
    if(!expected) {
      await confirm.waitFor({state:'detached'})
      await clean()
      return
    }
    const value=await result.json()
    assert.equal(value.kind,'expression-review-committed')
    assert.equal(value.ok,true)
    await card(text).locator('.er-tag').filter({hasText:expected}).waitFor()
    await clean(false)
  }
  const shot=async name=>{
    const overflow=await dialog.evaluate(d=>[d,...d.querySelectorAll('.er-wrap,.er-card,.er-actions,.er-confirm')].filter(
      e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className))
    assert.deepEqual(overflow,[])
    await p.mouse.move(0,0)
    await p.screenshot({path:join(fixture,'expression-'+name+'.png')})
  }
  try {
    db.exec('CREATE TABLE owner_handoff(slot INTEGER PRIMARY KEY,binding TEXT,id TEXT,state TEXT)')
    db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active')").run(where.binding,c.handoffId)
    await new Promise((accept,reject)=>sink.once('error',reject).listen(0,'127.0.0.1',accept))
    const endpoint='http://127.0.0.1:'+sink.address().port
    config.llm={baseURL:endpoint,model:'fixture',apiKeyEnv:'FIXTURE_EXPRESSION_MODEL'}
    Object.assign(process.env,{AGENT_SOUL_NOTEBOOK_KEY:key,AGENT_SOUL_CORRECTION_KEY:secret,
      FIXTURE_EXPRESSION_BRIDGE:endpoint,FIXTURE_EXPRESSION_MODEL:random()})
    writeFileSync(file,JSON.stringify(config))
    await host()
    const active=await (await state()).json()
    assert.equal(active.expressionReview,true,active.issue)
    assert.equal(active.notebookApply,false)
    p.on('request',watch)
    await p.setViewportSize({width:1250,height:910})
    await enter()
    await unlock(wrong)
    await unlock()
    await shot('wide')
    await prepare(quotes[0],'approve')
    await checkbox.check()
    // Unchecking destroys the entire confirmation view synchronously.
    await checkbox.click()
    await confirm.waitFor({state:'detached'})
    await clean(false)
    await prepare(quotes[0],'approve')
    db.prepare('UPDATE expressions SET situation=? WHERE content=?').run('已修改的场合',quotes[0])
    await p.clock.fastForward(5500)
    await button('unlock').waitFor()
    await clean()
    db.prepare('UPDATE expressions SET situation=NULL WHERE content=?').run(quotes[0])
    await unlock()
    await prepare(quotes[0],'approve')
    await button('cancel').click()
    await confirm.waitFor({state:'detached'})
    await clean(false)
    await button('close').click()
    await dialog.waitFor({state:'hidden'})
    await clean()
    await unlock()
    await prepare(quotes[0],'approve')
    await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
    await dialog.waitFor({state:'hidden'})
    await clean()
    await unlock()
    await prepare(quotes[0],'approve')
    const statusPath='**/api/agent-soul-runtime/status'
    const revoked=route=>route.fulfill({json:{...active,expressionReview:false}})
    await p.route(statusPath,revoked)
    try {
      await p.clock.fastForward(10500)
      await dialog.waitFor({state:'hidden'})
      await clean()
    } finally {await p.unroute(statusPath,revoked)}
    await enter()
    await unlock()
    await p.clock.fastForward(91000)
    await card(quotes[0]).waitFor({state:'detached'})
    await clean()
    assert.deepEqual(audit(),[])
    assert.deepEqual(writes,[])
    await unlock()
    await prepare(quotes[0],'approve',wrong)
    await commit(quotes[0],'approve',null)
    assert.deepEqual(audit(),[])
    await unlock()
    await p.setViewportSize({width:320,height:740})
    await prepare(quotes[0],'approve')
    await button('apply').scrollIntoViewIfNeeded()
    await shot('narrow')
    const poll=p.waitForResponse(r=>r.url()===api && r.request().postDataJSON().status==='all')
    await p.clock.fastForward(5500)
    assert(!('ticket' in await (await poll).json()))
    await commit(quotes[0],'approve','已采纳')
    assert.deepEqual(audit(),['approve'])
    await prepare(quotes[0],'retire')
    await commit(quotes[0],'retire','已撤销')
    await prepare(quotes[1],'reject')
    await commit(quotes[1],'reject','已拒绝')
    await p.setViewportSize({width:1250,height:910})
    await enter()
    await unlock()
    assert.equal(await card(quotes[0]).locator('.er-tag').textContent(),'已撤销')
    assert.equal(await card(quotes[1]).locator('.er-tag').textContent(),'已拒绝')
    assert.equal(await dialog.locator('[data-er-action]').count(),0)
    await shot('saved')
    await p.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    await clean()
    assert.deepEqual(audit(),['approve','retire','reject'])
    assert.deepEqual(writes,['approve','approve','retire','reject'])
    assert.equal(db.prepare('SELECT count(*) n FROM raw_messages').get().n,2)
    assert.equal(db.prepare('SELECT sum(hits) n FROM expressions').get().n,0)
    assert.deepEqual(leaks,[])
    assert.equal(outbound,0)
    assert.equal(await p.evaluate(()=>window.shutdown()),0)
    console.log('PASS packaged expression panel, private reads, cancel, close, permission loss, expiry, wrong key, approve, retire, reject and reload')
  } finally {
    p.off('request',watch)
    await dispose()
    db.close()
    if(sink.listening) await new Promise(ok=>sink.close(ok))
    for(const key of ['FIXTURE_EXPRESSION_BRIDGE','FIXTURE_EXPRESSION_MODEL','AGENT_SOUL_NOTEBOOK_KEY','AGENT_SOUL_CORRECTION_KEY']) delete process.env[key]
  }
}
