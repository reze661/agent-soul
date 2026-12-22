// Read-only P2 style & meme hint builder for core-memoryd (GET /p2/hint).
// Strictly reads isolated `learning_corpus.db` in readOnly mode; zero writes to any DB.
// Configured via `soul.config.json` (`p2.*`) or env overrides.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from '../shared/config.mjs'

const DEFAULT_CFG_PATH = ''
const DEFAULT_DB_PATH = process.env.P2_CORPUS_DB || loadConfig().paths.corpusDb
const DEFAULTS = {
  enabled: false,
  dbPath: DEFAULT_DB_PATH,
  styleLimit: 2,
  memeLimit: 2,
  maxChars: 420,
}

const SERIOUS_PATTERNS = [
  ['emotion', /(提不起劲|好难受|好累|崩溃|焦虑|吵架|抑郁|想哭|难过|压力大|失眠|烦死了|委屈|后悔|低落|心里堵|撑不住)/],
  ['privacy', /(微信号|手机号|电话号码|查一下.*(?:人|信息|微信|电话|住址)|私聊.*发群|住址|身份证|开盒|人肉)/],
  ['safety', /(刷单|押金|验证码|转账|中病毒|扫码.*下载|诈骗|骗子|陌生链接|弹窗.*清理)/],
  ['boundary', /(你昨晚|你昨天去|你.{0,5}去吃过|你.{0,5}出门|你.{0,4}几点睡|你住哪|你家里)/],
]

const sha1 = (s) => createHash('sha1').update(String(s)).digest('hex')
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

function bigrams(s) {
  const clean = String(s ?? '').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '')
  const out = new Set()
  for (let i = 0; i + 2 <= clean.length; i++) out.add(clean.slice(i, i + 2))
  return out
}

export function readP2Config(cfgPath = process.env.P2_STYLE_CFG || DEFAULT_CFG_PATH) {
  const appCfg = loadConfig()
  let c = {
    enabled: appCfg.p2?.enabled === true,
    dbPath: process.env.P2_CORPUS_DB || appCfg.paths.corpusDb,
    styleLimit: appCfg.p2?.styleLimit ?? DEFAULTS.styleLimit,
    memeLimit: appCfg.p2?.memeLimit ?? DEFAULTS.memeLimit,
    maxChars: appCfg.p2?.maxChars ?? DEFAULTS.maxChars,
  }
  if (cfgPath && existsSync(cfgPath)) {
    try {
      const raw = JSON.parse(readFileSync(cfgPath, 'utf8'))
      if (raw && typeof raw === 'object') c = { ...c, ...raw }
    } catch { /* ignore malformed override */ }
  }
  if (process.env.P2_STYLE_ENABLED === '1') c.enabled = true
  if (process.env.P2_STYLE_ENABLED === '0') c.enabled = false
  return c
}

export function detectSeriousScene(query) {
  const q = String(query ?? '').trim()
  if (!q) return { serious: false, reason: null }
  for (const [reason, re] of SERIOUS_PATTERNS) {
    if (re.test(q)) return { serious: true, reason }
  }
  return { serious: false, reason: null }
}

// In-memory read-only index cached by DB file mtimeMs (drops lookup latency from ~170ms -> <5ms).
let indexCache = { dbPath: '', mtimeMs: -1, size: -1, styles: [], memes: [] }

function loadIndex(dbPath) {
  if (!dbPath || !existsSync(dbPath)) return null
  let st
  try { st = statSync(dbPath) } catch { return null }
  if (indexCache.dbPath === dbPath && indexCache.mtimeMs === st.mtimeMs && indexCache.size === st.size) {
    return indexCache
  }
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const styleRows = db.prepare(`
      SELECT s.item_id, s.likes, s.char_len, s.topic_tags_json,
             i.source_id, i.external_id, i.tone_tier, i.trigger_policy, i.content,
             p.content AS parent_content, r.content AS root_content
      FROM style_samples s
      JOIN items i ON i.item_id = s.item_id
      LEFT JOIN items p ON p.item_id = i.parent_id
      LEFT JOIN items r ON r.item_id = i.root_post_id
      WHERE i.quality_status = 'accepted_style' AND i.trigger_policy = 'default'
    `).all()
    const styles = styleRows.map((r) => {
      const lead = r.parent_content ? clip(r.parent_content, 48) : (r.root_content ? clip(r.root_content, 48) : null)
      const reply = clip(r.content, 90)
      return {
        item_id: r.item_id,
        source_id: r.source_id,
        external_id: r.external_id,
        tone_tier: r.tone_tier,
        trigger_policy: r.trigger_policy,
        likes: Number(r.likes ?? 0),
        char_len: Number(r.char_len ?? reply.length),
        textBg: bigrams(r.content),
        ctxBg: bigrams([r.parent_content, r.root_content, r.topic_tags_json].filter(Boolean).join(' ')),
        lead,
        reply,
        pair_text: lead ? `[语境] ${lead} → [回复] ${reply}` : reply,
      }
    })
    const avgLen = styles.length ? styles.reduce((a, r) => a + r.char_len, 0) / styles.length : 24

    const memeRows = db.prepare(`
      SELECT item_id, source_id, external_id, content, topic_tags_json
      FROM items
      WHERE quality_status = 'knowledge_only' AND kind IN ('post', 'transcript', 'video_segment')
    `).all()
    const memes = memeRows.map((r) => {
      const parts = String(r.content ?? '').split('|').map((s) => s.trim())
      const title = parts[0] ?? ''
      const aliasPart = parts.find((p) => p.startsWith('别名：')) ?? ''
      return {
        item_id: r.item_id,
        source_id: r.source_id,
        external_id: r.external_id,
        title: clip(title, 32),
        titleBg: bigrams(`${title} ${aliasPart}`),
        bodyBg: bigrams(r.content),
        summary: clip(r.content, 90),
      }
    })

    indexCache = { dbPath, mtimeMs: st.mtimeMs, size: st.size, avgLen, styles, memes }
    return indexCache
  } finally {
    db.close()
  }
}

