/**
 * 阶段 2 第一块：memoryd 的三张新表 + HTTP 接口（61 号）。
 *
 *   open_loops    —— 未完结惦记（承诺/问题/好奇心/待跟进），有 due_at、status、quote 证据
 *   working_mind  —— 自然语言心境，一张表就是一个版本史；最新一条 = 现在这个
 *   expressions   —— 学到的表达 (style) 与黑话 (jargon)
 *
 * 设计先看开源（见 61 号 §2）：
 *   - OpenExecutive 的 open_loops.py：loop 要 quote 逐字可查、kind/due/status/close_reason、
 *     去重键、到期/过期清理、关闭原因。→ 我们的 open_loops 照搬这些契约（quote 硬门也照搬）。
 *   - MaiBot 的 expression_learner：situation→style 成对、排除她自己的发言、来源行 id、
 *     相似情境合并（count）、checked/rejected 状态。→ 我们的 expressions 留了 kind/situation/
 *     content/meaning/example/source_message_id/count/weight/status。
 *   - Generative Agents 的 reflection / Letta 的 editable memory block：高层“心境”是**重新生成**
 *     的派生文本，不是真相源。→ working_mind 是版本表；`/working_mind/materials` 明确**只返回
 *     原始材料**（近期 raw_messages + open_loops + 近期新记忆），不返回上一版心境（50 号 §4.2）。
 *
 * All tables live inside the single configured SQLite file (`memoryd.db`).
 */
import { createHash, randomBytes } from 'node:crypto'

export const OPEN_LOOP_KINDS = ['promise', 'question', 'curiosity', 'followup', 'other']
export const OPEN_LOOP_STATUSES = ['open', 'closed']
export const OPEN_LOOP_CLOSE_REASONS = ['done', 'cancelled', 'expired', 'superseded', 'dropped', 'manual']
export const EXPRESSION_KINDS = ['style', 'jargon']
export const EXPRESSION_STATUSES = ['active', 'candidate', 'retired', 'rejected']
export const EXPRESSION_REVIEW_ACTIONS = ['approve', 'reject', 'retire']
export const WORKING_MIND_CHAR_LIMIT = 600

const TITLE_MIN = 2
const TITLE_MAX = 200
const DETAIL_MAX = 1000
const EXPRESSION_MIN = 1
const EXPRESSION_MAX = 240

