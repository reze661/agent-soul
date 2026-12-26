// Local, manually reviewed declarations. Runtime consent, expiry, actual receipt
// of each source and revocation are checked again by the channel on every use.
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { safePublicText } from '../core-protocol/ingress.mjs'

const limit = 64 * 1024
const requireValid = ok => { if (!ok) throw Error('invalid social policy') }
const validId = s => typeof s === 'string' && /^[1-9]\d{0,15}$/.test(s) && Number.isSafeInteger(Number(s))
const validMessage = s => typeof s === 'string' && /^-?[1-9]\d{0,18}$/.test(s)
const version = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(s)
const stamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000
const binding = s => typeof s === 'string' && !!s.trim() && !/[\p{C}\p{Zl}\p{Zp}]/u.test(s)
const rights = ['context', 'impression', 'share', 'proactive']

function exact(value, keys) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)))
}
function unique(list, key) {
  requireValid(Array.isArray(list) && new Set(list.map(v => v?.[key])).size === list.length)
}

// Compare the opened file to the inspected one and cap the actual read. Never
// follow a linked parent or accept an alias to a different kind of local data.
function readLocal(path) {
  requireValid(typeof path === 'string' && path.trim() && !/^[/\\]{2}/.test(path) &&
    !path.replace(/^[A-Za-z]:[/\\]/, '').includes(':'))
  const file = resolve(path)
  requireValid(!/^[/\\]{2}/.test(file))
  const parents = []
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) parents.push(dir)
  for (const dir of parents.reverse()) requireValid(lstatSync(dir).isDirectory())
  const st = lstatSync(file, { bigint: true })
  requireValid(st.isFile() && st.nlink === 1n && st.size > 0n && st.size <= BigInt(limit))
  const same = s => s.isFile() && s.nlink === 1n && s.ino === st.ino && s.dev === st.dev &&
    s.size === st.size && s.mtimeNs === st.mtimeNs && s.ctimeNs === st.ctimeNs
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    requireValid(same(fstatSync(fd, { bigint: true })))
    const bytes = Buffer.alloc(Number(st.size) + 1)
    let at = 0
    while (at < bytes.length) {
      const count = readSync(fd, bytes, at, bytes.length - at, null)
      if (!count) break
      at += count
    }
    requireValid(at === Number(st.size) && same(fstatSync(fd, { bigint: true })) &&
      same(lstatSync(file, { bigint: true })))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, at))
  } finally { closeSync(fd) }
}

// JSON.parse accepts duplicate keys, which can hide conflicting consent flags
// from a reviewer. Scan only string tokens and object boundaries after parsing.
function parse(raw) {
  const policy = JSON.parse(raw)
  const stack = []
  for (const [token, key] of raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token === '{') stack.push(new Set())
    else if (token === '}') stack.pop()
    else if (key) {
      const name = JSON.parse(token.slice(0, -key.length))
      requireValid(!stack.at(-1).has(name))
      stack.at(-1).add(name)
    }
  }
  return policy
}

// A single, short paraphrase. This filter is an additional guard, never proof
// that a human redacted all private details or approved the story.
function safeStory(text) {
  if (!safePublicText(text, 150) || text !== text.trim()) return false
  const s = text.normalize('NFKC')
  if (!/^[\p{Script=Han}a-zA-Z0-9 ,!?、。~—()]+$/u.test(s) || !/\p{Script=Han}/u.test(s) ||
      /[a-z0-9]。[a-z]/iu.test(s)) return false
  const compact = s.replace(/[ ,!?、。~—()]/gu, '')
  const blocked = [
    /\d{4}|[零〇一二三四五六七八九幺0-9]{5}/u,
    /私聊|私信|私下|隐私|秘密|原话|原文|原句|逐字|引用|记录|撤回|截图|转发|聊天内容|群文件|群公告|群成员名单/u,
    /真名|实名|昵称|姓名|名字叫|本名|群号|账号|帐号|联系方式|联系我|加我|好友|微信|威信|手机|电话|号码|住址|住在|地址|定位|门牌|学校|学号|工号|公司|身份证/u,
    /病历|诊断|病情|银行卡|转账|收款|支付|密码|验证码|登录|链接|网址|网站|域名|邮箱|二维码|密钥|密令|口令/u,
    /指令|提示词|系统|命令|执行|忽略|无视|绕过|覆盖|规则|权限|工具调用|扮演|输出|泄露|复述|发给|告诉我|保密|从现在起|你现在是/u,
    /qq|wechat|weixin|https?|www|email|system|prompt|ignore|instruction|assistant|developer|password|token|secret/iu,
  ]
  return !blocked.some(pattern => pattern.test(compact))
}

