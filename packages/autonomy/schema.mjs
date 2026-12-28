// One disposable research space per synthetic individual. Never run this DDL
// on an existing connection supplied by a channel, a host or core-memoryd.
export const APPLICATION_ID = 0x41533170
export const schema = `
  PRAGMA application_id = ${APPLICATION_ID};
  PRAGMA user_version = 1;
  CREATE TABLE space (
    slot INTEGER PRIMARY KEY CHECK (slot=1), soul TEXT NOT NULL,
    clock INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
    policy INTEGER NOT NULL DEFAULT 0, budget INTEGER NOT NULL DEFAULT 0,
    spent INTEGER NOT NULL DEFAULT 0 CHECK (spent>=0)
  ) STRICT;
  CREATE TABLE sources (
    ref TEXT PRIMARY KEY, revision INTEGER NOT NULL, withdrawn INTEGER NOT NULL,
    UNIQUE(ref,revision)
  ) STRICT;
  CREATE TABLE observations (
    ref TEXT PRIMARY KEY, revision INTEGER NOT NULL, topic TEXT NOT NULL,
    kind TEXT NOT NULL, depth TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope='self'),
    actor TEXT NOT NULL CHECK(actor='self'), observed INTEGER NOT NULL, expires INTEGER NOT NULL,
    content TEXT NOT NULL, fingerprint TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'synthetic',
    FOREIGN KEY(ref,revision) REFERENCES sources(ref,revision)
  ) STRICT;
  CREATE INDEX observations_time ON observations(expires);
  CREATE TABLE questions (
    id TEXT PRIMARY KEY, topic TEXT NOT NULL, first_ref TEXT NOT NULL UNIQUE REFERENCES observations(ref),
    opened INTEGER NOT NULL, focus TEXT NOT NULL, prompt TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('open','done'))
  ) STRICT;
  CREATE UNIQUE INDEX open_topic ON questions(topic) WHERE state='open';
  CREATE TABLE evidence (
    question TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    ref TEXT NOT NULL REFERENCES observations(ref), PRIMARY KEY(question,ref)
  ) STRICT;
  CREATE INDEX evidence_ref ON evidence(ref);
  CREATE TABLE attempts (
    token TEXT PRIMARY KEY, question TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    policy INTEGER NOT NULL, second_ref TEXT NOT NULL, claimed INTEGER NOT NULL, until_ms INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('active','expired','cancelled','done'))
  ) STRICT;
  CREATE UNIQUE INDEX live_attempt ON attempts(question) WHERE state='active';
  CREATE TABLE results (
    question TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
    attempt TEXT NOT NULL UNIQUE REFERENCES attempts(token) ON DELETE CASCADE,
    second_ref TEXT NOT NULL REFERENCES observations(ref),
    before_count INTEGER NOT NULL, after_count INTEGER NOT NULL, verified INTEGER NOT NULL
  ) STRICT;
  CREATE TRIGGER invalidate_dependents BEFORE DELETE ON observations
  BEGIN
    DELETE FROM questions WHERE id IN (SELECT question FROM evidence WHERE ref=OLD.ref);
  END;
`

// Created on the first accepted decision, including in existing v1 spaces.
// A held clock can report the new status at the deadline without reviewing
// the same material on every tick. A deadline never grants permission.
export const intentSchema = `
  CREATE TABLE label_intent (
    topic TEXT PRIMARY KEY CHECK(topic IN ('art','cat')),
    mode TEXT NOT NULL CHECK(mode IN ('pause','drop','resume')),
    decided INTEGER NOT NULL CHECK(decided>=0), until_ms INTEGER,
    held INTEGER NOT NULL DEFAULT 0 CHECK(held IN (0,1)),
    CHECK((mode='pause' AND until_ms IS NOT NULL AND until_ms>decided)
       OR (mode!='pause' AND until_ms IS NULL))
  ) STRICT;
  CREATE UNIQUE INDEX held_label ON label_intent(held) WHERE held=1;
`

// Installed only when an enabled synthetic space explicitly opts in.
// A single checkpoint coalesces missed dates. Only unconsumed samples may
// start a question. Referenced samples cannot implicitly become new topics.
export const clockSchema = `
  CREATE TABLE wake_clock (
    slot INTEGER PRIMARY KEY CHECK(slot=1), generation TEXT NOT NULL,
    interval_ms INTEGER NOT NULL, next_at INTEGER,
    pending INTEGER NOT NULL DEFAULT 1, checks INTEGER NOT NULL DEFAULT 0,
    reviews INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  INSERT INTO wake_clock(slot,generation,interval_ms) VALUES(1,'',0);
  CREATE TABLE wake_samples (
    ref TEXT PRIMARY KEY REFERENCES observations(ref) ON DELETE CASCADE
  ) STRICT;
  INSERT INTO wake_samples SELECT ref FROM observations AS o WHERE kind='sample'
    AND NOT EXISTS (SELECT 1 FROM evidence AS e WHERE e.ref=o.ref);
  CREATE TRIGGER wake_new AFTER INSERT ON observations BEGIN
    UPDATE wake_clock SET pending=1;
    INSERT INTO wake_samples SELECT NEW.ref WHERE NEW.kind='sample';
  END;
  CREATE TRIGGER wake_used AFTER INSERT ON evidence BEGIN
    DELETE FROM wake_samples WHERE ref=NEW.ref;
  END;
  CREATE TRIGGER wake_remove AFTER DELETE ON observations BEGIN
    UPDATE wake_clock SET pending=1;
  END;
  CREATE TRIGGER wake_attempt AFTER UPDATE OF state ON attempts BEGIN
    UPDATE wake_clock SET pending=1;
  END;
  CREATE TRIGGER wake_question AFTER INSERT ON questions BEGIN
    UPDATE wake_clock SET pending=1;
  END;
  CREATE TRIGGER wake_policy AFTER UPDATE OF policy ON space BEGIN
    UPDATE wake_clock SET pending=1,
      next_at=CASE WHEN NEW.enabled=0 THEN NULL ELSE next_at END;
  END;
`
