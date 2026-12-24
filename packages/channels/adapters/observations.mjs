// Pure, two-step projection of already acquired public observations. The trusted
// host supplies the grant separately. No plugin invocation, transport or storage.
import { createHash } from 'node:crypto'
import { parseNote } from '../../initiative/note.mjs'
import { safePublicText } from '../core-protocol/ingress.mjs'

const maxAge = 18 * 60 * 60 * 1000
const numeric = /^[1-9][0-9]{0,63}$/
const bv = /^BV[a-zA-Z0-9]{10}$/
const record = o => o !== null && typeof o === 'object' && !Array.isArray(o) &&
  (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null)
const own = (o, key) => record(o) ? Object.getOwnPropertyDescriptor(o, key)?.value : undefined
const stamp = n => Number.isSafeInteger(n) && n > 0
const selected = (rows, field, id) => {
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) return null
  const hits = rows.filter(row => own(row, field) === id)
  return hits.length === 1 ? hits[0] : null
}

// Only parse the one text part emitted by the read-only tieba_list MCP tool.
// Never accept a full thread, comment, direct message or an arbitrary tool call.
function tiebaRow(payload, id) {
  if (own(payload, 'isError') || own(payload, 'tool') !== undefined) return null
  let result = payload
  if (Object.hasOwn(payload, 'content')) {
    const parts = own(payload, 'content')
    if (!Array.isArray(parts) || parts.length !== 1 || own(parts[0], 'type') !== 'text') return null
    const text = own(parts[0], 'text')
    if (typeof text !== 'string' || text.length > 65536) return null
    result = JSON.parse(text)
  }
  if (!record(result) || Object.hasOwn(result, 'floors') || Object.hasOwn(result, 'messages')) return null
  return selected(own(result, 'threads'), 'id', id)
}

function douyinVideo(payload) {
  if (own(payload, 'tool') !== 'douyin_status') return null
  const state = own(payload, 'result')
  if (own(state, 'pageKind') !== 'video' || own(state, 'loginRequired') !== false ||
      own(state, 'verificationRequired') !== false || own(state, 'privateChatVisible') !== false ||
      own(state, 'unsupportedPage') || own(state, 'liveRoom') || own(state, 'imagePost') ||
      own(own(state, 'livePreview'), 'recognized') || own(state, 'ok') === false) return null
  const selection = own(state, 'videoSelection')
  if (own(selection, 'identityConflict') !== false || own(selection, 'ambiguous') !== false) return null
  return own(state, 'video')
}

function project(event, grant, now) {
  const source = own(event, 'source'), at = own(event, 'observedAt')
  const session = own(grant, 'session'), url = own(grant, 'url')
  const since = own(grant, 'since'), until = own(grant, 'until')
  if (own(grant, 'enabled') !== true || own(grant, 'publicRead') !== true ||
      own(event, 'audience') !== 'public' || own(grant, 'source') !== source ||
      typeof session !== 'string' || !/^[a-zA-Z0-9:_-]{1,128}$/.test(session) ||
      own(event, 'session') !== session || ![since, until, at, now].every(stamp) ||
      since > at || at > now || now >= until || now - at > maxAge) return null
  if (typeof url !== 'string' || url.length > 160) return null
  const payload = own(event, 'payload')
  let platform, row, canonical
  const id = url.slice(url.lastIndexOf('/') + 1)
  if (source === 'tieba_list') {
    platform = 'tieba'
    canonical = 'https://tieba.baidu.com/p/' + id
    if (!numeric.test(id) || url !== canonical || !record(payload)) return null
    row = tiebaRow(payload, id)
  } else if (source === 'douyin_status') {
    platform = 'douyin'
    canonical = 'https://www.douyin.com/video/' + id
    if (!numeric.test(id) || url !== canonical) return null
    row = douyinVideo(payload)
    if (own(row, 'id') !== id || own(row, 'url') !== url) return null
  } else if (['bili.recommend', 'bili.popular', 'bili.search'].includes(source)) {
    platform = 'bilibili'
    canonical = 'https://www.bilibili.com/video/' + id
    if (!bv.test(id) || url !== canonical) return null
    row = selected(payload, 'bvid', id)
    if (own(row, 'source') !== source.slice(5)) return null
  } else return null
  if (!record(row) || (Object.hasOwn(row, 'url') && own(row, 'url') !== url)) return null
  const title = own(row, 'title')
  if (!safePublicText(title, 400)) return null
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([source, session, at, url, title])).digest('hex')
  return { source, platform, url, at, fingerprint }
}

// A fingerprint pins the selected public metadata, not the identity of a
// reviewer. The caller must obtain approval from outside the tool response.
export function observationFingerprint(event, grant, now = Date.now()) {
  try { return project(event, grant, now)?.fingerprint ?? null } catch { return null }
}

export function reviewObservation(event, grant, now = Date.now()) {
  try {
    const item = project(event, grant, now), review = own(grant, 'review')
    const reviewedAt = own(review, 'reviewedAt')
    if (!item || own(review, 'approved') !== true || own(review, 'fingerprint') !== item.fingerprint ||
        !stamp(reviewedAt) || reviewedAt < item.at || reviewedAt > now) return null
    const { source, platform, at, url } = item
    const topic = own(review, 'topic'), detail = own(review, 'detail'), reaction = own(review, 'reaction')
    if (typeof topic !== 'string' || !safePublicText(detail, 44) || !safePublicText(reaction, 24)) return null
    // Even a reviewed item is never a trigger. Drop the URL, session, identities,
    // raw material and the review fingerprint before returning the projection.
    const note = parseNote({ topic, detail:detail.normalize('NFKC').trim(),
      reaction:reaction.normalize('NFKC').trim(), url, interest:'save' }, at, now)
    if (!note) return null
    return Object.freeze({ platform, source, topic:note.topic, detail:note.detail,
      reaction:note.reaction, at, key:note.key, reviewOnly:true })
  } catch { return null }
}