const sha1 = (s) => createHash('sha1').update(String(s)).digest('hex')
const norm = (s) => String(s ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`

export function ensureMindSchema(db) {
	db.exec(`
		CREATE TABLE IF NOT EXISTS open_loops (
			id                 TEXT PRIMARY KEY,
			kind               TEXT NOT NULL DEFAULT 'followup',
			title              TEXT NOT NULL,
			detail             TEXT,
			status             TEXT NOT NULL DEFAULT 'open',
			priority           INTEGER NOT NULL DEFAULT 3,
			due_at             INTEGER,
			created_at         INTEGER NOT NULL,
			updated_at         INTEGER NOT NULL,
			last_touched_at    INTEGER,
			closed_at          INTEGER,
			close_reason       TEXT,
			close_note         TEXT,
			source             TEXT NOT NULL DEFAULT 'manual',
			source_channel_id  TEXT,
			source_message_id  INTEGER,
			source_memory_id   TEXT,
			quote              TEXT,
			tags               TEXT,
			dedupe_key         TEXT,
			hits               INTEGER NOT NULL DEFAULT 0
		);
		CREATE INDEX IF NOT EXISTS idx_open_loops_status_due ON open_loops(status, due_at);
		CREATE INDEX IF NOT EXISTS idx_open_loops_updated ON open_loops(updated_at);
		CREATE UNIQUE INDEX IF NOT EXISTS ux_open_loops_open_dedupe
			ON open_loops(dedupe_key) WHERE status = 'open';

		CREATE TABLE IF NOT EXISTS working_mind (
			id                    INTEGER PRIMARY KEY AUTOINCREMENT,
			content               TEXT NOT NULL,
			created_at            INTEGER NOT NULL,
			source_from           INTEGER,
			source_to             INTEGER,
			source_message_count  INTEGER NOT NULL DEFAULT 0,
			source_loop_ids       TEXT,
			model                 TEXT,
			prompt_version        TEXT,
			inputs_hash           TEXT,
			note                  TEXT
		);
		CREATE INDEX IF NOT EXISTS idx_working_mind_created ON working_mind(created_at);

		CREATE TABLE IF NOT EXISTS expressions (
			id                TEXT PRIMARY KEY,
			kind              TEXT NOT NULL DEFAULT 'style',
			content           TEXT NOT NULL,
			situation         TEXT,
			meaning           TEXT,
			example           TEXT,
			source            TEXT NOT NULL DEFAULT 'manual',
			source_message_id INTEGER,
			source_channel_id TEXT,
			source_text       TEXT,
			weight            REAL NOT NULL DEFAULT 0.5,
			count             INTEGER NOT NULL DEFAULT 1,
			hits              INTEGER NOT NULL DEFAULT 0,
			status            TEXT NOT NULL DEFAULT 'active',
			created_at        INTEGER NOT NULL,
			updated_at        INTEGER NOT NULL,
			last_used_at      INTEGER,
			dedupe_key        TEXT
		);
		CREATE INDEX IF NOT EXISTS idx_expressions_status ON expressions(status, weight);
		CREATE INDEX IF NOT EXISTS idx_expressions_kind ON expressions(kind);
		CREATE UNIQUE INDEX IF NOT EXISTS ux_expressions_dedupe ON expressions(dedupe_key);

		CREATE TABLE IF NOT EXISTS expression_reviews (
			id                INTEGER PRIMARY KEY AUTOINCREMENT,
			expression_id     TEXT NOT NULL,
			action            TEXT NOT NULL,
			from_status       TEXT NOT NULL,
			to_status         TEXT NOT NULL,
			reviewer          TEXT NOT NULL,
			note              TEXT,
			source_message_id INTEGER,
			source_channel_id TEXT,
			source_text       TEXT,
			at                INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS idx_expression_reviews_expression ON expression_reviews(expression_id, id);
	`)
}

function parseJsonArray(v) {
	if (Array.isArray(v)) return v.map(String).filter((s) => s !== '')
	if (typeof v === 'string' && v.trim() !== '') {
		try {
			const j = JSON.parse(v)
			if (Array.isArray(j)) return j.map(String)
		} catch { /* ignore */ }
		return v.split(',').map((s) => s.trim()).filter(Boolean)
	}
	return []
}

function toMs(v) {
	if (v === undefined || v === null || v === '') return null
	if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v)
	if (typeof v === 'string') {
		const n = Number(v)
		if (Number.isFinite(n) && Number(v).toString().length >= 10) return Math.round(n)
		const p = Date.parse(v)
		if (Number.isFinite(p)) return p
	}
	return NaN
}

function clip(s, n) { return String(s ?? '').slice(0, n) }

// ── open_loops ──────────────────────────────────────────────────────────

export function openLoopRow(r) {
	if (!r) return null
	return {
		id: r.id, kind: r.kind, title: r.title, detail: r.detail ?? null,
		status: r.status, priority: r.priority, dueAt: r.due_at ?? null,
		createdAt: r.created_at, updatedAt: r.updated_at, lastTouchedAt: r.last_touched_at ?? null,
		closedAt: r.closed_at ?? null, closeReason: r.close_reason ?? null, closeNote: r.close_note ?? null,
		source: r.source, sourceChannelId: r.source_channel_id ?? null, sourceMessageId: r.source_message_id ?? null,
		sourceMemoryId: r.source_memory_id ?? null, quote: r.quote ?? null, tags: parseJsonArray(r.tags),
		hits: r.hits ?? 0,
	}
}

function openLoopDedupeKey(title) { return `ol:${sha1(norm(title)).slice(0, 16)}` }

export function listOpenLoops(db, { status = 'open', kind = '', dueBefore = null, limit = 50 } = {}) {
	const sql = ['SELECT * FROM open_loops WHERE 1=1']
	const args = []
	if (typeof status === 'string' && status !== 'all' && OPEN_LOOP_STATUSES.includes(status)) { sql.push('AND status = ?'); args.push(status) }
	if (typeof kind === 'string' && kind !== '') { sql.push('AND kind = ?'); args.push(kind) }
	if (dueBefore !== null && dueBefore !== undefined && Number.isFinite(Number(dueBefore))) { sql.push('AND due_at IS NOT NULL AND due_at <= ?'); args.push(Number(dueBefore)) }
	sql.push('ORDER BY CASE WHEN due_at IS NULL THEN 1 ELSE 0 END, COALESCE(due_at, created_at) ASC, created_at DESC LIMIT ?')
	args.push(Math.min(200, Math.max(1, Number(limit) || 50)))
	return db.prepare(sql.join(' ')).all(...args).map(openLoopRow)
}

export function getOpenLoop(db, id) { return openLoopRow(db.prepare('SELECT * FROM open_loops WHERE id = ?').get(String(id))) }

export function createOpenLoop(db, body = {}, now = Date.now()) {
	const title = String(body.title ?? '').trim()
	if (title.length < TITLE_MIN) return { ok: false, error: 'title_required' }
	if (title.length > TITLE_MAX) return { ok: false, error: 'title_too_long' }
	const detail = body.detail == null ? null : String(body.detail).trim()
	if (detail !== null && detail.length > DETAIL_MAX) return { ok: false, error: 'detail_too_long' }
	const kind = body.kind == null || body.kind === '' ? 'followup' : String(body.kind)
	if (!OPEN_LOOP_KINDS.includes(kind)) return { ok: false, error: 'bad_kind' }
	let priority = Number(body.priority ?? 3)
	if (!Number.isFinite(priority)) priority = 3
	priority = Math.min(5, Math.max(1, Math.round(priority)))
	const dueAt = toMs(body.dueAt ?? body.due_at)
	if (dueAt !== null && !Number.isFinite(dueAt)) return { ok: false, error: 'bad_due_at' }
	const quote = body.quote == null ? null : String(body.quote).trim()
	const sourceMessageId = body.sourceMessageId ?? body.source_message_id ?? null
	if (quote !== null && quote !== '') {
		if (sourceMessageId === null || sourceMessageId === undefined || String(sourceMessageId).trim() === '') {
			return { ok: false, error: 'quote_requires_source_message_id' }
		}
		const m = db.prepare('SELECT id, content FROM raw_messages WHERE id = ?').get(Number(sourceMessageId))
		if (!m) return { ok: false, error: 'source_message_not_found' }
		if (quote.length < 2 || !String(m.content).includes(quote)) return { ok: false, error: 'quote_not_found' }
	}
	const dedupeKey = body.dedupeKey ? clip(String(body.dedupeKey), 80) : openLoopDedupeKey(title)
	const existing = db.prepare("SELECT * FROM open_loops WHERE dedupe_key = ? AND status = 'open' LIMIT 1").get(dedupeKey)
	if (existing) return { ok: false, error: 'duplicate_open', existing: openLoopRow(existing) }

	const id = newId('ol')
	db.prepare(`INSERT INTO open_loops (id, kind, title, detail, status, priority, due_at, created_at, updated_at,
			last_touched_at, source, source_channel_id, source_message_id, source_memory_id, quote, tags, dedupe_key, hits)
		VALUES (?,?,?,?,'open',?,?,?,?,?,?,?,?,?,?,?,?,0)`).run(
		id, kind, title, detail, priority, dueAt, now, now, now,
		String(body.source ?? 'manual').slice(0, 40), body.sourceChannelId ?? body.source_channel_id ?? null,
		sourceMessageId === null || sourceMessageId === undefined ? null : Number(sourceMessageId),
		body.sourceMemoryId ?? body.source_memory_id ?? null, quote || null,
		JSON.stringify(parseJsonArray(body.tags)), dedupeKey,
	)
	return { ok: true, loop: getOpenLoop(db, id) }
}

export function updateOpenLoop(db, id, body = {}, now = Date.now()) {
	const row = db.prepare('SELECT * FROM open_loops WHERE id = ?').get(String(id))
	if (!row) return { ok: false, error: 'not_found' }
	const fields = []
	const args = []
	if (body.title !== undefined) {
		const t = String(body.title).trim()
		if (t.length < TITLE_MIN) return { ok: false, error: 'title_required' }
		if (t.length > TITLE_MAX) return { ok: false, error: 'title_too_long' }
		fields.push('title = ?'); args.push(t)
		fields.push('dedupe_key = ?'); args.push(openLoopDedupeKey(t))
	}
	if (body.detail !== undefined) { fields.push('detail = ?'); args.push(body.detail === null ? null : clip(String(body.detail).trim(), DETAIL_MAX)) }
	if (body.kind !== undefined) { if (!OPEN_LOOP_KINDS.includes(body.kind)) return { ok: false, error: 'bad_kind' }; fields.push('kind = ?'); args.push(body.kind) }
	if (body.priority !== undefined) { const p = Number(body.priority); if (!Number.isFinite(p)) return { ok: false, error: 'bad_priority' }; fields.push('priority = ?'); args.push(Math.min(5, Math.max(1, Math.round(p)))) }
	if (body.dueAt !== undefined) { const d = toMs(body.dueAt); if (d !== null && !Number.isFinite(d)) return { ok: false, error: 'bad_due_at' }; fields.push('due_at = ?'); args.push(d) }
	if (body.tags !== undefined) { fields.push('tags = ?'); args.push(JSON.stringify(parseJsonArray(body.tags))) }
	if (fields.length === 0) return { ok: true, loop: openLoopRow(row) }
	fields.push('updated_at = ?'); args.push(now, String(id))
	try {
		db.prepare(`UPDATE open_loops SET ${fields.join(', ')} WHERE id = ?`).run(...args)
	} catch (e) {
		if (/UNIQUE/i.test(String(e?.message ?? e))) {
			const dup = db.prepare("SELECT * FROM open_loops WHERE dedupe_key = ? AND status = 'open' LIMIT 1").get(openLoopDedupeKey(body.title ?? row.title))
			return { ok: false, error: 'duplicate_open', existing: dup ? openLoopRow(dup) : null }
		}
		throw e
	}
	return { ok: true, loop: getOpenLoop(db, id) }
}

export function touchOpenLoop(db, id, now = Date.now()) {
	const r = db.prepare('UPDATE open_loops SET hits = hits + 1, last_touched_at = ?, updated_at = ? WHERE id = ?').run(now, now, String(id))
	if (r.changes === 0) return { ok: false, error: 'not_found' }
	return { ok: true, loop: getOpenLoop(db, id) }
}

export function closeOpenLoop(db, id, { reason = 'manual', note = '', now = Date.now() } = {}) {
	const row = db.prepare('SELECT * FROM open_loops WHERE id = ?').get(String(id))
	if (!row) return { ok: false, error: 'not_found' }
	if (!OPEN_LOOP_CLOSE_REASONS.includes(reason)) return { ok: false, error: 'bad_close_reason' }
	if (row.status === 'closed') return { ok: true, already: true, loop: openLoopRow(row) }
	db.prepare(`UPDATE open_loops SET status = 'closed', closed_at = ?, close_reason = ?, close_note = ?, updated_at = ? WHERE id = ?`)
		.run(now, reason, note === '' ? null : clip(String(note), 500), now, String(id))
	return { ok: true, loop: getOpenLoop(db, id) }
}

export function reopenOpenLoop(db, id, now = Date.now()) {
	const row = db.prepare('SELECT * FROM open_loops WHERE id = ?').get(String(id))
	if (!row) return { ok: false, error: 'not_found' }
	if (row.status === 'open') return { ok: true, already: true, loop: openLoopRow(row) }
	const dup = db.prepare("SELECT * FROM open_loops WHERE dedupe_key = ? AND status = 'open' AND id <> ? LIMIT 1").get(row.dedupe_key, String(id))
	if (dup) return { ok: false, error: 'duplicate_open', existing: openLoopRow(dup) }
	db.prepare("UPDATE open_loops SET status = 'open', closed_at = NULL, close_reason = NULL, close_note = NULL, updated_at = ? WHERE id = ?").run(now, String(id))
	return { ok: true, loop: getOpenLoop(db, id) }
}

// ── working_mind ────────────────────────────────────────────────────────

export function countSentences(text) {
	return String(text ?? '').split(/[。！？!?；;\n]+/).filter((s) => s.trim() !== '').length
}

export function workingMindRow(r) {
	if (!r) return null
	return {
		id: r.id, content: r.content, createdAt: r.created_at, sentenceCount: countSentences(r.content),
		sourceFrom: r.source_from ?? null, sourceTo: r.source_to ?? null,
		sourceMessageCount: r.source_message_count ?? 0, sourceLoopIds: parseJsonArray(r.source_loop_ids),
		model: r.model ?? null, promptVersion: r.prompt_version ?? null,
		inputsHash: r.inputs_hash ?? null, note: r.note ?? null,
	}
}

export function latestWorkingMind(db) {
	return workingMindRow(db.prepare('SELECT * FROM working_mind ORDER BY id DESC LIMIT 1').get())
}

export function workingMindHistory(db, limit = 20) {
	return db.prepare('SELECT * FROM working_mind ORDER BY id DESC LIMIT ?').all(Math.min(200, Math.max(1, Number(limit) || 20))).map(workingMindRow)
}

export function insertWorkingMind(db, body = {}, now = Date.now()) {
	const content = String(body.content ?? '').trim()
	if (content.length < 10) return { ok: false, error: 'content_too_short' }
	if (content.length > WORKING_MIND_CHAR_LIMIT) return { ok: false, error: 'content_too_long', detail: `超过 ${WORKING_MIND_CHAR_LIMIT} 字` }
	const n = Number(body.sourceMessageCount ?? body.source_message_count ?? 0)
	const r = db.prepare(`INSERT INTO working_mind (content, created_at, source_from, source_to, source_message_count,
			source_loop_ids, model, prompt_version, inputs_hash, note)
		VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
		content, now, toMs(body.sourceFrom ?? body.source_from) ?? null, toMs(body.sourceTo ?? body.source_to) ?? null,
		Number.isFinite(n) && n > 0 ? Math.round(n) : 0,
		JSON.stringify(parseJsonArray(body.sourceLoopIds ?? body.source_loop_ids)),
		body.model ? String(body.model).slice(0, 80) : null,
		body.promptVersion ? String(body.promptVersion).slice(0, 40) : null,
		body.inputsHash ? String(body.inputsHash).slice(0, 120) : null,
		body.note ? clip(String(body.note), 300) : null,
	)
	const row = db.prepare('SELECT * FROM working_mind WHERE id = ?').get(Number(r.lastInsertRowid))
	const mind = workingMindRow(row)
	const warnings = []
	if (mind.sentenceCount < 3 || mind.sentenceCount > 5) warnings.push('sentence_count_not_3_to_5')
	return { ok: true, mind, warnings }
}