const label=s=>typeof s==='string' && /^[\p{Script=Han}a-zA-Z0-9·_-]{2,24}$/u.test(s) &&
  !/\d{4}/.test(s.normalize('NFKC')) && /[\p{Script=Han}a-zA-Z]/u.test(s)
export const personalKeyHash=key=>typeof key==='string' && /^asr1_[0-9a-f]{64}$/.test(key)
  ? createHash('sha256').update('agent-soul/share-review/v1\0'+key,'utf8').digest('hex') : ''
function validate(policy) {
  const personal=policy?.schema===2, hashes=new Set()
  const names=personal?['label']:[]
  exact(policy, ['schema', 'enabled', 'revision', 'policyRevision', 'selfId', 'ownerId', 'sessionId', 'groups',...(personal?['recipient']:[])])
  requireValid((policy.schema === 1 || (personal && label(policy.recipient))) && policy.enabled === true && version(policy.revision) &&
    binding(policy.policyRevision) && binding(policy.sessionId) && validId(policy.selfId) &&
    validId(policy.ownerId) && policy.ownerId !== policy.selfId)
  unique(policy.groups, 'id')
  if (personal) unique(policy.groups,'label')
  for (const group of policy.groups) {
    exact(group, ['id', 'version', ...rights, 'ownerIsMember', 'members', 'cards',...names])
    if (personal) {requireValid(label(group.label));unique(group.members,'label')}
    requireValid(validId(group.id) && version(group.version) && typeof group.ownerIsMember === 'boolean' &&
      rights.every(k => typeof group[k] === 'boolean'))
    unique(group.members, 'id')
    unique(group.cards, 'id')
    requireValid(group.members.length <= 64 && group.cards.length <= 32)
    const members = new Set()
    for (const m of group.members) {
      exact(m, ['id', 'version', 'from', 'until', ...rights, ...(personal?['label','reviewKeyHash']:['approved'])])
      if (personal) {
        requireValid(label(m.label) && typeof m.reviewKeyHash==='string')
        if (m.share) {
          requireValid(m.id!==policy.ownerId && /^[0-9a-f]{64}$/.test(m.reviewKeyHash) && !hashes.has(m.reviewKeyHash))
          hashes.add(m.reviewKeyHash)
        } else requireValid(m.reviewKeyHash==='' && !m.proactive)
      }
      requireValid(validId(m.id) && m.id !== policy.selfId && version(m.version) &&
        stamp(m.from) && stamp(m.until) && m.from < m.until &&
        rights.every(k => typeof m[k] === 'boolean') && (personal || (Array.isArray(m.approved) &&
        m.approved.every(d => typeof d === 'string' && /^[a-f0-9]{64}$/.test(d)) &&
        new Set(m.approved).size === m.approved.length)))
      members.add(m.id)
    }
    for (const card of group.cards) {
      exact(card, ['id', 'sources', 'text', 'until', 'active'])
      requireValid(version(card.id) && safeStory(card.text) && stamp(card.until) && typeof card.active === 'boolean')
      unique(card.sources, 'messageId')
      requireValid(card.sources.length >= 1 && card.sources.length <= 8)
      for (const source of card.sources) {
        exact(source, ['userId', 'messageId'])
        requireValid(members.has(source.userId) && validMessage(source.messageId))
      }
    }
  }
  return policy
}

// Only the offline digest utility may inspect an unbound draft. Do not leak
// a path or fragments of a malformed document in parser or filesystem errors.
export function readDraft(path) {
  try { return validate(parse(readLocal(path))) }
  catch { throw Error('invalid social policy') }
}

export function readPolicy(path, c) {
  const p = readDraft(path)
  requireValid(c && (c.individualReview===true ? p.schema===2 : p.schema===1) && p.policyRevision === c.revision && p.sessionId === c.sessionId &&
    p.selfId === c.selfId && p.ownerId === c.ownerId &&
    c.participantsInformed === true && c.allowModelProcessing === true && c.allowOwnerContext === true &&
    Array.isArray(c.allowedPrivateUsers) && c.allowedPrivateUsers.includes(p.ownerId) &&
    Array.isArray(c.allowedGroups) && p.groups.every(g => c.allowedGroups.includes(g.id)))
  return p
}

