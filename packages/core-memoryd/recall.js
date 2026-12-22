/**
 * memoryd · 召回实现（独立于 fish-soul 插件）
 *
 * 算法照搬 fish-soul 0.19.18 的 retrieval.js / segment.js 语义（MIT），
 * 目的：M0 阶段"只有存储变了，算法不变"，这样两库输出的任何差异都只可能来自迁移。
 *
 * 与原版的差别只有两处，都是刻意的：
 *   1. 候选顺序显式 ORDER BY kind, created_at DESC, legacy_id —— 原版没有 ORDER BY，
 *      顺序由 SQLite 选哪个索引决定（真机上是 idx_memory_kind_created），同分时名次会飘。
 *   2. 读新 schema（memories / memory_vectors），不再读 soul.db 的列名。
 */
import { bm25Search, queryForBm25, splitKeywords, tokenizeForBm25, CHAR_WEIGHT } from './segment.js'

const RRF_K = 60
const PENDING_VEC_COMPENSATION = 0.85
const DAY_MS = 86_400_000

const ROLLING_INTENT_DAYS = new Map([
  ['刚才', 1], ['刚刚', 1], ['刚刚才', 1], ['方才', 1], ['刚', 1],
  ['上次', 3], ['上回', 3],
  ['最近', 3], ['近期', 3],
])
const EMPTY_QUERY_TERMS = new Set(['什么', '怎么', '怎样', '咋', '啥', '哪个', '哪些', '为什么', '为啥'])
const GENERIC_QUERY_TERMS = new Set([
  '那个', '这个', '这些', '那些', '这样', '那样', '这么', '那么',
  '干', '弄', '事', '东西', '会儿',
  '谁', '谁的', '哪儿', '哪', '哪里', '多少', '几个', '咋样', '如何',
  '说的', '讲的',
])
const MAX_INTENT_CORE_TERMS = 12
const MAX_PROMOTED_RECENT = 20
const RECENCY_BOOST = 1.5
const DEFAULT_TIER_WEIGHTS = { recent: 1.1, longTerm: 1.2, weekly: 0.9 }

/** 艾宾浩斯衰减：importance>=3 豁免；被反复想起/带强情绪的更持久。 */
export function decayFactor(row, now) {
  if ((row.importance ?? 1) >= 3) return 1
  const half = 30 * (1 + 0.5 * Math.min(6, Number(row.recall_count ?? 0))) * (Math.abs(Number(row.emotion ?? 0)) >= 2 ? 2 : 1)
  const from = Math.max(Number(row.updated_at ?? 0), Number(row.last_recalled_at ?? 0))
  const days = Math.max(0, (now - from) / DAY_MS)
  return Math.exp((-Math.LN2 / half) * days)
}

export function memoryTier(row, now) {
  if (row.kind === 'weekly') return 'weekly'
  if (Number(row.importance ?? 1) >= 3) return 'longTerm'
  return Number.isFinite(Number(row.created_at)) && now - Number(row.created_at) < 7 * DAY_MS ? 'recent' : 'longTerm'
}

export function memoryTierWeight(tier, config = {}) {
  const n = Number(config.tierWeights?.[tier] ?? DEFAULT_TIER_WEIGHTS[tier] ?? 1)
  return Number.isFinite(n) ? Math.min(2, Math.max(0.1, n)) : DEFAULT_TIER_WEIGHTS[tier] ?? 1
}

/** 有效候选集：自己 + 当前说话人 + 别人说的关于当前说话人的事（不含私密）。 */
export function loadCandidates(db, { characterId = 'default', ownerId, excludePrivate = false, onlyLegacy = false } = {}) {
  // id 是 TEXT（'m517' / 'nmx9…'）：新记忆没有 legacy_id，用整数 id 会让它们全部撞成 null。
  // legacy_id 只作为"这条来自 soul.db 的哪一行"的迁移元数据。
  return db.prepare(`
    SELECT id, legacy_id,
           owner_ref           AS owner_id,
           source_channel      AS channel,
           source_channel_id   AS channel_id,
           kind, content, keywords,
           COALESCE(importance_raw, 1)                       AS importance,
           CAST(ROUND(COALESCE(valence, 0) * 2) AS INTEGER)  AS emotion,
           created_at, updated_at, visibility, about,
           hit_count           AS recall_count,
           last_hit_at         AS last_recalled_at,
           evidence
    FROM memories
    WHERE character = ? AND status = 'active' AND t_to IS NULL
      AND (owner_ref IN ('self', ?) OR (about = ? AND visibility = 'normal'))
      AND (? = 0 OR visibility = 'normal')
      AND (? = 0 OR legacy_id IS NOT NULL)
    ORDER BY kind, created_at DESC, legacy_id, id
  `).all(characterId, ownerId, ownerId, excludePrivate ? 1 : 0, onlyLegacy ? 1 : 0)
}

