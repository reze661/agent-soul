// Unified SQLite schema initializer for agent-soul core-memoryd.
import { ensureSchema as ensureCoreSchema, seedBlock } from './core.js'
import { ensureMindSchema } from './mind.mjs'

export function ensureMemorydSchema(db, persona = {}) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      legacy_id INTEGER,
      character TEXT NOT NULL DEFAULT 'default',
      kind TEXT NOT NULL DEFAULT 'fact',
      content TEXT NOT NULL,
      keywords TEXT NOT NULL DEFAULT '',
      owner_id TEXT NOT NULL DEFAULT 'user:owner',
      owner_ref TEXT,
      about TEXT,
      source_channel TEXT NOT NULL DEFAULT 'local',
      source_channel_id TEXT,
      channel_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'normal',
      importance REAL NOT NULL DEFAULT 0.5,
      importance_raw INTEGER NOT NULL DEFAULT 1,
      valence REAL NOT NULL DEFAULT 0.0,
      confidence REAL NOT NULL DEFAULT 0.8,
      tier TEXT NOT NULL DEFAULT 'episodic',
      status TEXT NOT NULL DEFAULT 'active',
      source_type TEXT NOT NULL DEFAULT 'manual',
      superseded_by TEXT,
      invalid_reason TEXT,
      t_from INTEGER,
      t_to INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_recalled_at INTEGER,
      recall_count INTEGER NOT NULL DEFAULT 0,
      hit_count INTEGER NOT NULL DEFAULT 0,
      last_hit_at INTEGER,
      evidence TEXT,
      tags TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_memories_status ON memories(status, owner_id);
    CREATE INDEX IF NOT EXISTS idx_memories_char_status ON memories(character, status);

    CREATE TABLE IF NOT EXISTS memory_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      memory_id TEXT NOT NULL,
      action TEXT NOT NULL,
      reason TEXT,
      meta TEXT
    );

    CREATE TABLE IF NOT EXISTS memory_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memory_id TEXT NOT NULL,
      relation TEXT NOT NULL DEFAULT 'quote',
      message_id INTEGER,
      resolved INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      start INTEGER,
      end INTEGER,
      created_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS memory_tombstones (
      legacy_id INTEGER PRIMARY KEY,
      memory_id TEXT,
      reason TEXT,
      created_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS memory_vectors (
      memory_id TEXT PRIMARY KEY,
      model_id TEXT,
      dim INTEGER,
      generation_id TEXT,
      blob BLOB
    );

    CREATE TABLE IF NOT EXISTS vector_index_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      model_id TEXT,
      dim INTEGER,
      generation_id TEXT,
      status TEXT
    );

    CREATE TABLE IF NOT EXISTS raw_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'local',
      who TEXT NOT NULL DEFAULT '',
      is_self INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL,
      at INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'channel_native'
    );
    CREATE INDEX IF NOT EXISTS idx_raw_messages_at ON raw_messages(at);

    CREATE TABLE IF NOT EXISTS affect_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      ts INTEGER NOT NULL,
      energy REAL NOT NULL,
      valence REAL NOT NULL,
      arousal REAL NOT NULL,
      social REAL NOT NULL,
      curiosity REAL NOT NULL,
      tension REAL NOT NULL,
      focus REAL NOT NULL DEFAULT 0,
      last_inbound_at INTEGER,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS affect_log (
      ts INTEGER PRIMARY KEY,
      energy REAL,
      valence REAL,
      arousal REAL,
      social REAL,
      curiosity REAL,
      tension REAL,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS state_tick_cursor (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_raw_id INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS intents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      drive TEXT,
      goal TEXT NOT NULL,
      why TEXT,
      priority REAL NOT NULL DEFAULT 0.5,
      status TEXT NOT NULL DEFAULT 'proposed',
      kind TEXT DEFAULT '',
      origin TEXT,
      due_at INTEGER,
      surfaced_at INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0,
      claimed_at INTEGER,
      finished_at INTEGER,
      note TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS intent_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      intent_id INTEGER,
      action TEXT,
      reason TEXT,
      state_json TEXT
    );
  `)

  ensureCoreSchema(db)
  ensureMindSchema(db)

  // Seed default core_blocks via seedBlock so v1 is recorded in core_versions (rollback works).
  const count = db.prepare('SELECT count(*) c FROM core_blocks').get().c
  if (count === 0) {
    const now = Date.now()
    const name = persona.name || 'SoulAgent'
    const ownerName = persona.ownerName || 'Owner'
    seedBlock(db, 'values', {
      title: 'Boundaries',
      content: 'Be honest, never fabricate personal experiences, protect privacy, and stay grounded in safety/distress situations.',
      pinned: 1,
      by: 'init',
    }, now)
    seedBlock(db, 'about_master', {
      title: `About ${ownerName}`,
      content: `${ownerName} is my primary human partner.`,
      pinned: 0,
      by: 'init',
    }, now)
    seedBlock(db, 'self', {
      title: 'Who I Am',
      content: `I am ${name}, an independent local-first AI agent with persistent memory and evolving mood.`,
      pinned: 0,
      by: 'init',
    }, now)
    seedBlock(db, 'style', {
      title: 'How I Talk',
      content: 'Concise, natural, witty when relaxed, sincere when serious. Never copy-paste slang robotically.',
      pinned: 0,
      by: 'init',
    }, now)
  }

  // Seed initial affect_state once if empty.
  const af = db.prepare('SELECT id FROM affect_state WHERE id=1').get()
  if (!af) {
    const now = Date.now()
    db.prepare(`INSERT INTO affect_state (id, ts, energy, valence, arousal, social, curiosity, tension, focus, last_inbound_at, updated_at)
                VALUES (1, ?, 0.78, 0.1, 0.3, 0.35, 0.45, 0.0, 0.0, NULL, ?)`).run(now, now)
  }
}
