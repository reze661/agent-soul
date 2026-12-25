// Run against the standalone diary and the packaged plugin's isolated preview.
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright-core')
const [diary,panel,executablePath,folder]=process.argv.slice(2)

async function check(browser,name,file,denied){
  const context=await browser.newContext({viewport:{width:1366,height:920},offline:true,colorScheme:'light',reducedMotion:'reduce'})
  try{
    if(denied)await context.addInitScript(()=>{
      for(const key of ['localStorage','sessionStorage'])Object.defineProperty(window,key,{
        configurable:true,get(){throw new DOMException('Storage blocked','SecurityError')}
      })
    })
    const page=await context.newPage()
    page.setDefaultTimeout(5000)
    let errors=0,external=0
    page.on('pageerror',()=>errors++)
    page.on('request',r=>{if(!/^(file|data|blob):/.test(r.url()))external++})
    const open=page.locator('[data-bg-open]').first()
    const dialog=page.locator('dialog[open]').filter({has:page.locator('[data-bg-id="chibi"]')}).first()
    const option=id=>dialog.locator('[data-bg-id="'+id+'"]')
    const current=async id=>{
      await open.waitFor({state:'visible'})
      assert.equal(await open.evaluate(el=>{
        for(let node=el;node;node=node.parentElement||node.getRootNode().host){
          if(node.hasAttribute('data-bg-current'))return node.getAttribute('data-bg-current')
        }
        return null
      }),id,name+' active background')
    }
    const checkArt=async()=>{
      const selectors=name==='diary'?['.cover','.avatar']:['.hero','.logo']
      return page.evaluate(async names=>{
        const src=names.map(q=>getComputedStyle(document.querySelector(q)).backgroundImage)
        if(!src[0].startsWith('url("data:image/png;base64,')||src[0]!==src[1])throw Error('cover/avatar mismatch')
        const img=new Image();img.src=src[0].slice(5,-2);await img.decode()
        if(img.naturalWidth!==img.naturalHeight*3)throw Error('unexpected artwork aspect')
        return src[0].length
      },selectors)
    }
    const picker=async active=>{
      await open.click()
      await dialog.waitFor({state:'visible'})
      for(const id of ['chibi','portrait']){
        await option(id).waitFor({state:'visible'})
        assert.equal(await option(id).getAttribute('aria-pressed'),String(id===active),name+' '+id+' selection')
      }
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),name+' picker overflow')
    }
    const choose=async id=>{
      await option(id).click()
      await dialog.waitFor({state:'hidden'})
      await current(id)
    }
    const shot=async label=>{
      await page.mouse.move(0,0)
      await page.screenshot({path:join(folder,name+'-'+label+'.png'),animations:'disabled'})
    }
    await page.goto(pathToFileURL(file).href)
    await current('chibi')
    if(name==='panel'){
      const book=page.locator('dialog.as-book[open]')
      await page.locator('[data-act=notebook]').click()
      await book.locator('.book-diary').waitFor()
      assert.match(await book.innerText(),/离线示例/)
      assert.equal(await book.locator('input[type=password]').count(),0)
      assert.equal(await book.locator('input[type=date]').inputValue(),'2026-12-24')
      for(const width of [1280,320,390]){
        await page.setViewportSize({width,height:820})
        assert(await book.evaluate(el=>[el,...el.querySelectorAll('.book-paper,.book-nav,.book-days,.book-bottom,.book-entry')].every(x=>x.scrollWidth<=x.clientWidth+1)),'notebook overflow '+width)
        if(!denied)await shot('notebook-'+width)
        await book.locator('.book-preview').first().click()
        assert.equal(await book.locator('[data-count=facts]').textContent(),'2')
        assert.equal(await book.locator('[data-count=quotes]').textContent(),'4')
        assert.equal(await book.locator('.effect-related').textContent(),'我每天早上都会去看看薄荷')
        assert.equal(await book.locator('.effect-manual [data-day]').count(),1)
        assert(await book.evaluate(el=>[el,...el.querySelectorAll('.book-paper,.effect-grid,.effect-head,.effect-manual,.effect-grid div')].every(x=>x.scrollWidth<=x.clientWidth+1)),'impact overflow '+width)
        if(!denied)await shot('impact-'+width)
        await book.locator('[data-mode=correct]').click()
        assert.equal(await book.locator('[data-mode=correct]').getAttribute('aria-pressed'),'true')
        assert.match(await book.innerText(),/还需核对的同源记忆/)
        await book.locator(width===390?'.effect-manual [data-day]':'[data-book=back]').click()
        assert.equal(await book.locator('input[type=date]').inputValue(),'2026-12-24')
      }
      await book.locator('[data-book=today]').click()
      assert.match(await book.innerText(),/没有可展示的日记/)
      await book.locator('[data-tab=people]').click()
      assert.match(await book.innerText(),/照料植物/)
      await book.locator('[data-tab=sources]').click()
      await book.locator('.book-preview').last().click()
      assert.equal(await book.locator('[data-count=facts]').textContent(),'1')
      assert.equal(await book.locator('[data-count=minds]').textContent(),'0')
      assert.equal(await book.locator('.effect-manual button,.effect-related').count(),0)
      assert.match(await book.innerText(),/仍可能有转述/)
      await book.locator('[data-book=back]').click()
      await book.locator('[data-day="2026-12-21"]').click()
      assert.match(await book.innerText(),/迁入原话/)
      assert.equal(await book.locator('.book-diary').count(),0)
      await page.keyboard.press('Escape')
      await book.waitFor({state:'hidden'})
      assert.equal(await page.locator('.book-entry').count(),0)
      await page.setViewportSize({width:1366,height:920})
      console.log('PASS offline notebook, no key, empty day, profile, source navigation, both previews and 320/390px')
    }
    const original=await checkArt()
    await picker('chibi')
    await choose('portrait')
    assert.notEqual(original,await checkArt())
    await page.reload()
    if(denied){
      await current('chibi')
    }else{
      await current('portrait')
      await shot('portrait')
      await picker('portrait')
      await shot('picker')
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      await current('portrait')
      await page.setViewportSize({width:390,height:844})
      await picker('portrait')
      await shot('picker-mobile')
      await choose('chibi')
      await page.reload()
      await current('chibi')
      assert.equal(original,await checkArt())
      if(name==='diary'){
        await page.setViewportSize({width:1040,height:850})
        for(const [nav,tab] of [['character',1],['system',2]]){
          await page.locator('[data-do="nav:'+nav+'"]').first().click()
          await page.locator('.heading [data-do="tab:'+nav+':'+tab+'"]').click()
          await page.locator('[data-do=portrait]').first().click()
          await dialog.waitFor({state:'visible'})
          await option(nav==='character'?'portrait':'chibi').click()
          await dialog.waitFor({state:'hidden'})
        }
        await page.locator('[data-do="nav:home"]').first().click()
        await current('chibi')
      }else{
        await page.locator('[data-act=checks]').click()
        assert.equal(await page.locator('.checkline').count(),12)
        for(const [key,pattern] of Object.entries({link:/账号匹配/,modelResult:/已响应/,receipt:/OneBot 已确认发送请求/,journal:/同一数据目录/})){
          assert.match(await page.locator('[data-check="'+key+'"]').innerText(),pattern)
        }
        assert(await page.locator('.checks').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'mobile diagnostics overflow')
        await page.locator('[data-act=checks]').click()
      }
      await shot('chibi-mobile')
      if(name==='panel'){
        await page.locator('[data-act=group]').click()
        const social=page.locator('.inline .social')
        assert.match(await social.innerText(),/示例 · 可选授权（只读）/)
        assert.deepEqual(await social.locator('dd').allTextContents(),Array(4).fill('未启用'))
        assert.equal(await social.locator('button,input,a,[data-act],[role=switch]').count(),0)
        for(const width of [320,390]){
          await page.setViewportSize({width,height:844})
          assert(await social.evaluate(el=>[el,...el.querySelectorAll('*')].every(node=>node.scrollWidth<=node.clientWidth+1)),'mobile group permissions overflow at '+width)
        }
        await social.evaluate(el=>el.scrollIntoView({block:'center'}))
        await shot('group-mobile')
        await page.locator('.inline [data-act=change]').click()
        await page.locator('dialog[open] [type=submit]').click()
        assert.equal(await social.locator('.attention').innerText(),'已暂停')
        await page.locator('[data-act=refresh]').click()
        assert.equal(await social.locator('.attention').count(),0)
      }
      await page.evaluate(()=>localStorage.setItem('agent-soul.cover.v1','invalid:value'))
      await page.reload()
      await current('chibi')
      assert.equal(original,await checkArt())
    }
    assert.equal(external,0,name+' external requests')
    assert.equal(errors,0,name+' page errors')
    console.log('PASS',name,denied?'storage denied, temporary selection':'desktop and mobile picker, Escape, persistence')
  }finally{await context.close()}
}
;(async()=>{
  assert(diary&&panel&&executablePath&&folder,'Expected diary.html panel.html chrome screenshot-directory')
  const browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-sync','--disable-extensions','--disable-default-apps','--no-first-run','--disable-component-update']})
  try{
    for(const [name,file] of [['diary',diary],['panel',panel]]){
      for(const denied of [false,true])await check(browser,name,file,denied)
    }
  }finally{await browser.close()}
})().catch(error=>{console.error(error.message.slice(0,600));process.exitCode=1})