function memoryAge(row, now) {
  const at = Number(row?.created_at ?? row?.updated_at)
  if (!Number.isFinite(at)) return Infinity
  return Math.max(0, now - at)
}

function intentWindow(token) {
  const days = ROLLING_INTENT_DAYS.get(token)
  return days === undefined ? null : [0, days * DAY_MS]
}

export function recencyIntent(query) {
  const windows = []
  const tokens = new Set()
  for (const token of tokenizeForBm25(query).split(/\s+/)) {
    const w = intentWindow(token)
    if (w === null) continue
    tokens.add(token)
    for (const ch of token) tokens.add(ch)
    windows.push(w)
  }
  return windows.length > 0 ? { windows, tokens } : null
}

function matchesCore(row, core) {
  if (!core || core.size === 0) return false
  for (const k of splitKeywords(row.keywords)) if (core.has(k)) return true
  return false
}

function inWindows(age, windows) {
  for (const [min, max] of windows) if (age >= min && age <= max) return true
  return false
}

function freshSet(scored, rows, intent, core, now) {
  const at = new Map(rows.map((r) => [r.id, r]))
  const ids = new Set()
  for (const s of scored) {
    const row = at.get(s.id)
    if (!inWindows(memoryAge(row, now), intent.windows)) continue
    if (!matchesCore(row, core)) continue
    ids.add(s.id)
  }
  return ids
}

function poolWithRecent(scored, rows, now, fresh) {
  const at = new Map(rows.map((r) => [r.id, r]))
  const age = (s) => memoryAge(at.get(s.id), now)
  const promoted = scored.filter((s) => fresh.has(s.id)).sort((a, b) => age(a) - age(b)).slice(0, MAX_PROMOTED_RECENT)
  const promotedIds = new Set(promoted.map((s) => s.id))
  const old = scored.slice(0, 50).filter((s) => !promotedIds.has(s.id))
  return [...promoted, ...old]
}

/** 向量路：返回 {ranks: Map<id, rank>, vectorizedIds:Set, generationId}；索引不可用返回 null。 */
export function vectorRanksFromScores(sims, vectorizedIds, generationId) {
  const sorted = [...sims].sort((a, b) => b.sim - a.sim)
  return { generationId, ranks: new Map(sorted.slice(0, 50).map((r, i) => [r.id, i + 1])), vectorizedIds }
}

export function readVecMeta(db) {
  return db.prepare('SELECT * FROM vector_index_meta WHERE id = 1').get() ?? null
}

/**
 * @param {object} p
 * @param {import('node:sqlite').DatabaseSync} p.db
 * @param {string} p.ownerId   'user:master'
 * @param {string} p.query
 * @param {{ranks:Map, vectorizedIds:Set, generationId:number}|null} p.vec
 * @param {(ms:number)=>number} [p.now]
 */
