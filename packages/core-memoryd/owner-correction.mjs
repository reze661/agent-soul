// Read-only checks use opaque references. Only an explicit write contains the replacement.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { unsafe } from './owner-match.mjs'

export function validCorrectionContent(text) {
  return typeof text === 'string' && text === text.trim() && text.length >= 2 && text.length <= 240 &&
    text.isWellFormed() && !unsafe.test(text.normalize('NFKC')) &&
    !/不要记|别记|忘掉|不要保存|不要记录|别保存|不要学|别学/u.test(text)
}

const hex = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const categories = ['facts','plans','closedPlans','quotes','expressions','minds']
function reject() { throw Error('correction evidence unavailable') }

// evidence is obtained directly from a single read-only owner transaction.
// Never accept evidence, a writer flag or an approval supplied by the browser.
export function checkCorrectionSnapshot(secret, revision, evidence, legacy, previous = null) {
  const { selected, impact, snapshot, writerActive } = evidence ?? {}
  const { counts, related, ref } = impact ?? {}
  if (!Buffer.isBuffer(secret) || secret.length !== 32 || !hex(snapshot) ||
      typeof revision !== 'string' || !revision.trim() || !hex(ref) || selected?.ref !== ref ||
      impact.schema !== 1 || impact.unlisted !== false || typeof writerActive !== 'boolean' ||
      !Array.isArray(related) || new Set(related).size !== related.length ||
      related.some(item => !hex(item) || item === ref) ||
      !counts || !categories.every(k => Number.isSafeInteger(counts[k]) && counts[k] >= 0) ||
      counts.facts !== related.length + 1 || counts.quotes < 1 ||
      !Array.isArray(legacy?.diary) || !Array.isArray(legacy?.people)) reject()
  const digest = createHmac('sha256', secret).update(JSON.stringify([
    'notebook-correction-v1', revision, ref, snapshot, writerActive, related,
    categories.map(k => counts[k]), legacy.diary, legacy.people,
  ])).digest('hex')
  if (previous !== null && (!hex(previous) ||
      !timingSafeEqual(Buffer.from(previous, 'hex'), Buffer.from(digest, 'hex')))) reject()
  return {
    schema: 1, kind: 'correction-draft', ref, revision, digest, writerActive,
    rechecked: previous !== null, related: [...related],
    counts: Object.fromEntries(categories.map(k => [k, counts[k]])),
  }
}
