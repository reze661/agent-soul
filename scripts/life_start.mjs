// Explicit user launch only. A window may be closed without stopping the local clock.
import {readFileSync,mkdirSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {startHost} from './life_host.mjs'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const directory=join(root,'local-data'), file=join(directory,'.session')
const local=/^http:\/\/127\.0\.0\.1:\d{1,5}\/#[A-Za-z0-9_-]{43}$/
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function previous(){
 for(let i=0;i<10;i++){
  try{
   const value=readFileSync(file,'utf8')
   if(local.test(value)){
    const u=new URL(value)
    const r=await fetch(u.origin+'/api/view',{headers:{Authorization:'Bearer '+u.hash.slice(1)},redirect:'error',signal:AbortSignal.timeout(1000)})
    if(r.ok && (await r.json()).v===1)return value
   }
  }catch{}
  await sleep(150)
 }
 throw Error('The local clock is busy. Reopen its existing window or close its console before restarting.')
}
let host
try{
 mkdirSync(directory,{recursive:true})
 let url
 try{
  host=await startHost({directory,html:readFileSync(join(root,'index.html'),'utf8')})
  url=host.url
  if(!local.test(url))throw Error('Unexpected local session format')
  const tmp=file+'.'+process.pid
  writeFileSync(tmp,url,{mode:0o600,flag:'wx'});renameSync(tmp,file)
  process.on('exit',()=>{try{if(readFileSync(file,'utf8')===url)unlinkSync(file)}catch{}})
  let stopping=false
  const close=async()=>{if(stopping)return;stopping=true;await host.close()}
  process.once('SIGINT',close);process.once('SIGTERM',close)
  console.log('小鱼的独立生活 · 本机原型\n请保留这个窗口。关闭网页后，运行中的时钟会继续。\n结束时可在网页的「系统」中停止，或在此按 Ctrl+C。')
 }catch(e){
  if(e.code!=='LIFE_ALREADY_RUNNING')throw e
  url=await previous()
 }
 if(!local.test(url))throw Error('Invalid session')
 if(process.platform==='win32'&&!process.argv.includes('--no-open')){
  const child=spawn(join(process.env.SystemRoot,'System32','rundll32.exe'),['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'})
  child.on('error',()=>console.error('请复制本机链接到浏览器。'))
  child.unref()
 }
 console.log('仅限本机使用，请不要分享此链接。\n'+url)
}catch(e){
 if(host)await host.close()
 console.error('本机原型未能启动。请检查 Node 24 和目录写入权限，保留原有数据。',e.code||e.message)
 process.exitCode=1
}