export function recall({ db, characterId = 'default', ownerId = 'user:owner', query, vec = null, excludePrivate = false, excludeIds = null, topK = 6, fusionMethod = 'rrf', tierWeights = DEFAULT_TIER_WEIGHTS, explain = false, now = Date.now(), onlyLegacy = false }) {
  const rows = loadCandidates(db, { characterId, ownerId, excludePrivate, onlyLegacy })
  if (rows.length === 0) return explain ? { recalled: [], others: [], topK, vector: vec !== null } : []
  const { terms: queryTerms, weights: queryWeights } = queryForBm25(query)
  const intent = recencyIntent(query)
  const core = intent === null ? new Set() : new Set(queryTerms.filter((t) =>
    !intent.tokens.has(t) && !EMPTY_QUERY_TERMS.has(t) && !GENERIC_QUERY_TERMS.has(t) && (queryWeights.get(t) ?? 1) >= 1))
  const useIntent = core.size > 0 && core.size <= MAX_INTENT_CORE_TERMS

  const bm25All = bm25Search(rows, queryTerms, now, useIntent ? rows.length : 50, { decay: false, weights: queryWeights })
  const maxB = bm25All.length > 0 ? bm25All[0].score : 1
  const fresh = useIntent ? freshSet(bm25All, rows, intent, core, now) : new Set()
  const bm25Top = useIntent ? poolWithRecent(bm25All, rows, now, fresh) : bm25All
  const bm25Rank = new Map(bm25Top.map((r, i) => [r.id, i + 1]))
  const bm25Score = new Map(bm25Top.map((r) => [r.id, r.score]))
  const bm25Full = new Map(bm25Top.map((r) => [r.id, r.full !== false]))

  const vecActive = vec !== null && vec !== undefined
  const vecRank = vecActive ? vec.ranks : new Map()
  const vectorizedIds = vecActive ? vec.vectorizedIds : new Set()

  const candidates = []
  let vecMatched = 0
  for (const row of rows) {
    if (!explain && excludeIds?.has(row.id)) continue
    const br = bm25Rank.get(row.id)
    const vr = vecRank.get(row.id)
    if (vr !== undefined) vecMatched++
    if (!explain && br === undefined && vr === undefined) continue
    let score
    if (fusionMethod === 'weighted') {
      const bNorm = br !== undefined ? (bm25Score.get(row.id) ?? 0) / maxB : 0
      const vNorm = vr !== undefined ? (51 - vr) / 50 : 0
      score = 0.5 * bNorm + 0.5 * vNorm
    } else {
      const bm25Part = br !== undefined ? (bm25Full.get(row.id) ? 1 : CHAR_WEIGHT) / (RRF_K + br) : 0
      let vecPart = 0
      if (vr !== undefined) vecPart = 1 / (RRF_K + vr)
      else if (vecActive && !vectorizedIds.has(row.id) && br !== undefined) vecPart = PENDING_VEC_COMPENSATION * bm25Part
      score = bm25Part + vecPart
    }
    const tier = memoryTier(row, now)
    const tierWeight = memoryTierWeight(tier, tierWeights)
    const recency = fresh.has(row.id) && intent ? (inWindows(memoryAge(row, now), intent.windows) ? RECENCY_BOOST : 1) : 1
    const decay = decayFactor(row, now)
    const final = score * decay * tierWeight * recency
    if (explain) {
      candidates.push([row, final, { bm25Rank: br ?? null, vecRank: vr ?? null, raw: score, decay, tier, tierWeight, recency }])
    } else if (score > 0) candidates.push([row, final])
  }
  // 不变量：向量排名有内容、却一条都匹配不上候选，说明键空间不一致
  // （踩过：memoryd 改成 TEXT id 后，向量排名还按 legacy 整数建，整条向量路静默失效，
  //  准确率看着"还行"，其实掉了。这种错必须当场炸，不能靠对齐分数才发现。）
  if (vecActive && vectorizedIds.size > 0 && vecRank.size === 0 && rows.length > 0) {
    throw new Error(`向量排名为空但库里有 ${vectorizedIds.size} 条向量：键空间或查询向量出了问题`)
  }
  if (vecActive && vecRank.size > 0 && vecMatched === 0 && rows.length > 0) {
    throw new Error(`向量排名与候选 id 键空间不一致：ranks=${vecRank.size} 候选=${rows.length}（检查 id/legacy_id 用法）`)
  }
  // 同分必须有次级键（07 §1）：否则"同分两条谁进前 6"取决于扫描顺序，
  // 换个索引 / 加一条记忆 / VACUUM 一下，她"想起什么"就可能变。
  candidates.sort((a, b) => b[1] - a[1] || b[0].created_at - a[0].created_at || String(a[0].id).localeCompare(String(b[0].id)))
  if (!explain) return candidates.slice(0, topK).map(([row]) => row)
  const hit = candidates.filter((c) => c[1] > 0)
  const recalledIds = new Set(hit.slice(0, topK).map(([row]) => row.id))
  const view = ([row, final, d], i) => ({
    id: row.id, content: row.content, kind: row.kind, ownerId: row.owner_id, visibility: row.visibility,
    importance: row.importance, createdAt: row.created_at, rank: final > 0 ? i + 1 : null,
    score: Math.round(final * 1e5) / 1e5, raw: Math.round(d.raw * 1e5) / 1e5,
    decay: Math.round(d.decay * 100) / 100, tier: d.tier, tierWeight: d.tierWeight, recency: d.recency,
    bm25Rank: d.bm25Rank, vecRank: d.vecRank,
    why: recalledIds.has(row.id) ? '想起来了'
      : final <= 0 ? (vecActive ? '关键词和意思都对不上' : '关键词对不上（向量没开 / 还没算好）')
        : d.decay < 0.3 ? `排第 ${i + 1}，太久没提、淡了（×${Math.round(d.decay * 100) / 100}）` : `排第 ${i + 1}，只取前 ${topK} 条`,
  })
  return { recalled: hit.slice(0, topK).map(view), others: candidates.filter(([row]) => !recalledIds.has(row.id)).map(view).slice(0, 30), topK, vector: vecActive }
}