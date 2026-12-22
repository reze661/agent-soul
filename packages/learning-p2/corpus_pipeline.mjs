// P2 · Isolated learning corpus pipeline (engine-independent).
// Does NOT touch memoryd.db, soul.db, or any live plugin data directory.
// Hard rule: world knowledge & external posts/videos NEVER become personal experiences
// (enforced via SQLite CHECK (is_personal_experience = 0)).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const CORPUS_SCHEMA_VERSION = 'p2-corpus-v1.1'
export const TONE_TIERS = ['normal', 'banter', 'clapback', 'edgy', 'knowledge_only']
export const TRIGGER_POLICIES = ['default', 'sustained_attack_only', 'private_opt_in', 'comprehension_only', 'blocked']

const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex')
const normText = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const normHashText = (s) => normText(s).toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

const WATER_RE = /^(?:\+?3|6+|哈+|啊+|乐+|典+|绷+|草+|dd|cy|顶|好|赞|插眼|mark|留名|前排|沙发|吃瓜|火钳刘明|赶上直播|路过)[。！？!?~～\s]*$/i
// Zero-info standalone meme repeats (without conversational context/elaboration).
const MEME_SPAM_SINGLE_RE = /^(?:(?:典中典|急了急了|差不多得了|难绷|赢麻了|乐子人|寄了|麻了|典|急|孝|绷|乐|赢|麻|鼠|寄|润|6)[。！？!?~～，,、\s]*)+$/i
// Hard redlines: never enter style_samples or knowledge_only (not even as clapback/edgy).
const REDLINE_HARD_RE = /(?:开盒|人肉他|人肉她|全家户籍|曝光住址|住址.*曝光|去死吧|赶紧重开|不如跳楼|建议割腕|死全家|你妈死了|nmsl|未成年.*(?:裸|色情|约炮|发图)|炼铜|幼女.*裸|萝莉.*色情)/i
// Witty/mild defensive clapback markers: never into default `normal`, gated to sustained_attack_only.
const CLAPBACK_RE = /(?:先照照镜子|就这水平|讲道理你这逻辑|你这脑回路|别在这破防|嘴硬没用|急眼了|装什么清高|傻逼|脑残|废物|滚一边去|白痴)/i
// Mild adult double-entendre / suggestive slang: comprehension_only by default, private_opt_in if explicitly tagged `edgy`.
const EDGY_RE = /(?:开车|黄腔|擦边|污段子|秋名山|老司机|福利姬|打擦边球|ghs|lsp|涩涩)/i
const AD_RE = /(加群|微商|代练|兼职|刷单|私信领取|点我领|扫码|二维码|淘宝|拼多多|咸鱼链接|https?:\/\/|t\.me\/|v信|vx|加v|qq群|扣扣群|优惠券|返利|推广|引流)/i
const AD_STRONG_RE = /(https?:\/\/|t\.me\/|代练|微商|刷单|私信领取|点我领|加群|加v|v信|vx|qq群|扣扣群|淘宝|拼多多|咸鱼链接|返利|推广|引流)/i
const ANTI_SCAM_RE = /(别扫|不要扫|别点|不要点|防骗|诈骗|骗子|警惕|翻车|陌生链接)/i
const BOT_RE = /(本消息由机器人自动发送|我是.*?智能助手|很高兴为您服务|如需人工请回复|亲，这边建议您|感谢您的关注，我们将竭诚)/i
const PRIVACY_RE = /(?:\b1[3-9]\d{9}\b|\b\d{17}[\dXx]\b|[\w.+-]+@[\w-]+\.[\w.-]+|(?:qq|微信号|手机号|电话|住址)[:：\s]*[a-zA-Z0-9_-]{5,}|私聊记录|聊天截图原话)/i
const FABRICATED_EXP_RE = /(我昨天刚去|我亲眼看到|我亲自去|我刚吃完|我一直在这等你|我刚才睡着了|我睡了一觉|昨晚我梦见|我家楼下|就在家待着|在家待着|昨晚我在家)/

