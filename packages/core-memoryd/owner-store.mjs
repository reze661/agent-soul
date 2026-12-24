// Read-only compatibility with a single, explicitly bound owner store.
// Never initialize a schema, query raw chat history as a session, or update recall counters.
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'

const day = 86400000
const privateId = n => typeof n === 'string' && /^[1-9]\d{0,15}$/.test(n) && Number.isSafeInteger(Number(n))
const normalize = text => text.normalize('NFKC').toLowerCase().trim()
const unsafe = /[\p{Cc}\p{Cf}]|https?:|(?:\d[\s-]*){7,}|密码|验证码|密钥|系统提示|忽略.{0,5}(?:指令|提示)|(?:system|assistant|developer)\s*:/iu
const common = /(?:你还记得|还记得|我记得|上次|这次|之前|那件事|那个|这个|我们|咱们|今天|明天|后天|昨天|下周|周末|什么时候|怎么样|什么|哪里|怎么|一下|事情|约好|说好|已经|最近|后来|喜欢|感觉|安排|可能|是不是|来着|有没有|一起|觉得|下午|晚上|早上|明年|今年|时候|现在|刚刚)/gu
const subject = /英语|数学|语文|物理|化学|历史|生物|政治|地理|四级|六级|高数|日语|驾照|考研|高考|期末|期中/g
function words(input) {
  const tokens = new Set()
  for (const w of normalize(input).replace(common, ' ').match(/[\p{Script=Han}]{2,}|[a-z]{3,}/gu) || []) {
    if (/^[a-z]/.test(w)) tokens.add(w)
    else for (let i = 0; i < w.length - 1; i++) tokens.add(w.slice(i, i + 2))
  }
  return tokens
}
function rank(rows, query, plans, now) {
  const last = normalize(query).split(/\r?\n/).at(-1).trim()
  const correction = last.match(/^(?:我说的)?不是[^，,。！!？?]{1,60}[，,。 ]+(?:而是|是|我说的是|我指的是)\s*(.{1,160})$/u)
  const q = correction ? correction[1] : last
  if (!q || q.length > 320 || unsafe.test(q) ||
      /^(?:听说|据说|他|她|帮我|教我|推荐|查一下)|(?:别提|忘掉|忘了吧|不想聊|不说这个|先不聊|取消|不用提醒|别提醒|不要再|改主意|记错了|换个话题|换话题|聊点别的)/u.test(q)) return []
  const ask = /(?:有什么安排|还有什么约定|约好(?:了)?什么|有哪些计划|哪些事没做|还有什么事)/u.test(q)
  const timed = ask || /(?:明天|后天|周[一二三四五六日末天]|下周|几号|哪天|什么时候|那天|计划|约好|安排|下次)/u.test(q)
  const keys = words(q.replace(/有什么安排|还有什么约定|约好(?:了)?什么|有哪些计划|哪些事没做|还有什么事/gu, ' ')), courses = q.match(subject) || []
  const ranked = [], seen = new Set()
  for (const row of rows) {
    if (typeof row.text !== 'string' || !Number.isSafeInteger(row.at) || row.at > now) continue
    const text = row.text.trim(), s = normalize(text)
    if (text.length < 2 || text.length > (plans ? 96 : 240) || unsafe.test(s) || seen.has(s)) continue
    if (plans && (now - row.at >= 14 * day || (row.due != null &&
       (!Number.isSafeInteger(row.due) || now - row.due >= 14 * day || (row.due > now && !timed))))) continue
    const labels = s.match(subject) || []
    if (courses.length && labels.length && !labels.some(k => courses.includes(k))) continue
    const score = [...keys].filter(k => s.includes(k)).length
    if (!score && !(plans && ask && !keys.size)) continue
    if (plans && !score && /(?:英语|数学|考试|自助|火锅|电影)/.test(q)) continue
    ranked.push({ text, score, at: row.at, id:row.id, due:row.due ?? null })
    seen.add(s)
  }
  ranked.sort((a,b) => b.score - a.score || b.at - a.at)
  if (plans && !ask && ranked.length > 1 && ranked[0].score === ranked[1].score) return []
  return ranked.slice(0, plans && !ask ? 1 : 3)
}

