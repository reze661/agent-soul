// Review helper for explicitly selected offline snapshots. The old global
// core and growth tables cannot prove identity. Return a separate draft,
// never a live profile. This module is not imported by the message handler.
import { createHash } from 'node:crypto'
import { profileBinding, readProfile } from './profile.mjs'
import { loadViews } from './interests.mjs'
import { updateGrowth } from './growth.mjs'

const DAY=86400000
const allowedCore=['values','self','about_master']
export function reviewLegacy(c, {coreDb,pluginDb,viewDb,character,now=Date.now()}={}) {
  const current=readProfile(c)
  if (!current || !Number.isSafeInteger(now) || now<=0 || !/^[1-9]\d*$/.test(c.ownerId) ||
      !/^[1-9]\d*$/.test(c.selfId) || c.selfId===c.ownerId) throw Error('missing local binding')
  const binding=profileBinding(c)
  const draft={binding,sourceRevision:current.revision,core:{},growth:[],interests:[],skipped:0}
  if (coreDb) {
    for(const k of allowedCore) {
      const row=coreDb.prepare('SELECT content FROM core_blocks WHERE id=?').get(k)
      if (!row) continue
      const s=row.content
      if (typeof s!=='string' || !s.trim() || s.length>500 || s.includes('\0')) {draft.skipped++;continue}
      draft.core[k]=s.trim()
    }
  }
  if (viewDb) {
    if (typeof character!=='string' || !character.trim()) throw Error('missing character')
    draft.interests=loadViews(viewDb,character,now)
  }
  if (pluginDb) {
    const row=pluginDb.prepare("SELECT value FROM kv WHERE key='growth'").get()
    const items=row ? JSON.parse(row.value)?.items : []
    if (!Array.isArray(items) || items.length>40) throw Error('invalid growth source')
    const seen=new Set()
    for (const i of items) {
      const skip=()=>{draft.skipped++}
      if (i?.status!=='active' || i.by!=='digest' || !Array.isArray(i.evidence) ||
          i.evidence.length<5 || i.evidence.length>12 || i.evidence.some(e=>
            e?.channelId!=='private:'+c.ownerId || !Number.isSafeInteger(e.at) || e.at<=0 || e.at>now)) {
        skip();continue
      }
      const times=new Set(i.evidence.map(e=>e.at))
      const days=new Set([...times].map(t=>Math.floor((t+DAY/3)/DAY)))
      if (times.size<5 || days.size<3) {skip();continue}
      const {target,text}=i
      // Validate length, category and content with the same rules as manual editing.
      try {updateGrowth({schema:1,binding},binding,{action:'add',target,text,at:now})}
      catch { skip();continue }
      const fingerprint=createHash('sha256').update(JSON.stringify([target,text.trim()])).digest('hex')
      if (seen.has(fingerprint)) {skip();continue}
      seen.add(fingerprint)
      draft.growth.push({target,text:text.trim(),days:days.size,observations:times.size})
    }
  }
  return draft
}