/**
 * 重新生成心境的原材料（50 号 §4.2）：近期对话 + open_loops + 近期新记忆。
 * **绝不返回上一版 working_mind**——这就是防漂移的代码级约束。
 */
export function workingMindMaterials(db, { hours = 24, limit = 80, now = Date.now() } = {}) {
	const h = Math.min(168, Math.max(1, Number(hours) || 24))
	const lim = Math.min(400, Math.max(1, Number(limit) || 80))
	const from = now - h * 3600_000
	const all = db.prepare(`SELECT id, channel_id, channel, who, is_self, content, at FROM raw_messages
		WHERE at >= ? AND at <= ? ORDER BY at ASC, id ASC`).all(from, now)
	const messages = all.slice(-lim).map((m) => ({
		id: m.id, channelId: m.channel_id, channel: m.channel, who: m.who, isSelf: Number(m.is_self) === 1,
		content: clip(m.content, 1200), at: m.at,
	}))
	const openLoops = listOpenLoops(db, { status: 'open', limit: 30 })
	let recentMemories = []
	try {
		recentMemories = db.prepare(`SELECT id, kind, content, created_at, owner_ref FROM memories
			WHERE status = 'active' AND created_at >= ? ORDER BY created_at DESC LIMIT 30`).all(from)
			.map((m) => ({ id: m.id, kind: m.kind, content: clip(m.content, 500), createdAt: m.created_at, ownerRef: m.owner_ref }))
	} catch { /* 老库可能没有 memories：不影响 */ }
	return {
		window: { from, to: now, hours: h },
		messages, messagesTotal: all.length, truncated: all.length > messages.length,
		openLoops, recentMemories,
		note: '只放原材料，不含上一版 working_mind（50 号 §4.2 防漂移铁律）',
	}
}

