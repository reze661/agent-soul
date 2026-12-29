// Explicit synthetic spaces only. Optional local replay, no automatic startup.
import { randomUUID } from 'node:crypto'
import { types } from 'node:util'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { advanceRetention, checkRetention, retentionSchema } from '../core-memoryd/owner-retention.mjs'
import { curiosityStore } from './curiosity.mjs'
import { inquiryStore } from './inquiry.mjs'
import { idleStore } from './idle.mjs'
import { recoveryStore } from './recovery.mjs'
import { intentStore } from './intent.mjs'
import { journeyStore } from './three-days.mjs'
import { searchStore } from './search.mjs'
import { videoStore } from './video.mjs'
import { pieceStore } from './piece.mjs'
import { windowStore } from './window.mjs'
import { adviceStore } from './advice.mjs'
import { APPLICATION_ID, schema, clockSchema } from './schema.mjs'
import { compare, fingerprint, observation, preference, reference, repeatedLabel, timestamp } from './choice.mjs'

export const LEASE_MS = 30_000
const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
const status = value => ({ status: value })

function location(directory, soulId, create) {
  if (typeof soulId !== 'string' || !/^synthetic-[a-z0-9-]{1,48}$/.test(soulId) ||
      typeof directory !== 'string' || !isAbsolute(directory) || /^[/\\]{2}/.test(directory))
    throw Error('explicit local synthetic space required')
  const dir = resolve(directory)
  const parent = dirname(dir)
  const rel = relative(root, dir)
  if (!rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) ||
      relative(realpathSync(parent), parent)) throw Error('outside-repository directory required')
  if (create) mkdirSync(dir, { mode: 0o700 })
  if (!lstatSync(dir).isDirectory() || relative(realpathSync(dir), dir)) throw Error('invalid space directory')
  return join(dir, 'personal.sqlite')
}

function regular(file) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.nlink !== 1) throw Error('invalid space file')
  return stat
}

export function createSpace({ directory, soulId, now }) {
  timestamp(now)
  const file = location(directory, soulId, true)
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
    db.exec(schema)
    db.exec(retentionSchema)
    db.prepare('INSERT INTO space(slot,soul,clock) VALUES(1,?,?)').run(soulId, now)
    advanceRetention(db, file)
    db.exec('COMMIT')
  } finally { db.close() }
  return openSpace({ directory, soulId })
}

