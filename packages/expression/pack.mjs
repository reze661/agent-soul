// The host chooses one owner-bound pack. Never resolve paths from model output.
import { readFileSync,lstatSync,realpathSync,writeFileSync,renameSync,existsSync,unlinkSync } from 'node:fs'
import { isAbsolute,relative,join,sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash,randomUUID } from 'node:crypto'
import { profileBinding } from '../persona/profile.mjs'
import { reviewed,verifiedImage } from './rules.mjs'

const root=fileURLToPath(new URL('../../',import.meta.url))
export const digest=s=>createHash('sha256').update(s).digest('hex')
const hex=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
function read(file) {
  const st=lstatSync(file)
  if (!st.isFile() || st.size>2*1024*1024) throw Error('invalid pack file')
  return readFileSync(file,'utf8')
}
function folder(path) {
  if (typeof path!=='string' || !isAbsolute(path) || /^[/\\]{2}/.test(path) || !lstatSync(path).isDirectory()) throw Error('invalid pack location')
  const dir=realpathSync(path), rel=relative(root,dir)
  if (!isAbsolute(rel) && !rel.startsWith('..'+sep)) throw Error('pack inside repository')
  return dir
}
function overlay(pack) {
  const changes=new Map()
  for (const e of pack.edits) {
    const stack=changes.get(e.id) ?? []
    if (e.change.reset) stack.length=0
    else if (e.change.undo) stack.pop()
    else stack.push(e.change)
    changes.set(e.id,stack)
  }
  const edited=Object.fromEntries([...changes].map(([id,list])=>[id,list.at(-1)]))
  const labels=Object.fromEntries(pack.all.map(i=>[i.id,i]))
  return reviewed(pack.all,labels,{data:{edited}})
}

export function readPack(c) {
  const dir=folder(c.expression.packDir), binding=profileBinding(c)
  const raw=read(join(dir,'reviewed.json')), manifest=JSON.parse(raw)
  if (manifest.schema!==1 || manifest.binding!==binding || !Array.isArray(manifest.items) ||
      manifest.items.length>5000) throw Error('unbound pack')
  const ids=new Set()
  const all=manifest.items.map(x=>{
    if (!hex(x.id) || ids.has(x.id) || typeof x.file!=='string' ||
        !x.file.startsWith(x.id+'.') || !/^[a-f0-9]{64}\.(gif|png|webp|jpg)$/.test(x.file) ||
        !Array.isArray(x.avoid??[]) || x.avoid?.some(t=>typeof t!=='string')) throw Error('invalid entry')
    ids.add(x.id)
    return x
  }).filter(x=>!x.blocked && !x.hold)
  const path=join(dir,'corrections.json')
  const journal=existsSync(path)?read(path):''
  const state=journal?JSON.parse(journal):{schema:1,binding,edits:[]}
  if (state.schema!==1 || state.binding!==binding || !Array.isArray(state.edits) || state.edits.length>2048 ||
      state.edits.some(e=>!hex(e.id) || !e.change || !Array.isArray(e.refs) || e.refs.length!==4 || !e.refs.every(hex))) throw Error('invalid corrections')
  const pack={dir,path,binding,revision:digest(raw+'\n'+journal),all,edits:state.edits}
  pack.items=overlay(pack)
  return pack
}

export function saveChanges(c,pack,edits) {
  if (edits.length>2048 || readPack(c).revision!==pack.revision) throw Error('stale corrections')
  const tmp=join(pack.dir,'.edit-'+randomUUID()+'.tmp')
  try {
    writeFileSync(tmp,JSON.stringify({schema:1,binding:pack.binding,edits}),{flag:'wx',mode:0o600})
    renameSync(tmp,pack.path)
  } finally { if (existsSync(tmp)) unlinkSync(tmp) }
}

export function imageOf(pack,item) {
  if (!pack || !item) return null
  try {
    const segment=verifiedImage(pack.dir,item)
    if (!segment) return null
    const b=Buffer.from(segment.data.file.slice(9,41),'base64')
    const ext=item.file.split('.').at(-1)
    const ascii=(a,n)=>b.subarray(a,a+n).toString('ascii')
    const formats={gif:/^GIF8[79]a$/.test(ascii(0,6)),png:b.subarray(0,8).toString('hex')==='89504e470d0a1a0a',
      jpg:b.subarray(0,3).toString('hex')==='ffd8ff',webp:ascii(0,4)==='RIFF' && ascii(8,4)==='WEBP'}
    return formats[ext] ? segment : null
  } catch { return null }
}