// ── expressions ────────────────────────────────────────────────────────

export function expressionRow(r) {
	if (!r) return null
	return {
		id: r.id, kind: r.kind, content: r.content, situation: r.situation ?? null,
		meaning: r.meaning ?? null, example: r.example ?? null, source: r.source,
		sourceMessageId: r.source_message_id ?? null, sourceChannelId: r.source_channel_id ?? null,
		sourceText: r.source_text ?? null, weight: r.weight, count: r.count ?? 1, hits: r.hits ?? 0,
		status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, lastUsedAt: r.last_used_at ?? null,
	}
}

export function expressionDedupeKey(content) {
	// 101 号：按归一化词条内容去重，避免 mind-reflect 换一种 situation 措辞或改判 kind 就重复灌库（此前出现 5 条"反重力"）。
	return `ex:${sha1(norm(content)).slice(0, 16)}`
}

export function listExpressions(db, { status = 'active', kind = '', q = '', limit = 20, sort = 'weight' } = {}) {
	const sql = ['SELECT * FROM expressions WHERE 1=1']
	const args = []
	if (typeof status === 'string' && status !== 'all') { sql.push('AND status = ?'); args.push(status) }
	if (kind !== '') { sql.push('AND kind = ?'); args.push(kind) }
	const qq = String(q ?? '').trim()
	if (qq !== '') {
		sql.push("AND (content LIKE ? OR COALESCE(situation,'') LIKE ? OR COALESCE(meaning,'') LIKE ? OR COALESCE(example,'') LIKE ?)")
		const like = `%${qq.replace(/[%_]/g, '')}%`
		args.push(like, like, like, like)
	}
	if (sort === 'recent') sql.push('ORDER BY updated_at DESC, weight DESC')
	else if (sort === 'hits') sql.push('ORDER BY hits DESC, weight DESC, updated_at DESC')
	else sql.push('ORDER BY weight DESC, hits DESC, updated_at DESC')
	sql.push('LIMIT ?')
	args.push(Math.min(200, Math.max(1, Number(limit) || 20)))
	return db.prepare(sql.join(' ')).all(...args).map(expressionRow)
}

