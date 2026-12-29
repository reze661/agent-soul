// Build two equivalent local UIs. No packages, downloads or model access.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {paths,nav} from '../packages/companion-ui/navigation.mjs'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const read=f=>readFileSync(join(root,f),'utf8')
const image=name=>'data:image/png;base64,'+readFileSync(join(root,'packages/companion-ui',name+'.png')).toString('base64')
const js=s=>s.replace(/^import\s+.*?from\s+['"]\.\/life192-books\.mjs['"];?\s*$/gm,'').replace(/^export\s+(?=function|const|let|class)/gm,'')
const plain=s=>JSON.stringify(s).replaceAll('<','\\u003c')
export function buildLife(target) {
 const dir=resolve(target)
 mkdirSync(dir,{recursive:true})
 const modules=['life192-books.mjs','life192.mjs'].map(f=>js(read('packages/autonomy/'+f))).join('\n')
 if(/^(?:export|import)\s/m.test(modules)||/<\/script/i.test(modules))throw Error('unsupported engine build')
 const labels=Object.fromEntries(Object.entries(nav).map(([key,v])=>[key,v[0]]))
 const html=read('packages/companion-ui/life192.html')
   .replace('/*STYLE*/',()=>read('packages/companion-ui/life192.css'))
   .replace('/*ENGINE*/',()=>modules)
   .replace('/*APP*/',()=>read('packages/companion-ui/life192.js'))
   .replace('/*ICONS*/',()=>plain(paths)).replace('/*NAV*/',()=>plain(labels))
   .replace('<!--CHIBI-->',()=>image('chibi')).replace('<!--PORTRAIT-->',()=>image('portrait'))
 if(/\/\*(?:ENGINE|APP|STYLE|ICONS|NAV)\*\//.test(html))throw Error('incomplete build')
 writeFileSync(join(dir,'index.html'),html)
 for(const f of ['scripts/life_host.mjs','scripts/life_start.mjs','packages/autonomy/life192.mjs','packages/autonomy/life192-books.mjs','LICENSE','THIRD_PARTY_NOTICES.md']){
  mkdirSync(dirname(join(dir,f)),{recursive:true});copyFileSync(join(root,f),join(dir,f))
 }
 if(/[\r\n"%!]/.test(process.execPath))throw Error('unsafe launcher path')
 const fallback=process.platform==='win32'?process.execPath:'node'
 const cmd=['@echo off','setlocal DisableDelayedExpansion','cd /d "%~dp0" || exit /b 1','set "LIFE_OPEN="','if /i "%~1"=="--no-open" set "LIFE_OPEN=--no-open"','set "LIFE_NODE='+fallback+'"','if not exist "%LIFE_NODE%" set "LIFE_NODE=node"','"%LIFE_NODE%" --no-warnings "scripts\\life_start.mjs" %LIFE_OPEN%','if errorlevel 1 pause','endlocal',''].join('\r\n')
 writeFileSync(join(dir,'Start.cmd'),cmd,'utf8')
 console.log('Built offline prototype',dir)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2])throw Error('pass an output directory')
 buildLife(process.argv[2])
}
