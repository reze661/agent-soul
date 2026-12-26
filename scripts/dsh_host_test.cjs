// Exercise Cordis, WebServer, SlotCore and React with a minimal desktop shell and a local fixture identity.
// Optional fixtures are supplied outside the source tree. No installation or production profile.
const {resolve,isAbsolute}=require('node:path')
const [bundle,fixtures,chrome]=process.argv.slice(2)
if (![bundle,fixtures,chrome].every(x=>x && isAbsolute(x)))throw Error('absolute package, fixture directory and Chromium executable required')
const fixture=resolve(fixtures)
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const {createServer}=require('node:http'),{pathToFileURL}=require('node:url'),{join}=require('node:path')
const {readFileSync,writeFileSync,mkdtempSync,rmSync}=require('node:fs')
const listen=s=>new Promise((ok,no)=>s.once('error',no).listen(0,'127.0.0.1',()=>ok(s.address().port)))
const close=s=>new Promise(ok=>{s.close(ok);s.closeAllConnections()})
;(async()=>{
const folder=bundle,app=await import(pathToFileURL(join(folder,'index.mjs')))
const js=readFileSync(join(folder,'client.js'),'utf8')
const dir=mkdtempSync(join(fixture,'host-')),file=join(dir,'cfg.json')
const ephemeral=createServer(),port=await listen(ephemeral)
await close(ephemeral)
const cfg=JSON.parse(readFileSync(join(folder,'dsh.runtime.example.json'),'utf8'))
cfg.dshRuntime.enabled=true
cfg.dataDir=dir
cfg.ports.onebot=port
Object.assign(cfg.channels.onebot,{enabled:true,selfId:'2',ownerId:'10',allowedPrivateUsers:['10'],allowedGroups:['90'],participantsInformed:true,allowModelProcessing:true,sessionId:'example',deliveryEnabled:false})
writeFileSync(file,JSON.stringify(cfg))
process.env.ONEBOT_ADAPTER_TOKEN='PREVIEW-DUMMY-ONLY-FIXTURE'
process.env.AGENT_SOUL_PANEL_KEY='TEST-ONLY-ADMIN-DUMMY-LOCAL-SESSION-148'
const {Context}=await import(pathToFileURL(join(fixture,'node_modules/@deepseek-ai/cordis/lib/index.js')))
const {WebServer}=await import(pathToFileURL(join(fixture,'node_modules/@deepseek-ai/dsh-host-webserver/lib/index.js')))
const ctx=new Context()
const web=ctx.plugin(WebServer,{host:'127.0.0.1',port:0,compression:'none'})
const wait=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,15))}throw Error('startup timeout')}
await wait(()=>ctx.webServer?.port)
const base='http://127.0.0.1:'+ctx.webServer.port
const route={path:'/api/agent-soul-runtime'}
const testHeader={'x-offline-fixture':require('node:crypto').randomUUID()}
const state=async()=>await fetch(base+route.path+'/status',{headers:testHeader,redirect:'error'})
let fiber
async function host(){
 fiber=ctx.plugin(app,{configPath:file})
 await wait(()=>[2,3].includes(fiber.state))
 assert.equal(fiber.state,2)
}
async function dispose(){if(fiber){await fiber.dispose();fiber=null}}
const body='<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f6f8f6}</style><div id="app"></div><script src="/react.js"></script><script src="/react-dom.js"></script><script src="/shell.js"></script><script src="/slots.js"></script><script src="/client.js"></script><script>boot()</script>'
const localScripts={'/':body,'/shell.js':String.raw`const modules=new Map()
window.__ModuleLoader__={load(def){modules.set(def.id,def.factory(name=>{if(name==='react')return React;throw Error(name)}))}}
function boot(){
 const core=new (modules.get('@deepseek-ai/dsh-client-ui-slots').SlotCore)()
 const down=[],children={'main':{kind:'keyed',scope:'root'},'settings.section':{kind:'list',scope:'root'},'sidebar.panellist':{kind:'list',scope:'root'}}
 const rootOff=core.register({name:'root',children},()=>null)
 const register=(o,c)=>core.register(o,c)
 const slots={register,inject(k,fn){
  if(!core.specDynamic(k))throw Error(k)
  const val=fn()
  if(typeof val==='function')return val
  const dispose=[...val]
  return ()=>dispose.reverse().forEach(fn=>fn())
 }}
 const app=modules.get('dsh-agent-soul')
 app.apply({slots,effect:f=>down.push(f())})
 const mount=ReactDOM.createRoot(document.querySelector('#app'))
 for(const k of Object.keys(children))if(core.entries(k).length!==1)throw Error('bad registration '+k)
 const view=location.search==='?settings'?'settings.section':'main'
 mount.render(React.createElement(core.entries(view)[0].component))
 window.shutdown=()=>{
  mount.unmount()
  down.reverse().forEach(d=>d())
  const count=Object.keys(children).reduce((n,k)=>n+core.entries(k).length,0)
  rootOff()
  return count
 }
}`,'/slots.js':readFileSync(join(fixture,'node_modules/@deepseek-ai/dsh-client-ui-slots/lib/client.js')),'/client.js':js,'/react.js':readFileSync(join(fixture,'react.js')),'/react-dom.js':readFileSync(join(fixture,'react-dom.js'))}
for(const [path,data] of Object.entries(localScripts)){
 ctx.webServer.register({kind:'exact',path,auth:'required',handler:(req,res)=>{
  res.setHeader('content-type',path==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8')
  res.end(data)
 }})
}
let browser
try{
await host()
assert.equal((await state()).status,503)
const grant=new AbortController()
ctx.on('webserver/authorize',(req,policy)=>{
 const h=req.headers.get?.('x-offline-fixture')??req.headers['x-offline-fixture']
 return policy==='required' && h===testHeader['x-offline-fixture'] ? {kind:'allow',peer:{signal:grant.signal}}:{kind:'deny',status:401}
})
assert.equal((await fetch(base+route.path+'/status')).status,401)
for(let i=0;i<3;i++){
 const r=await state()
 assert.equal(r.status,200)
 const body=await r.json()
 assert.equal(body.version,161)
 assert.equal(body.notebookApply,false)
 assert.equal(body.notebookConfirm,false)
 assert.equal(body.expressionReview,false)
 assert.equal(body.shareReview,false)
 assert.equal(body.shareApproval,false)
 assert.equal(body.checks.delivery,'preview')
 assert.equal(body.transport.kind,'http')
 assert.equal(body.transport.link,'listening')
 assert.equal(body.transport.model,'untried')
 assert.equal(body.transport.receipt,'none')
 assert.equal(body.delivery,false)
 await dispose()
 assert.equal((await state()).status,404)
 await host()
}
console.log('PASS real Cordis + DSH WebServer, HTTP 503/401 without admission, authenticated status, 3 reloads with released prefix')
browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']})
const p=await browser.newPage({extraHTTPHeaders:testHeader,viewport:{width:1250,height:910},colorScheme:'light'})
p.setDefaultTimeout(5000)
const errors=[]
p.on('pageerror',e=>{console.log(String(e).slice(0,150));errors.push(String(e))})
const external=[]
await p.route('**/*',r=>{
 if(r.request().url().startsWith(base+'/'))return r.continue()
 external.push(r.request().method())
 return r.abort()
})
const btn=s=>p.locator('[data-act="'+s+'"]:visible')
await p.goto(base+'/?settings')
await p.locator('[data-bg-open]').click()
await p.locator('[data-bg-id=portrait]').click()
assert.equal(await p.locator('.as148').getAttribute('data-bg-current'),'portrait')
await btn('checks').click()
const checkText=key=>p.locator('[data-check="'+key+'"]').innerText()
assert.equal(await p.locator('.brand small').textContent(),'v168')
assert.equal(await p.locator('.as-workspace').count(),0)
assert.equal(await p.locator('.checkline').count(),12)
assert.match(await checkText('delivery'),/仅预览/)
assert.match(await checkText('ingress'),/HTTP 入口/)
assert.match(await checkText('link'),/不适用/)
assert.match(await checkText('modelResult'),/尚未调用/)
assert.match(await checkText('receipt'),/暂无回执/)
// Exercise optional v148 fields with local snapshots, without connecting to a QQ account.
const original=await (await state()).json()
let snapshot
await p.route('**/api/agent-soul-runtime/status',r=>r.fulfill({json:snapshot}))
const showSnapshot=async (transport,ingress='listening',overrides={})=>{
 snapshot={...original,transport,checks:{...original.checks,ingress},...overrides}
 await btn('refresh').click()
 await p.locator('.refresh:enabled').waitFor()
}
await showSnapshot(undefined,undefined,{social:undefined,version:148,notebook:true})
assert.equal(await btn('notebook').count(),0)
assert.equal(await p.locator('.checkline').count(),8)
assert.match(await checkText('ingress'),/消息入口/)
await btn('group').click()
const social=p.locator('.social:visible')
const noPermissions=Array(4).fill('未启用')
const permissionLabels=()=>social.locator('dd').allTextContents()
assert.deepEqual(await permissionLabels(),noPermissions)
assert.match(await p.locator('.detail:visible').innerText(),/只回应明确的 @/)
assert.deepEqual(await social.locator('dt').allTextContents(),['同群同一人近 60 秒的前文','仅记发言者本人的兴趣类别','主人问起时分享','主动向主人转述'])
assert.match(await social.innerText(),/可选授权（只读）/)
assert.match(await social.innerText(),/分享和转述须逐条审核，已授权也可能没有可发内容/)
const showSocial=(social,paused=[])=>showSnapshot(original.transport,'listening',{social,paused})
const grants={state:'ready',context:true,impression:false,share:true,proactive:false}
await showSocial(grants)
assert.equal(await p.locator('.checkline').count(),12)
assert.deepEqual(await permissionLabels(),['已授权','未启用','已授权','未启用'])
assert.equal(await social.locator('button,input,a,[data-act],[role=switch]').count(),0)
assert.equal(await p.locator('.detail:visible button').count(),1)
assert.match(await btn('change').innerText(),/暂停群聊回应/)
await showSocial({state:'ready',context:'true',impression:true,share:'private-fixture',proactive:true,extra:'<b>private-fixture</b>'})
assert.deepEqual(await permissionLabels(),['未启用','已授权','未启用','已授权'])
assert(!(await p.content()).includes('private-fixture'))
await showSocial({state:'ready',context:true})
assert.deepEqual(await permissionLabels(),['已授权','未启用','未启用','未启用'])
for(const [state,paused,reason] of [['paused',[],'已暂停'],['ready',['group'],'已暂停'],['unavailable',[],'暂不可用']]){
 await showSocial({...grants,state},paused)
 assert.deepEqual(await permissionLabels(),noPermissions)
 assert.equal(await social.locator('.attention').innerText(),reason)
}
await showSnapshot({...original.transport,pacing:'failed'},'listening',{social:grants,modules:{...original.modules,group:false}})
assert.equal(await social.locator('.attention').innerText(),'限频异常')
assert.match(await social.innerText(),/检查限频库/)
assert.deepEqual(await permissionLabels(),noPermissions)
await showSocial({...grants,state:'private-fixture'})
assert.deepEqual(await permissionLabels(),noPermissions)
assert(!(await p.content()).includes('private-fixture'))
console.log('PASS read-only group permissions, missing and malformed values, paused and unavailable states')
const ws={kind:'ws',link:'verifying',model:'untried',receipt:'none',journal:'ready'}
await showSnapshot(ws,'unavailable')
assert.match(await checkText('ingress'),/WebSocket 入口/)
assert.match(await checkText('link'),/核验中/)
assert.doesNotMatch(await checkText('ingress'),/端口占用/)
await showSnapshot({...ws,link:'mismatch',model:'failed',receipt:'unknown',journal:'failed'},'unavailable')
for(const [key,pattern] of Object.entries({link:/账号不符/,modelResult:/调用失败/,receipt:/结果未知/,journal:/不可用/})){
 assert.match(await checkText(key),pattern)
 assert.equal(await p.locator('[data-check="'+key+'"] .attention').count(),1)
}
await showSnapshot({...ws,link:'ready',model:'responded',receipt:'pending'})
assert.match(await checkText('link'),/账号匹配/)
assert.match(await checkText('modelResult'),/已响应/)
assert.match(await checkText('receipt'),/等待回执/)
assert.match(await checkText('journal'),/同一数据目录/)
await showSnapshot({...ws,link:'ready',model:'responded',receipt:'confirmed',journal:'<b>private-fixture</b>'})
assert.match(await checkText('receipt'),/OneBot 已确认发送请求，无法据此判断对方是否收到或阅读/)
assert.match(await checkText('journal'),/未检查/)
assert(!(await p.content()).includes('private-fixture'))
await p.locator('[data-check=receipt]').click()
assert.equal(await btn('listener').getAttribute('aria-pressed'),'true')
const inputs=p.locator('.inbound:visible')
assert.deepEqual(await inputs.locator('dd').allTextContents(),['未开启','未开启','未开启'])
await showSnapshot(ws,'listening',{inbound:{quotes:true,images:'configured',records:'missing'}})
assert.deepEqual(await inputs.locator('dd').allTextContents(),['已开启','已配置','服务不可用'])
await showSnapshot(ws,'listening',{inbound:{quotes:1,images:'<b>private-fixture</b>',records:'private-fixture'}})
assert.deepEqual(await inputs.locator('dd').allTextContents(),['未检查','未检查','未检查'])
assert(!(await p.content()).includes('private-fixture'))
await showSnapshot(ws,'listening',{inbound:undefined})
assert.equal(await inputs.count(),0)
console.log('PASS inbound scope, missing service, untrusted values and older runtime')
await p.unroute('**/api/agent-soul-runtime/status')
console.log('PASS transport checks, legacy v148 fallback, redacted unknown values and listener navigation')
assert.equal(await p.evaluate(()=>window.shutdown()),0)
// Real authorization failures should produce an actionable error, not an empty panel.
await p.route('**/api/agent-soul-runtime/status',r=>r.fulfill({status:401,body:''}))
await p.reload()
await p.locator('[role=alert]').filter({hasText:'宿主尚未授权'}).waitFor()
assert.equal(await btn('change').count(),0)
const workspace=p.locator('.as-workspace[aria-busy=false]')
const nav=key=>workspace.locator('.ws-nav [data-nav="'+key+'"]:visible')
const sub=i=>workspace.locator('[data-sub="'+i+'"]:visible')
const visit=async key=>{
 await nav(key).click()
 assert.equal(await nav(key).getAttribute('aria-pressed'),'true')
}
const modules=async()=>{
 await visit('system')
 if(await sub(1).getAttribute('aria-pressed')!=='true')await sub(1).click()
 await workspace.locator('.as148 .hero').waitFor()
}
const noAccess=async()=>{
 await workspace.waitFor()
 assert.equal(await workspace.locator('[data-open-book]:enabled,[data-act=notebook],.book-entry,.book-search,dialog.as-book[open]').count(),0)
 assert.equal(await workspace.locator('[data-open-expression]:enabled,dialog.as-expression-review[open]').count(),0)
}
const privateRequests=[]
const recordPrivate=req=>{if(['/notebook','/expressions'].some(path=>req.url().startsWith(base+route.path+path)))privateRequests.push(req.method())}
p.on('request',recordPrivate)
await p.goto(base)
await noAccess()
await p.unroute('**/api/agent-soul-runtime/status')
// A pre-notebook status cannot grant access, even if it contains newer-looking flags.
await p.route('**/api/agent-soul-runtime/status',r=>r.fulfill({json:{...original,version:148,notebook:true,notebookImpact:true}}))
await p.reload()
await noAccess()
await modules()
await noAccess()
await p.unroute('**/api/agent-soul-runtime/status')
await p.reload()
await noAccess()
assert.equal(await nav('home').getAttribute('aria-pressed'),'true')
assert.equal(await workspace.getAttribute('data-bg-current'),'portrait')
const decodeCover=target=>target.evaluate(async el=>{
 const url=getComputedStyle(el).backgroundImage.match(/url\(["']?(data:image\/png;base64,[^"')]+)/)
 if(!url)throw Error('expected embedded PNG')
 const image=new Image()
 image.src=url[1]
 await image.decode()
 if(image.naturalWidth<1200)throw Error('missing embedded cover')
})
await decodeCover(workspace.locator('.ws-cover'))
assert.deepEqual(await p.evaluate(()=>Object.entries(localStorage)),[['agent-soul.cover.v1','portrait']])
await p.screenshot({path:join(fixture,'host-home.png')})
for(const [key,count] of Object.entries({memory:5,character:5,daily:6,platform:6,model:4,system:3})){
 await visit(key)
 assert.equal(await workspace.locator('[data-sub]:visible').count(),count,key)
 for(let i=1;i<=count;i++){
  await sub(i).click()
  assert.equal(await sub(i).getAttribute('aria-pressed'),'true',key+' '+i)
  await noAccess()
 }
}
await visit('home')
await workspace.locator('.ws-cover').waitFor()
await modules()
await decodeCover(workspace.locator('.as148 .hero'))
p.off('request',recordPrivate)
assert.deepEqual(privateRequests,[])
console.log('PASS main slot, all sections, locked and legacy status, no notebook traffic, shared cover decoded in home and module views')
await btn('group').click()
assert.deepEqual(await permissionLabels(),noPermissions)
await p.screenshot({path:join(fixture,'host-initial.png')})
await btn('change').click()
const confirm=p.locator('.as148 dialog[open]')
const submit=async key=>{await confirm.locator('input').fill(key);await confirm.locator('[type=submit]').click()}
await submit('wrong')
await confirm.locator('[role=alert]').filter({hasText:'未能操作'}).waitFor()
assert.equal(await confirm.locator('input').inputValue(),'')
await submit(process.env.AGENT_SOUL_PANEL_KEY)
await p.waitForFunction(()=>document.querySelector('[data-act=group]').textContent.includes('已暂停'))
assert.equal((await (await state()).json()).delivery,false)
await p.reload()
await modules()
await btn('group').click()
assert.match(await btn('group').innerText(),/已暂停/)
assert.equal(await social.locator('.attention').innerText(),'已暂停')
await btn('change').click()
await submit(process.env.AGENT_SOUL_PANEL_KEY)
await p.waitForFunction(()=>document.querySelector('[data-act=group]').textContent.includes('已配置'))
await p.mouse.move(0,0)
await p.reload()
await modules()
await btn('group').click()
assert.equal(await social.locator('.attention').count(),0)
assert.deepEqual(await permissionLabels(),noPermissions)
await p.screenshot({path:join(fixture,'host-restored.png')})
assert(!((await p.content()).includes(process.env.AGENT_SOUL_PANEL_KEY)))
await dispose()
delete process.env.AGENT_SOUL_PANEL_KEY
await host()
await p.reload()
await modules()
await btn('group').click()
assert.equal(await btn('change').count(),0)
assert.match(await p.locator('.detail:visible').innerText(),/只读模式/)
await require('./notebook_browser.cjs')({folder,fixture,dir,file,cfg,p,host,dispose,state,base})
await require('./correction_browser.cjs')({folder,fixture,dir,file,cfg,p,host,dispose,state,base})
await require('./agenda_browser.cjs')({folder,fixture,dir,file,cfg,p,host,dispose,state,base})
await require('./expression_browser.cjs')({folder,fixture,dir,file,cfg,p,host,dispose,state,base})
await require('./share_review_browser.cjs')({folder,fixture,dir,file,cfg,p,host,dispose,state,base})
assert.deepEqual(errors,[])
assert.deepEqual(external,[])
console.log('PASS SlotCore + React page and settings -> same-origin plugin, wrong key, pause, reload, restore, read-only and zero external destinations')
}finally{await browser?.close();await dispose();await web.dispose();rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