export function getExpression(db, id) {
	return expressionRow(db.prepare('SELECT * FROM expressions WHERE id = ?').get(String(id)))
}

export function upsertExpression(db, body = {}, now = Date.now()) {
	const content = String(body.content ?? '').trim()
	if (content.length < EXPRESSION_MIN) return { ok: false, error: 'content_required' }
	if (content.length > EXPRESSION_MAX) return { ok: false, error: 'content_too_long' }
	const kind = body.kind == null || body.kind === '' ? 'style' : String(body.kind)
	if (!EXPRESSION_KINDS.includes(kind)) return { ok: false, error: 'bad_kind' }
	const situation = body.situation == null ? null : clip(String(body.situation).trim(), 200) || null
	const dedupeKey = expressionDedupeKey(content)

	if (body.sourceMessageId != null && body.sourceText != null && String(body.sourceText).trim() !== '') {
		const m = db.prepare('SELECT id, content FROM raw_messages WHERE id = ?').get(Number(body.sourceMessageId))
		if (!m) return { ok: false, error: 'source_message_not_found' }
		if (!String(m.content).includes(String(body.sourceText))) return { ok: false, error: 'source_text_not_found' }
	}

	let weight = body.weight === undefined ? undefined : Number(body.weight)
	if (weight !== undefined && !Number.isFinite(weight)) return { ok: false, error: 'bad_weight' }
	if (weight !== undefined) weight = Math.min(1, Math.max(0, weight))
	const status = body.status === undefined ? undefined : String(body.status)
	if (status !== undefined && !EXPRESSION_STATUSES.includes(status)) return { ok: false, error: 'bad_status' }

	const existing = db.prepare('SELECT * FROM expressions WHERE dedupe_key = ?').get(dedupeKey)
	if (existing) {
		const nextWeight = weight === undefined ? existing.weight : Math.max(Number(existing.weight ?? 0), weight)
		db.prepare(`UPDATE expressions SET situation = COALESCE(NULLIF(situation, ''), ?),
				meaning = COALESCE(NULLIF(meaning, ''), ?), example = COALESCE(NULLIF(example, ''), ?),
				source = COALESCE(?, source), source_message_id = COALESCE(?, source_message_id),
				source_channel_id = COALESCE(?, source_channel_id), source_text = COALESCE(?, source_text),
				weight = ?, status = COALESCE(?, status), count = count + 1, updated_at = ?
			WHERE id = ?`).run(
			situation,
			body.meaning === undefined ? null : body.meaning, body.example === undefined ? null : body.example,
			body.source === undefined ? null : String(body.source).slice(0, 40),
			body.sourceMessageId === undefined || body.sourceMessageId === null ? null : Number(body.sourceMessageId),
			body.sourceChannelId === undefined ? null : body.sourceChannelId,
			body.sourceText === undefined ? null : body.sourceText,
			nextWeight, status === undefined ? null : status, now, existing.id,
		)
		return { ok: true, created: false, expression: getExpression(db, existing.id) }
	}

	const id = newId('ex')
	db.prepare(`INSERT INTO expressions (id, kind, content, situation, meaning, example, source, source_message_id,
			source_channel_id, source_text, weight, count, hits, status, created_at, updated_at, last_used_at, dedupe_key)
		VALUES (?,?,?,?,?,?,?,?,?,?,?,1,0,?,?,?,NULL,?)`).run(
		id, kind, content, situation,
		body.meaning === undefined ? null : String(body.meaning),
		body.example === undefined ? null : String(body.example),
		String(body.source ?? 'manual').slice(0, 40),
		body.sourceMessageId === undefined || body.sourceMessageId === null ? null : Number(body.sourceMessageId),
		body.sourceChannelId ?? null, body.sourceText ?? null,
		weight === undefined ? 0.5 : weight, status ?? 'active', now, now, dedupeKey,
	)
	return { ok: true, created: true, expression: getExpression(db, id) }
}

