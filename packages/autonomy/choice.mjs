// The fixture supplies topic labels and impressions, never a target choice.
// No network, prompt generation, model or conversation history is involved.
import { createHash } from 'node:crypto'
import { summarize } from '../persona/interests.mjs'

export function timestamp(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 8640000000000000) throw Error('invalid clock')
  return value
}

export function reference(ref, revision) {
  if (typeof ref !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(ref) ||
      !Number.isSafeInteger(revision) || revision < 1) throw Error('invalid source')
}

export function fingerprint(row) {
  const { ref, revision, topic, kind, depth, scope, actor, observed, expires, content } = row
  return createHash('sha256').update(JSON.stringify(
    [ref, revision, topic, kind, depth, scope, actor, observed, expires, content]
  )).digest('hex')
}

export function observation(input, now) {
  const { ref, revision, topic, kind, depth, scope, actor, observedAt, expiresAt, value } = input
  reference(ref, revision)
  if (actor !== 'self' || scope !== 'self') throw Error('invalid scope')
  if (!['art','cat','open'].includes(topic) || timestamp(observedAt) > now || timestamp(expiresAt) <= now)
    throw Error('invalid observation')
  if (topic === 'open') {
    if (!((kind === 'past' && depth === 'note') ||
          (kind === 'present' && ['read','report','headline'].includes(depth))) ||
        typeof value !== 'string' || value.length < 4 || value.length > 240 ||
        value.trim() !== value || /[\p{Cc}\p{Cf}<>]/u.test(value)) throw Error('invalid inquiry source')
  } else if (kind === 'impression' && depth === 'reaction') {
    if (typeof value !== 'string' || !value.trim() || value.length > 120) throw Error('invalid reaction')
  } else if (kind === 'sample' && depth === 'labels') {
    if (!Array.isArray(value) || value.length < 2 || value.length > 64 ||
        !Array.from(value).every(x => typeof x === 'string' && /^[\p{L}\p{N}]{1,16}$/u.test(x)))
      throw Error('invalid labels')
  } else throw Error('unsupported observation depth')
  const row = { ref, revision, topic, kind, depth, scope, actor, observed: observedAt,
    expires: expiresAt, content: JSON.stringify(value) }
  return { ...row, fingerprint: fingerprint(row) }
}

export function preference(rows, now) {
  const ranked = []
  for (const topic of ['art', 'cat']) {
    const sources = rows.filter(r => r.kind === 'impression' && r.topic === topic &&
      now - r.observed <= 28 * 86400000)
    const impressions = sources.map(r => ({ at: r.observed, impression: JSON.parse(r.content) }))
    const item = summarize(impressions, now).find(x => x.key === topic)
    if (item) ranked.push({ ...item, sources })
  }
  ranked.sort((a,b) => b.score - a.score)
  return ranked.length && ranked[0].score !== ranked[1]?.score ? ranked[0] : null
}

// Only a uniquely most frequent, repeated label gives this exercise a focus.
// A question about an observed label can be refuted by a later sample.
export function repeatedLabel(row) {
  const counts = new Map()
  for (const label of JSON.parse(row.content)) counts.set(label, (counts.get(label) ?? 0) + 1)
  const [first, next] = [...counts].sort((a,b) => b[1] - a[1])
  if (first[1] < 2 || first[1] === next?.[1]) return null
  return first[0]
}

export function compare(question, first, second) {
  const count = row => JSON.parse(row.content).filter(x => x === question.focus).length
  return { before: count(first), after: count(second) }
}
