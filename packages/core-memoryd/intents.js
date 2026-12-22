/**
 * 意图队列的"领任务"接口（M4-A3 的前半截）。
 *
 * 为什么要有 claim：执行方（插件/调度器）拿到一条意图后必须先占住，
 * 否则两个消费者或一次重试会把同一句话发两遍——她连发三条"在吗"是最糟的失败。
 *
 * 状态机（02 §5）：proposed → scheduled → acting → done / dropped / expired
 *   claim  = 提议/排队 → acting（attempts + 1）
 *   finish = acting → done / dropped（或执行失败退回 scheduled 等下一轮）
 */

export function dueIntents(db, now = Date.now(), limit = 5) {
	// r42：kind 用来区分提示词模板（'' = 开口找她；'follow_up' = P0-③ 补一句）
	return db.prepare(`SELECT id, drive, goal, why, priority, due_at, status, attempts, created_at, COALESCE(kind,'') AS kind
	                   FROM intents
	                   WHERE status IN ('proposed', 'scheduled') AND (due_at IS NULL OR due_at <= ?)
	                   ORDER BY priority DESC, id ASC
	                   LIMIT ?`).all(now, Number(limit) || 5)
}

/**
 * 外部提议方（r42：P0-③ fast-drive）投一条意图进来。
 * 走这条路而不是直接写库：状态机、留痕、claim 防重都在服务端这一处。
 */
export function createIntent(db, { drive, goal, why = '', priority = 0.6, dueAt = null, kind = '', origin = 'state' } = {}, now = Date.now()) {
	const d = String(drive ?? '').trim()
	const g = String(goal ?? '').trim()
	if (d === '' || g === '') return { ok: false, error: 'missing_drive_or_goal' }
	const r = db.prepare(`INSERT INTO intents (due_at, goal, origin, status, surfaced_at, drive, why, priority, created_at, updated_at, attempts, kind)
		VALUES (?,?,?,'proposed',NULL,?,?,?,?,?,0,?)`).run(
		dueAt === null ? now : Number(dueAt), g, String(origin), d, String(why ?? ''), Number(priority) || 0, now, now, String(kind ?? ''))
	const id = Number(r.lastInsertRowid)
	db.prepare('INSERT INTO intent_events (ts, intent_id, action, reason, state_json) VALUES (?,?,?,?,NULL)')
		.run(now, id, 'proposed', kind === '' ? 'external' : `external:${kind}`)
	return { ok: true, id }
}

export function claimIntent(db, id, now = Date.now()) {
	const row = db.prepare('SELECT * FROM intents WHERE id = ?').get(Number(id))
	if (!row) return { ok: false, error: 'not_found' }
	if (!['proposed', 'scheduled'].includes(String(row.status))) return { ok: false, error: 'not_claimable', status: row.status }
	const r = db.prepare("UPDATE intents SET status='acting', attempts = COALESCE(attempts,0) + 1, updated_at = ?, surfaced_at = ? WHERE id = ? AND status IN ('proposed','scheduled')")
		.run(now, now, Number(id))
	if (r.changes === 0) return { ok: false, error: 'raced' }
	db.prepare('INSERT INTO intent_events (ts, intent_id, action, reason, state_json) VALUES (?,?,?,?,NULL)')
		.run(now, Number(id), 'claimed', `attempt ${Number(row.attempts ?? 0) + 1}`)
	return { ok: true, intent: { id: Number(id), drive: row.drive, goal: row.goal, why: row.why, priority: row.priority, kind: String(row.kind ?? ''), attempts: Number(row.attempts ?? 0) + 1 } }
}

export function finishIntent(db, id, status, note = null, now = Date.now()) {
	if (!['done', 'dropped', 'expired', 'scheduled'].includes(String(status))) return { ok: false, error: 'bad_status' }
	const row = db.prepare('SELECT * FROM intents WHERE id = ?').get(Number(id))
	if (!row) return { ok: false, error: 'not_found' }
	db.prepare('UPDATE intents SET status = ?, updated_at = ? WHERE id = ?').run(String(status), now, Number(id))
	db.prepare('INSERT INTO intent_events (ts, intent_id, action, reason, state_json) VALUES (?,?,?,?,NULL)')
		.run(now, Number(id), String(status), note === null ? null : String(note).slice(0, 200))
	return { ok: true, id: Number(id), status: String(status) }
}

/** 过期清理：提议超过 2 小时没被推动就作废（02 §5：窗口过了不硬发）。 */
export function expireStale(db, now = Date.now(), ttlMs = 2 * 3_600_000) {
	const rows = db.prepare("SELECT id FROM intents WHERE status = 'proposed' AND created_at < ?").all(now - Number(ttlMs))
	for (const r of rows) finishIntent(db, r.id, 'expired', '超过 2 小时没被推动', now)
	return rows.length
}