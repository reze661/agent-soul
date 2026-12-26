// User-facing contributor flow through the built WebServer and SlotCore.
const assert=require('node:assert/strict')
const {createServer}=require('node:http')
const {join}=require('node:path')
const {randomBytes}=require('node:crypto')
const {writeFileSync}=require('node:fs')
module.exports=async function shareBrowser({folder,fixture,dir,file,cfg,p,host,dispose,state,base}) {
  await dispose()
  const {shareFixture}=await import('./share_fixture.mjs')
  const f=await shareFixture(folder,dir)
  f.seed()
  const [a,b,z]=f.keys
  const config=structuredClone(cfg)
  config.dataDir=f.dataDir
  Object.assign(config.channels.onebot,f.c,{sendUrlEnv:'ISOLATED_SHARE_BRIDGE'})
  const path=base+'/api/agent-soul-runtime/share/'
  const sink=createServer((req,res)=>{outbound++;res.writeHead(503).end()})
  let outbound=0,reads=0
  const changes=[],leaks=[]
  const workspace=p.locator('.as-workspace[aria-busy=false]')
  const dialog=p.locator('dialog.as-share[open]')
  const field=dialog.locator('input[type=password]:enabled')
  const button=key=>dialog.locator('[data-share='+key+']')
  const trigger=workspace.locator('[data-open-share]').first()
  const vote=dialog.locator('.share-confirm')
  const boxes=vote.locator('input')
  const allPrivate=[a,b,z,...f.members.map(m=>m.reviewKeyHash),f.group.label,f.policy.recipient,...f.members.map(m=>m.label),
    ...f.group.cards.map(c=>c.text),'群内原话','不公开的群内回复']
  const watch=req=>{
    const url=decodeURIComponent(req.url()),body=req.postData()||''
    if (allPrivate.some(v=>url.includes(v)))leaks.push('url')
    if (url.startsWith(path)) {
      reads++
      const data=req.postDataJSON()
      if (url===path+'apply')changes.push(data.action)
      if (data.key && body.indexOf(data.key)<0)leaks.push('missing key')
      if (allPrivate.slice(3).some(v=>body.includes(v)))leaks.push('body')
      if (!['key,revision','action,key,ref,revision','action,confirmed,key,ref,revision,ticket'].includes(Object.keys(data).sort().join(',')))leaks.push('fields')
    } else if (allPrivate.some(v=>body.includes(v)) || url.includes('/notebook'))leaks.push('wrong route')
  }
  const clean=async()=>{
    assert(await p.evaluate(words=>{
      const values=[document.body.innerHTML,...Array.from(document.querySelectorAll('input,textarea'),el=>el.value),
        JSON.stringify(Object.entries(localStorage)),JSON.stringify(Object.entries(sessionStorage))]
      return words.every(w=>values.every(v=>!v.includes(w)))
    },allPrivate))
  }
  const enter=async()=>{
    const before=reads
    await p.goto(base)
    await workspace.locator('[data-nav=character]').click()
    await workspace.locator('[data-sub="5"]').click()
    await trigger.waitFor()
    await clean()
    await trigger.click()
    await field.waitFor()
    assert.equal(reads,before)
  }
  const unlock=async(key,status=200)=>{
    await field.fill(key)
    const response=p.waitForResponse(r=>r.url()===path+'list')
    await button('unlock').click()
    const r=await response;assert.equal(r.status(),status)
    assert.equal(r.headers()['cache-control'],'no-store')
    if(status!==200){await field.waitFor();return}
    await dialog.locator('.share-intro').waitFor()
    assert.equal(await dialog.locator('input[type=password]').count(),0)
    assert.equal(await p.locator('.book-entry,.book-search').count(),0)
    const html=await dialog.innerHTML()
    for(const text of [...f.keys,...f.members.map(m=>m.reviewKeyHash),'原话不得','群内回复','messageId','userId','reviewKeyHash'])
      assert(!html.includes(text))
    const index=f.keys.indexOf(key)
    for(const [i,m] of f.members.entries()) assert.equal(html.includes(m.label),i===index)
    assert(!html.includes(f.group.cards[index===2?0:1].text))
  }
  const prepare=async(action,count)=>{
    await button(action).click()
    await vote.waitFor()
    assert.equal(await boxes.count(),count)
    for(const box of await boxes.all()){assert(await button('apply').isDisabled());await box.check()}
    assert(await button('apply').isEnabled())
  }
  const submit=async()=>{
    const response=p.waitForResponse(r=>r.url()===path+'apply')
    await button('apply').click()
    assert.equal((await response).status(),200)
    await dialog.locator('.share-notice').first().waitFor()
  }
  const shot=async name=>{
    const dx=await dialog.evaluate(el=>[el,...el.querySelectorAll('.share-scroll,.share-card,.share-actions,.share-confirm,dl')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className))
    assert.deepEqual(dx,[])
    await p.mouse.move(0,0)
    await p.screenshot({path:join(fixture,'share-'+name+'.png')})
  }
  try {
    await new Promise((ok,bad)=>sink.once('error',bad).listen(0,'127.0.0.1',ok))
    const endpoint='http://127.0.0.1:'+sink.address().port
    config.llm={baseURL:endpoint,model:'fixture',apiKeyEnv:'ISOLATED_SHARE_MODEL'}
    Object.assign(process.env,{ISOLATED_SHARE_BRIDGE:endpoint,ISOLATED_SHARE_MODEL:randomBytes(32).toString('hex')})
    writeFileSync(file,JSON.stringify(config))
    await host()
    const current=await (await state()).json()
    assert(current.shareReview && current.shareApproval,current.issue)
    assert(!current.notebook)
    assert(!allPrivate.some(v=>JSON.stringify(current).includes(v)))
    assert.equal((await fetch(path+'list',{method:'POST'})).status,401)
    p.on('request',watch)
    await p.setViewportSize({width:1250,height:910})
    await enter()
    await unlock('asr1_'+randomBytes(32).toString('hex'),403)
    await clean()
    await unlock(a)
    assert.match(await dialog.innerText(),/小满[\s\S]*纸飞机[\s\S]*2 人须分别同意/)
    await shot('pending')
    await prepare('approve',2)
    await boxes.last().uncheck();assert(await button('apply').isDisabled())
    await button('back').click()
    assert.equal(await boxes.count(),0)
    assert.deepEqual(changes,[])
    await prepare('approve',2)
    await shot('confirm')
    await submit()
    await button('withdraw').waitFor()
    await button('lock').click()
    await clean()
    await unlock(b)
    assert.equal(await button('withdraw').count(),0)
    await prepare('approve',2)
    await p.setViewportSize({width:320,height:740})
    await shot('mobile')
    await submit()
    await button('withdraw').waitFor()
    assert.equal(outbound,0)
    await p.keyboard.press('Escape')
    await clean()
    await trigger.click()
    await unlock(a)
    await prepare('withdraw',1)
    await shot('withdraw')
    await submit()
    await dialog.locator('.share-none').waitFor()
    await button('lock').click();await clean()
    await unlock(b)
    await dialog.locator('.share-none').waitFor()
    await button('lock').click()
    await unlock(z)
    assert.match(await dialog.innerText(),/仅在对方明确问起/)
    await prepare('approve',1)
    await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
    await clean()
    await trigger.click();await unlock(z)
    await prepare('decline',1)
    await p.clock.fastForward(91000)
    await field.waitFor();await clean()
    await unlock(z)
    await prepare('approve',1)
    const old=f.group.cards[1].text
    f.group.cards[1].text='折纸小船绕过了花盆。';f.save()
    await p.clock.fastForward(5200)
    await field.waitFor();await clean()
    assert.equal(await button('apply').count(),0)
    f.group.cards[1].text=old;f.save()
    await unlock(z);await prepare('decline',1);await submit()
    await dialog.locator('.share-none').waitFor()
    await button('close').first().click()
    await clean()
    assert.deepEqual(changes,['approve','approve','withdraw','decline'])
    assert.deepEqual(leaks,[])
    assert.equal(outbound,0)
    await dispose();await host()
    await p.setViewportSize({width:1250,height:910})
    await enter();await unlock(a)
    await dialog.locator('.share-none').waitFor()
    await cleanAfterUnmount()
    console.log('PASS DSH personal review: no auto-read, separate identities, dual scope, back, unlock, withdrawal, expiry, changed draft, 320 px, restart and zero sends')
  } finally {
    p.off('request',watch)
    await dispose();f.stop()
    if (sink.listening)await new Promise(ok=>{sink.close(ok);sink.closeAllConnections()})
  }
  async function cleanAfterUnmount(){
    assert.equal(await p.evaluate(()=>window.shutdown()),0)
    await clean()
  }
}
