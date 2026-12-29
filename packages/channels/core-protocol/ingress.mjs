// Pure OneBot 11 ingress policy. No I/O, archive, prompts or credentials.
const id = n => typeof n === 'string' && /^[1-9]\d{0,19}$/.test(n) ? n :
  Number.isSafeInteger(n) && n > 0 ? String(n) : ''
const mid = n => (typeof n === 'string' || Number.isSafeInteger(n)) && /^-?[1-9]\d{0,18}$/.test(String(n)) ? String(n) : ''
const safe = n => id(n) && Number.isSafeInteger(Number(n)) ? id(n) : ''
const issued = new WeakSet()
export const isTicket = (t, ev) => issued.has(t) && t.event === ev
export const validReceipt = value => Boolean(mid(value))
export function safePublicText(text, limit = 500) {
  if (typeof text !== 'string' || !text.trim() || text.length > limit) return false
  const s = text.normalize('NFKC').trim()
  return !/^(?:!|\/)|(?:\d[\s+()-]*){6,}|https?:|www\.|[a-z0-9_-]+@[a-z0-9.-]+|[a-z]:[\\/]|[A-Za-z0-9_=-]{26,}|[\p{Cc}\p{Cf}]|私聊记录|聊天记录|记忆库|私下.{0,12}(?:发出来|说出来|告诉我)|群文件|密码|验证码|银行卡|身份证|家庭住址|系统提示|密钥|口令|急停|删除文件|执行命令|[【\[]\s*(?:qq|CQ|系统|system|任务|工具|语音)/iu.test(s)
}
const deny = skipped => ({ skipped })
const list = v => Array.isArray(v) ? v.map(safe).filter(Boolean) : []
const key = (self, kind, target, message) => JSON.stringify([self, kind, target, message])

export function recallKey(e, cfg) {
  if (!safe(cfg?.selfId) || id(e?.self_id) !== safe(cfg.selfId) || !mid(e.message_id) || e.post_type !== 'notice') return null
  if (e.notice_type === 'group_recall' && safe(e.group_id)) return key(id(e.self_id), 'group', id(e.group_id), mid(e.message_id))
  if (e.notice_type === 'friend_recall' && safe(e.user_id)) return key(id(e.self_id), 'private', id(e.user_id), mid(e.message_id))
  return null
}

export function admit(e, cfg, now = Date.now()) {
  if (e?.post_type !== 'message') return deny('non_message')
  const group = e.message_type === 'group'
  if (!group && e.message_type !== 'private') return deny('unknown_type')
  const uid = id(e.user_id), self = safe(cfg?.selfId), target = group ? safe(e.group_id) : safe(uid)
  if (group && !list(cfg?.allowedGroups).includes(target)) return deny('group_not_allowed')
  if (!group && (!list(cfg?.allowedPrivateUsers).includes(uid) || uid !== safe(cfg?.ownerId))) return deny('user_not_allowed')
  if (cfg?.enabled !== true || cfg.paused !== false || cfg.backfill !== false ||
      typeof cfg.revision !== 'string' || !cfg.revision.trim()) return deny('disabled')
  if (group && (cfg.participantsInformed !== true || cfg.allowModelProcessing !== true)) return deny('no_consent')
  if (!self || self !== id(e.self_id) || !uid || self === uid || id(e.sender?.user_id) !== uid ||
      !target || !mid(e.message_id)) return deny('identity')
  if (e.sub_type !== (group ? 'normal' : 'friend') || (!group && e.group_id != null) ||
      e.anonymous != null || e.reply != null || e.reply_id != null) return deny('not_direct')
  if (!Number.isSafeInteger(e.time)) return deny('stale')
  const at = e.time * 1000
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(now) ||
      at > now + 5000 || now - at > 90000) return deny('stale')
  const parts = !group && typeof e.message === 'string' ? [{ type: 'text', data: { text: e.message } }] : e.message
  if (!Array.isArray(parts) || !parts.length || parts.length > 12) return deny('segments')
  const incoming=!group && typeof cfg.sessionId==='string' && cfg.sessionId.trim() ? cfg.inbound : null
  const attachments=[]
  let mentions = 0, text = '', correctionRef = '', replyRef = ''
  for (const part of parts) {
    if (!group && !replyRef && !correctionRef && part===parts[0] && part?.type==='reply' &&
        mid(part.data?.id) && Object.keys(part.data).every(k=>k==='id')) {
      if (incoming?.quotes===true) replyRef=mid(part.data.id)
      if (cfg.expression?.enabled===true && cfg.expression.packDir) correctionRef=mid(part.data.id)
      if (replyRef || correctionRef) continue
    }
    if ((part?.type==='image' && incoming?.images===true) || (part?.type==='record' && incoming?.records===true)) {
      // Only opaque QQ resource names are usable. No file paths, URLs, codec
      // hints, transcripts, inline bytes or sender-supplied descriptions.
      const file=part.data?.file
      if (typeof file!=='string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}(?:\.[a-zA-Z0-9]{1,10})?$/.test(file) ||
          attachments.length>=4 || (part.type==='record' && attachments.filter(x=>x.kind==='record').length>=2))
        return deny('unsupported')
      attachments.push(Object.freeze({kind:part.type,file,offset:text.length}))
      continue
    }
    if (group && part?.type === 'at' && id(part.data?.qq) === self) { mentions++; continue }
    if (part?.type !== 'text' || typeof part.data?.text !== 'string') return deny('unsupported')
    text += part.data.text
    if (text.length > (group ? 500 : 4000)) return deny('length')
  }
  if ((group && mentions !== 1) || /\[CQ:|[\u0000-\u0008\u200B-\u200F\u202A-\u202E\u2066-\u2069]/iu.test(text)) return deny('indirect')
  if (attachments.length || text.length>84) {
    if (correctionRef && !replyRef) return deny('not_direct')
    correctionRef=''
  }
  const bare = !text.trim() && !attachments.length
  if (bare && (!group || !/^[ \t\r\n\u00a0\u3000]*$/u.test(text))) return deny('empty')
  if (group && !bare && !safePublicText(text.trim())) return deny('sensitive')
  if (!group && cfg.allowOwnerContext !== true) return deny('no_consent')
  if (correctionRef && (text.length>84 || !cfg.sessionId?.trim())) return deny('not_direct')
  const kind = e.message_type
  return Object.freeze({
    key: key(self, kind, target, mid(e.message_id)), target, revision: cfg.revision, bare, ...(correctionRef?{correctionRef}:{}),
    ...(replyRef?{replyRef}:{}),
    ...(attachments.length ? {attachments:Object.freeze(attachments.map(a=>Object.freeze({...a,
      offset:Math.max(0,Math.min(text.trim().length,a.offset-(text.length-text.trimStart().length)))})))} : {}),
    event: Object.freeze({ channel: 'onebot', channelId: ['onebot', self, kind, target].join(':'),
      userId: ['onebot', self, kind, target, uid].join(':'), isGroup: group, text: text.trim(), at }),
  })
}

// A recalled event may arrive before the original. Keep tombstones longer than
// the whole accepted input window. On saturation, reject new work until expiry.
export function createInbox({ now = Date.now, capacity = 2048, journal = null, claim = null, onRecall = () => {} } = {}) {
  const seen = new Map()
  let blockedUntil = 0
  function reserve(k, t, recalled) {
    for (const [id, item] of seen) if (item.until <= t) seen.delete(id)
    if (seen.has(k)) {
      if (recalled) seen.get(k).revoked = true
      return null
    }
    if (seen.size >= capacity) {
      if (recalled) blockedUntil = t + 100000
      return null
    }
    const item = { until: t + 100000, revoked: recalled }
    seen.set(k, item)
    return item
  }
  return function receive(e, readConfig, live = () => true, since = 0, signal = undefined) {
    const start = now(), cfg = readConfig(), recall = recallKey(e, cfg)
    const delivery = cfg?.deliveryEnabled, cfgQuick = cfg?.quickFollow
    const pin = c => JSON.stringify([c?.sessionId,c?.initiative,c?.expression,c?.inbound,c?.ownerProfilePath,c?.readOwnerStore,c?.allowReflection,c?.recoverReflection,c?.ownerWriter,c?.legacyWriterStopped])
    const session = pin(cfg)
    if (recall) {
      if (journal) {
        const [,kind,target] = JSON.parse(recall)
        if (kind === 'group' ? !list(cfg.allowedGroups).includes(target) : target !== safe(cfg.ownerId)) return deny('not_allowed')
      }
      claim?.(recall)
      reserve(recall, start, true)
      journal?.reserve(recall, start, true)
      onRecall(recall)
      return deny('recall')
    }
    const turn = admit(e, cfg, start)
    if (turn.skipped) return turn
    // OneBot timestamps have second precision. The connection's first
    // partial second cannot be distinguished from an offline backlog.
    if (since && turn.event.at <= since) return deny('before_connection')
    if (!live() || (journal && !journal.healthy())) return deny('unavailable')
    if (start < blockedUntil) return deny('capacity')
    const item = reserve(turn.key, start, false)
    if (!item || (claim && !claim(turn.key)) || (journal && !journal.reserve(turn.key, start, false))) return deny('duplicate_or_capacity')
    const matches = config => {
      if ((turn.event.isGroup && cfgQuick !== config?.quickFollow) || delivery !== config?.deliveryEnabled || (!turn.event.isGroup && pin(config) !== session)) return false
      const current = admit(e, config, now())
      return current.key === turn.key && current.correctionRef === turn.correctionRef &&
        current.replyRef === turn.replyRef && JSON.stringify(current.attachments)===JSON.stringify(turn.attachments) &&
        current.revision === turn.revision && current.event.userId === turn.event.userId && current.event.text === turn.event.text
    }
    const valid = () => {
      const t = now()
      if (signal?.aborted || !live() || journal?.healthy() === false || item.revoked || t < start || t - start >= 35000 || seen.get(turn.key) !== item) return false
      return matches(readConfig())
    }
    const ticket = Object.freeze({ ...turn, valid, matches, signal, wasRecalled: k => seen.get(k)?.revoked === true || blockedUntil > now() || journal?.recalled(k, now()) === true })
    issued.add(ticket)
    return ticket
  }
}