export function openSpace({ directory, soulId }) {
  const file = location(directory, soulId, false)
  const identity = regular(file)
  regular(file + '.retention')
  const db = new DatabaseSync(file)
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)

  function binding() {
    const current = regular(file)
    if (current.dev !== identity.dev || current.ino !== identity.ino ||
        get('PRAGMA application_id').application_id !== APPLICATION_ID ||
        get('PRAGMA user_version').user_version !== 1) throw Error('wrong space file')
    regular(file + '.retention')
    checkRetention(db, file)
    const state = get('SELECT * FROM space WHERE slot=1')
    if (!state || state.soul !== soulId || !get('SELECT generation FROM owner_retention WHERE slot=1'))
      throw Error('wrong synthetic identity')
    return state
  }

  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON')
    db.exec('BEGIN IMMEDIATE')
    binding()
    db.exec('COMMIT')
  } catch (err) {
    db.close()
    throw err
  }

  function eraseObservation(ref) {
    idle.beforeRemoval()
    run('DELETE FROM observations WHERE ref=?', ref)
  }

  function remove(ref, revision) {
    eraseObservation(ref)
    run(`INSERT INTO sources VALUES(?,?,1) ON CONFLICT(ref) DO UPDATE
         SET revision=excluded.revision,withdrawn=1`, ref, revision)
  }

  // A short SQLite write lock serializes every decision. Only revocation and
  // shutdown may proceed on a regressed clock, and neither rewinds the clock.
  function transaction(now, action, maintenance = false, gate) {
    timestamp(now)
    db.exec('BEGIN IMMEDIATE')
    try {
      const state = binding()
      if (now < state.clock && !(typeof maintenance === 'function' ? maintenance(state) : maintenance)) {
        db.exec('ROLLBACK')
        return status('clock-rollback')
      }
      const skipped = gate?.(state)
      if (skipped) {
        db.exec('ROLLBACK')
        return skipped
      }
      const at = Math.max(now, state.clock)
      const count = () => get('SELECT total_changes() AS n').n
      const before = count()
      if (at > state.clock) run('UPDATE space SET clock=?', at)
      for (const row of all('SELECT ref,revision FROM observations WHERE expires<=?', at)) {
        remove(row.ref, row.revision)
      }
      run("UPDATE attempts SET state='expired' WHERE state='active' AND until_ms<=?", at)
      inquiry.expire(at)
      search.expire(at)
      video.expire(at)
      pieces.expire(at)
      windows.expire(at)
      advice.expire(at)
      const result = action(state, at)
      // Like owner retention, a torn file/DB update must fail closed on recovery.
      if (count() !== before) advanceRetention(db, file)
      binding()
      db.exec('COMMIT')
      return result
    } catch (err) {
      try { db.exec('ROLLBACK') } catch { /* Keep the original failure. */ }
      throw err
    }
  }

  const curiosity = curiosityStore({ db, get, all, run, transaction, observations, clockRow, fullyReserved })
  const journal = journeyStore({ db, get, all, run, transaction,
    presence: (state,at) => windows.availability(state,at) })
  const inquiry = inquiryStore({ db, get, all, run, transaction, journal })
  const recovery = recoveryStore({ db, get, all, run })
  const intent = intentStore({ db, get, run, transaction, onDecision:recovery.forget })
  const idle = idleStore({ db, get, all, run, transaction, observations, intent, recovery, link, clockRow, leaseMs:LEASE_MS })
  const search = searchStore({ db, get, all, run, transaction, inquiry })
  const video = videoStore({ db, get, all, run, transaction, soulId })
  const windows = windowStore({ db, get, run, transaction, soulId })
  const pieces = pieceStore({ db, get, run, transaction, soulId, inquiry, presence: windows.availability })
  const advice = adviceStore({ db, get, run, transaction, soulId })

  function observations() {
    const rows = all('SELECT * FROM observations ORDER BY observed,ref')
    for (const row of rows) {
      if (row.origin !== 'synthetic' || row.fingerprint !== fingerprint(row))
        throw Error('observation integrity mismatch')
    }
    return rows
  }

  function link(id, rows) {
    for (const row of rows)
      run('INSERT OR IGNORE INTO evidence(question,ref) VALUES(?,?)', id, row.ref)
  }

  function configure({ enabled, budget }, now) {
    if (typeof enabled !== 'boolean' || !Number.isSafeInteger(budget) || budget < 0 || budget > 1000)
      throw Error('explicit local policy required')
    return transaction(now, state => {
      if (state.enabled !== Number(enabled) || state.budget !== budget) {
        run('UPDATE space SET enabled=?,budget=?,policy=policy+1', Number(enabled), budget)
        run("UPDATE attempts SET state='cancelled' WHERE state='active'")
      }
      return status(enabled ? 'enabled' : 'off')
    }, !enabled)
  }

  function observe(input, now) {
    if (input?.origin !== 'synthetic') throw Error('synthetic observation required')
    const { ref, revision } = input
    reference(ref, revision)
    if (ref.startsWith('lookup-') && search.installed()) throw Error('reserved search evidence')
    const excluded = input.actor !== 'self' || input.scope !== 'self'
    return transaction(now, (state, at) => {
      const previous = get('SELECT * FROM sources WHERE ref=?', ref)
      // A newer permission boundary invalidates old evidence even during pause.
      const advances = previous ? revision > previous.revision : input.topic === 'open'
      if (excluded || (advances && timestamp(input.expiresAt) <= at)) {
        if (advances) remove(ref, revision)
        return status('outside-scope')
      }
      if (input.topic === 'open' && (!state.enabled || !inquiry.canObserve())) {
        // Even while paused, a superseded revision cannot be shown again.
        if (previous && revision > previous.revision) remove(ref, previous.revision)
        return status('off')
      }
      if (!state.enabled) return status('off')
      const row = observation(input, at)
      if (previous && previous.revision >= revision) {
        if (previous.revision > revision || previous.withdrawn) return status('withdrawn')
        const old = get('SELECT * FROM observations WHERE ref=?', ref)
        return status(old?.fingerprint === row.fingerprint && fingerprint(old) === row.fingerprint
          ? 'duplicate' : 'conflict')
      }
      if (previous) eraseObservation(ref)
      run(`INSERT INTO sources VALUES(?,?,0) ON CONFLICT(ref) DO UPDATE
           SET revision=excluded.revision,withdrawn=0`, ref, revision)
      run(`INSERT INTO observations(ref,revision,topic,kind,depth,scope,actor,observed,expires,content,fingerprint)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`, ref, revision, row.topic, row.kind, row.depth, row.scope,
           row.actor, row.observed, row.expires, row.content, row.fingerprint)
      return status('observed')
    }, state => excluded || (input.topic === 'open' && timestamp(input.expiresAt) <= state.clock))
  }

  function withdraw(ref, revision, now) {
    reference(ref, revision)
    return transaction(now, () => {
      const previous = get('SELECT * FROM sources WHERE ref=?', ref)
      if (previous && previous.revision > revision) return status('stale')
      if (!previous?.withdrawn || previous.revision !== revision) remove(ref, revision)
      return status('withdrawn')
    }, true)
  }

  function begin(now) {
    return transaction(now, state => idle.active() ? status('busy') : openQuestion(state, now))
  }

  function fullyReserved(state) {
    const reserved = get("SELECT count(*) AS n FROM attempts WHERE state='active'").n
    return state.spent + reserved >= state.budget
  }

  function openQuestion(state, now, provided, selected) {
    if (!state.enabled) return status('off')
    const rows = provided ?? observations()
    const choice = selected ?? preference(rows, now)
    if (!choice) return status('rest')
    const topic = choice.key
    const hold = intent.blocked(topic, now)
    if (hold) return hold
    const existing = get("SELECT id FROM questions WHERE topic=? AND state='open'", topic)
    if (existing) return { status: 'existing', id: existing.id }
    if (intent.hasDecision(topic) && fullyReserved(state)) return status('budget')
    const first = idle.legacyRows(rows).findLast(r => r.kind === 'sample' && r.topic === topic)
    if (!first || get('SELECT 1 FROM questions WHERE first_ref=?', first.ref)) return status('rest')
    const focus = repeatedLabel(first)
    if (!focus) return status('rest')
    const id = randomUUID()
    const prompt = '这一组里「' + focus + '」出现得最多。下一组还会重复出现吗？'
    run("INSERT INTO questions VALUES(?,?,?,?,?,?,'open')", id, topic, first.ref, now, focus, prompt)
    link(id, [first, ...choice.sources])
    return { status: 'opened', id, prompt }
  }

  function claim(id, now) {
    return transaction(now, state => take(state, now, id))
  }

  function take(state, now, id, provided, selected) {
    if (!state.enabled) return status('off')
    const q = get('SELECT * FROM questions WHERE id=?', id)
    if (!q) return status('absent')
    const hold = intent.blocked(q.topic, now)
    if (hold) return hold
    if (q.state === 'done') return status('done')
    if (get("SELECT 1 FROM attempts WHERE question=? AND state='active'", id)) return status('busy')
    if (fullyReserved(state)) return status('budget')
    const rows = provided ?? observations()
    const choice = selected ?? preference(rows, now)
    if (choice?.key !== q.topic) return status('rest')
    const second = idle.legacyRows(rows).find(r => r.kind === 'sample' && r.topic === q.topic && r.observed > q.opened)
    if (!second) return status('waiting')
    link(q.id, [second, ...choice.sources])
    const token = randomUUID()
    run("INSERT INTO attempts VALUES(?,?,?,?,?,?,'active')",
      token, id, state.policy, second.ref, now, timestamp(now + LEASE_MS))
    return { status: 'claimed', token }
  }

  function finish(token, now) {
    return transaction(now, state => settle(state, now, token))
  }

  function settle(state, now, token, provided, selected) {
    const attempt = get("SELECT * FROM attempts WHERE token=? AND state='active'", token)
    if (!attempt || !state.enabled || state.policy !== attempt.policy || state.spent >= state.budget)
      return status('stale')
    const q = get("SELECT * FROM questions WHERE id=? AND state='open'", attempt.question)
    if (q && intent.blocked(q.topic, now)) {
      run("UPDATE attempts SET state='cancelled' WHERE token=?", token)
      return status('stale')
    }
    const rows = provided ?? observations()
    const choice = selected ?? preference(rows, now)
    if (!q || choice?.key !== q.topic) {
      run("UPDATE attempts SET state='cancelled' WHERE token=?", token)
      return status('rest')
    }
    // Recompute the bounded local comparison from both pinned sources.
    // The worker cannot supply its own answer or replace the evidence.
    const first = rows.find(r => r.ref === q.first_ref)
    const second = rows.find(r => r.ref === attempt.second_ref)
    if (!first || !second || ![first,second].every(r => r.topic === q.topic && r.kind === 'sample') ||
        repeatedLabel(first) !== q.focus || second.observed <= q.opened) throw Error('invalid evidence')
    link(q.id, choice.sources)
    const { before, after } = compare(q, first, second)
    run('INSERT INTO results VALUES(?,?,?,?,?,?)', q.id, token, second.ref, before, after, now)
    run("UPDATE attempts SET state='done' WHERE token=?", token)
    run("UPDATE questions SET state='done' WHERE id=?", q.id)
    run('UPDATE space SET spent=spent+1')
    return { status: 'done', id: q.id, before, after, repeated: after >= 2 }
  }

  function clockRow() {
    if (!get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='wake_clock'")) return null
    const row = get('SELECT * FROM wake_clock WHERE slot=1')
    if (!row) throw Error('missing clock checkpoint')
    return row
  }

  function describe(row) {
    if (!row || row.next_at === null) return status('off')
    return { status:'scheduled', generation:row.generation, intervalMs:row.interval_ms,
      nextAt:row.next_at, checks:row.checks, reviews:row.reviews }
  }

  // Reading the deadline must not advance time or rewrite the retention marker.
  function clockState() {
    db.exec('BEGIN IMMEDIATE')
    try {
      const state = binding()
      const result = state.enabled ? describe(clockRow()) : status('off')
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }

  function schedule(options, now) { return setSchedule(options, now, 'classic') }
  function scheduleIdle(options, now) { return setSchedule(options, now, 'idle') }
  function scheduleRecovery(options, now) {
    if (!options || typeof options !== 'object' || types.isProxy(options) ||
        ![null,Object.prototype].includes(Object.getPrototypeOf(options)))
      throw Error('invalid clock schedule')
    // Snapshot data properties once. Never execute a caller's getter here.
    const fields = Object.getOwnPropertyDescriptors(options)
    const keys = Reflect.ownKeys(fields)
    if (!keys.includes('enabled') || keys.some(key =>
      !['enabled','intervalMs'].includes(key) || !fields[key].enumerable || !Object.hasOwn(fields[key],'value')))
      throw Error('invalid clock schedule')
    const enabled = fields.enabled.value
    const intervalMs = Object.hasOwn(fields,'intervalMs') ? fields.intervalMs.value : undefined
    return setSchedule({enabled, intervalMs}, now, 'recovery')
  }

  function setSchedule({ enabled, intervalMs }, now, mode) {
    const useIdle = mode !== 'classic'
    if (typeof enabled !== 'boolean' || (enabled && (!Number.isSafeInteger(intervalMs) ||
        intervalMs < 100 || intervalMs > 86400000))) throw Error('invalid clock schedule')
    function gate(state) {
      if (!state.enabled) return
      const row = clockRow()
      if (row && row.next_at !== null) {
        const current = recovery.active(row) ? 'recovery' : idle.active(row) ? 'idle' : 'classic'
        if (current !== mode) return status('busy')
      }
      if (enabled && useIdle && get("SELECT 1 FROM questions WHERE state='open' LIMIT 1"))
        return status('busy')
    }
    return transaction(now, (state, at) => {
      const row = clockRow()
      if (!enabled || !state.enabled) {
        if (row && row.next_at !== null) run('UPDATE wake_clock SET next_at=NULL')
        return status('off')
      }
      if (row && row.next_at !== null && row.interval_ms === intervalMs) return describe(row)
      if (!row) db.exec(clockSchema)
      const generation = randomUUID()
      if (useIdle) idle.start(generation)
      if (mode === 'recovery') recovery.start(generation)
      run('UPDATE wake_clock SET generation=?,interval_ms=?,next_at=?',
        generation, intervalMs, timestamp(at + intervalMs))
      return describe(clockRow())
    }, !enabled, gate)
  }

  function review(state, now) {
    const rows = observations()
    const choice = preference(rows, now)
    const hold = intent.review(choice?.key, now)
    if (hold) return hold
    if (state.spent >= state.budget) return status('budget')
    if (!choice) return status('rest')
    const q = get("SELECT id FROM questions WHERE state='open' AND topic=?", choice.key)
    if (!q) {
      const first = idle.legacyRows(rows).findLast(r => r.kind === 'sample' && r.topic === choice.key)
      if (!first || !get('SELECT 1 FROM wake_samples WHERE ref=?', first.ref)) return status('rest')
      return openQuestion(state, now, rows, choice)
    }
    const attempt = take(state, now, q.id, rows, choice)
    if (attempt.status !== 'claimed') return attempt
    // Only bounded, deterministic local work belongs inside this transaction.
    return settle(state, now, attempt.token, rows, choice)
  }

  function wake(now, generation) {
    let row
    const gate = state => {
      if (!state.enabled) return status('off')
      row = clockRow()
      if (!row || row.next_at === null) return status('off')
      if (typeof generation !== 'string' || generation !== row.generation) return status('stale')
      if (now < row.next_at) return { status:'early', nextAt:row.next_at }
    }
    return transaction(now, state => {
      const nextAt = timestamp(now + row.interval_ms)
      const missed = Math.floor((now - row.next_at) / row.interval_ms)
      if (idle.active(row)) {
        const decision = idle.perform(state, now, recovery.active(row))
        run('UPDATE wake_clock SET next_at=?,checks=checks+1,reviews=reviews+1', nextAt)
        return { status:decision, nextAt, missed, reviewed:true }
      }
      // Expiry or lease recovery in transaction() may have marked new work.
      const pending = clockRow().pending === 1
      // A new present record first gets one chance to revisit an existing question.
      const reviewOffer = pending && inquiry.reviewQueue(state, now)
      const offer = reviewOffer || (pending && inquiry.queue(state, now))
      // Exhausting the free-form allowance must not strand a label comparison.
      const hasComparison = offer && Boolean(get('SELECT 1 FROM wake_samples LIMIT 1') ||
        get("SELECT 1 FROM questions WHERE state='open' LIMIT 1"))
      const decision = offer && !(offer.status === 'inquiry-budget' && hasComparison)
        ? offer : (pending ? review(state, now) : intent.idle(now))
      // A burst may include a second sample for this question AND a newer
      // sample for the next one. Keep exactly one review opportunity for it.
      const hasFresh = inquiry.canObserve() && Boolean(get('SELECT 1 FROM inquiry_fresh LIMIT 1'))
      const more = ((['inquiry-review-ready','inquiry-review-budget'].includes(decision.status) && hasFresh) ||
        (decision.status === 'inquiry-ready' && hasComparison)) ||
        decision.status === 'done' && Boolean(get(`
        SELECT 1 FROM results AS r
        JOIN observations AS used ON used.ref=r.second_ref
        JOIN observations AS fresh ON fresh.topic=used.topic
        JOIN wake_samples AS unused ON fresh.ref=unused.ref
        WHERE r.question=? AND (fresh.observed,fresh.ref)>(used.observed,used.ref)
        LIMIT 1`, decision.id))
      run('UPDATE wake_clock SET next_at=?,checks=checks+1,reviews=reviews+?,pending=?',
        nextAt, Number(pending), Number(more))
      // A scheduler sees a coarse outcome, never an observation, prompt or token.
      // A cached label hold must not hide an independent offer on idle ticks.
      const ready = (!pending || decision.status === 'rest') && search.ready(state)
      return { status:ready ? 'search-ready' : decision.status, nextAt, missed, reviewed:pending }
    }, false, gate)
  }

  function inspect(now) {
    return transaction(now, state => {
      if (!state.enabled) return status('off')
      const rows = observations()
      const selected = preference(rows, now)
      return {
        status: 'ready', origin: 'synthetic', topic: selected?.key ?? null,
        policy: state.policy, budget: state.budget, spent: state.spent,
        reserved: get("SELECT count(*) AS n FROM attempts WHERE state='active'").n,
        observations: rows.map(({ content, actor, ...info }) => info),
        questions: all('SELECT id,topic,prompt,opened,state FROM questions ORDER BY opened,id')
          .map(q => ({ ...q, evidence: all('SELECT ref FROM evidence WHERE question=? ORDER BY ref', q.id).map(e => e.ref) })),
        results: all(`SELECT question,before_count AS 'before',after_count AS 'after',verified
                      FROM results ORDER BY verified,question`).map(r => ({ ...r, repeated: r.after >= 2 }))
      }
    })
  }

  const { setInquiry, setReview, takeInquiry, finishInquiry, inquiries,
    takeReview, finishReview, reviewOnce } = inquiry
  return Object.freeze({ configure, observe, withdraw, begin, claim, finish, inspect, schedule,
    scheduleIdle, scheduleRecovery, idleOptions:idle.idleOptions, idleHistory:idle.idleHistory,
    decideIntent: intent.decideIntent, readIntent: intent.readIntent,
    clockState, wake, setInquiry, setReview, takeInquiry, finishInquiry, inquiries,
    takeReview, finishReview, reviewOnce, ...search.api, ...video.api, ...pieces.api, ...windows.api,
    ...advice.api, ...journal.api, ...curiosity, finishDay: inquiry.finishDay,
    close: () => { windows.dispose(); db.close() } })
}
