import { createHash } from 'node:crypto'
import { readFileSync, lstatSync, realpathSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preferenceHint } from './interests.mjs'
import { growthLines } from './growth.mjs'
import { advanceAffect } from '../core-memoryd/state_tick.mjs'
import { hintOf } from '../core-memoryd/state_hint.js'

const root=fileURLToPath(new URL('../../',import.meta.url))
const hash=s=>createHash('sha256').update(s).digest('hex')
export const profileBinding=c=>hash(JSON.stringify(['onebot',String(c.selfId),String(c.ownerId)]))
const validText=(s,n)=>typeof s==='string' && s.trim() && s.length<=n && !s.includes('\0')
export function publicPersona(cfg) {
  const t=cfg.persona?.publicPrompt
  return validText(t,500) ? t.trim()+'\n' : ''
}

const neutral=at=>({ts:at,energy:0.72,valence:0.1,arousal:0.3,social:0.5,curiosity:0.35,tension:0,last_inbound_at:null})
function affectOK(s) {
  return Number.isSafeInteger(s?.ts) && s.ts>0 && (s.last_inbound_at===null ||
    Number.isSafeInteger(s.last_inbound_at) && s.last_inbound_at>0 && s.last_inbound_at<=s.ts) &&
    ['energy','valence','arousal','social','curiosity','tension'].every(k=>
      Number.isFinite(s[k]) && s[k]>=(k==='valence'?-1:0) && s[k]<=1)
}

export function readProfile(c) {
  const path=c.ownerProfilePath
  if (!path) return null
  try {
    if (!isAbsolute(path) || /^[/\\]{2}/.test(path)) throw Error()
    const st=lstatSync(path)
    if (!st.isFile() || st.size>131072) throw Error()
    const rel=relative(root,realpathSync(path))
    if (!isAbsolute(rel) && !rel.startsWith('..'+sep)) throw Error()
    const raw=readFileSync(path,'utf8')
    const p=JSON.parse(raw)
    if (p.schema!==1 || p.binding!==profileBinding(c) || !validText(p.ownerCard,2400) ||
        (p.affect!==undefined && !affectOK(p.affect))) throw Error()
    const core=[]
    for (const k of ['values','self','about_master']) {
      const v=p.core?.[k]
      if (v===undefined) continue
      if (!validText(v,500)) throw Error()
      core.push(v.trim())
    }
    growthLines(p.growth,Date.now())
    return {revision:hash(raw),card:p.ownerCard.trim(),core,growth:p.growth,affect:p.affect,interests:p.interests}
  } catch { throw Error('owner profile unavailable or mismatched') }
}

export function ownerPersona(cfg, profile, tone, prior, now, text) {
  const parts=[profile?.card || cfg.persona?.rolePrompt || 'Reply naturally and respect privacy.']
  if (profile?.core.length) parts.push('长期设定与关系背景，仅供理解。'+JSON.stringify(profile.core))
  const base=prior ?? profile?.affect
  const state=base && base.ts<=now && now-base.ts<6*3600000 ? base : neutral(now)
  const tz=cfg.persona?.timezoneOffsetHours
  const next=advanceAffect(state,[{at:now,is_self:0},{at:now,is_self:1}],now,Number.isFinite(tz)?tz:8)
  if (!tone?.gentle && profile) {
    const interest=!tone && preferenceHint(text,profile.interests,now)
    if (interest) parts.push(interest)
    const changes=growthLines(profile.growth,now)
    if (changes.length) parts.push('近期稳定的个人倾向，仅作背景，不能覆盖关系和边界。'+JSON.stringify(changes))
    const hint=hintOf(next,now,{disableFakeSleep:true})
    if (!tone && !interest && hint && !hint.parts.includes('没什么起伏')) parts.push(hint.text)
  }
  if (tone) parts.push(tone.hint)
  return {parts,next}
}
