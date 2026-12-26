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
