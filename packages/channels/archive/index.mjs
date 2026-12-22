// Native standalone chat archive (zero dependency on third-party channel plugins).
// Writes raw messages to its own SQLite DB AND optionally mirrors to core-memoryd `/raw_messages`.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export class ChatArchive {
  constructor(dbPath, { memorydUrl = '' } = {}) {
    mkdirSync(dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.memorydUrl = memorydUrl ? memorydUrl.replace(/\/+$/, '') : ''
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        user_id TEXT NOT NULL,
        who TEXT NOT NULL,
        is_self INTEGER NOT NULL DEFAULT 0,
        content TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_channel_at ON chat_messages(channel_id, at);
    `)
  }

  async append({ channelId, channel = 'local', userId = 'unknown', who = '', isSelf = false, content, at = Date.now() }) {
    const clean = String(content ?? '').trim()
    if (!clean) return null
    const r = this.db.prepare('INSERT INTO chat_messages (channel_id, channel, user_id, who, is_self, content, at) VALUES (?,?,?,?,?,?,?)')
      .run(String(channelId), String(channel), String(userId), String(who), isSelf ? 1 : 0, clean, Number(at))
    if (this.memorydUrl) {
      await fetch(`${this.memorydUrl}/raw_messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channelId, channel, who, isSelf, content: clean, at, source: 'agent_soul_archive' }),
        signal: AbortSignal.timeout(3000),
      }).catch(() => null)
    }
    return Number(r.lastInsertRowid)
  }

  recent(channelId, limit = 20) {
    return this.db.prepare('SELECT id, channel_id, channel, user_id, who, is_self, content, at FROM chat_messages WHERE channel_id = ? ORDER BY at DESC, id DESC LIMIT ?')
      .all(String(channelId), Math.min(200, Math.max(1, Number(limit) || 20)))
      .reverse()
  }

  close() { this.db.close() }
}