export function useExpression(db, id, now = Date.now()) {
	const row = db.prepare('SELECT status FROM expressions WHERE id = ?').get(String(id))
	if (!row) return { ok: false, error: 'not_found' }
	if (row.status !== 'active') return { ok: false, error: 'not_active', status: row.status }
	const r = db.prepare("UPDATE expressions SET hits = hits + 1, last_used_at = ?, updated_at = ? WHERE id = ? AND status = 'active'").run(now, now, String(id))
	if (r.changes === 0) return { ok: false, error: 'not_found' }
	return { ok: true, expression: getExpression(db, id) }
}

export function retireExpression(db, id, now = Date.now()) {
	return reviewExpression(db, id, { action: 'retire', reviewer: 'core-api' }, now)
}

function expressionSource(db, row) {
	if (!row || row.source_message_id === null || row.source_message_id === undefined ||
		!String(row.source_channel_id ?? '').trim() || !String(row.source_text ?? '').trim()) return null
	const source = db.prepare(`SELECT id, channel, channel_id, who, is_self, content
		FROM raw_messages WHERE id = ?`).get(Number(row.source_message_id))
	if (!source || source.channel !== 'onebot' || String(source.channel_id) !== String(row.source_channel_id) ||
		source.who !== 'owner' || Number(source.is_self) !== 0 ||
		!String(source.content).includes(String(row.source_text))) return null
	return source
}

