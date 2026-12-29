// Only explicit host decisions belong here. No utterances, model responses,
// permissions or preferences are inferred or stored by this module.
import { types } from 'node:util'
import { timestamp } from './choice.mjs'
import { intentSchema } from './schema.mjs'

const validTopic = topic => topic === 'cat' || topic === 'art'
const rejected = () => ({ status: 'rejected' })

function validClock(now) {
  try { timestamp(now); return true } catch { return false }
}

function parse(input, now) {
  if (!input || typeof input !== 'object' || types.isProxy(input) || Array.isArray(input) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      Reflect.ownKeys(input).length !== 3) return
  // Do not invoke a getter (or read a changing property twice).
  const fields = Object.getOwnPropertyDescriptors(input)
  if (!['topic','mode','until'].every(k => Object.hasOwn(fields,k) &&
      fields[k].enumerable && Object.hasOwn(fields[k],'value'))) return
  const { topic: { value: topic }, mode: { value: mode }, until: { value: until } } = fields
  if (!validTopic(topic) || !['pause','drop','resume'].includes(mode)) return
  if (mode === 'pause' ? !Number.isSafeInteger(until) || until <= now : until !== null) return
  return { topic, mode, until }
}

function describe(row, now) {
  if (!row || row.mode === 'resume') return { status: 'open', until: null }
  if (row.mode === 'drop') return { status: 'dropped', until: null }
  if (row.mode !== 'pause' || !Number.isSafeInteger(row.until_ms) || row.until_ms <= row.decided)
    throw Error('invalid label intent')
  return { status: now < row.until_ms ? 'paused' : 'eligible', until: row.until_ms }
}

export function intentStore({ db, get, run, transaction, onDecision }) {
  // Never cache installation or a decision across transactions. A different
  // process may have been the first writer since this handle was opened.
  const installed = () => get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='label_intent'")
  const current = topic => installed() && get('SELECT * FROM label_intent WHERE topic=?', topic)

  function readIntent(topic, now) {
    if (!validTopic(topic) || !validClock(now)) return rejected()
    return transaction(now, state => state.enabled ? describe(current(topic), now) : { status: 'off' })
  }

  function decideIntent(input, now) {
    const decision = validClock(now) && parse(input, now)
    if (!decision) return rejected()
    const { topic, mode, until } = decision
    // Reject before house-keeping so a rejected future request cannot advance
    // the space clock, expire evidence or consume a worker's lease.
    function gate(state) {
      if (!state.enabled) return { status: 'off' }
      const old = current(topic)
      if (!old) return
      if (mode === 'resume' && (now <= old.decided || describe(old, now).status === 'paused'))
        return rejected()
      if (mode === 'pause' && (old.mode === 'drop' || (old.mode === 'pause' && until < old.until_ms)))
        return rejected()
    }
    return transaction(now, () => {
      if (!installed()) db.exec(intentSchema)
      run(`INSERT INTO label_intent(topic,mode,decided,until_ms) VALUES(?,?,?,?)
           ON CONFLICT(topic) DO UPDATE SET mode=excluded.mode,decided=excluded.decided,
             until_ms=excluded.until_ms,held=0`, topic, mode, now, until)
      onDecision?.(topic)
      if (mode !== 'resume') {
        run(`UPDATE attempts SET state='cancelled' WHERE state='active' AND question IN
             (SELECT id FROM questions WHERE topic=?)`, topic)
      }
      if (get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='wake_clock'")) {
        run(`UPDATE wake_clock SET pending=1 WHERE
          EXISTS (SELECT 1 FROM questions WHERE topic=? AND state='open') OR
          EXISTS (SELECT 1 FROM wake_samples JOIN observations USING(ref) WHERE topic=?)`, topic, topic)
      }
      return { status: 'recorded' }
    }, false, gate)
  }

  function blocked(topic, now) {
    const { status } = describe(current(topic), now)
    if (status !== 'open') return { status }
  }

  function review(topic, now) {
    if (!installed()) return
    run('UPDATE label_intent SET held=0 WHERE held=1')
    if (!topic) return
    const hold = blocked(topic, now)
    if (hold) run('UPDATE label_intent SET held=1 WHERE topic=?', topic)
    return hold
  }

  function idle(now) {
    const row = installed() && get('SELECT * FROM label_intent WHERE held=1')
    return row ? { status: describe(row, now).status } : { status: 'quiet' }
  }

  return { decideIntent, readIntent, blocked, review, idle, hasDecision: topic => Boolean(current(topic)) }
}
