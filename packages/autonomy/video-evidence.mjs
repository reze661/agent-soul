// Trusted hosts bind a specific synthetic media edition and its track annotations.
// No browser, media download, inference call or public account operation here.
import { createHash } from 'node:crypto'
import { observationFingerprint } from '../channels/adapters/observations.mjs'
import { reference, timestamp } from './choice.mjs'

export const sha = data => createHash('sha256').update(data).digest('hex')
const hash = x => typeof x==='string' && /^[a-f0-9]{64}$/.test(x)
const text = x => typeof x==='string' && x.trim()===x && x.length>0 && x.length<=240 &&
  !/[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(x)
export const exact = (o,keys) => o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k))
const requireShape = valid => { if (!valid) throw Error('invalid synthetic video evidence') }

// Accept only the public metadata previously validated by the platform adapter.
// The digest is an identity check, never a claim to have opened the video.
export function videoListing(event,grant,now) {
  const proof=observationFingerprint(event,grant,now)
  if (!proof || !['douyin_status','bili.search','bili.recommend','bili.popular'].includes(event.source)) return null
  const platform=event.source==='douyin_status'?'douyin':'bilibili'
  const id=grant.url.split('/').at(-1)
  const title=platform==='douyin'?event.payload.result.video.title:
    event.payload.find(item=>item?.bvid===id)?.title
  if (!text(title)) return null
  return {platform,ref:'clip-'+sha(grant.url).slice(0,32),title,proof,
    until:Math.min(grant.until,event.observedAt+18*3600000)}
}

// Authenticate track, position, identity and text together. Ordinary comments
// have no playback position. An absent track stays absent, including silent audio.
export function normalizeVideo(raw) {
  requireShape(exact(raw,['origin','platform','ref','revision','title','observedAt','expiresAt',
    'durationMs','mediaHash','audioHash','tracks']) && raw.origin==='synthetic' &&
    ['local','bilibili','douyin'].includes(raw.platform) && text(raw.title))
  const {origin,platform,ref,revision,title,observedAt,expiresAt,durationMs,mediaHash,audioHash}=raw
  reference(ref,revision)
  requireShape(timestamp(expiresAt)>timestamp(observedAt) &&
    Number.isSafeInteger(durationMs) && durationMs>0 && durationMs<=3_600_000 &&
    (mediaHash===null||hash(mediaHash)) && (audioHash===null||hash(audioHash)) &&
    Array.isArray(raw.tracks) && raw.tracks.length<=96)
  const used=new Set()
  const tracks=Array.from(raw.tracks,row=>{
    requireShape(exact(row,['id','kind','from','to','text']) && typeof row.id==='string' &&
      /^[a-z][a-z0-9-]{0,31}$/.test(row.id) && !used.has(row.id) && text(row.text))
    const {id,kind,from,to}=row
    requireShape(['frame','sound','subtitle','danmaku','comment'].includes(kind))
    used.add(id)
    if (kind==='comment') requireShape(from===null && to===null)
    else requireShape(Number.isSafeInteger(from) && Number.isSafeInteger(to) &&
      from>=0 && from<to && to<=durationMs)
    if (kind==='frame') requireShape(hash(mediaHash))
    if (kind==='sound') requireShape(hash(audioHash))
    return {id,kind,from,to,text:row.text}
  })
  return {origin,platform,ref,revision,title,observedAt,expiresAt,durationMs,mediaHash,audioHash,tracks}
}

export function videoFingerprint(raw) {
  return sha(JSON.stringify(normalizeVideo(raw)))
}

export function prepareVideo(input,grant,at,soul) {
  const v=normalizeVideo(input)
  requireShape(grant?.enabled===true && grant.soulId===soul && grant.fingerprint===videoFingerprint(v) &&
    timestamp(grant.since)<=v.observedAt && v.observedAt<=at && timestamp(grant.until)>at &&
    v.expiresAt>at)
  let until=Math.min(v.expiresAt,grant.until)
  if (v.platform!=='local') {
    const listing=videoListing(grant.event,grant.publicGrant,at)
    requireShape(listing && listing.proof===grant.listingProof && listing.ref===v.ref &&
      listing.title===v.title && listing.platform===v.platform && v.observedAt>=grant.event.observedAt)
    until=Math.min(until,listing.until)
    requireShape(until>at)
  }
  return {v,until}
}

// Return exact source spans, never model-written descriptions. The provider
// chooses evidence, not a relabelled or invented version of that evidence.
export function selectEvidence(reply,tracks) {
  if (exact(reply,['decision']) && reply.decision==='pass') return []
  if (!exact(reply,['decision','citations']) || reply.decision!=='note' ||
      !Array.isArray(reply.citations) || reply.citations.length<1 || reply.citations.length>10) return null
  const seen=new Set(), saved=[]
  for (const c of reply.citations) {
    if (!exact(c,['id','kind','from','to','quote']) || seen.has(c.id)) return null
    const row=tracks.find(t=>t.id===c.id)
    if (!row || c.kind!==row.kind || c.from!==row.from || c.to!==row.to ||
        !text(c.quote) || !row.text.includes(c.quote)) return null
    seen.add(c.id)
    saved.push({id:row.id,kind:row.kind,from:row.from,to:row.to,quote:c.quote})
  }
  return saved
}
