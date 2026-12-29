// Installed only by the opt-in synthetic recovery scheduler. A rest belongs
// to one still-valid comparison, not to the passage of time or a clock tick.
const schema = `
  CREATE TABLE recovery_driver (
    slot INTEGER PRIMARY KEY CHECK(slot=1), generation TEXT NOT NULL
  ) STRICT;
  CREATE TABLE idle_rest (
    topic TEXT PRIMARY KEY CHECK(topic IN ('cat','art')),
    question TEXT NOT NULL UNIQUE REFERENCES results(question) ON DELETE CASCADE,
    since_ms INTEGER NOT NULL CHECK(since_ms>=0)
  ) STRICT;
  CREATE TRIGGER rest_stop AFTER UPDATE OF next_at, generation ON wake_clock
  WHEN NEW.next_at IS NULL OR OLD.generation != NEW.generation BEGIN
    DELETE FROM idle_rest;
  END;
  CREATE TRIGGER rest_policy AFTER UPDATE OF policy ON space BEGIN
    DELETE FROM idle_rest;
  END;
  CREATE TRIGGER rest_completed AFTER INSERT ON results BEGIN
    DELETE FROM idle_rest;
  END;
  CREATE TRIGGER rest_observed AFTER INSERT ON observations BEGIN
    DELETE FROM idle_rest WHERE topic=NEW.topic;
  END;
  CREATE TRIGGER rest_removed BEFORE DELETE ON observations BEGIN
    DELETE FROM idle_rest WHERE topic=OLD.topic;
  END;
`

export function recoveryStore({ db, get, all, run }) {
  const installed = () => get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='recovery_driver'")
  function start(generation) {
    if (!installed()) db.exec(schema)
    run('INSERT OR REPLACE INTO recovery_driver VALUES(1,?)', generation)
  }

  function active(row) {
    return Boolean(row && row.next_at !== null && installed() &&
      get('SELECT 1 FROM recovery_driver WHERE generation=?', row.generation))
  }

  function forget(topic) {
    if (installed()) run('DELETE FROM idle_rest WHERE topic=?', topic)
  }

  function history() {
    return all(`SELECT q.topic, r.question, r.after_count AS 'after', r.verified, h.since_ms AS restedAt
      FROM results r JOIN questions q ON q.id=r.question
      LEFT JOIN idle_rest h ON h.question=r.question AND h.topic=q.topic
      ORDER BY r.verified,r.rowid`)
  }

  // Do not call from diagnostics. Record only qualified candidates at a
  // committed rest, without resetting the start on a subsequent rest.
  function record(candidates, results, now) {
    for (const { topic, availability, bonus } of candidates) {
      if (availability !== 'ready' || !(bonus < 0)) continue
      const last = results.findLast(r => r.topic === topic)
      if (last?.after !== 0 || last.restedAt !== null) continue
      run('INSERT INTO idle_rest VALUES(?,?,?)', topic, last.question, now)
    }
  }

  return { active, start, forget, history, record }
}
