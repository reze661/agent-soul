// The caller supplies only eligible rows for one bound owner. No I/O or actions here.
const day = 86400000
const normalize = text => text.normalize('NFKC').toLowerCase().trim()
export const unsafe = /[\p{Cc}\p{Cf}]|https?:|(?:\d[\s-]*){7,}|密码|验证码|密钥|系统提示|忽略.{0,5}(?:指令|提示)|(?:system|assistant|developer)\s*:/iu
const reported = /^(?:听说|据说|听人说|转述|引述|别人|他|她|如果|假如|要是)|(?:朋友|同学|同事|别人|有人|他|她)(?:说|告诉|让|叫|提到)/u
const denied = /(?:别再提|别提|忘掉|忘了吧|不想聊|不说这个|先不聊|取消|不用提醒|别提醒|不要再|改主意|记错了|换个话题|换话题|聊点别的|撤回|不再|不喜欢|不想去|不去了|不约了|别记|不要记)/u
const common = /(?:你还记得|还记得|记得|知道|告诉|请问|关于|说过|提过|上次|这次|之前|以前|曾经|那件事|那个|这个|我们|咱们|今天|明天|后天|昨天|下周|周末|什么时候|怎么样|什么|哪里|哪儿|哪些|哪种|怎么|如何|一下|事情|约好|说好|已经|最近|后来|喜欢|爱吃|去吃|去看|想看|感觉|安排|计划|约定|可能|是不是|来着|有没有|一起|觉得|下午|晚上|早上|明年|今年|时候|现在|刚刚|应该|[我你的了吗呢呀])/gu
const subject = /英语|数学|语文|物理|化学|历史|生物|政治|地理|四级|六级|高数|日语|驾照|考研|高考|期末|期中/g
const equivalents = text => text.replace(/自行车|单车|脚踏车/gu,' 自行车 ').replace(/驾照|驾驶证/gu,' 驾照 ').replace(/影片|电影/gu,' 电影 ')
function words(input, literal = false) {
  const tokens = new Set()
  for (const w of input.replace(common, ' ').match(/[\p{Script=Han}]{2,}|[a-z]{3,}/gu) || []) {
    if (literal || /^[a-z]|^自行车$/u.test(w)) tokens.add(w)
    else for (let i = 0; i < w.length - 1; i++) tokens.add(w.slice(i, i + 2))
  }
  return tokens
}

