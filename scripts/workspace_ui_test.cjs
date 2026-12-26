// Exercise the packaged workspace in the offline DSH preview, never a live host.
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright-core')
const [preview,executablePath,folder]=process.argv.slice(2)
const pages={
  memory:['记忆内容','人物与关系','检索测试','周记','存档与备份'],
  character:['人格卡','成长','说话习惯','世界书','群设定'],
  daily:['日记','最近动态','主动开口','日程','表情包','学到的说法'],
  platform:['总览','QQ','微信','抖音','贴吧','B站'],
  model:['功能分配','语音与视觉','用量','联网搜索'],
  system:['接入检查','界面','原型说明']
}
const coverKey='agent-soul.cover.v1'

async function testWidth(browser,width,height){
  const context=await browser.newContext({viewport:{width,height},offline:true,serviceWorkers:'block',colorScheme:'light',reducedMotion:'reduce'})
  try{
    const errors=[]
    context.on('request',r=>{if(!/^(file|data|blob):/.test(r.url()))errors.push('external '+r.method())})
    const p=await context.newPage()
    p.setDefaultTimeout(5000)
    p.on('pageerror',e=>errors.push(e.message.slice(0,150)))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,150))})
    p.on('websocket',()=>errors.push('websocket'))
    const workspace=p.locator('.as-workspace'),cover=workspace.locator('.ws-cover')
    const nav=workspace.locator('.ws-nav'),menu=workspace.locator('.ws-menu')
    const book=p.locator('dialog.as-book[open]')
    async function check(label){
      const problems=await p.evaluate(key=>{
        const issues=[]
        const regions='.as-workspace,.ws-main,.ws-cover,.ws-nav,.ws-trace,.ws-tiles,.ws-calendar,.ws-timeline,.share-scroll,.share-card,.as148,.checks,dialog[open],.book-paper,.book-nav,.book-results,.book-hit,.effect-grid,.book-draft,.draft-original,.draft-checks'
        for(const el of [document.documentElement,...document.querySelectorAll(regions)]){
          if(el.clientWidth && el.scrollWidth>el.clientWidth+1)
            issues.push((el.className||el.tagName)+' '+el.scrollWidth+' > '+el.clientWidth)
        }
        const writes=[...document.forms].filter(f=>!f.querySelector('input[type=password],input.book-search'))
        const editors=[...document.querySelectorAll('textarea,[contenteditable=true],input:not([type=password],[type=date],.book-search)')]
        if(writes.length || editors.some(el=>!el.matches('dialog[open] .book-draft textarea, dialog[open] .book-draft input[type=checkbox]')))issues.push('unexpected editor')
        if(sessionStorage.length || Object.keys(localStorage).some(k=>k!==key) ||
          (localStorage.length && !['chibi','portrait'].includes(localStorage.getItem(key))))issues.push('unexpected browser storage')
        return issues
      },coverKey)
      assert.deepEqual([...errors,...problems],[],width+'px '+label)
    }
    async function shot(name,fullPage=false){
      await p.mouse.move(0,0)
      await p.evaluate(async reset=>{
        if(reset){
          window.scrollTo(0,0)
          document.querySelector('.ws-main')?.scrollTo(0,0)
        }
        await document.fonts.ready
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      },fullPage)
      await p.screenshot({path:join(folder,'workspace-'+name+'.png'),fullPage,animations:'disabled'})
    }
    async function art(id){
      await cover.waitFor()
      assert.equal(await workspace.getAttribute('data-bg-current'),id)
      return cover.evaluate(async el=>{
        const url=getComputedStyle(el).backgroundImage.match(/url\("(data:image\/png;base64,[^"]+)"\)/)?.[1]
        if(!url)throw Error('Missing embedded workspace cover')
        const image=new Image()
        image.src=url
        await image.decode()
        return url.length
      })
    }
    async function choose(id){
      await workspace.locator('[data-bg-open]:visible').first().click()
      const picker=p.locator('dialog.soul-gallery[open]')
      await picker.locator('[data-bg-id="'+id+'"]').click()
      await picker.waitFor({state:'hidden'})
      assert.equal(await p.evaluate(key=>localStorage.getItem(key),coverKey),id)
      return art(id)
    }
    await p.goto(pathToFileURL(preview).href)
    const original=await art('chibi')
    await check('home')
    await shot('home-'+width,true)
    assert.notEqual(await choose('portrait'),original)
    await p.reload()
    await art('portrait')
    assert.equal(await choose('chibi'),original)
    await check('background')

    // Only the offline specimen is available here. Exercise each home shortcut independently.
    for(const tab of ['diary','people','sources','search']){
      await workspace.locator('[data-open-book="'+tab+'"]:visible').first().click()
      await book.locator('[data-tab="'+tab+'"][aria-pressed=true]').waitFor()
      assert.equal(await book.locator('input[type=password]').count(),0)
      assert.match(await book.innerText(),/离线示例.*虚构/)
      if(tab==='diary'){
        assert.match(await book.locator('.book-diary').first().innerText(),/小陶盆/)
        await book.locator('[data-step="-1"]').click()
        assert.match(await book.locator('.book-diary').first().innerText(),/薄荷/)
      }
      if(tab==='people')assert.match(await book.locator('.book-profile').first().innerText(),/照料植物/)
      if(tab==='sources')await book.locator('.book-quote .book-preview').first().waitFor()
      if(tab==='search'){
        const field=book.locator('input.book-search')
        await field.fill('薄荷')
        const hits=book.locator('.book-results .book-hit')
        await hits.first().waitFor()
        assert.equal(await hits.count(),4)
        const quote=book.locator('.book-results .book-hit.book-quote').filter({hasText:'窗边的薄荷今天长出了四片新叶'})
        await quote.locator('.book-preview').waitFor()
        await check('search')
        if(width===1366)await shot('search')
        await quote.locator('.book-preview').click()
        await book.locator('.effect-grid').waitFor()
        assert.deepEqual(await book.locator('[data-count]').evaluateAll(rows=>Object.fromEntries(rows.map(el=>[el.dataset.count,el.textContent]))),
          {facts:'2',quotes:'4',plans:'1',closedPlans:'0',expressions:'1',minds:'1'})
        assert.equal(await book.locator('.effect-related').innerText(),'我每天早上都会去看看薄荷')
        await check('impact')
        if(width===1366)await shot('impact')
        await book.locator('[data-mode=correct]').click()
        assert.match(await book.innerText(),/还需核对的同源记忆/)
        await book.locator('[data-book=draft]').click()
        const draft=book.locator('.book-draft'),editor=draft.locator('textarea'),verify=draft.locator('[data-book=recheck]')
        assert(await verify.isDisabled())
        await editor.fill('窗边的薄荷今天长出了四片新叶')
        const checks=draft.locator('input[type=checkbox]')
        assert.equal(await checks.count(),5)
        for(const el of await checks.all())await el.check()
        assert(await verify.isDisabled())
        const wording='窗边的薄荷今天长出了五片新叶。'
        await editor.fill(wording)
        assert.equal(await draft.locator('input:checked').count(),0)
        for(const el of await checks.all()){
          assert(await verify.isDisabled())
          await el.check()
        }
        await verify.click()
        assert.match(await draft.locator('.draft-status').innerText(),/离线复核完成.*未写入/)
        assert.equal(await draft.locator('.draft-original p').innerText(),'窗边的薄荷今天长出了四片新叶')
        assert.equal(await book.locator('.draft-confirm,[data-book=apply],input[type=password]').count(),0)
        await check('draft')
        if(width===1366 || width===390){
          await book.locator('.book-paper').evaluate(el=>el.scrollTop=0)
          await shot('draft-'+width)
        }
        await editor.fill('正在修改的另一份草稿')
        assert(await verify.isDisabled())
        await draft.locator('[data-book=discard]').click()
        await book.locator('[data-book=draft]').click()
        assert.equal(await editor.inputValue(),'')
        await draft.locator('[data-book=discard]').click()
        await book.locator('[data-book=back]').click()
        assert.equal(await field.inputValue(),'薄荷')
      }
      await check('notebook '+tab)
      if(tab==='diary'||tab==='search')await p.keyboard.press('Escape')
      else await book.locator('[data-book=close]').click()
      await book.waitFor({state:'hidden'})
      assert.equal(await p.locator('.as-book .book-entry,.as-book .book-hit,.as-book input').count(),0)
      await cover.waitFor()
    }

    assert.equal(await workspace.locator('.ws-content [data-module]').count(),0)
    assert.equal(await workspace.locator('.ws-trace').count(),3)
    assert.match(await workspace.locator('.ws-day').innerText(),/示例.*12 月 25 日/)
    assert.match(await workspace.locator('.ws-paper').innerText(),/小陶盆/)
    await workspace.locator('.ws-trace.trace-quote').first().click()
    await book.locator('.book-quote:focus').waitFor()
    assert.match(await book.locator('.book-quote:focus').innerText(),/白鹭/)
    await p.keyboard.press('Escape')
    await workspace.locator('.trace-plan').click()
    await book.locator('.agenda-held:focus').waitFor()
    await book.locator('[data-book=close]').click()
    await workspace.locator('.ws-duo [data-go="daily:2"]').click()
    const calendar=workspace.locator('.ws-calendar input')
    assert.equal(await calendar.inputValue(),'2026-12-25')
    assert.equal(await workspace.locator('.ws-trace').count(),4)
    await check('diary timeline')
    if (width===1366 || width===390) await shot('timeline-'+width,true)
    await workspace.locator('[data-show-day="2026-12-24"]').click()
    assert.equal(await calendar.inputValue(),'2026-12-24')
    assert.match(await workspace.locator('.ws-timeline').innerText(),/四片新叶/)
    await workspace.locator('.trace-diary').click()
    await book.locator('.book-diary:focus').waitFor()
    assert.equal(await book.locator('input[type=date]').inputValue(),'2026-12-24')
    await book.locator('[data-book=close]').click()
    await calendar.fill('2026-12-20')
    await workspace.locator('.ws-quiet').waitFor()
    assert.equal(await workspace.locator('.ws-trace').count(),0)
    assert(!/小陶盆|薄荷|火锅/.test(await workspace.locator('.ws-content').innerText()))
    await check('empty day')
    await workspace.locator('.ws-calendar button').last().click()
    assert.equal(await calendar.inputValue(),'2026-12-25')
    await workspace.locator('[data-go="home:1"]').click()
    await cover.waitFor()

    async function inspectSystem(){
      const panel=workspace.locator('.as148')
      const checks=panel.locator('.checktop')
      await checks.waitFor()
      if(width===1366){
        await nav.waitFor()
        await shot('system-1366',true)
      }
      if(await checks.getAttribute('aria-expanded')!=='true')await checks.click()
      assert.equal(await panel.locator('.checkline').count(),12)
      const link=panel.locator('[data-check=link]')
      assert.match(await link.innerText(),/账号匹配/)
      await check('diagnostics')
      await link.click()
      await panel.locator('.row[data-act=listener][aria-pressed=true]').waitFor()
      await panel.locator('.detail:visible .inbound').waitFor()
      await check('module details')
    }

    let active='home',visited=0
    for(const key of [...Object.keys(pages),'home']){
      if(width<=390)assert(await menu.isVisible(),'missing mobile menu')
      if(await menu.isVisible())await menu.click()
      await nav.waitFor()
      const links=nav.locator('[data-nav]')
      assert.deepEqual(await links.evaluateAll(rows=>rows.map(el=>el.dataset.nav)),['home',...Object.keys(pages)])
      assert.equal(await nav.locator('[data-nav][aria-pressed=true]').getAttribute('data-nav'),active)
      if(active==='home'){
        const labels=await links.allTextContents()
        for(const [i,label] of ['首页','记忆','角色','日常','平台','模型','系统'].entries())assert(labels[i].includes(label))
        await check('menu')
        if(width===390)await shot('menu-390')
      }
      await nav.locator('[data-nav="'+key+'"]').click()
      active=key
      if(key==='home')break
      const subs=workspace.locator('[data-sub]')
      await subs.first().waitFor()
      assert.deepEqual(await subs.evaluateAll(rows=>rows.map(el=>el.textContent.trim())),pages[key])
      for(const [i,title] of pages[key].entries()){
        const number=String(i+1)
        await workspace.locator('[data-sub="'+number+'"]').click()
        assert.equal(await workspace.locator('[data-sub][aria-pressed=true]').getAttribute('data-sub'),number)
        await check(key+' '+title)
        if(key==='memory' && i===0 && width===1366)await shot('memory-1366',true)
        if(key==='character' && i===4) {
          const share=workspace.locator('dialog.as-share[open]')
          await workspace.locator('[data-open-share]').first().click()
          await share.locator('.share-card').first().waitFor()
          assert.equal(await share.locator('.share-card').count(),2)
          assert.match(await share.innerText(),/周末手作社[\s\S]*纸飞机[\s\S]*主动[\s\S]*仅在对方明确问起/)
          assert.equal(await share.locator('input,textarea,[data-share=approve],[data-share=withdraw],[data-share=apply]').count(),0)
          await check('individual review preview')
          if(width===1366||width===390||width===320)await shot('sharing-'+width)
          await share.locator('summary').first().click()
          assert.match(await share.locator('details[open]').innerText(),/单独勾选/)
          await share.locator('summary').last().click()
          assert.match(await share.locator('details[open]').last().innerText(),/撤销我的同意/)
          await check('expanded review preview')
          await p.keyboard.press('Escape')
          await share.waitFor({state:'detached'})
          assert(!((await workspace.innerText()).includes('纸飞机')))
        }
        if(key==='daily' && i===3) {
          await workspace.locator('[data-open-book=agenda]').click()
          await book.locator('.agenda-held').waitFor()
          assert.equal(await book.locator('.agenda-card').count(),3)
          assert.equal(await book.locator('[data-plan],.book-decision,input[type=password]').count(),0)
          assert.match(await book.locator('.agenda-held').innerText(),/暂停.*待核对[\s\S]*周六[\s\S]*周日/)
          await check('read-only schedule')
          if (width===1366 || width===390) await shot('agenda-'+width)
          await book.locator('[data-book=close]').click()
        }
        if(key==='daily' && i===5) {
          const dialog=workspace.locator('dialog.as-expression-review[open]')
          const open=workspace.locator('[data-open-expression]')
          await open.click()
          await dialog.locator('.er-card').first().waitFor()
          assert.deepEqual(await dialog.locator('.er-tag').allTextContents(),['待复核','已采纳','已撤销'])
          assert.match(await dialog.innerText(),/离线示例.*虚构/)
          assert.equal(await dialog.locator('input,[data-er-action],[data-er=apply]').count(),0)
          await check('read-only expressions')
          if([1366,390,320].includes(width))await shot('expressions-'+width)
          await dialog.locator('[data-er=close]').click()
          await dialog.waitFor({state:'detached'})
          assert.equal(await workspace.locator('.er-card').count(),0)
          await open.click()
          await p.keyboard.press('Escape')
          await dialog.waitFor({state:'detached'})
        }
        if(key==='system' && i===0)await inspectSystem()
        visited++
      }
    }
    assert.equal(visited,29)
    await cover.waitFor()
    await check('return home')
    if(width===1366 || width===320){
      await workspace.locator('.ws-cover [data-go="memory:1"]').click()
      await workspace.locator('.ws-content [data-module=ownerMemory]').click()
      await workspace.locator('.as148 .row[data-act=ownerMemory][aria-pressed=true]').waitFor()
      assert.equal(await nav.locator('[data-nav=system]').getAttribute('aria-pressed'),'true')
      await p.keyboard.press('Control+k')
      await book.locator('input.book-search').waitFor()
      await p.keyboard.press('Escape')
      await book.waitFor({state:'hidden'})
      await check('keyboard and module shortcut')
    }
    console.log('PASS',width+'px workspace, gallery, 7 sections, 29 subpages, diagnostics and offline notebook')
  }finally{await context.close()}
}

;(async()=>{
  assert(preview && executablePath && folder,'Expected workspace-preview.html chrome screenshot-directory')
  const browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-sync','--disable-extensions','--disable-default-apps','--no-first-run','--disable-component-update']})
  try{
    for(const [width,height] of [[1366,974],[1040,840],[840,920],[390,844],[320,740]])await testWidth(browser,width,height)
  }finally{await browser.close()}
})().catch(error=>{console.error(error.message.slice(0,900));process.exitCode=1})
