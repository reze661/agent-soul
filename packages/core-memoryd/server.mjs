// Standalone HTTP core-memoryd server for agent-soul (zero hardcoded paths or personal IDs).
// Single source of truth for memory, evidence, core blocks, inner state, working_mind, open_loops, expressions, intents, and P2 read-only hints.
import { createServer } from 'node:http'
import { appendFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { ensureDataDirs, loadConfig } from '../shared/config.mjs'
import { ensureMemorydSchema } from './schema.mjs'
import { recall, loadCandidates, readVecMeta, vectorRanksFromScores } from './recall.js'
import { tokenizeForBm25 } from './segment.js'
import { Embedder, blobToArray, cosine } from './embedder.js'
import { listBlocks, getBlock, history as coreHistory, editBlock, revertBlock } from './core.js'
import { hintOf, HINT_BUDGET } from './state_hint.js'
import { dueIntents, claimIntent, finishIntent, createIntent } from './intents.js'
import {
  listOpenLoops, getOpenLoop, createOpenLoop, updateOpenLoop,
  touchOpenLoop, closeOpenLoop, reopenOpenLoop,
  latestWorkingMind, workingMindHistory, insertWorkingMind, workingMindMaterials,
  listExpressions, getExpression, upsertExpression, useExpression, retireExpression,
  reviewExpression, listExpressionReviews,
  buildMindHint,
} from './mind.mjs'
import { buildP2Hint } from './p2_style.mjs'
import { listBackups, runBackup } from './backup.mjs'
import { ingestItems, openCorpusDb, registerSource } from '../learning-p2/corpus_pipeline.mjs'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type',
  'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
}

function sendJson(res, code, body) {
  const s = JSON.stringify(body)
  res.writeHead(code, { ...CORS, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s) })
  res.end(s)
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const newMemId = () => `m_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`