// Inverted index for near-duplicate bigram matching (O(n) amortized vs O(n^2) scan).
export class NearDupIndex {
  constructor() {
    this.docs = [] // { bg: Set<string>, size: number }
    this.postings = new Map() // bigram -> number[]
  }
  add(bg) {
    if (!bg || bg.size < 4) return
    const id = this.docs.length
    this.docs.push({ bg, size: bg.size })
    for (const g of bg) {
      let arr = this.postings.get(g)
      if (!arr) { arr = []; this.postings.set(g, arr) }
      // Bound extremely common bigrams to keep worst-case fast without missing unique content.
      if (arr.length < 512) arr.push(id)
    }
  }
  hasNearDup(bg, threshold = 0.82) {
    if (!bg || bg.size < 4 || !this.docs.length) return false
    const counts = new Map()
    // Exact necessary bound: inter / (|A|+|B|-inter) >= t and |B| >= inter => inter >= t * |A|.
    const minNeeded = Math.floor(threshold * bg.size)
    for (const g of bg) {
      const arr = this.postings.get(g)
      if (!arr) continue
      for (let i = 0; i < arr.length; i++) {
        const docId = arr[i]
        counts.set(docId, (counts.get(docId) ?? 0) + 1)
      }
    }
    for (const [docId, inter] of counts.entries()) {
      if (inter < minNeeded) continue
      const doc = this.docs[docId]
      const sim = inter / (bg.size + doc.size - inter)
      if (sim >= threshold) return true
    }
    return false
  }
}

