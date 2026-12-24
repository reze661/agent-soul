// Standalone, offline preview. No API credentials, network or persistent browser state.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,dirname,isAbsolute} from 'node:path'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const [target,family='爸爸']=process.argv.slice(2)
if(!isAbsolute(target||'')||existsSync(target)||!/^[-\p{L}]{1,12}$/u.test(family))throw Error('new absolute HTML destination and optional family label required')
const source=(file,encoding='utf8')=>readFileSync(resolve(root,'packages',file),encoding)
const art=source('companion-ui/sunset.png','base64')
const css=source('companion-ui/style.css')
const app=source('companion-ui/app.js')
// Keep the existing module controls under System. Discard the old decorative assets in this build.
const runtime=source('dsh-plugin/client.js').replaceAll('\r\n','\n')
  .replace(/    const pond=\x60[\s\S]+?\x60\n    const css=/,"    const pond=''\n    const css=")
  .replace(/      const logo=.*\n/,"      const logo=''\n")
  .replace(/    function Mark\([\s\S]*?    function apply\(ctx\)/,'    function Mark(){return null}\n    function apply(ctx)')
if(runtime.includes('<svg class="as-pond"')||!runtime.includes('function mount('))throw Error('check embedded client format')
const bridge=`let hostPanel
window.__ModuleLoader__={load(def){hostPanel=def.factory(()=>({}))}}
${runtime}
delete window.__ModuleLoader__
const sample={family:${JSON.stringify(family)}}
const initial={version:148,phase:'running',issue:'',control:true,delivery:false,paused:[],revision:'demo',voiceRequested:true,
checks:{configuration:'loaded',ingress:'listening',model:'skipped',memory:'reader',voice:'missing',budget:'available',delivery:'preview'},
modules:{listener:true,guard:true,ownerMemory:true,reflection:false,persona:true,expression:true,stickers:true,voice:false,initiative:'off',group:true}}
let current=structuredClone(initial)
const resetRuntime=()=>{current=structuredClone(initial)}
const mountRuntime=root=>hostPanel.mount(root,{
  read(reset){if(reset)resetRuntime();return structuredClone(current)},
  write({module,paused}){
    if(!['group','stickers'].includes(module))throw Error()
    const next=new Set(current.paused)
    if(paused)next.add(module);else next.delete(module)
    current.paused=[...next]
    return structuredClone(current)
  }
})`
const payload=bridge+'\n'+app
if(/<\/script/i.test(payload))throw Error('unsafe inline script')
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'">
<title>肥鱼的一天 · Agent Soul</title>
<style>${css}.cover,.picture,.avatar{background-image:url("data:image/png;base64,${art}")}.custom .cover,.custom .avatar,.custom .picture{background-image:var(--portrait)}</style></head>
<body><aside id="side"></aside><button id="veil" data-do="menu" aria-label="收起菜单"></button><main><header id="bar"></header><div id="page"></div></main>
<dialog id="dialog" aria-labelledby="dialogTitle"></dialog><div id="toast" role="status"></div>
<input id="picture" type="file" accept="image/jpeg,image/png,image/webp" hidden><input id="importFile" type="file" accept="application/json" hidden>
<script>${payload}</script></body></html>`
writeFileSync(target,html,{flag:'wx'})
console.log('Built offline companion preview',Buffer.byteLength(html),'bytes')