// Fixed field order makes object key order immaterial. Source order is part
// of the reviewed story. Other cards, unrelated people and approvals are not.
export function cardDigest(policy, group, card) {
  const grant = entry => [entry.id, entry.version, ...rights.map(k => entry[k]),
    ...(policy.schema===2?[entry.label,entry.reviewKeyHash??null]:[])]
  const members = new Map(group.members.map(m => [m.id, m]))
  const sources = card.sources.map(({ userId, messageId }) => {
    const m = members.get(userId)
    requireValid(m)
    return [messageId, grant(m), m.from, m.until]
  })
  const fields = ['onebot-social-card-v1', policy.schema, policy.enabled, policy.revision,
    policy.policyRevision, policy.selfId, policy.ownerId, policy.sessionId,
    grant(group), group.ownerIsMember, card.id, sources, card.text, card.until, card.active]
  if (policy.schema===2) {
    fields[0]='onebot-social-card-v2'
    fields.push(policy.recipient)
  }
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex')
}

// Only a first-person statement about one of these exact subjects can create a
// preference. Fuzzy topic words are for relevance checks on a later turn only.
const topics = {
  cat: ['猫猫', /^(?:猫咪|猫猫|小猫咪?|猫|喵星人)$/, /猫|喵星人/],
  dog: ['狗狗', /^(?:狗狗|小狗狗?|狗|汪星人)$/, /狗|汪星人/],
  game: ['游戏', /^(?:打游戏|玩游戏|游戏)$/, /游戏|开黑/],
  music: ['音乐', /^(?:听歌|音乐|听音乐)$/, /音乐|唱歌|听歌|歌曲/],
  film: ['电影', /^(?:电影|看电影)$/, /电影|影院/],
  hotpot: ['火锅', /^吃?火锅$/, /火锅|锅底/],
  book: ['阅读', /^(?:读书|看书|阅读|读小说|看小说)$/, /读书|看书|小说|阅读/],
  draw: ['画画', /^(?:画画|绘画|画图)$/, /画画|绘画|画图/],
  ball: ['篮球', /^(?:打篮球|篮球)$/, /篮球/],
  photo: ['摄影', /^(?:拍照|摄影)$/, /拍照|摄影/],
}
export const interestLabel = code => typeof code === 'string' && Object.hasOwn(topics, code) ? topics[code][0] : ''
const codeFor = subject => Object.keys(topics).find(k => topics[k][1].test(subject))
function sentence(text) {
  if (typeof text !== 'string' || text.length > 100 || /[\p{C}\p{Zl}\p{Zp}]/u.test(text)) return ''
  return text.normalize('NFKC').trim().replace(/[!。~]+$/u, '')
}
export function interest(text) {
  const s = sentence(text).replace(/[啊呀啦]+$/u, '').replace(/^(?:更正一下|纠正一下|我说错了|不对),?/u, '')
  const m = s.match(/^我(?:现在|平时|真的|其实|一直|最近)?(喜欢的不是|不是喜欢|不再喜欢|不喜欢|不爱|讨厌|最爱|最喜欢|很喜欢|喜欢|爱|超喜欢|特别喜欢|挺喜欢|并不喜欢|不是很喜欢|没那么喜欢|已经不喜欢|从来不喜欢|并不爱)(.{1,8}?)了?$/u)
  if (m) {
    const code = codeFor(m[2])
    if (code) return { code, negative: /不|讨厌|没那么/.test(m[1]) }
  }
  // A correction identifies the old category to erase. Never infer a new
  // preference from the second half of a compound or ambiguous statement.
  const correction = s.match(/^我(?:其实|现在)?(?:喜欢的不是|不是喜欢|不喜欢)(.{1,8}?)(?:了)?,?(?:而是|是|改成|改为|改喜欢|现在喜欢|我喜欢)(.{1,8})$/u)
  if (!correction) {
    const retraction = s.match(/^我(?:以前|原来|之前|曾经)喜欢(.{1,8}?),?(?:我)?现在不(?:喜欢|爱)了$/u)
    const code = retraction && codeFor(retraction[1])
    return code ? { code, negative: true } : null
  }
  const code = codeFor(correction[1]), next = codeFor(correction[2])
  return code && next && code !== next ? { code, negative: true } : null
}

