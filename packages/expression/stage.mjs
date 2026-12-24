// Offline import of explicitly reviewed files. Never enabled by chat input.
import { mkdirSync,readFileSync,writeFileSync,realpathSync,lstatSync } from 'node:fs'
import { dirname,isAbsolute,join,relative,sep } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'
import { profileBinding } from '../persona/profile.mjs'
import { reviewed } from './rules.mjs'
import { readPack,imageOf } from './pack.mjs'

function json(file) {
  const st=lstatSync(file)
  if (!st.isFile() || st.size>8*1024*1024) throw Error('invalid review source')
  return JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
}
export function stagePack(c,source,review,destination) {
  if (![c.ownerId,c.selfId].every(id=>typeof id==='string' && /^[1-9]\d{0,19}$/.test(id)) ||
      c.selfId===c.ownerId || ![source,review,destination].every(p=>isAbsolute(p) && !/^[/\\]{2}/.test(p)))
    throw Error('invalid binding or path')
  const root=fileURLToPath(new URL('../../',import.meta.url))
  const rel=relative(root,realpathSync(dirname(destination)))
  if (!isAbsolute(rel) && !rel.startsWith('..'+sep)) throw Error('destination inside repository')
  const {items}=json(join(source,'pack.json')), labels=json(review)
  if (!Array.isArray(items) || items.length>5000 || labels.version!==1 || !labels.labels) throw Error('invalid input')
  const candidates=reviewed(items.filter(x=>!x.hold),labels.labels,null)
  const taken=new Set(), entries=[]
  mkdirSync(destination,{recursive:false,mode:0o700})
  for (const x of candidates) {
    if (!/^[a-f0-9]{64}$/.test(x.id) || taken.has(x.id) ||
        !Array.isArray(x.avoid??[]) || x.avoid?.some(t=>typeof t!=='string') ||
        !/^[\w-]+\.(gif|webp|jpg|png)$/.test(x.file)) continue
    const image=imageOf({dir:source},x)
    if (!image) continue
    const file=x.id+'.'+x.file.split('.').at(-1)
    writeFileSync(join(destination,file),Buffer.from(image.data.file.slice('base64://'.length),'base64'),{flag:'wx',mode:0o600})
    entries.push({id:x.id,file,tags:x.tags,mood:x.mood,avoid:x.avoid??[]})
    taken.add(x.id)
  }
  const manifest=JSON.stringify({schema:1,binding:profileBinding(c),items:entries})
  if (!entries.length || Buffer.byteLength(manifest)>2*1024*1024) throw Error('invalid output')
  writeFileSync(join(destination,'reviewed.json'),manifest,{flag:'wx',mode:0o600})
  const pack=readPack({...c,expression:{packDir:destination}})
  if (pack.items.length!==entries.length || !pack.items.every(x=>imageOf(pack,x))) throw Error('staging verification')
  return {total:items.length,reviewed:candidates.length,staged:entries.length,skipped:items.length-entries.length}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [config,source,review,destination]=process.argv.slice(2)
    console.log(stagePack(json(config).channels.onebot,source,review,destination))
  } catch {
    console.error('Pack not activated. Check inputs, binding and empty destination.')
    process.exitCode=1
  }
}
