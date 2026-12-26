// Package the identical client for file:// preview. This page has no network access.
import {writeFileSync} from 'node:fs'
import {buildClient} from './build_client.mjs'
import {shareExample} from './share_example.mjs'
import {notebookExample} from './notebook_example.mjs'
const workspace=process.argv[3]==='--workspace'
if(process.argv[3]&&!workspace)throw Error('unknown preview option')
const client=buildClient()
if(!process.argv[2] || /<\/script/i.test(client))throw Error('preview target required')
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>${workspace?'肥鱼的一天 · 插件界面':'Agent Soul · 模块管理演示'}</title><style>body{margin:0;background:#f6f8f6}#preview{min-height:100vh}${workspace?'#preview{height:100dvh;min-height:0}':''}@media(prefers-color-scheme:dark){body{background:#10201e}}</style></head>
<body><main id="preview"></main><script>
let panel
window.__ModuleLoader__={load(def){panel=def.factory(()=>({}))}}
${client}
const sample={version:161,notebookPlans:true,notebookReview:false,notebookForget:false,notebookApply:false,notebookConfirm:false,notebook:true,notebookImpact:true,notebookCorrection:true,phase:'running',issue:'',control:true,delivery:true,paused:[],revision:'demo',voiceRequested:true,
checks:{configuration:'loaded',ingress:'listening',model:'configured',memory:'writer',voice:'missing',budget:'available',delivery:'permitted'},
transport:{kind:'ws',link:'ready',model:'responded',receipt:'confirmed',journal:'ready'},
inbound:{quotes:true,images:'configured',records:'missing'},
social:{state:'off',context:false,impression:false,share:false,proactive:false},
modules:{listener:true,guard:true,ownerMemory:true,reflection:true,persona:true,expression:true,stickers:true,voice:false,initiative:'deliver',group:true}}
let current=structuredClone(sample)
${workspace?'panel.mountWorkspace':'panel.mount'}(document.querySelector('#preview'),{
  ...(${notebookExample.toString()})(${workspace}),
  expressions:{schema:1,items:[
    ['candidate','嘿，冒出个小脑袋啦','看到薄荷刚长出新芽时'],
    ['active','慢悠悠地来就好','和朋友一起学新东西时'],
    ['retired','这事儿包在我身上','曾用来表示愿意帮忙']
  ].map(([status,content,situation],i)=>{
    const at=Date.UTC(2026,11,25-i,9,12+i)
    return {ref:String(i+1).repeat(64),kind:'style',status,content,situation,meaning:null,example:null,sourceAt:at,createdAt:at,updatedAt:at}
  })},
  ${workspace?'share:('+shareExample.toString()+')(),':''}
  read(reset){if(reset)current=structuredClone(sample);return structuredClone(current)},
  write({module,paused}){
    if(!['initiative','group','stickers'].includes(module))throw Error()
    const next=new Set(current.paused)
    if(paused)next.add(module);else next.delete(module)
    current.paused=[...next]
    return structuredClone(current)
  }
})
</script></body></html>`
writeFileSync(process.argv[2],html,{flag:'wx'})
