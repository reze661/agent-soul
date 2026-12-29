// A bounded comparison of two already observed samples in a synthetic space.
// Called only under space.transaction's write lock. No provider or real I/O.
import { randomUUID } from 'node:crypto'
import { compare, preference, repeatedLabel, timestamp } from './choice.mjs'
import { chooseIdle } from './idle-choice.mjs'

// A surviving half stays consumed even if its partner (and the result) goes
// away. Reference the source watermark, not the transient observation:
// correcting a used source cannot mint another turn. No content, outcome
// or topic is retained here. A distinct sample needs its own source ref.
const usageSchema = `
  CREATE TABLE label_used (
    ref TEXT PRIMARY KEY REFERENCES sources(ref)
  ) STRICT;
  INSERT INTO label_used SELECT first_ref FROM questions JOIN results ON question=id
    UNION SELECT second_ref FROM results;
  CREATE TRIGGER mark_used AFTER INSERT ON results BEGIN
    INSERT OR IGNORE INTO label_used SELECT first_ref FROM questions WHERE id=NEW.question;
    INSERT OR IGNORE INTO label_used VALUES(NEW.second_ref);
  END;
`
const idleSchema = `
  CREATE TABLE idle_driver (
    slot INTEGER PRIMARY KEY CHECK(slot=1), generation TEXT NOT NULL
  ) STRICT;
  CREATE TABLE idle_results (
    question TEXT PRIMARY KEY REFERENCES results(question) ON DELETE CASCADE
  ) STRICT;
`

export function idleStore({ db, get, all, run, transaction, observations, intent, recovery, link, clockRow, leaseMs }) {
  const exists = name => Boolean(get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?", name))
  const installed = () => exists('idle_driver')
  function active(row = clockRow()) {
    if (!row || row.next_at === null || !installed()) return false
    return Boolean(get('SELECT 1 FROM idle_driver WHERE generation=?', row.generation))
  }

  // Preserve the unused/used distinction on old spaces, including withdrawal
  // before first opt-in. Do not install a scheduler as a side effect.
  function beforeRemoval() {
    if (!exists('label_used') && get('SELECT 1 FROM results LIMIT 1')) db.exec(usageSchema)
  }

  function start(generation) {
    if (!exists('label_used')) db.exec(usageSchema)
    if (!installed()) db.exec(idleSchema)
    run('INSERT OR REPLACE INTO idle_driver VALUES(1,?)', generation)
    run('DELETE FROM wake_samples WHERE ref IN (SELECT ref FROM label_used)')
  }

  function legacyRows(rows) {
    if (!installed()) return rows
    const used = usedRefs()
    return rows.filter(r => r.kind !== 'sample' || !used.has(r.ref))
  }
  const usedRefs = () => new Set(all('SELECT ref FROM label_used').map(r => r.ref))

  // Both kinds of comparison use the existing question/evidence cascade.
  // Same-ms ties follow actual settlement order, never UUID order.
  function results(onlyIdle) {
    return all(`SELECT q.topic,r.before_count AS 'before',r.after_count AS 'after',r.verified
      FROM results r JOIN questions q ON q.id=r.question
      ${onlyIdle ? 'JOIN idle_results i ON i.question=r.question' : ''}
      ORDER BY r.verified,r.rowid`).map(r => ({ ...r }))
  }

  function select(state, now, rows, prior) {
    const holds = {}
    for (const key of ['cat','art']) holds[key] = intent.blocked(key, now)?.status ?? 'open'
    return chooseIdle({ rows, results:prior, holds, used:usedRefs(),
      remaining:state.budget - state.spent, now })
  }

  function idleOptions(now) {
    return transaction(now, state => {
      if (!state.enabled || !active()) return { status:'off' }
      const prior = recovery.active(clockRow()) ? recovery.history() : results(false)
      const { status, topic, candidates } = select(state, now, observations(), prior)
      return { status, topic, candidates }
    })
  }

  function idleHistory(now) {
    return transaction(now, state => {
      if (!state.enabled) return { status:'off' }
      if (!installed()) return { status:'ready', items:[] }
      observations() // Verify current sources, like inspect().
      return { status:'ready', items:results(true) }
    })
  }

  function perform(state, now, recover) {
    const rows = observations()
    const prior = recover ? recovery.history() : results(false)
    const choice = select(state, now, rows, prior)
    if (recover && choice.status === 'rest') recovery.record(choice.candidates, prior, now)
    if (choice.status !== 'ready') return choice.status
    const { topic, pair:[first, second] } = choice
    const sources = preference(rows.filter(r => r.topic === topic), now).sources
    const focus = repeatedLabel(first)
    const { before, after } = compare({ focus }, first, second)
    const id = randomUUID(), token = randomUUID()
    // Retrospective, not a forecast. Opening, work and verification all happen
    // now. Neither a backdated opening nor a future input is needed.
    const prompt = '比较两组里「' + focus + '」出现的次数。'
    run("INSERT INTO questions VALUES(?,?,?,?,?,?,'done')", id,topic,first.ref,now,focus,prompt)
    link(id, [first, second, ...sources])
    run("INSERT INTO attempts VALUES(?,?,?,?,?,?,'done')",
      token,id,state.policy,second.ref,now,timestamp(now + leaseMs))
    run('INSERT INTO results VALUES(?,?,?,?,?,?)', id,token,second.ref,before,after,now)
    run('INSERT INTO idle_results VALUES(?)', id)
    run('UPDATE space SET spent=spent+1')
    return 'done'
  }

  return { beforeRemoval, active, start, legacyRows, perform, idleOptions, idleHistory }
}
