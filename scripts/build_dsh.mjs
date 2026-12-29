// Build only from explicit source files. No recursive copy of a developer workspace.
import { readFileSync,writeFileSync,mkdirSync,lstatSync,realpathSync,existsSync,copyFileSync } from 'node:fs'
import { resolve,dirname,relative,join,isAbsolute,sep } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { buildClient } from './build_client.mjs'
import { createHash } from 'node:crypto'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const files=[
  'LICENSE','THIRD_PARTY_NOTICES.md','soul.config.example.json','scripts/notebook_review.mjs','scripts/share_review_key.mjs','scripts/social_digest.mjs',
  ...['index.mjs','runtime.mjs','config.mjs'].map(n=>'packages/dsh-plugin/'+n),
  'packages/shared/config.mjs','packages/channels/archive/index.mjs',
  ...['server','delivery','forward','inbound','recognize','journal','social','social-store','social-policy','group-pacing','public-reply'].map(n=>'packages/channels/onebot-qq/'+n+'.mjs'),
  ...['index','ingress','owner-context','pending-turns'].map(n=>'packages/channels/core-protocol/'+n+'.mjs'),
  ...['core.js','mind.mjs','owner-migration.mjs','legacy-fence.mjs','account-authority.mjs','owner-reflection.mjs','owner-backlog.mjs','owner-store.mjs','owner-notebook.mjs','legacy-notebook.mjs','owner-writer.mjs','owner-match.mjs','owner-plan-proof.mjs','owner-plan-review.mjs','owner-correction.mjs','owner-agenda.mjs','owner-retention.mjs',
      'p2_style.mjs','schema.mjs','segment.js','state_hint.js','state_tick.mjs'].map(n=>'packages/core-memoryd/'+n),
  ...['gif','owner','pack','review','rules','stage','style'].map(n=>'packages/expression/'+n+'.mjs'),
  ...['growth','interests','profile','review','stage','tone'].map(n=>'packages/persona/'+n+'.mjs'),
  ...['ledger','discoveries','note','policy','rhythm','scheduler'].map(n=>'packages/initiative/'+n+'.mjs'),
  ...['budget','stop','server'].map(n=>'packages/guard-proxy/'+n+'.mjs'),
  ...['DSH_RUNTIME','NOTEBOOK','INITIATIVE','EXPRESSION','PERSONA','OWNER_MIGRATION','LEGACY_HANDOFF_198','OWNER_CONTEXT','OWNER_WRITER','ONEBOT','GROUP_SOCIAL'].map(n=>'docs/'+n+'.md'),
]
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
// A sibling output has the repository's parent as its own parent (exactly "..").
export function isOutsideSourceTree(source, parent) {
  const rel=relative(source,parent)
  return isAbsolute(rel) || rel==='..' || rel.startsWith('..'+sep)
}
export function buildDsh(destination) {
  if(!destination || !isAbsolute(destination) || existsSync(destination))throw Error('new absolute output directory required')
  const parent=realpathSync(dirname(destination))
  if(!isOutsideSourceTree(realpathSync(root),parent))throw Error('use a directory outside the source tree')
  const dir=join(destination,'package')
  mkdirSync(destination)
  mkdirSync(dir)
  const manifest={}
  function put(name,src=null,body=null) {
    const target=join(dir,name)
    mkdirSync(dirname(target),{recursive:true})
    if (src) {
      const file=join(root,src), st=lstatSync(file)
      if (!st.isFile() || realpathSync(file)!==join(realpathSync(root),src))throw Error('unexpected source')
      copyFileSync(file,target)
    } else writeFileSync(target,body,{flag:'wx'})
    manifest[name]=digest(readFileSync(target))
  }
  for (const name of files)put(name,name)
  for (const name of ['package.json','cordis.patch.yml','dsh.runtime.example.json'])put(name,'packages/dsh-plugin/'+name)
  put('client.js',null,buildClient())
  put('index.mjs',null,"export { name,inject,apply } from './packages/dsh-plugin/index.mjs'\n")
  const meta=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  const archive=meta.name+'-'+meta.version+'.tgz'
  const tar=(...args)=>{
    const r=spawnSync('tar',args,{cwd:destination,encoding:'utf8',windowsHide:true})
    if(r.status!==0)throw Error('archive operation failed')
    return r.stdout
  }
  tar('-czf',archive,'package')
  const actual=tar('-tzf',archive).trim().split(/\r?\n/).filter(x=>!x.endsWith('/')).sort()
  const expected=Object.keys(manifest).map(n=>'package/'+n).sort()
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('archive contents differ')
  const sha256=digest(readFileSync(join(destination,archive)))
  writeFileSync(join(destination,'SHA256SUMS'),sha256+'  '+archive+'\n',{flag:'wx'})
  writeFileSync(join(destination,'contents.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'})
  return {archive,sha256,files:expected.length}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) console.log(buildDsh(process.argv[2]))
