// Package the identical client for file:// preview. This page has no network access.
import {writeFileSync} from 'node:fs'
import {buildClient} from './build_client.mjs'
const client=buildClient()
if(!process.argv[2] || /<\/script/i.test(client))throw Error('preview target required')
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Agent Soul · 模块管理演示</title><style>body{margin:0;background:#f6f8f6}#preview{min-height:100vh}@media(prefers-color-scheme:dark){body{background:#10201e}}</style></head>
<body><main id="preview"></main><script>
let panel
window.__ModuleLoader__={load(def){panel=def.factory(()=>({}))}}
${client}
const sample={version:157,notebook:true,notebookImpact:true,phase:'running',issue:'',control:true,delivery:true,paused:[],revision:'demo',voiceRequested:true,
checks:{configuration:'loaded',ingress:'listening',model:'configured',memory:'writer',voice:'missing',budget:'available',delivery:'permitted'},
transport:{kind:'ws',link:'ready',model:'responded',receipt:'confirmed',journal:'ready'},
inbound:{quotes:true,images:'configured',records:'missing'},
social:{state:'off',context:false,impression:false,share:false,proactive:false},
modules:{listener:true,guard:true,ownerMemory:true,reflection:true,persona:true,expression:true,stickers:true,voice:false,initiative:'deliver',group:true}}
let current=structuredClone(sample)
panel.mount(document.querySelector('#preview'),{
  impact(ref){
    const group=ref!=='c'.repeat(64)
    const related=group?[ref==='a'.repeat(64)?'b'.repeat(64):'a'.repeat(64)]:[]
    return {schema:1,ref,related,unlisted:false,legacy:{configured:true,diary:1,people:1},
      counts:{facts:group?2:1,quotes:group?4:1,plans:group?1:0,closedPlans:0,expressions:group?1:0,minds:group?1:0}}
  },
  notebook:{schema:2,today:'2026-12-25',offsetMinutes:480,truncated:false,
    diary:[{day:'2026-12-24',at:Date.parse('2026-12-25T00:10:00+08:00'),
      text:'傍晚，他说：“窗边的薄荷今天长出了四片新叶。”原来他每天早上都要去看看，今天终于等到了。'}],
    people:[{text:'他喜欢照料植物。说起窗台上的小事时，连新叶有几片也记得很清楚。',at:Date.parse('2026-12-24T20:00:00+08:00')}],
    memories:[{ref:'a'.repeat(64),text:'窗边的薄荷今天长出了四片新叶',at:Date.parse('2026-12-24T17:45:00+08:00'),source:'native'},
      {ref:'b'.repeat(64),text:'我每天早上都会去看看薄荷',at:Date.parse('2026-12-24T17:45:00+08:00'),source:'native'},
      {ref:'c'.repeat(64),text:'给薄荷换了个陶盆',at:Date.parse('2026-12-21T10:20:00+08:00'),source:'migration'}]},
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