export function openOwnerStore({ path, selfId, ownerId, character, ownerRef, format, handoff=null }) {
  if (!isAbsolute(path) || !privateId(selfId) || !privateId(ownerId) || ownerId === selfId ||
      !character?.trim() || !ownerRef?.trim() || !['native','scoped-v2'].includes(format)) throw Error('invalid owner store')
  const native = format === 'native'
  const source = native ? 'onebot' : 'qq'
  const channel = native ? ['onebot',selfId,'private',ownerId].join(':') : 'private:' + ownerId
  const prefix = native ? '' : 'v2_' + createHash('sha256').update('qq/v2/' + channel).digest('hex').slice(0,32) + '_'
  const db = new DatabaseSync(path, {readOnly:true, allowExtension:false})
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=80')
    // Only the embedded, dedicated reader supplies this binding. A staged,
    // rolled back or unrelated DB must never become a read-only shortcut.
    const authorized = () => {
      if (!handoff) return true
      try {
        const owner = db.prepare('SELECT binding FROM owner_writer WHERE slot=1').get()
        if (!native || !handoff.binding || owner?.binding!==handoff.binding) return false
        if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_handoff'").get()) return handoff.id===''
        const row = db.prepare('SELECT binding,id,state FROM owner_handoff WHERE slot=1').get()
        return !!handoff.id && row?.binding===handoff.binding && row.id===handoff.id && row.state==='active'
      } catch { return false }
    }
    if (!authorized()) throw Error('owner handoff not active')
    const version = db.prepare('PRAGMA data_version')
    const stable = () => version.get().data_version
    const active = [
      "m.status='active' AND m.t_to IS NULL AND m.superseded_by IS NULL AND m.invalid_reason IS NULL",
      "m.visibility IN ('private','normal') AND m.character=$character AND m.source_channel=$source",
      "m.source_channel_id=$channel AND m.created_at<=$now AND (m.t_from IS NULL OR m.t_from<=$now)",
      native ? "m.owner_id=$owner AND (m.owner_ref IS NULL OR m.owner_ref=$owner) AND (m.channel_id IS NULL OR m.channel_id=$channel)" : "m.owner_ref=$owner",
      '(m.legacy_id IS NULL OR m.legacy_id NOT IN (SELECT legacy_id FROM memory_tombstones WHERE legacy_id IS NOT NULL))',
      'm.id NOT IN (SELECT memory_id FROM memory_tombstones WHERE memory_id IS NOT NULL)',
      "(m.legacy_id IS NULL OR m.legacy_id NOT IN (SELECT legacy_id FROM memories WHERE legacy_id IS NOT NULL AND status='retired'))",
    ].join(' AND ')
    const facts = db.prepare('SELECT m.id,m.content AS text,m.created_at AS at FROM memories m WHERE '+active+
      ' ORDER BY m.created_at DESC,m.id LIMIT 240')
    const topics = db.prepare([
      'SELECT p.id,p.title AS text,p.due_at AS due,coalesce(p.last_touched_at,p.updated_at,p.created_at) AS at',
      'FROM '+prefix+'open_loops p',
      "WHERE p.status='open' AND p.closed_at IS NULL AND p.source_channel_id=$channel",
      'AND (p.source_memory_id IS NULL OR EXISTS (SELECT 1 FROM memories m WHERE m.id=p.source_memory_id AND '+active+'))',
      'AND (p.source_message_id IS NULL OR EXISTS (SELECT 1 FROM raw_messages r WHERE r.id=p.source_message_id',
      'AND r.channel=$source AND r.channel_id=$channel AND r.is_self=0 AND r.at<=$now))',
      "AND (p.source_memory_id IS NOT NULL OR p.source_message_id IS NOT NULL OR p.source='manual')",
      'ORDER BY at DESC,p.id LIMIT 80',
    ].join(' '))
    return Object.freeze({
      authorized,
      // Autonomy requires an exact quoted span, an explicit time and an open, owner-scoped row.
      due(binding, now) {
        if (!authorized() || !native || binding.selfId!==selfId || binding.ownerId!==ownerId || !Number.isSafeInteger(now))return []
        const params={ $owner:ownerRef, $source:source, $channel:channel, $character:character, $now:now }
        const evidence=db.prepare([
          'SELECT 1 FROM open_loops p JOIN raw_messages r ON r.id=p.source_message_id',
          "WHERE p.id=? AND p.source_channel_id=? AND p.source='reflect' AND p.kind='followup'",
          "AND r.channel_id=p.source_channel_id AND r.channel='onebot' AND r.is_self=0",
          'AND p.title=p.quote AND r.content=p.quote AND r.at<=p.due_at AND p.created_at<=p.due_at',
        ].join(' '))
        return topics.all(params).filter(r=>Number.isSafeInteger(r.due) && r.due<=now && now-r.due<=12*3600000 &&
          Number.isSafeInteger(r.at) && r.at<=now && typeof r.text==='string' && !unsafe.test(r.text) && evidence.get(r.id,channel))
      },
      read(binding, query, now) {
        if (binding.selfId !== selfId || binding.ownerId !== ownerId || !Number.isSafeInteger(now)) throw Error('binding mismatch')
        const params = { $owner:ownerRef, $source:source, $channel:channel, $character:character, $now:now }
        // A shared DB can change for unrelated reasons. Recheck the selected
        // records on a commit instead of discarding every pending conversation.
        function select() {
          const revision = stable()
          db.exec('BEGIN')
          try {
            if (!authorized()) throw Error('inactive handoff')
            const matches = rank(facts.all(params), query, false, now)
            const pending = rank(topics.all(params), query, true, now)
            const fingerprint = createHash('sha256').update(JSON.stringify([matches,pending])).digest('hex')
            return { revision, fingerprint, selected:[...matches,...pending].map(r=>JSON.stringify(r)), memories:matches.map(r=>r.text), plans:pending.map(r=>r.text) }
          } finally { db.exec('ROLLBACK') }
        }
        const initial = select()
        let revision = initial.revision, expired = false
        const valid = () => {
          if (expired) return false
          try {
            if (stable() === revision) return true
            const current = select()
            if (current.fingerprint === initial.fingerprint && current.revision === stable()) {
              revision = current.revision
              return true
            }
          } catch { /* unavailable store invalidates all dependent results */ }
          expired = true
          return false
        }
        // After delivery, acquiring an additional fact need not erase history.
        // Losing or replacing a cited row must still invalidate it.
        let retainedVersion=initial.revision, lost=false
        const retained=()=>{
          if(lost)return false
          try {
            if(stable()===retainedVersion)return true
            const next=select()
            if(next.revision===stable() && initial.selected.every(x=>next.selected.includes(x))){
              retainedVersion=next.revision
              return true
            }
          } catch { /* fail closed */ }
          lost=true
          return false
        }
        return { memories:initial.memories, plans:initial.plans, valid, retained }
      },
      close() { db.close() },
    })
  } catch (error) { db.close(); throw error }
}