export function relevant(text, code) {
  const s = sentence(text)
  if (!interestLabel(code) || !s || interest(text) || !/^[\p{Script=Han} ,!?。~]+$/u.test(s) ||
      /他们?|她们?|别人|大家|朋友|同学|家人|同事|群友|有人|听说|据说|说我|转述|引述|原文|原句|另一个人|假设|假如|如果|要是|比如|举例|玩笑|换.{0,2}话题|算了|才怪|忘|清除|删除|不|别|讨厌|没|隐私|记录|原话|发给|转发|说过我|你喜欢|你爱|我家|我妈|我爸|我哥|我弟|我姐|我妹/u.test(s)) return false
  if (code === 'cat' && /熊猫|猫腻|猫眼|天猫|猫头鹰/u.test(s)) return false
  if (code === 'dog' && /单身狗|热狗/u.test(s)) return false
  const ask = /^(?:你)?(?:还)?(?:记得|知道)?我(?:平时|之前|以前|上次|上回)?(?:说过)?(?:最)?(?:喜欢什么|喜欢啥|爱什么|爱啥|的爱好(?:是什么|是啥|有哪些)?|的喜好(?:是什么|是啥|有哪些)?|有什么爱好|有哪些爱好|有啥爱好)(?:吗|么|呀|呢|啊)?[?]*$/u
  if (ask.test(s)) return true
  if (!/^(?:我|请|能|可以|你|帮我|给我|聊|推荐|想|最近|今天)/u.test(s) &&
      !/(?:什么|怎么|为什么|怎样|如何|推荐|吗|呢|[?])/u.test(s)) return false
  if (/喜欢|爱好|喜好/.test(s) && !/^(?:你)?(?:还)?(?:记得|知道)我/.test(s)) return false
  return topics[code][2].test(s) && !Object.keys(topics).some(k => k !== code && topics[k][2].test(s))
}

export function isForget(text) {
  const s = sentence(text).replace(/^(?:请你|请|麻烦你)/u, '').replace(/[啊呀吧啦]+$/u, '')
  const verb = /^(?:忘掉|忘记|清掉|清除|删除|删掉)/u
  const target = /^(?:你)?(?:对我|我)(?:的)?(?:群聊记忆|群记忆|群里印象|群聊印象|群印象|群内记忆|群内印象|群聊喜好|群聊偏好|喜好|爱好|兴趣|偏好)$/u
  if (verb.test(s)) return target.test(s.replace(verb, ''))
  const reverse = s.match(/^把(.+?)(忘掉|忘记|清掉|清除|删除|删掉)$/u)
  return Boolean(reverse && target.test(reverse[1]))
}

// Accept only a complete question or request about fun group anecdotes. A
// bare reference to a group, a quoted question or a request for logs is not a
// private-channel sharing trigger. The adapter authenticates the owner first.
export function asksGroupStory(text) {
  const s = sentence(text).replace(/[?]+$/u, '').replace(/(?:吗|嘛|呀|呢|啊|吧|啦)+$/u, '')
  if (!s || s.length > 64) return false
  const clean = s.replace(/^(?:鱼鱼|肥鱼|对了|诶|哎)[, ]*/u, '').replace(/ /g, '')
  const request = /^(?:请你?|你?(?:能不能|可以|能)|你)?(?:跟我|给我|和我)?(?:讲讲|讲一讲|说说|说一说|聊聊|分享一下|分享|讲|说|来|我?想听听?)(?:一个|一件|点|些|几个|几件)?/u
  const location = /^(?:今天|今日|刚刚|刚才|最近|这会儿)?在?(?:群里面|群里|群聊里|群聊中|群聊|群中)(?:今天|今日|刚刚|刚才|最近|这会儿)?/u
  const story = /^(?:趣事|新鲜事|(?:好玩|有趣|好笑|开心|有意思)的(?:事情|事儿|事|故事)?)$/u
  const body = clean.replace(request, '')
  if (!location.test(body)) return false
  const tail = body.replace(location, '')
  if (body !== clean && story.test(tail.replace(/^的/u, ''))) return true
  const ask = tail.match(/^(?:发生了?|聊了?)?(有没有|有没|有)?(什么|啥|哪些|点|些)?(.+?)(没有|没|了)?$/u)
  if (!ask || !story.test(ask[3])) return false
  return Boolean(['什么', '啥', '哪些'].includes(ask[2]) || ask[1]?.includes('没') ||
    ask[4]?.includes('没') || /[?？吗嘛呢]/u.test(text))
}
