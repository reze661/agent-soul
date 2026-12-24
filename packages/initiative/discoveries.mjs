import { lstatSync,readFileSync } from 'node:fs'
import { isAbsolute,join } from 'node:path'
import { parseNote,noteTopics } from './note.mjs'
import { hash } from './ledger.mjs'
import { minute,hour } from './policy.mjs'

// Read only the three legacy slots authorized for this exact conversation.
// No browsing, archive reads, writes to the original receipt file, or direct links.
const slots=['morning','afternoon','evening']
function read(dir,name) {
  const file=join(dir,name+'.json')
  const st=lstatSync(file)
  if (!st.isFile() || st.size>4096)throw Error('invalid note')
  return {at:st.mtimeMs,data:JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))}
}
export function picks(c,now,blocked) {
  const dir=c.initiative.discoveryDir
  if (!dir || !isAbsolute(dir) || /^[/\\]{2}/.test(dir)) return []
  const owner=hash(['private:'+c.ownerId,c.sessionId])
  const list=()=>{
    const cfg=read(dir,'binding').data
    if (cfg.enabled!==true || cfg.owner!==owner || cfg.selfId!==undefined && cfg.selfId!==c.selfId)return []
    let receipts
    try {receipts=read(dir,'receipts').data}
    catch(e){if(e.code!=='ENOENT')throw e}
    if (receipts!==undefined && (!receipts || receipts.owner!==owner || !Array.isArray(receipts.seen) ||
        !Number.isFinite(receipts.last) || now-receipts.last<24*hour))return []
    const notes=[]
    for (const slot of slots) {
      try {
        const {data,at}=read(dir,slot)
        const n=parseNote(data,at,now)
        if (n?.urgent && now-at>=25*minute && now-at<=7*hour && !receipts?.seen.includes(n.key) &&
            !noteTopics(n).some(x=>blocked.has(x)) && !blocked.has('*')) {
          notes.push({...n,proactive:true,tags130:noteTopics(n),fingerprint:hash([slot,data,at])})
        }
      } catch { /* absent, untrusted or malformed slot */ }
    }
    return notes.sort((a,b)=>b.at-a.at)
  }
  try {return list()}catch{return []}
}