/** Move an expression through the manual review state machine. */
export function reviewExpression(db, id, { action = '', reviewer = 'local-panel', note = '' } = {}, now = Date.now()) {
	const row = db.prepare('SELECT * FROM expressions WHERE id = ?').get(String(id))
	if (!row) return { ok: false, error: 'not_found' }
	const requested = String(action)
	if (!EXPRESSION_REVIEW_ACTIONS.includes(requested)) return { ok: false, error: 'bad_action' }
	const who = String(reviewer ?? '').trim()
	if (who.length < 2 || who.length > 80 || /[\p{Cc}\p{Cf}]/u.test(who)) return { ok: false, error: 'bad_reviewer' }
	const memo = String(note ?? '').trim()
	if (memo.length > 300 || /[\p{Cc}\p{Cf}]/u.test(memo)) return { ok: false, error: 'bad_note' }

	const target = requested === 'approve' ? 'active' : requested === 'reject' ? 'rejected' : 'retired'
	const allowed = requested === 'approve' ? row.status === 'candidate' :
		requested === 'reject' ? row.status === 'candidate' : row.status === 'active'
	if (!allowed) {
		if ((requested === 'reject' && row.status === 'rejected') || (requested === 'retire' && row.status === 'retired')) {
			return { ok: true, already: true, expression: expressionRow(row) }
		}
		return { ok: false, error: 'invalid_transition', status: row.status }
	}
	const source = expressionSource(db, row)
	if (requested === 'approve' && !source) return { ok: false, error: 'source_unverified' }

	const changed = db.prepare('UPDATE expressions SET status = ?, updated_at = ? WHERE id = ? AND status = ?')
		.run(target, now, row.id, row.status)
	if (changed.changes !== 1) return { ok: false, error: 'concurrent_change' }
	db.prepare(`INSERT INTO expression_reviews
		(expression_id, action, from_status, to_status, reviewer, note,
		 source_message_id, source_channel_id, source_text, at)
		VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
		row.id, requested, row.status, target, who, memo || null,
		row.source_message_id ?? null, row.source_channel_id ?? null, row.source_text ?? null, now)
	return { ok: true, action: requested, expression: getExpression(db, row.id) }
}

export function listExpressionReviews(db, id, limit = 20) {
	return db.prepare(`SELECT id, expression_id AS expressionId, action, from_status AS fromStatus,
		to_status AS toStatus, reviewer, note, source_message_id AS sourceMessageId,
		source_channel_id AS sourceChannelId, source_text AS sourceText, at
		FROM expression_reviews WHERE expression_id = ? ORDER BY id DESC LIMIT ?`)
		.all(String(id), Math.min(50, Math.max(1, Number(limit) || 20)))
}

/**
 * Compact read-only working_mind + open_loops hint (<= maxChars, default 320).
 * 严格预算：总字符 <= maxChars（默认 320），working_mind <= 180，open_loops 最多 3 条（每条 <= 42）。
 */
export function buildMindHint(db, { maxChars = 320, maxLoops = 3, now = Date.now() } = {}) {
	const budget = Math.max(80, Math.min(600, Number(maxChars) || 320))
	const loopCap = Math.max(0, Math.min(5, Number(maxLoops) || 3))
	const wm = latestWorkingMind(db)
	const loops = loopCap > 0 ? listOpenLoops(db, { status: 'open', limit: loopCap }) : []
	const parts = []
	const wmBudget = Math.min(180, Math.max(40, budget - (loops.length ? 120 : 20)))
	if (wm?.content) {
		const clean = String(wm.content).replace(/\s+/g, ' ').trim()
		parts.push(`[近来心境] ${clean.length > wmBudget ? clean.slice(0, wmBudget - 1) + '…' : clean}`)
	}
	const usedLoopIds = []
	if (loops.length) {
		const remain = budget - parts.join('\n').length - 12
		if (remain > 24) {
			const items = []
			let used = 0
			for (const l of loops) {
				const t = String(l.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 42)
				if (!t) continue
				const line = `- ${t}`
				if (used + line.length + 1 > remain) break
				items.push(line)
				used += line.length + 1
				usedLoopIds.push(l.id)
			}
			if (items.length) parts.push(`[还没了的事]\n${items.join('\n')}`)
		}
	}
	let text = parts.join('\n')
	if (text.length > budget) text = text.slice(0, budget - 1) + '…'
	const sig = `mh1|wm${wm?.id ?? 0}|l${usedLoopIds.length}:${sha1(text).slice(0, 8)}|b${budget}`
	return {
		text: text || null,
		chars: text.length,
		budget,
		workingMindId: wm?.id ?? null,
		loopIds: usedLoopIds,
		sig,
		at: now,
	}
}
