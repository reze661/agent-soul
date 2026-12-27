// Optional isolated UI check. Requires locally installed playwright-core and Chrome.
// Validate the exact two delivered files before loading the approved bytes in memory.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve, join, dirname, relative, sep, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { studioExample } from './autonomy_studio_demo.mjs'
import { verifyStudio } from '../packages/autonomy/studio.mjs'

const {chromium}=createRequire(import.meta.url)('playwright-core')
const [input,shots,...extra]=process.argv.slice(2)
if(!input||extra.length||[input,shots].some(s=>s!==undefined&&(!s||s.split(/[\\/]/).includes('..')||/^[/\\]{2}/.test(s))))
  throw Error('supply the demo directory and optionally a new screenshot directory')
const directory=resolve(input)
const {html,report}=verifyStudio(directory,studioExample())
const screenshots=[]
let destination
if(shots){
  destination=resolve(shots)
  const parent=dirname(destination)
  for(const base of [directory,realpathSync(fileURLToPath(new URL('../',import.meta.url)))]){
    const diff=relative(base,destination)
    if(!isAbsolute(diff)&&diff!=='..'&&!diff.startsWith('..'+sep))throw Error('use a separate screenshot directory')
  }
  if(relative(realpathSync(parent),parent))throw Error('use a direct parent')
}
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--disable-sync','--disable-extensions','--disable-background-networking','--no-first-run'
]})
try {
  for(const width of [1366,1040,840,661,660,390,320]){
    const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false,
      viewport:{width,height:width>=950?930:844},reducedMotion:'reduce'})
    const errors=[]
    try{
      await context.route('**/*',route=>{errors.push('unexpected request');return route.abort()})
      context.on('request',r=>{if(!r.url().startsWith('data:image/png;'))errors.push('unexpected resource')})
      const page=await context.newPage()
      page.setDefaultTimeout(6000)
      page.on('pageerror',err=>errors.push(err.message))
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
      page.on('popup',()=>errors.push('unexpected popup'))
      await page.setContent(html,{waitUntil:'load'})
      const by=id=>page.locator('#'+id)
      const assertFits=async()=>{
        const overflow=await page.evaluate(()=>[...document.querySelectorAll(
          'html,body,main,section,header,.panel,form,button,.legend,.axis,summary,.outcome'
        )].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.className||e.tagName))
        assert.deepEqual(overflow,[],'horizontal overflow at '+width)
      }
      const cover=await page.locator('.cover').evaluate(async el=>{
        const image=new Image(),style=getComputedStyle(el)
        image.src=style.backgroundImage.slice(5,-2)
        await image.decode()
        const box=el.getBoundingClientRect(),range=document.createRange()
        range.selectNodeContents(el.querySelector('h1'))
        const title=range.getBoundingClientRect()
        return {size:style.backgroundSize,position:style.backgroundPosition,offline:!navigator.onLine,
          clear:innerWidth<=660?(title.top-box.top)/box.height>.55:(title.right-box.left)/box.width<.55}
      })
      assert(cover.offline&&cover.clear,'context or title at '+width)
      assert.equal(cover.size,width<=660?'auto 81%':'cover')
      assert.match(cover.position,width<=660?/^76% 0(?:%|px)$/:/^66% 45%$/)
      assert.equal(await by('winner').innerText(),'橘子号快了 2 秒')
      assert.equal(await by('mean').getAttribute('aria-pressed'),'true')
      assert.equal(await page.locator('.dot').count(),10)
      assert.deepEqual(JSON.parse(await by('initial').textContent()),report.input)
      await assertFits()
      if(destination&&(width===1366||width===390))screenshots.push(['小鱼的工作台-'+width+'.png',await page.screenshot({fullPage:true})])
      await by('median').click()
      assert.equal(await by('winner').innerText(),'青叶号快了 4 秒')
      assert.equal(await by('median').getAttribute('aria-pressed'),'true')
      await page.locator('summary').click()
      assert((await by('method').innerText()).includes('平均数是 16 秒，中位数是 10 秒'))
      await assertFits()
      if(destination&&width===1366)screenshots.push(['换个算法.png',await page.screenshot({fullPage:true})])
      await by('example').click()
      assert.equal(await by('winner').innerText(),'这回两艘船一样快')
      await by('left').fill('1,,3')
      assert(await by('error').isVisible())
      assert(!(await by('chart').isVisible()))
      await by('left').fill('8，9，10，11')
      await by('right').fill('7 11 12 14')
      await by('right').press('Enter')
      assert.equal(await by('winner').innerText(),'青叶号快了 2 秒')
      await by('left').fill(Array(32).fill(999999).join(','))
      await by('right').fill('1')
      assert.equal(await page.locator('.dot').count(),33)
      await assertFits()
      if(width===1366){
        for(const invalid of ['', '-1', '1.1', '3e2', '22，', '1000001', Array(33).fill(0).join(' '),
          '<script>throw Error(1)</script>']){
          await by('left').fill(invalid)
          await by('calculate').click()
          assert.equal(await by('left').getAttribute('aria-invalid'),'true')
          assert(await by('error').isVisible())
        }
        await by('left').fill('0')
        await by('right').fill('0,0')
        assert.equal(await by('winner').innerText(),'这回两艘船一样快')
      }
      await by('reset').click()
      assert.equal(await by('winner').innerText(),'橘子号快了 2 秒')
      assert.equal(context.pages().length,1)
      assert.deepEqual(await context.storageState(),{cookies:[],origins:[]})
      assert.deepEqual(errors,[])
      console.log('PASS',width,'offline, cover, arithmetic, input, reset, no overflow or external requests')
    }finally{await context.close()}
    assert.equal(browser.contexts().length,0)
  }
}finally{await browser.close()}
if(destination){
  mkdirSync(destination,{mode:0o700})
  for(const [name,bytes] of screenshots)writeFileSync(join(destination,name),bytes,{mode:0o600,flag:'wx'})
}
