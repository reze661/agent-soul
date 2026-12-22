/**
 * core_memory（20 号设计稿）：她能改"我是谁"，但改动有边界、有版本、可回滚。
 *
 * 和人格卡的关系：人格卡是主人写的出厂设定（只读）；core 是她自己的理解，注入时排在人格卡之后。
 * 冲突时人格卡优先——她可以觉得自己"更安静了"，但不能把自己改成另一条鱼。
 *
 * 校验（20 号 §3）落地了 5 条：钉死块 / 超长 / 没变化 / 每日上限 / 必须给理由。
 * 第 6 条"疑似删掉底线 → 交主人看"需要语义判断，先不做（见 §9 待办）。
 */

const DEFAULT_LIMIT = 400
const DAILY_PER_BLOCK = 2

const SCHEMA = `
CREATE TABLE IF NOT EXISTS core_blocks (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  version     INTEGER NOT NULL DEFAULT 1,
  char_limit  INTEGER NOT NULL DEFAULT 400,
  pinned      INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL,
  updated_by  TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS core_versions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  block_id    TEXT NOT NULL,
  version     INTEGER NOT NULL,
  content     TEXT NOT NULL,
  reason      TEXT,
  at          INTEGER NOT NULL,
  by          TEXT NOT NULL,
  message_id  TEXT,
  UNIQUE(block_id, version)
);
CREATE TABLE IF NOT EXISTS core_events (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  ts       INTEGER NOT NULL,
  block_id TEXT NOT NULL,
  action   TEXT NOT NULL,
  reason   TEXT,
  meta     TEXT
);
`

export function ensureSchema(db) {
  db.exec(SCHEMA)
}

export function listBlocks(db) {
  return db.prepare(`SELECT id, title, content, version, char_limit, pinned, updated_at, updated_by, created_at
                     FROM core_blocks ORDER BY pinned DESC, id`).all()
}

export function getBlock(db, id) {
  return db.prepare('SELECT * FROM core_blocks WHERE id = ?').get(String(id)) ?? null
}

export function history(db, blockId) {
  return db.prepare(`SELECT version, reason, at, by, message_id, length(content) AS chars
                     FROM core_versions WHERE block_id = ? ORDER BY version DESC`).all(String(blockId))
}

function levUnder3(a, b) {
  a = String(a ?? ''); b = String(b ?? '')
  if (a === b) return 0
  if (Math.abs(a.length - b.length) >= 3) return 3
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    if (Math.min(...cur) >= 3) return 3
    prev = cur
  }
  return Math.min(prev[b.length], 2)
}

/**
 * 改一块。返回 { ok, block } 或 { ok:false, error, detail }。
 * 拒绝原因都能直接给她看，所以文案要能懂。
 */
export function editBlock(db, blockId, { content, reason, messageId = null, by = 'her' }, now = Date.now()) {
  const block = getBlock(db, blockId)
  if (!block) return { ok: false, error: 'block_not_found' }
  if (block.pinned) return { ok: false, error: 'block_pinned', detail: '这块是底线，只有主人能改' }

  const text = String(content ?? '').trim()
  if (text === '') return { ok: false, error: 'empty' }
  const limit = Number(block.char_limit) || DEFAULT_LIMIT
  if (text.length > limit) return { ok: false, error: 'too_long', detail: `超过 ${limit} 字（现在 ${text.length}）` }

  const why = String(reason ?? '').trim()
  if (why === '') return { ok: false, error: 'reason_required', detail: '得说清为什么改' }

  if (levUnder3(text, block.content) < 3) return { ok: false, error: 'no_change' }

  const todayEdits = db.prepare(`SELECT count(*) c FROM core_events
                                 WHERE block_id = ? AND action = 'edit' AND ts > ?`).get(String(blockId), now - 86_400_000).c
  if (todayEdits >= DAILY_PER_BLOCK) {
    return { ok: false, error: 'daily_limit', detail: `这块今天已经改过 ${todayEdits} 次了` }
  }

  const nextVersion = Number(block.version) + 1
  db.exec('BEGIN')
  try {
    db.prepare(`UPDATE core_blocks SET content = ?, version = ?, updated_at = ?, updated_by = ? WHERE id = ?`)
      .run(text, nextVersion, now, by, String(blockId))
    db.prepare(`INSERT INTO core_versions (block_id, version, content, reason, at, by, message_id)
                VALUES (?,?,?,?,?,?,?)`)
      .run(String(blockId), nextVersion, text, why, now, by, messageId === null ? null : String(messageId))
    db.prepare(`INSERT INTO core_events (ts, block_id, action, reason, meta) VALUES (?,?,?,?,?)`)
      .run(now, String(blockId), 'edit', why, JSON.stringify({ from: block.version, to: nextVersion, by }))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    return { ok: false, error: 'write_failed', detail: String((e && e.message) || e) }
  }
  return { ok: true, block: getBlock(db, blockId) }
}

/** 回滚到某个历史版本（回滚本身也记一条版本，不覆盖历史）。 */
export function revertBlock(db, blockId, version, now = Date.now()) {
  const v = db.prepare('SELECT * FROM core_versions WHERE block_id = ? AND version = ?').get(String(blockId), Number(version))
  if (!v) return { ok: false, error: 'version_not_found' }
  const block = getBlock(db, blockId)
  if (!block) return { ok: false, error: 'block_not_found' }
  if (block.content === v.content) return { ok: false, error: 'no_change' }

  const nextVersion = Number(block.version) + 1
  db.exec('BEGIN')
  try {
    db.prepare(`UPDATE core_blocks SET content = ?, version = ?, updated_at = ?, updated_by = 'rollback' WHERE id = ?`)
      .run(v.content, nextVersion, now, String(blockId))
    db.prepare(`INSERT INTO core_versions (block_id, version, content, reason, at, by)
                VALUES (?,?,?,?,?,'rollback')`)
      .run(String(blockId), nextVersion, v.content, `回滚到 v${version}`, now)
    db.prepare(`INSERT INTO core_events (ts, block_id, action, reason, meta) VALUES (?,?,?,?,?)`)
      .run(now, String(blockId), 'rollback', `回滚到 v${version}`, JSON.stringify({ to: nextVersion, from: block.version }))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    return { ok: false, error: 'write_failed', detail: String((e && e.message) || e) }
  }
  return { ok: true, block: getBlock(db, blockId) }
}

/** 首次灌入（v1 由主人/工程师从人格卡提炼，不交给模型自动写）。已存在就跳过，绝不覆盖。 */
export function seedBlock(db, id, { title, content, charLimit = DEFAULT_LIMIT, pinned = 0, by = 'master' }, now = Date.now()) {
  if (getBlock(db, id)) return { inserted: false, reason: 'exists' }
  const text = String(content ?? '').trim()
  if (text === '') return { inserted: false, reason: 'empty' }
  db.exec('BEGIN')
  try {
    db.prepare(`INSERT INTO core_blocks (id, title, content, version, char_limit, pinned, updated_at, updated_by, created_at)
                VALUES (?,?,?,1,?,?,?,?,?)`).run(String(id), String(title), text, charLimit, pinned ? 1 : 0, now, by, now)
    db.prepare(`INSERT INTO core_versions (block_id, version, content, reason, at, by)
                VALUES (?,?,?,'人格卡提炼的初版',?,?)`).run(String(id), 1, text, now, by)
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { inserted: true }
}

export const CORE_DEFAULTS = { DEFAULT_LIMIT, DAILY_PER_BLOCK }