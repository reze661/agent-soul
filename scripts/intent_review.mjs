// Synthetic 184 join. Predictions are advice only. No clock, persistence, network or delivery.
import { parseJSON, validatePrediction } from './intent_bench.mjs'
const defer = reason => ({status:'defer',reason})
const instant = n => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000

// Freeze once, when the trusted host confirms. Keep this synthetic snapshot in
// memory only. Compare the ordered text itself, independently of JSON key order.
export function snapshotInput(input) {
  return JSON.stringify([input.id,input.context.map(row=>[row.id,row.text]),input.text])
}

// Only a trusted local harness creates the review window. Bind the whole input and
// independently confirmed action. No decision or authority is returned to a caller.
export function reviewProposal(raw, window, now) {
  try {
    const {input,available,issued,expires,confirmed,active} = window
    if (active !== true || !instant(now) || !instant(issued) || !instant(expires) ||
        issued > now || now >= expires) return defer('inactive')
    if (typeof raw !== 'string' || raw.length > 2048) return defer('invalid')
    const value = parseJSON(raw)
    if (!validatePrediction(input,value)) return defer('invalid')
    const ids = new Set([input.id,...input.context.map(row=>row.id)])
    const validIds = list => Array.isArray(list) && list.length > 0 && list.length <= ids.size &&
      new Set(list).size === list.length && Array.from(list).every(id=>ids.has(id))
    if (!validIds(available) || available.length !== ids.size) return defer('withdrawn')
    if (value.actor !== 'self' || !['cat','art'].includes(value.topic) ||
        !['pause','drop','resume'].includes(value.effect)) return defer('non-action')
    if (value.effect==='drop' ? value.horizon!=='ongoing'
                              : !['now','today'].includes(value.horizon)) return defer('unclear-time')
    if (!confirmed || confirmed.id !== input.id || confirmed.snapshot !== snapshotInput(input) ||
        confirmed.topic !== value.topic ||
        confirmed.mode !== value.effect || confirmed.horizon !== value.horizon)
      return defer('unconfirmed')
    if (confirmed.mode==='pause' ? !instant(confirmed.until) || confirmed.until <= now
                                  : confirmed.until !== null) return defer('invalid-time')
    if (!validIds(confirmed.required) || !confirmed.required.includes(input.id) ||
        !confirmed.required.every(id=>value.evidence.includes(id))) return defer('insufficient-evidence')
    return {status:'agrees'}
  } catch { return defer('invalid') }
}