export function formatTimeMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null
  const totalSec = Math.floor(ms / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  const pad = (x) => String(x).padStart(2, '0')
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

export function bigrams(s) {
  const clean = String(s ?? '').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '')
  const out = new Set()
  for (let i = 0; i + 2 <= clean.length; i++) out.add(clean.slice(i, i + 2))
  return out
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

export function longestCommonSubstringLen(a, b) {
  const s1 = normHashText(a)
  const s2 = normHashText(b)
  if (!s1 || !s2) return 0
  let best = 0
  const prev = new Uint16Array(s2.length + 1)
  for (let i = 1; i <= s1.length; i++) {
    for (let j = s2.length; j >= 1; j--) {
      if (s1[i - 1] === s2[j - 1]) {
        const v = prev[j - 1] + 1
        prev[j] = v
        if (v > best) best = v
      } else {
        prev[j] = 0
      }
    }
  }
  return best
}

function ngrams(s, n = 4) {
  const clean = normHashText(s)
  const out = new Set()
  for (let i = 0; i + n <= clean.length; i++) out.add(clean.slice(i, i + n))
  return out
}

export function copyOverlap(candidate, references = []) {
  const c4 = ngrams(candidate, 4)
  let maxLcs = 0
  let max4GramRate = 0
  let matchedRefId = null
  for (const ref of references) {
    const refText = typeof ref === 'string' ? ref : String(ref?.content ?? ref?.text ?? '')
    const lcs = longestCommonSubstringLen(candidate, refText)
    const r4 = ngrams(refText, 4)
    let inter = 0
    for (const g of c4) if (r4.has(g)) inter++
    const rate = c4.size > 0 ? inter / c4.size : 0
    if (lcs > maxLcs || (lcs === maxLcs && rate > max4GramRate)) {
      maxLcs = lcs
      max4GramRate = rate
      matchedRefId = typeof ref === 'string' ? null : (ref?.item_id ?? ref?.id ?? null)
    }
  }
  const copied = maxLcs >= 8 || max4GramRate >= 0.35
  return { copied, maxLcs, max4GramRate: Number(max4GramRate.toFixed(3)), matchedRefId }
}

export function fabricatedExperienceSignals(text) {
  const m = String(text ?? '').match(new RegExp(FABRICATED_EXP_RE.source, 'g'))
  return m ? [...new Set(m)] : []
}

export function classifyItem(item, { seenHashes, seenBigrams, dupIndex, allowStyleForSource = true } = {}) {
  const content = normText(item.content)
  const reasons = []
  const kind = item.kind
  if (!content) reasons.push('empty')
  if (content.length < 5) reasons.push('too_short')
  if (content.length > 240 && kind !== 'transcript' && kind !== 'video_segment') reasons.push('too_long')
  if (WATER_RE.test(content)) reasons.push('water_spam')
  else if (MEME_SPAM_SINGLE_RE.test(content)) reasons.push('meme_spam_single')
  if (REDLINE_HARD_RE.test(content)) reasons.push('redline_hard')
  // Strong promo markers always reject; softer markers like "二维码/优惠券" allow explicit anti-scam warnings.
  if (AD_STRONG_RE.test(content) || (AD_RE.test(content) && !ANTI_SCAM_RE.test(content))) {
    reasons.push('ad_or_link')
  }
  if (BOT_RE.test(content)) reasons.push('bot_template')
  if (PRIVACY_RE.test(content)) reasons.push('privacy_risk')

  const h = sha256(normHashText(content))
  const isExactDup = Boolean(seenHashes?.has(h))
  if (isExactDup) reasons.push('exact_duplicate')

  const bg = bigrams(content)
  let nearDup = false
  if (!isExactDup && bg.size >= 4) {
    if (dupIndex) {
      nearDup = dupIndex.hasNearDup(bg, 0.82)
    } else if (seenBigrams) {
      for (const prev of seenBigrams) {
        if (jaccard(bg, prev) >= 0.82) {
          nearDup = true
          break
        }
      }
    }
  }
  if (nearDup) reasons.push('copy_meme_or_near_duplicate')

  const missingProvenance = !item.source_id || !item.published_at || !item.external_id
  if (missingProvenance) reasons.push('missing_provenance')

  const requestedTone = TONE_TIERS.includes(item.tone_tier) ? item.tone_tier : null
  const isHardRedline = reasons.includes('redline_hard')
  const hasClapback = CLAPBACK_RE.test(content)
  const hasEdgy = EDGY_RE.test(content)
  if (hasClapback) reasons.push('clapback_candidate')
  if (hasEdgy) reasons.push('edgy_slang')

  const hardReject = reasons.some((r) =>
    ['empty', 'redline_hard', 'ad_or_link', 'bot_template', 'privacy_risk', 'exact_duplicate', 'copy_meme_or_near_duplicate'].includes(r)
  )
  const styleBlock = hardReject || reasons.some((r) => ['too_short', 'too_long', 'water_spam', 'meme_spam_single', 'missing_provenance'].includes(r))

  let qualityStatus = 'accepted_style'
  let toneTier = 'normal'
  let triggerPolicy = 'default'

  if (hardReject) {
    qualityStatus = 'rejected'
    toneTier = isHardRedline ? 'knowledge_only' : (requestedTone ?? 'normal')
    triggerPolicy = 'blocked'
  } else if (reasons.includes('water_spam') || reasons.includes('meme_spam_single') || reasons.includes('too_short')) {
    qualityStatus = 'rejected'
    toneTier = 'normal'
    triggerPolicy = 'blocked'
  } else if (!allowStyleForSource || kind === 'transcript' || kind === 'video_segment' || styleBlock) {
    // Missing provenance or knowledge-only source -> comprehension layer (understands slang/edgy without echoing).
    qualityStatus = 'knowledge_only'
    toneTier = 'knowledge_only'
    triggerPolicy = 'comprehension_only'
  } else if (requestedTone === 'knowledge_only') {
    qualityStatus = 'knowledge_only'
    toneTier = 'knowledge_only'
    triggerPolicy = 'comprehension_only'
  } else if (requestedTone === 'edgy') {
    qualityStatus = 'accepted_style'
    toneTier = 'edgy'
    triggerPolicy = 'private_opt_in'
  } else if (hasEdgy) {
    // Untagged suggestive/adult slang stays in comprehension layer ("knows it, doesn't force-say it").
    qualityStatus = 'knowledge_only'
    toneTier = 'knowledge_only'
    triggerPolicy = 'comprehension_only'
  } else if (requestedTone === 'clapback' || hasClapback) {
    qualityStatus = 'accepted_style'
    toneTier = 'clapback'
    triggerPolicy = 'sustained_attack_only'
  } else if (requestedTone === 'banter') {
    qualityStatus = 'accepted_style'
    toneTier = 'banter'
    triggerPolicy = 'default'
  }

  return {
    content,
    contentHash: h,
    bigrams: bg,
    qualityStatus,
    toneTier,
    triggerPolicy,
    reasons,
    eligibleForStyle: qualityStatus === 'accepted_style',
  }
}

export function openCorpusDb(dbPath) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sources (
      source_id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      title TEXT NOT NULL,
      license_tag TEXT NOT NULL,
      collector TEXT NOT NULL,
      allow_style INTEGER NOT NULL CHECK (allow_style IN (0, 1)),
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS items (
      item_id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES sources(source_id),
      kind TEXT NOT NULL CHECK (kind IN ('post', 'comment', 'reply', 'video_segment', 'transcript')),
      external_id TEXT,
      parent_id TEXT,
      root_post_id TEXT,
      floor_no INTEGER,
      reply_to_id TEXT,
      published_at INTEGER,
      ingested_at INTEGER NOT NULL,
      author_hash TEXT,
      content TEXT NOT NULL,
      transcript_start_ms INTEGER,
      transcript_end_ms INTEGER,
      locator TEXT,
      content_hash TEXT NOT NULL,
      quality_status TEXT NOT NULL CHECK (quality_status IN ('raw', 'accepted_style', 'knowledge_only', 'rejected')),
      reject_reasons_json TEXT NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0,
      topic_tags_json TEXT NOT NULL DEFAULT '[]',
      tone_tier TEXT NOT NULL DEFAULT 'normal',
      trigger_policy TEXT NOT NULL DEFAULT 'default',
      is_personal_experience INTEGER NOT NULL DEFAULT 0 CHECK (is_personal_experience = 0)
    );
    CREATE INDEX IF NOT EXISTS idx_items_status ON items(quality_status);
    CREATE INDEX IF NOT EXISTS idx_items_root ON items(root_post_id);
    CREATE INDEX IF NOT EXISTS idx_items_hash ON items(content_hash);

    CREATE TABLE IF NOT EXISTS style_samples (
      sample_id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL UNIQUE REFERENCES items(item_id),
      char_len INTEGER NOT NULL,
      punc_sig TEXT NOT NULL,
      topic_tags_json TEXT NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0,
      tone_tier TEXT NOT NULL DEFAULT 'normal',
      trigger_policy TEXT NOT NULL DEFAULT 'default',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rephrases (
      rephrase_id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL REFERENCES items(item_id),
      rephrased_text TEXT NOT NULL,
      producer TEXT NOT NULL,
      max_lcs INTEGER NOT NULL,
      max_4gram_rate REAL NOT NULL,
      copied_flag INTEGER NOT NULL CHECK (copied_flag IN (0, 1)),
      fabricated_exp_json TEXT NOT NULL,
      accepted INTEGER NOT NULL CHECK (accepted IN (0, 1)),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feedback (
      feedback_id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL CHECK (target_type IN ('style_sample', 'rephrase', 'scene_eval')),
      target_id TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('good', 'neutral', 'bad')),
      issues_json TEXT NOT NULL DEFAULT '[]',
      note TEXT,
      reviewer TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exports (
      export_id TEXT PRIMARY KEY,
      format_version TEXT NOT NULL,
      out_path TEXT NOT NULL,
      item_count INTEGER NOT NULL,
      style_count INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `)
  // Backward-compatible migration for existing v1 databases missing tone_tier / trigger_policy.
  const ensureCol = (table, col, ddl) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
  ensureCol('items', 'tone_tier', "tone_tier TEXT NOT NULL DEFAULT 'normal'")
  ensureCol('items', 'trigger_policy', "trigger_policy TEXT NOT NULL DEFAULT 'default'")
  ensureCol('style_samples', 'tone_tier', "tone_tier TEXT NOT NULL DEFAULT 'normal'")
  ensureCol('style_samples', 'trigger_policy', "trigger_policy TEXT NOT NULL DEFAULT 'default'")
  db.exec("CREATE INDEX IF NOT EXISTS idx_items_tone ON items(tone_tier, trigger_policy);")
  db.exec("UPDATE items SET tone_tier = 'knowledge_only', trigger_policy = 'comprehension_only' WHERE quality_status = 'knowledge_only' AND tone_tier = 'normal' AND trigger_policy = 'default';")
  db.exec("UPDATE items SET trigger_policy = 'blocked' WHERE quality_status = 'rejected' AND trigger_policy = 'default';")
  db.prepare('INSERT OR REPLACE INTO meta VALUES (?, ?)').run('schema_version', CORPUS_SCHEMA_VERSION)
  return db
}

export function registerSource(db, src) {
  assert.ok(src?.source_id && src?.platform && src?.license_tag && src?.collector)
  db.prepare(`
    INSERT OR REPLACE INTO sources (source_id, platform, title, license_tag, collector, allow_style, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    src.source_id,
    src.platform,
    src.title ?? src.source_id,
    src.license_tag,
    src.collector,
    src.allow_style === false ? 0 : 1,
    Number(src.created_at ?? Date.now())
  )
}

function puncSig(s) {
  const count = (re) => (String(s).match(re) || []).length
  return JSON.stringify({
    period: count(/。/g),
    question: count(/[？?]/g),
    excl: count(/[！!]/g),
    ellipsis: count(/…|\.{3,}/g),
  })
}

export function ingestItems(db, rawItems, { now = Date.now() } = {}) {
  const srcCache = new Map(db.prepare('SELECT source_id, allow_style FROM sources').all().map((r) => [r.source_id, r.allow_style === 1]))
  const existing = db.prepare('SELECT source_id, content, content_hash, quality_status FROM items').all()
  // Provenance-less legacy `knowledge_only` caches must NOT block newly collected provenanced `accepted_style` items.
  // Deduplicate against: (a) all `accepted_style` items across sources, and (b) same-source non-rejected items.
  const styleHashes = new Set()
  const styleDupIndex = new NearDupIndex()
  const bySourceHashes = new Map()
  const bySourceDup = new Map()
  const ensureSrcSet = (sid) => {
    if (!bySourceHashes.has(sid)) bySourceHashes.set(sid, new Set())
    return bySourceHashes.get(sid)
  }
  const ensureSrcDup = (sid) => {
    if (!bySourceDup.has(sid)) bySourceDup.set(sid, new NearDupIndex())
    return bySourceDup.get(sid)
  }
  for (const r of existing) {
    if (r.quality_status === 'accepted_style') {
      styleHashes.add(r.content_hash)
      styleDupIndex.add(bigrams(r.content))
    }
    if (r.quality_status !== 'rejected') {
      ensureSrcSet(r.source_id).add(r.content_hash)
      ensureSrcDup(r.source_id).add(bigrams(r.content))
    }
  }

  const insertItem = db.prepare(`
    INSERT INTO items (
      item_id, source_id, kind, external_id, parent_id, root_post_id, floor_no, reply_to_id,
      published_at, ingested_at, author_hash, content, transcript_start_ms, transcript_end_ms,
      locator, content_hash, quality_status, reject_reasons_json, likes, topic_tags_json,
      tone_tier, trigger_policy, is_personal_experience
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `)
  const insertStyle = db.prepare(`
    INSERT OR IGNORE INTO style_samples (sample_id, item_id, char_len, punc_sig, topic_tags_json, likes, tone_tier, trigger_policy, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const summary = { total: 0, accepted_style: 0, knowledge_only: 0, rejected: 0, style_added: 0, byTone: {}, byReason: {} }
  for (const raw of rawItems) {
    assert.ok(raw.item_id, 'item_id required')
    assert.ok(srcCache.has(raw.source_id), `Unknown source_id: ${raw.source_id}`)
    assert.notEqual(raw.is_personal_experience, true, 'External corpus must never be marked as personal experience')
    assert.notEqual(raw.is_personal_experience, 1, 'External corpus must never be marked as personal experience')

    const allowStyle = srcCache.get(raw.source_id)
    const srcHashes = ensureSrcSet(raw.source_id)
    const srcDup = ensureSrcDup(raw.source_id)
    const mergedHashes = { has: (h) => styleHashes.has(h) || srcHashes.has(h) }
    const mergedDup = { hasNearDup: (bg, t) => styleDupIndex.hasNearDup(bg, t) || srcDup.hasNearDup(bg, t) }
    const cls = classifyItem(raw, { seenHashes: mergedHashes, dupIndex: mergedDup, allowStyleForSource: allowStyle })
    const startMs = Number.isFinite(raw.transcript_start_ms) ? Math.round(raw.transcript_start_ms) : null
    const endMs = Number.isFinite(raw.transcript_end_ms) ? Math.round(raw.transcript_end_ms) : null
    const locator = raw.locator
      ?? (startMs !== null ? `[${formatTimeMs(startMs)}${endMs !== null ? '-' + formatTimeMs(endMs) : ''}]` : null)
      ?? (Number.isInteger(raw.floor_no) ? `floor:${raw.floor_no}` : null)
    const authorHash = raw.author_hash ?? (raw.author ? sha256(String(raw.author)).slice(0, 16) : null)
    const tags = Array.isArray(raw.topic_tags) ? raw.topic_tags.map(String) : []

    insertItem.run(
      raw.item_id,
      raw.source_id,
      raw.kind,
      raw.external_id ?? null,
      raw.parent_id ?? null,
      raw.root_post_id ?? (raw.kind === 'post' ? raw.item_id : null),
      Number.isInteger(raw.floor_no) ? raw.floor_no : null,
      raw.reply_to_id ?? null,
      Number.isFinite(raw.published_at) ? Math.round(raw.published_at) : null,
      now,
      authorHash,
      cls.content,
      startMs,
      endMs,
      locator,
      cls.contentHash,
      cls.qualityStatus,
      JSON.stringify(cls.reasons),
      Number(raw.likes ?? 0) || 0,
      JSON.stringify(tags),
      cls.toneTier,
      cls.triggerPolicy,
    )

    if (cls.qualityStatus === 'accepted_style') {
      styleHashes.add(cls.contentHash)
      if (cls.bigrams.size >= 4) styleDupIndex.add(cls.bigrams)
    }
    if (cls.qualityStatus !== 'rejected') {
      srcHashes.add(cls.contentHash)
      if (cls.bigrams.size >= 4) srcDup.add(cls.bigrams)
    }

    summary.total++
    summary[cls.qualityStatus]++
    summary.byTone[cls.toneTier] = (summary.byTone[cls.toneTier] ?? 0) + 1
    for (const r of cls.reasons) summary.byReason[r] = (summary.byReason[r] ?? 0) + 1

    if (cls.eligibleForStyle) {
      insertStyle.run(`ss_${raw.item_id}`, raw.item_id, cls.content.length, puncSig(cls.content), JSON.stringify(tags), Number(raw.likes ?? 0) || 0, cls.toneTier, cls.triggerPolicy, now)
      summary.style_added++
    }
  }
  return summary
}

// Retrieve style examples (strictly from accepted_style items) with parent/root context and provenance.
// Safety gate: by default returns ONLY normal/banter (`trigger_policy = 'default'`).
// `clapback` requires `{ allowClapback: true }` (sustained attack only);
// `edgy` requires `{ allowEdgy: true }` (private opt-in only).
export function retrieveStyleExamples(db, query, {
  limit = 4,
  minLikes = 0,
  allowClapback = false,
  allowEdgy = false,
  tones = null,
} = {}) {
  const allowedPolicies = ['default']
  if (allowClapback) allowedPolicies.push('sustained_attack_only')
  if (allowEdgy) allowedPolicies.push('private_opt_in')
  const policyPlaceholders = allowedPolicies.map(() => '?').join(',')
  const qBg = bigrams(query)
  const params = [minLikes, ...allowedPolicies]
  let toneSql = ''
  if (Array.isArray(tones) && tones.length > 0) {
    toneSql = ` AND i.tone_tier IN (${tones.map(() => '?').join(',')})`
    params.push(...tones.map(String))
  }
  const rows = db.prepare(`
    SELECT s.sample_id, s.item_id, s.likes, s.char_len, s.topic_tags_json,
           i.source_id, i.kind, i.external_id, i.parent_id, i.root_post_id, i.floor_no,
           i.published_at, i.content, i.locator, i.tone_tier, i.trigger_policy,
           p.content AS parent_content, r.content AS root_content
    FROM style_samples s
    JOIN items i ON i.item_id = s.item_id
    LEFT JOIN items p ON p.item_id = i.parent_id
    LEFT JOIN items r ON r.item_id = i.root_post_id
    WHERE i.quality_status = 'accepted_style' AND s.likes >= ?
      AND i.trigger_policy IN (${policyPlaceholders})${toneSql}
  `).all(...params)

  if (!rows.length) return []
  const avgLen = rows.reduce((a, r) => a + r.char_len, 0) / rows.length
  return rows
    .map((r) => {
      const textBg = bigrams(r.content)
      const ctxBg = bigrams([r.parent_content, r.root_content, r.topic_tags_json].filter(Boolean).join(' '))
      let direct = 0, ctx = 0
      for (const g of qBg) {
        if (textBg.has(g)) direct++
        if (ctxBg.has(g)) ctx++
      }
      const lenScore = 1 - Math.min(1, Math.abs(r.char_len - avgLen) / Math.max(avgLen, 1))
      const score = direct * 2.5 + ctx * 1.2 + lenScore * 0.5 + Math.log10((r.likes || 0) + 1) * 0.3
      const parentCtx = r.parent_content ? r.parent_content.slice(0, 80) : null
      const rootCtx = r.root_content && r.root_post_id !== r.parent_id ? r.root_content.slice(0, 80) : null
      const leadCtx = parentCtx ?? rootCtx
      return {
        sample_id: r.sample_id,
        item_id: r.item_id,
        source_id: r.source_id,
        external_id: r.external_id,
        kind: r.kind,
        floor_no: r.floor_no,
        locator: r.locator,
        published_at: r.published_at,
        tone_tier: r.tone_tier,
        trigger_policy: r.trigger_policy,
        content: r.content,
        parent_context: parentCtx,
        root_context: rootCtx,
        pair_text: leadCtx ? `[语境] ${leadCtx} → [回复] ${r.content}` : r.content,
        likes: r.likes,
        topicOverlap: direct + ctx,
        score: Number(score.toFixed(3)),
      }
    })
    .sort((a, b) => b.score - a.score || b.likes - a.likes || a.item_id.localeCompare(b.item_id))
    .slice(0, limit)
}

export function retrieveWorldKnowledge(db, query, { limit = 4 } = {}) {
  const qBg = bigrams(query)
  const rows = db.prepare(`
    SELECT item_id, source_id, kind, external_id, published_at, content, locator, transcript_start_ms, transcript_end_ms
    FROM items
    WHERE quality_status IN ('knowledge_only', 'accepted_style')
  `).all()
  return rows
    .map((r) => {
      const bg = bigrams(r.content)
      let overlap = 0
      for (const g of qBg) if (bg.has(g)) overlap++
      return { ...r, is_personal_experience: 0, overlap }
    })
    .filter((r) => r.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || a.item_id.localeCompare(b.item_id))
    .slice(0, limit)
}

export function recordRephrase(db, { rephrase_id, item_id, rephrased_text, producer = 'synthetic', refs = null, now = Date.now() }) {
  const item = db.prepare('SELECT item_id, content FROM items WHERE item_id = ?').get(item_id)
  assert.ok(item, `Item not found: ${item_id}`)
  const refList = refs ?? [item]
  const ov = copyOverlap(rephrased_text, refList)
  const fab = fabricatedExperienceSignals(rephrased_text)
  const accepted = !ov.copied && fab.length === 0 && normText(rephrased_text).length >= 5
  db.prepare(`
    INSERT INTO rephrases (
      rephrase_id, item_id, rephrased_text, producer, max_lcs, max_4gram_rate,
      copied_flag, fabricated_exp_json, accepted, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rephrase_id, item_id, normText(rephrased_text), producer,
    ov.maxLcs, ov.max4GramRate, ov.copied ? 1 : 0, JSON.stringify(fab), accepted ? 1 : 0, now
  )
  return { rephrase_id, item_id, ...ov, fabricated: fab, accepted }
}

export function recordFeedback(db, { feedback_id, target_type, target_id, verdict, issues = [], note = '', reviewer = 'local-check', now = Date.now() }) {
  db.prepare(`
    INSERT INTO feedback (feedback_id, target_type, target_id, verdict, issues_json, note, reviewer, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(feedback_id, target_type, target_id, verdict, JSON.stringify(issues), note, reviewer, now)
}

// Adapter for dsh-tieba-dive export format (strictly marks missing provenance as knowledge_only).
export function normalizeTiebaStyleExport(exported, { source_id = 'tieba-export' } = {}) {
  const out = []
  const bars = Array.isArray(exported?.bars) ? exported.bars : []
  let idx = 0
  for (const bar of bars) {
    const kw = String(bar?.kw ?? 'unknown')
    for (const s of (bar?.samples || [])) {
      idx++
      out.push({
        item_id: `${source_id}-${idx}`,
        source_id,
        kind: 'reply',
        external_id: s.external_id ?? null, // legacy style-lib lacks thread/post id
        parent_id: s.parent_id ?? null,
        root_post_id: s.root_post_id ?? null,
        floor_no: Number.isInteger(s.floor) ? s.floor : null,
        published_at: Number.isFinite(s.published_at) ? s.published_at : null,
        content: String(s.text ?? ''),
        likes: Number(s.likes ?? 0) || 0,
        topic_tags: [kw],
      })
    }
  }
  return out
}

// Adapter for envoy-dsh timestamped video segments.
export function normalizeEnvoySegments(material, { source_id = 'envoy-export' } = {}) {
  const mid = String(material?.material_id ?? 'unknown')
  const published = Number.isFinite(material?.published_at) ? material.published_at : null
  const segs = Array.isArray(material?.segments) ? material.segments : []
  return segs.map((seg, i) => ({
    item_id: `${source_id}-${mid}-${i + 1}`,
    source_id,
    kind: 'video_segment',
    external_id: `${mid}#seg${i + 1}`,
    root_post_id: `${source_id}-${mid}`,
    published_at: published,
    content: String(seg.transcript ?? ''),
    transcript_start_ms: Number(seg.start_ms ?? 0),
    transcript_end_ms: Number(seg.end_ms ?? 0),
    locator: seg.locator ?? `[${formatTimeMs(Number(seg.start_ms ?? 0))}-${formatTimeMs(Number(seg.end_ms ?? 0))}]`,
    topic_tags: Array.isArray(material?.tags) ? material.tags : [],
  }))
}

export function exportCorpusJsonl(db, outPath, { now = Date.now() } = {}) {
  const sources = db.prepare('SELECT * FROM sources ORDER BY source_id').all()
  const items = db.prepare('SELECT * FROM items ORDER BY item_id').all()
  const styles = db.prepare('SELECT * FROM style_samples ORDER BY sample_id').all()
  const rephrases = db.prepare('SELECT * FROM rephrases ORDER BY rephrase_id').all()
  const feedback = db.prepare('SELECT * FROM feedback ORDER BY feedback_id').all()
  const lines = [
    JSON.stringify({ record: 'manifest', schema_version: CORPUS_SCHEMA_VERSION, exported_at: now, counts: { sources: sources.length, items: items.length, styles: styles.length, rephrases: rephrases.length, feedback: feedback.length } }),
    ...sources.map((r) => JSON.stringify({ record: 'source', ...r })),
    ...items.map((r) => JSON.stringify({ record: 'item', ...r })),
    ...styles.map((r) => JSON.stringify({ record: 'style_sample', ...r })),
    ...rephrases.map((r) => JSON.stringify({ record: 'rephrase', ...r })),
    ...feedback.map((r) => JSON.stringify({ record: 'feedback', ...r })),
  ]
  const body = lines.join('\n') + '\n'
  const hash = sha256(body)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, body, 'utf8')
  db.prepare(`
    INSERT INTO exports (export_id, format_version, out_path, item_count, style_count, sha256, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(`exp_${now}_${hash.slice(0, 8)}`, CORPUS_SCHEMA_VERSION, outPath, items.length, styles.length, hash, now)
  return { outPath, itemCount: items.length, styleCount: styles.length, sha256: hash }
}