export function createMemorydServer(cfg = null) {
  const appCfg = cfg ?? loadConfig()
  ensureDataDirs(appCfg)
  const db = new DatabaseSync(appCfg.paths.memorydDb)
  ensureMemorydSchema(db, appCfg.persona)
  const embedder = new Embedder(appCfg)
  const startedAt = Date.now()
  let requestCount = 0

  const characterId = String(appCfg.persona?.characterId || 'default')
  const logAccess = (method, path, ms, extra = {}) => {
    try {
      appendFileSync(appCfg.paths.accessLog, JSON.stringify({ ts: Date.now(), method, path, ms, ...extra }) + '\n')
    } catch { /* ignore */ }
  }

  async function vectorRanksFor({ query, ownerId, excludePrivate }) {
    const meta = readVecMeta(db)
    if (!meta || meta.status !== 'ready') return null
    const qv = await embedder.embed(query)
    if (!qv) return null
    const rows = loadCandidates(db, { characterId, ownerId, excludePrivate })
    const byId = new Map(rows.map((r) => [r.id, r]))
    const vecRows = db.prepare(`SELECT v.memory_id AS id, v.blob FROM memory_vectors v
      JOIN memories m ON m.id = v.memory_id
      WHERE v.generation_id = ? AND v.dim = ? AND m.status = 'active' AND m.t_to IS NULL`).all(meta.generation_id, meta.dim)
    const sims = []
    const ids = new Set()
    for (const vr of vecRows) {
      if (!byId.has(vr.id)) continue
      ids.add(vr.id)
      sims.push({ id: vr.id, sim: cosine(qv, blobToArray(vr.blob)) })
    }
    return vectorRanksFromScores(sims, ids, meta.generation_id)
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${appCfg.ports.memoryd}`)
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end() }
    const t0 = performance.now()
    requestCount++
    const ms = () => Math.round(performance.now() - t0)

    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, {
          ok: true,
          name: 'agent-soul-core-memoryd',
          pid: process.pid,
          uptimeMs: Date.now() - startedAt,
          requests: requestCount,
          memories: db.prepare("SELECT count(*) c FROM memories WHERE status='active' AND t_to IS NULL").get().c,
          embeddingEnabled: embedder.cfg.enabled,
          embeddingCalls: embedder.calls,
        })
      }

      if (req.method === 'GET' && url.pathname === '/stats') {
        return sendJson(res, 200, {
          memories: db.prepare("SELECT count(*) c FROM memories WHERE status='active' AND t_to IS NULL").get().c,
          rawMessages: db.prepare('SELECT count(*) c FROM raw_messages').get().c,
          mind: {
            openLoops: db.prepare("SELECT count(*) c FROM open_loops WHERE status='open'").get().c,
            expressions: db.prepare("SELECT count(*) c FROM expressions WHERE status='active'").get().c,
            workingMindVersions: db.prepare('SELECT count(*) c FROM working_mind').get().c,
          },
          persona: { name: appCfg.persona?.name, ownerId: appCfg.persona?.ownerId },
        })
      }

      // ── Memories ────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/memories') {
        const q = String(url.searchParams.get('q') ?? '').trim()
        const status = ['active', 'forgotten', 'all'].includes(url.searchParams.get('status')) ? url.searchParams.get('status') : 'active'
        const ownerFilter = String(url.searchParams.get('ownerId') ?? '').trim()
        const visFilter = String(url.searchParams.get('visibility') ?? '').trim()
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50))
        const clauses = ['character = ?']
        const args = [characterId]
        if (status !== 'all') { clauses.push('status = ?'); args.push(status) }
        if (ownerFilter) { clauses.push('owner_ref = ?'); args.push(ownerFilter) }
        if (['normal', 'private', 'shared'].includes(visFilter)) { clauses.push('visibility = ?'); args.push(visFilter) }
        if (q) { clauses.push('(content LIKE ? OR keywords LIKE ?)'); args.push(`%${q}%`, `%${q}%`) }
        const where = clauses.join(' AND ')
        const total = db.prepare(`SELECT count(*) c FROM memories WHERE ${where}`).get(...args).c
        const items = db.prepare(`SELECT id, kind, content, owner_ref AS ownerId, visibility, importance, importance_raw, status, source_type, recall_count, created_at, updated_at, invalid_reason
          FROM memories WHERE ${where} ORDER BY created_at DESC LIMIT ?`).all(...args, limit)
        return sendJson(res, 200, { ok: true, total, items })
      }

      if (req.method === 'POST' && url.pathname === '/remember') {
        const body = await readBody(req)
        const content = String(body.content ?? '').trim()
        if (!content) return sendJson(res, 400, { ok: false, error: 'content_required' })
        const now = Date.now()
        const id = body.id ? String(body.id) : newMemId()
        const ownerId = String(body.ownerId || appCfg.persona?.ownerId || 'user:owner')
        const vis = ['normal', 'private', 'shared'].includes(body.visibility) ? body.visibility : 'normal'
        const rawImp = Number(body.importance)
        const imp = Number.isFinite(rawImp) ? (rawImp > 1 ? Math.min(1, rawImp / 3) : Math.max(0, rawImp)) : 0.6
        const impRaw = Number.isFinite(rawImp) ? (rawImp > 1 ? Math.min(5, Math.max(1, Math.round(rawImp))) : Math.max(1, Math.round(1 + imp * 2))) : 2
        const keywords = tokenizeForBm25(content)
        const ch = String(body.channel || 'local')
        const chId = body.channelId ?? null
        db.prepare(`INSERT INTO memories (id, character, kind, content, keywords, owner_id, owner_ref, about, source_channel, source_channel_id, channel_id, visibility, importance, importance_raw, valence, status, source_type, t_from, created_at, updated_at, tags)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'active',?,?,?,?,?)`)
          .run(id, characterId, String(body.kind || 'fact'), content, keywords, ownerId, ownerId, body.about ?? null, ch, chId, chId, vis, imp, impRaw, Number(body.valence) || 0, String(body.sourceType || 'manual'), now, now, now, JSON.stringify(body.tags || []))
        db.prepare('INSERT INTO memory_events (ts, memory_id, action, reason, meta) VALUES (?,?,?,?,?)')
          .run(now, id, 'remember', String(body.reason || 'manual'), null)
        logAccess(req.method, url.pathname, ms(), { id })
        return sendJson(res, 200, { ok: true, id })
      }

      if (req.method === 'POST' && url.pathname === '/recall') {
        const body = await readBody(req)
        const query = String(body.query ?? '').trim()
        if (!query) return sendJson(res, 400, { error: 'query_required' })
        const ownerId = String(body.personId || body.ownerId || appCfg.persona?.ownerId || 'user:owner')
        const excludePrivate = body.group === true
        const topK = Math.min(20, Math.max(1, Number(body.topK ?? 6)))
        const vec = body.vec === false ? null : await vectorRanksFor({ query, ownerId, excludePrivate })
        const out = recall({ db, characterId, ownerId, query, vec, excludePrivate, topK, explain: body.explain === true })
        const hitCount = Array.isArray(out) ? out.length : out.recalled.length
        logAccess(req.method, url.pathname, ms(), { owner: ownerId, group: excludePrivate, hits: hitCount, vector: vec !== null })
        if (body.explain === true) return sendJson(res, 200, { ...out, latencyMs: ms(), vectorUsable: vec !== null })
        return sendJson(res, 200, {
          latencyMs: ms(),
          vectorUsable: vec !== null,
          hits: out.map((r) => ({
            id: r.id, kind: r.kind, content: r.content, ownerId: r.owner_id,
            visibility: r.visibility, importance: r.importance, createdAt: r.created_at,
          })),
        })
      }

      if (req.method === 'POST' && url.pathname === '/forget') {
        const body = await readBody(req)
        const id = String(body.id ?? '').trim()
        if (!id) return sendJson(res, 400, { ok: false, error: 'id_required' })
        const now = Date.now()
        const r = db.prepare("UPDATE memories SET status='forgotten', t_to=?, invalid_reason=?, updated_at=? WHERE id=? AND status='active'")
          .run(now, String(body.reason || 'user_request'), now, id)
        if (r.changes > 0) db.prepare('INSERT INTO memory_events (ts, memory_id, action, reason) VALUES (?,?,?,?)').run(now, id, 'forget', String(body.reason || 'user_request'))
        return sendJson(res, r.changes ? 200 : 404, { ok: r.changes > 0, id })
      }

      if (req.method === 'POST' && url.pathname === '/reinforce') {
        const body = await readBody(req)
        const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : []
        const now = Date.now()
        const stmt = db.prepare("UPDATE memories SET recall_count = recall_count + 1, hit_count = hit_count + 1, last_recalled_at = ?, last_hit_at = ?, updated_at = ? WHERE id = ? AND status='active'")
        let n = 0
        for (const id of ids) n += stmt.run(now, now, now, id).changes
        return sendJson(res, 200, { ok: true, reinforced: n })
      }

      // ── Core blocks ──────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/core') {
        const blocks = listBlocks(db)
        return sendJson(res, 200, { ok: true, blocks })
      }
      if (req.method === 'GET' && url.pathname.startsWith('/core/')) {
        const id = decodeURIComponent(url.pathname.slice('/core/'.length))
        const block = getBlock(db, id)
        if (!block) return sendJson(res, 404, { error: 'not_found' })
        return sendJson(res, 200, { ok: true, block, history: coreHistory(db, id) })
      }
      if (req.method === 'POST' && url.pathname.startsWith('/core/')) {
        const parts = url.pathname.slice('/core/'.length).split('/').filter(Boolean)
        const id = decodeURIComponent(parts[0] || '')
        const body = await readBody(req)
        const out = parts[1] === 'revert'
          ? revertBlock(db, id, Number(body.version), Date.now())
          : editBlock(db, id, body)
        return sendJson(res, out.ok ? 200 : 400, out)
      }

      // ── State & Mind Hints ───────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/state') {
        const cur = db.prepare('SELECT * FROM affect_state WHERE id=1').get() ?? null
        const recent = db.prepare('SELECT * FROM affect_log ORDER BY ts DESC LIMIT 12').all()
        return sendJson(res, 200, { current: cur, recent })
      }
      if (req.method === 'GET' && url.pathname === '/state/hint') {
        const cur = db.prepare('SELECT * FROM affect_state WHERE id=1').get() ?? null
        const hint = hintOf(cur, Date.now(), { disableFakeSleep: appCfg.memory?.disableFakeSleep !== false })
        return sendJson(res, 200, hint ?? { text: null, chars: 0, budget: HINT_BUDGET })
      }
      if (req.method === 'GET' && url.pathname === '/mind/hint') {
        const maxChars = Number(url.searchParams.get('maxChars')) || appCfg.memory?.mindBudget || 320
        const maxLoops = Number(url.searchParams.get('maxLoops')) || 3
        return sendJson(res, 200, buildMindHint(db, { maxChars, maxLoops }))
      }

      // ── P2 Read-Only Style & Meme Hint ───────────────────────────
      if (req.method === 'GET' && url.pathname === '/p2/stats') {
        const dbPath = appCfg.paths.corpusDb
        if (!dbPath || !existsSync(dbPath)) {
          return sendJson(res, 200, { ok: true, exists: false, dbPath, totalItems: 0, byStatus: [], byTone: [], bySource: [] })
        }
        const cdb = new DatabaseSync(dbPath, { readOnly: true })
        try {
          const totalItems = cdb.prepare('SELECT count(*) c FROM items').get().c
          const byStatus = cdb.prepare('SELECT quality_status AS status, count(*) c FROM items GROUP BY quality_status ORDER BY c DESC').all()
          const byTone = cdb.prepare('SELECT tone_tier, trigger_policy, quality_status, count(*) c FROM items GROUP BY tone_tier, trigger_policy, quality_status ORDER BY c DESC').all()
          const bySource = cdb.prepare('SELECT source_id, quality_status, count(*) c FROM items GROUP BY source_id, quality_status ORDER BY source_id, quality_status').all()
          return sendJson(res, 200, { ok: true, exists: true, dbPath, totalItems, byStatus, byTone, bySource, enabled: appCfg.p2?.enabled === true })
        } finally {
          cdb.close()
        }
      }

      if (req.method === 'POST' && url.pathname === '/p2/import') {
        const body = await readBody(req)
        const sourceId = String(body.sourceId || 'user-import').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 48) || 'user-import'
        let rawItems = Array.isArray(body.items) ? body.items : null
        if (!rawItems && typeof body.jsonl === 'string') {
          rawItems = body.jsonl.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l))
        }
        if (!rawItems || rawItems.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'items_or_jsonl_required' })
        }
        if (rawItems.length > 2000) {
          return sendJson(res, 400, { ok: false, error: 'batch_too_large_max_2000' })
        }
        const cdb = openCorpusDb(appCfg.paths.corpusDb)
        try {
          registerSource(cdb, {
            source_id: sourceId,
            platform: String(body.platform || 'user_import'),
            title: String(body.sourceTitle || sourceId),
            license_tag: String(body.licenseTag || 'user-local'),
            collector: 'agent-soul-console',
            allow_style: body.allowStyle !== false,
          })
          const existing = new Set(cdb.prepare('SELECT item_id FROM items').all().map((r) => r.item_id))
          const now = Date.now()
          const fresh = []
          for (let i = 0; i < rawItems.length; i++) {
            const x = rawItems[i]
            if (!x || typeof x !== 'object' || !x.content) continue
            const id = String(x.item_id || `${sourceId}-${now.toString(36)}-${i}`)
            if (existing.has(id)) continue
            fresh.push({
              ...x,
              item_id: id,
              source_id: sourceId,
              kind: ['post', 'reply', 'comment', 'transcript', 'video_segment'].includes(x.kind) ? x.kind : 'post',
              published_at: Number.isFinite(Number(x.published_at)) ? Number(x.published_at) : now,
              external_id: x.external_id ?? id,
            })
          }
          if (fresh.length === 0) return sendJson(res, 200, { ok: true, skipped: rawItems.length, inserted: 0 })
          const summary = ingestItems(cdb, fresh, { now })
          return sendJson(res, 200, { ok: true, sourceId, inserted: summary.total, skipped: rawItems.length - fresh.length, summary })
        } finally {
          cdb.close()
        }
      }

      if (req.method === 'GET' && url.pathname === '/p2/hint') {
        const query = url.searchParams.get('q') ?? ''
        const mode = ['both', 'style', 'meme'].includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : 'both'
        const maxChars = Number(url.searchParams.get('maxChars')) || null
        const force = url.searchParams.get('force') === '1'
        const hint = buildP2Hint({
          query,
          mode,
          maxChars: maxChars || appCfg.p2?.maxChars || null,
          styleLimit: appCfg.p2?.styleLimit ?? null,
          memeLimit: appCfg.p2?.memeLimit ?? null,
          enabledOverride: appCfg.p2?.enabled === true,
          dbPathOverride: appCfg.paths.corpusDb,
          force,
        })
        logAccess(req.method, url.pathname, ms(), { mode, skipped: hint.skipped, styleCount: hint.styleCount ?? 0, memeCount: hint.memeCount ?? 0, chars: hint.chars })
        return sendJson(res, 200, hint)
      }

      // ── open_loops / working_mind / expressions ──────────────────
      if (url.pathname === '/open_loops' && req.method === 'GET') {
        const items = listOpenLoops(db, { status: url.searchParams.get('status') ?? 'open', limit: Number(url.searchParams.get('limit')) || 50 })
        return sendJson(res, 200, { ok: true, count: items.length, items })
      }
      if (url.pathname === '/open_loops' && req.method === 'POST') {
        const out = createOpenLoop(db, await readBody(req))
        return sendJson(res, out.ok ? 200 : (out.error === 'duplicate_open' ? 409 : 400), out)
      }
      if (url.pathname.startsWith('/open_loops/')) {
        const [id, action] = url.pathname.slice('/open_loops/'.length).split('/').filter(Boolean)
        if (req.method === 'GET' && !action) {
          const loop = getOpenLoop(db, id)
          return sendJson(res, loop ? 200 : 404, loop ? { ok: true, loop } : { ok: false, error: 'not_found' })
        }
        if (req.method === 'PATCH' && !action) {
          const out = updateOpenLoop(db, id, await readBody(req))
          return sendJson(res, out.ok ? 200 : 400, out)
        }
        if (req.method === 'POST' && action === 'close') {
          const b = await readBody(req)
          const out = closeOpenLoop(db, id, { reason: b.reason || 'manual', note: b.note || '' })
          return sendJson(res, out.ok ? 200 : 400, out)
        }
        if (req.method === 'POST' && action === 'reopen') {
          return sendJson(res, 200, reopenOpenLoop(db, id))
        }
        if (req.method === 'POST' && action === 'touch') {
          return sendJson(res, 200, touchOpenLoop(db, id))
        }
      }

      if (url.pathname === '/working_mind' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, current: latestWorkingMind(db), history: workingMindHistory(db, 10) })
      }
      if (url.pathname === '/working_mind' && req.method === 'POST') {
        const out = insertWorkingMind(db, await readBody(req))
        return sendJson(res, out.ok ? 200 : 400, out)
      }
      if (url.pathname === '/working_mind/materials' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, ...workingMindMaterials(db, { hours: Number(url.searchParams.get('hours')) || 24 }) })
      }

      if (url.pathname === '/expressions' && req.method === 'GET') {
        const items = listExpressions(db, { status: url.searchParams.get('status') ?? 'active', kind: url.searchParams.get('kind') ?? '', q: url.searchParams.get('q') ?? '', limit: Number(url.searchParams.get('limit')) || 20 })
        return sendJson(res, 200, { ok: true, count: items.length, items })
      }
      if (url.pathname === '/expressions' && req.method === 'POST') {
        const out = upsertExpression(db, await readBody(req))
        return sendJson(res, out.ok ? 200 : 400, out)
      }
      if (url.pathname.startsWith('/expressions/')) {
        const [id, action] = url.pathname.slice('/expressions/'.length).split('/').filter(Boolean)
        if (req.method === 'POST' && action === 'use') return sendJson(res, 200, useExpression(db, id))
        if (req.method === 'POST' && action === 'review') {
          const body = await readBody(req)
          const out = reviewExpression(db, id, { action: body.action, reviewer: body.reviewer, note: body.note })
          const code = out.ok ? 200 : (['invalid_transition', 'source_unverified', 'concurrent_change'].includes(out.error) ? 409 : 400)
          return sendJson(res, code, out)
        }
        if (req.method === 'GET' && action === 'reviews') {
          const ex = getExpression(db, id)
          return sendJson(res, ex ? 200 : 404, ex ? { ok: true, items: listExpressionReviews(db, id) } : { ok: false, error: 'not_found' })
        }
        if (req.method === 'POST' && action === 'retire') {
          const out = retireExpression(db, id)
          return sendJson(res, out.ok ? 200 : (['invalid_transition', 'concurrent_change'].includes(out.error) ? 409 : 400), out)
        }
        const ex = getExpression(db, id)
        return sendJson(res, ex ? 200 : 404, ex ? { ok: true, expression: ex } : { ok: false, error: 'not_found' })
      }

      // ── Intents ──────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/intents') {
        const open = db.prepare("SELECT * FROM intents WHERE status IN ('proposed','scheduled') ORDER BY priority DESC").all()
        return sendJson(res, 200, { open })
      }
      if (req.method === 'GET' && url.pathname === '/intents/due') {
        return sendJson(res, 200, { now: Date.now(), items: dueIntents(db, Number(url.searchParams.get('now')) || Date.now(), Number(url.searchParams.get('limit')) || 5) })
      }
      if (req.method === 'POST' && url.pathname === '/intents') {
        const out = createIntent(db, await readBody(req))
        return sendJson(res, out.ok ? 200 : 400, out)
      }
      if (req.method === 'POST' && url.pathname.startsWith('/intents/')) {
        const [id, action] = url.pathname.slice('/intents/'.length).split('/')
        const b = await readBody(req)
        const out = action === 'claim' ? claimIntent(db, Number(id), Date.now()) : finishIntent(db, Number(id), String(b.status || ''), b.note ?? null, Date.now())
        return sendJson(res, out.ok ? 200 : 409, out)
      }

      // ── Backups ──────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/backups') {
        return sendJson(res, 200, { ok: true, backupDir: appCfg.paths.backupDir, items: listBackups(appCfg) })
      }
      if (req.method === 'POST' && url.pathname === '/backups') {
        const resBackup = runBackup({ cfg: appCfg, verifyRestore: true })
        return sendJson(res, 200, resBackup)
      }

      // ── Raw message ingest (native channels write directly here) ─
      if (req.method === 'POST' && url.pathname === '/raw_messages') {
        const b = await readBody(req)
        const content = String(b.content ?? '').trim()
        if (!content) return sendJson(res, 400, { ok: false, error: 'content_required' })
        const r = db.prepare('INSERT INTO raw_messages (channel_id, channel, who, is_self, content, at, source) VALUES (?,?,?,?,?,?,?)')
          .run(String(b.channelId || 'local'), String(b.channel || 'local'), String(b.who || ''), b.isSelf ? 1 : 0, content, Number(b.at) || Date.now(), String(b.source || 'channel_native'))
        return sendJson(res, 200, { ok: true, id: Number(r.lastInsertRowid) })
      }

      return sendJson(res, 404, { error: 'not_found', path: url.pathname })
    } catch (err) {
      return sendJson(res, 500, { error: 'internal', message: String(err?.message ?? err) })
    }
  })

  return { server, db, cfg: appCfg }
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const cfg = loadConfig()
  const { server } = createMemorydServer(cfg)
  const port = Number(process.env.MEMORYD_PORT || cfg.ports.memoryd || 8731)
  server.listen(port, '127.0.0.1', () => {
    console.log(`agent-soul core-memoryd listening on http://127.0.0.1:${port} (db=${cfg.paths.memorydDb})`)
  })
}