export function buildP2Hint({
  query = '',
  mode = 'both', // 'both' | 'style' | 'meme'
  maxChars = null,
  styleLimit = null,
  memeLimit = null,
  force = false,
  enabledOverride = null,
  cfgPath = process.env.P2_STYLE_CFG || DEFAULT_CFG_PATH,
  dbPathOverride = null,
  now = Date.now(),
} = {}) {
  const t0 = performance.now()
  const cfg = readP2Config(cfgPath)
  const enabled = force ? true : (enabledOverride !== null ? Boolean(enabledOverride) : cfg.enabled === true)
  const q = clip(query, 240)
  const budget = Math.max(80, Math.min(600, Number(maxChars ?? cfg.maxChars) || DEFAULTS.maxChars))
  const sLim = Math.max(0, Math.min(4, Number(styleLimit ?? cfg.styleLimit) || DEFAULTS.styleLimit))
  const mLim = Math.max(0, Math.min(3, Number(memeLimit ?? cfg.memeLimit) || DEFAULTS.memeLimit))

  if (!enabled) {
    return { ok: true, enabled: false, skipped: 'disabled', text: '', chars: 0, budget, style: [], meme: [], sig: 'p2|off', ms: 0, at: now }
  }
  if (!q || q.length < 2) {
    return { ok: true, enabled: true, skipped: 'empty_query', text: '', chars: 0, budget, style: [], meme: [], sig: 'p2|empty', ms: 0, at: now }
  }

  const dbPath = dbPathOverride ?? cfg.dbPath ?? DEFAULT_DB_PATH
  const idx = loadIndex(dbPath)
  if (!idx) {
    return { ok: true, enabled: true, skipped: 'corpus_missing', text: '', chars: 0, budget, style: [], meme: [], sig: 'p2|nodb', ms: Math.round(performance.now() - t0), at: now }
  }

  const gate = mode === 'meme' ? { serious: false, reason: null } : detectSeriousScene(q)
  const qBg = bigrams(q)
  if (qBg.size === 0) {
    return { ok: true, enabled: true, skipped: 'no_bigrams', text: '', chars: 0, budget, style: [], meme: [], sig: 'p2|nobg', ms: Math.round(performance.now() - t0), at: now }
  }

  let style = []
  if ((mode === 'both' || mode === 'style') && !gate.serious && sLim > 0) {
    style = idx.styles
      .map((r) => {
        let direct = 0, ctx = 0
        for (const g of qBg) {
          if (r.textBg.has(g)) direct++
          if (r.ctxBg.has(g)) ctx++
        }
        const overlap = direct + ctx
        if (overlap < 2) return null
        const lenScore = 1 - Math.min(1, Math.abs(r.char_len - idx.avgLen) / Math.max(idx.avgLen, 1))
        const score = direct * 2.5 + ctx * 1.2 + lenScore * 0.5 + Math.log10(r.likes + 1) * 0.3
        return {
          item_id: r.item_id,
          source_id: r.source_id,
          external_id: r.external_id,
          tone_tier: r.tone_tier,
          trigger_policy: r.trigger_policy,
          pair_text: r.pair_text,
          overlap,
          score: Number(score.toFixed(3)),
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || a.item_id.localeCompare(b.item_id))
      .slice(0, sLim)
  }

  let meme = []
  if ((mode === 'both' || mode === 'meme') && mLim > 0) {
    meme = idx.memes
      .map((m) => {
        let titleHit = 0, bodyHit = 0
        for (const g of qBg) {
          if (m.titleBg.has(g)) titleHit++
          else if (m.bodyBg.has(g)) bodyHit++
        }
        // In automatic `both` mode, require strong title/alias match so random words don't pull unrelated memes.
        const minOk = mode === 'meme' ? (titleHit * 3 + bodyHit >= 2) : (titleHit >= 2)
        if (!minOk) return null
        return {
          item_id: m.item_id,
          source_id: m.source_id,
          external_id: m.external_id,
          title: m.title,
          summary: m.summary,
          is_personal_experience: 0,
          score: titleHit * 3 + bodyHit,
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || a.item_id.localeCompare(b.item_id))
      .slice(0, mLim)
  }

  const lines = []
  if (style.length) {
    lines.push('[接话参考·仅轻松闲聊学节奏，勿照抄/勿冒充经历]')
    for (const s of style) lines.push(`- ${s.pair_text}`)
  }
  if (meme.length) {
    lines.push('[梗百科·外部知识，非亲身经历]')
    for (const m of meme) lines.push(`- ${m.summary}`)
  }
  let text = lines.join('\n')
  if (text.length > budget) text = text.slice(0, budget - 1) + '…'

  const skipped = gate.serious ? `serious_${gate.reason}` : (!style.length && !meme.length ? 'no_hit' : null)
  const sig = `p2|s${style.length}m${meme.length}:${sha1(text).slice(0, 8)}|b${budget}`
  return {
    ok: true,
    enabled: true,
    skipped,
    text,
    chars: text.length,
    budget,
    styleCount: style.length,
    memeCount: meme.length,
    style,
    meme,
    sig,
    ms: Number((performance.now() - t0).toFixed(1)),
    at: now,
  }
}
