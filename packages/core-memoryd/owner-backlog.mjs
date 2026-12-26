// Short-lived pending owner assertions in the existing writer's transaction.
// These rows are not history, evidence, model output or an outbound job queue.
import { createHash } from 'node:crypto'
import { unsafe } from './owner-match.mjs'

export const backlogSchema = `CREATE TABLE IF NOT EXISTS owner_pending (
  input TEXT PRIMARY KEY NOT NULL, output TEXT UNIQUE NOT NULL, scope TEXT NOT NULL,
  at INTEGER NOT NULL, text TEXT NOT NULL, proof TEXT NOT NULL, stamp TEXT NOT NULL
)`
const lifetime=12*3600000, limit=32
const identifier=/^[a-f0-9]{64}$/
const optOut=/(?:别|不要|不用|无需|不许|禁止)(?:再|给我|把.{0,24}?)?(?:记|存|保存|留存|学|写入)|忘掉|请忘记|忘记(?:刚才|上一?[条句])/u
const sensitive=/口令|令牌|私钥|身份证|银行卡|(?:api[_ -]?key|password|bearer|token)\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu
export const eligibleText=text=>typeof text==='string' && !!text.trim() && text.length<=900 && !declinesPrevious(text) &&
  [text,text.normalize('NFKC')].every(s=>!optOut.test(s) && !unsafe.test(s) && !sensitive.test(s))
// Restrict retroactive opt-out to an explicit, standalone reference. It can
// only drop the newest unprocessed input, never edit a committed memory.
const ref='(?:我?(?:刚才|刚刚)(?:我)?(?:说的?|发的?)?(?:那)?(?:[一这]?[句条]|事情|事|内容|话)?(?:话|消息)?|上一?[条句](?:话|消息)?)'
const verb='(?:(?:不要|不用|别)(?:再)?(?:记录|记住|记下来|记|保存|存|留存)|忘掉|忘记)'
const priorOptOut=new RegExp('^(?:请|麻烦你)?(?:'+ref+verb+'|'+verb+ref+'|(?:别|不要)把'+ref+'(?:记下来|记住|保存))(?:了|吧|啊)?$','u')
export const declinesPrevious=text=>priorOptOut.test(text.normalize('NFKC').replace(/[\s,。.!！~～]/gu,''))
const stampOf=({input,output,scope,at,text,proof})=>createHash('sha256')
  .update(JSON.stringify([input,output,scope,at,text,proof])).digest('hex')

// Only a row read here can stand in for its already-hashed receipt pair.
// A caller supplying arbitrary digest strings cannot bypass writer.inScope.
export function openBacklog(db,{now,transaction,advance,allowed,keys,known,blocked,readProof}) {
  const staged=new WeakMap()
  const list=db.prepare('SELECT * FROM owner_pending ORDER BY at,rowid')
  const remove=db.prepare('DELETE FROM owner_pending WHERE input=? OR output=?')
  const exists=db.prepare('SELECT stamp FROM owner_pending WHERE input=?')
  const clash=db.prepare('SELECT 1 FROM owner_pending WHERE input IN (?,?) OR output IN (?,?)')
  const insert=db.prepare('INSERT INTO owner_pending(input,output,scope,at,text,proof,stamp) VALUES(?,?,?,?,?,?,?)')
  const validTime=(r,t)=>Number.isSafeInteger(r.at) && r.at>0 && r.at<=t && t-r.at<lifetime
  const matching=(r,scope,t)=>allowed() && identifier.test(scope) && r.scope===scope &&
    identifier.test(r.input) && identifier.test(r.output) && r.input!==r.output &&
    validTime(r,t) && eligibleText(r.text) && (!r.proof || identifier.test(r.proof)) && stampOf(r)===r.stamp
  const clear=()=>transaction(()=>{
    if(db.prepare('DELETE FROM owner_pending').run().changes) advance()
  })
  function decline(scope,last) {
    return transaction(()=>{
      const r=db.prepare('SELECT * FROM owner_pending WHERE scope=? ORDER BY at DESC,rowid DESC LIMIT 1').get(scope)
      if(!r || (last && keys(last)?.input!==r.input))return false
      db.prepare('INSERT OR IGNORE INTO owner_revoked(key,at) VALUES(?,?)').run(r.input,now())
      remove.run(r.input,r.input)
      advance()
      return true
    })
  }
  function stage(row,scope) {
    if (!allowed() || !eligibleText(row.text)) return false
    const pair=keys(row)
    if (!pair) return false
    const r={...row,...pair,scope}
    r.stamp=stampOf(r)
    return transaction(()=>{
      if(!matching(r,scope,now()) || [r.input,r.output].some(k=>blocked(k)||known(k)) ||
         clash.get(r.input,r.output,r.input,r.output) || list.all().length>=limit) return false
      insert.run(r.input,r.output,r.scope,r.at,r.text,r.proof,r.stamp)
      return true
    })
  }
  // Remove invalidated work even when the live conversation is empty.
  function batch(scope,live) {
    const records=transaction(()=>{
      const t=now(), kept=[]
      let changed=false
      for(const r of list.all()) {
        if(!matching(r,scope,t) || [r.input,r.output].some(k=>blocked(k)||known(k))) {
          remove.run(r.input,r.input)
          changed=true
        } else kept.push(r)
      }
      if(changed) advance()
      return kept
    })
    const seen=new Set(), rows=[]
    for(const r of records) {
      seen.add(r.input);seen.add(r.output)
      if(rows.length===4)continue
      if(r.proof && readProof(r)!==r.proof) {
        transaction(()=>{ if(remove.run(r.input,r.input).changes)advance() })
        continue
      }
      const row=Object.freeze({text:r.text,at:r.at})
      staged.set(row,r)
      rows.push(row)
    }
    for(const row of live) {
      const pair=keys(row)
      if(!pair || seen.has(pair.input) || seen.has(pair.output))continue
      seen.add(pair.input);seen.add(pair.output)
      rows.push(row)
    }
    rows.sort((a,b)=>a.at-b.at)
    return rows.slice(0,4)
  }
  function valid(rows) {
    return allowed() && rows.every(row=>{
      const r=staged.get(row)
      return !r || (validTime(r,now()) && exists.get(r.input)?.stamp===r.stamp &&
        (!r.proof || readProof(r)===r.proof))
    })
  }
  return {clear,stage,batch,valid,decline,
    pair:row=>staged.get(row) ?? keys(row),
    drop:key=>remove.run(key,key).changes>0,
    complete(rows) {
      let changed=false
      for(const row of rows) {
        const r=staged.get(row)
        if(!r)continue
        if(remove.run(r.input,r.input).changes!==1)throw Error('pending source lost')
        changed=true
      }
      return changed
    }}
}