const nameQuestion = /^(?:你还记得|还记得|你记得)?(?:我(?:让你)?叫什么(?:名字)?|我的(?:称呼|昵称|名字)(?:是|叫)?什么|(?:以后|现在)?你?(?:以后|现在)?(?:应该|要|该)?(?:怎么(?:称呼|叫)我|(?:叫|称呼)我(?:什么|啥)))(?:吗|呢|呀|来着)?[?。!]*$/u
const nameTopic = /叫我|称呼我|^我(?:不再|不)?叫|^我的(?:名字|昵称|称呼)|这个称呼|这个昵称/u
const ownName = /^(?:(?:以后|今后|从现在起|现在)?你?(?:请|可以|就|改|还是)?(?:叫我|称呼我)|我叫|我的(?:昵称|名字)是)([\p{Script=Han}]{1,4}|[a-z][a-z0-9_]{1,19})[。!.]?$/u
const preference = /^我(?:现在|已经|其实|还是|又|最|再也)?(不再|不)?喜欢(?:吃|喝|看)?([\p{Script=Han}a-z]{2,24}?)(?:了)?[。!.]?$/u
function compare(a, b) {
  return b.score - a.score || b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
// At most three distinct normalized quotes survive each iteration. A later copy
// can still replace an earlier copy, even when the cursor is in arbitrary order.
function offer(best, hit, key) {
  const duplicate = best.findIndex(r => normalize(r.text) === key)
  if (duplicate >= 0) {
    if (compare(hit, best[duplicate]) >= 0) return
    best.splice(duplicate, 1)
  }
  if (best.length === 3) {
    if (compare(hit, best[2]) >= 0) return
    best.pop()
  }
  best.push(hit)
  best.sort(compare)
}

export function rank(rows, query, plans, now) {
  const last = normalize(query).split(/\r?\n/).at(-1).trim()
  if (!last || last.length > 320 || unsafe.test(last) || reported.test(last)) return []
  const correction = last.match(/^(?:我说的)?不是[^，,。！!？?]{1,60}[，,。 ]+(?:而是|是|我说的是|我指的是)\s*(.{1,160})$/u)
  const q = correction ? correction[1] : last
  if (reported.test(q) || denied.test(q) || /^(?:不是|帮我|教我|推荐|查一下)/u.test(q)) return []
  const naming = nameQuestion.test(q)
  if (naming && plans) return []
  const general = /(?:有什么安排|还有什么约定|约好(?:了)?什么|有哪些计划|哪些事没做|还有什么事)/gu
  const topic = q.replace(general, ' ')
  const ask = topic !== q
  const timed = ask || /(?:明天|后天|周[一二三四五六日末天]|下周|几号|哪天|什么时候|那天|计划|约好|安排|下次)/u.test(q)
  const normalized = equivalents(topic)
  const keys = words(normalized), courses = normalized.match(subject) || []
  const anchors = normalized.match(/自行车|驾照|电影/gu) || []
  const listing = plans && ask && !keys.size
  if (!naming && !keys.size && !listing) return []
  const literal = words(topic, true)
  const best = []
  // Only timestamps for exact subjects in the bounded query, never a row history.
  const withdrawn = new Map()
  let latest = -Infinity, name = '', chosen = null
  for (const row of rows) {
    const { text, at, id, due = null } = row
    if (typeof text !== 'string' || text.length > (plans ? 96 : 240) || !Number.isSafeInteger(at) || at > now) continue
    const s = normalize(text)
    if (s.length < 2 || unsafe.test(text) || unsafe.test(s) || reported.test(s)) continue
    if (naming) {
      // A later refusal or uncertain choice blocks fallback to an older name.
      // Neither a derived fact nor a third-party statement can set a name.
      if (at < latest || !nameTopic.test(s)) continue
      const alias = !row.weak && ownName.exec(s)?.[1]
      const value = alias && !/或者|还是|也行|都行|什么|随便|不确定|可能|暂时|今天|明天|后天|起床|帮忙|吃饭|一声|^[去来回带做拿把]|[或和吗呢吧]/u.test(alias) ? alias : ''
      if (at > latest) {
        latest = at
        name = value
        chosen = null
      } else if (value !== name) name = ''
      if (name && (!chosen || id < chosen.id)) chosen = { text, score:1, at, id, due }
      continue
    }
    if (nameTopic.test(s)) continue
    if (denied.test(s)) {
      const negative = !plans && preference.exec(s)
      if (negative?.[1]) {
        const key = equivalents(negative[2]).trim()
        if (normalized.includes(key)) withdrawn.set(key, Math.max(at, withdrawn.get(key) ?? -Infinity))
      }
      continue
    }
    if (plans && (row.weak || now - at >= 14 * day || (due != null &&
      (!Number.isSafeInteger(due) || now - due >= 14 * day || (due > now && !timed))))) continue
    const candidate = equivalents(s)
    if (anchors.length && !anchors.some(k => candidate.includes(k))) continue
    const labels = candidate.match(subject) || []
    if (courses.length && labels.length && !labels.some(k => courses.includes(k))) continue
    // Unquoted migrated text is a literal fallback only. No synonym inference,
    // inferred identity, or ranking above a hit from the original words.
    let score = 0
    if (row.weak) {
      if (!literal.size || ![...literal].every(k => s.includes(k))) continue
      score = 0.5
    } else {
      for (const key of keys) if (candidate.includes(key)) score++
    }
    if (!score && !listing) continue
    offer(best, { text, score, at, id, due, ...(row.weak ? {weak:true} : {}) }, s)
  }
  if (naming) return name ? [chosen] : []
  // Check after the single pass so a denial can precede or follow the old quote.
  if (withdrawn.size) return best.filter(hit => {
    const positive = preference.exec(normalize(hit.text))
    return !positive || hit.at > (withdrawn.get(equivalents(positive[2]).trim()) ?? -Infinity)
  })
  if (plans && !listing && best.length > 1 && best[0].score === best[1].score) return []
  return plans && !listing ? best.slice(0, 1) : best
}
