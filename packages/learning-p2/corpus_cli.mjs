// 99 · Unified CLI for the isolated P2 learning corpus.
// Modes:
//   --stats                          Print corpus counts by source & quality_status
//   --audit                          Check provenance coverage, privacy hits, personal-experience invariant
//   --import-jsonl <file>            Idempotent batch import from JSONL (requires registered/inline source metadata)
//   --import-envoy <file>            Import an envoy JSON material export as knowledge_only
//   --export <outPath>               Export full JSONL snapshot with SHA-256 manifest
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  exportCorpusJsonl,
  ingestItems,
  normalizeEnvoySegments,
  openCorpusDb,
  registerSource,
} from './corpus_pipeline.mjs'
import { loadConfig } from '../shared/config.mjs'

const args = process.argv.slice(2)
const argOf = (flag, fallback = null) => {
  const i = args.indexOf(flag)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const dbPath = resolve(argOf('--db', loadConfig().paths.corpusDb))
const db = openCorpusDb(dbPath)

try {
  if (args.includes('--stats')) {
    const bySource = db.prepare(`
      SELECT source_id, quality_status, count(*) c
      FROM items GROUP BY source_id, quality_status ORDER BY source_id, quality_status
    `).all()
    const totalItems = db.prepare('SELECT count(*) c FROM items').get().c
    const totalStyles = db.prepare('SELECT count(*) c FROM style_samples').get().c
    const totalRephrases = db.prepare('SELECT count(*) c FROM rephrases').get().c
    const totalFeedback = db.prepare('SELECT count(*) c FROM feedback').get().c
    const totalExports = db.prepare('SELECT count(*) c FROM exports').get().c
    console.log(JSON.stringify({ dbPath, totalItems, totalStyles, totalRephrases, totalFeedback, totalExports, bySource }, null, 2))
  } else if (args.includes('--audit')) {
    const expViolations = db.prepare('SELECT count(*) c FROM items WHERE is_personal_experience != 0').get().c
    const styleWithoutProv = db.prepare(`
      SELECT count(*) c FROM items
      WHERE quality_status = 'accepted_style' AND (external_id IS NULL OR published_at IS NULL OR source_id IS NULL)
    `).get().c
    const badStyleJoin = db.prepare(`
      SELECT count(*) c FROM style_samples s JOIN items i ON i.item_id = s.item_id
      WHERE i.quality_status != 'accepted_style'
    `).get().c
    const reasonRows = db.prepare("SELECT reject_reasons_json FROM items WHERE reject_reasons_json != '[]'").all()
    const reasons = {}
    for (const r of reasonRows) {
      for (const k of JSON.parse(r.reject_reasons_json)) reasons[k] = (reasons[k] ?? 0) + 1
    }
    const sources = db.prepare('SELECT source_id, platform, license_tag, allow_style FROM sources ORDER BY source_id').all()
    const byTone = db.prepare('SELECT tone_tier, trigger_policy, quality_status, count(*) c FROM items GROUP BY tone_tier, trigger_policy, quality_status ORDER BY tone_tier, quality_status').all()
    const ungatedSensitive = db.prepare(`
      SELECT count(*) c FROM items
      WHERE tone_tier IN ('clapback', 'edgy') AND trigger_policy = 'default'
    `).get().c
    const redlineLeaked = db.prepare(`
      SELECT count(*) c FROM items
      WHERE reject_reasons_json LIKE '%redline_hard%' AND quality_status != 'rejected'
    `).get().c
    const spamInStyle = db.prepare(`
      SELECT count(*) c FROM style_samples s JOIN items i ON i.item_id = s.item_id
      WHERE i.reject_reasons_json LIKE '%water_spam%' OR i.reject_reasons_json LIKE '%meme_spam_single%'
    `).get().c
    const ok = expViolations === 0 && styleWithoutProv === 0 && badStyleJoin === 0 && ungatedSensitive === 0 && redlineLeaked === 0 && spamInStyle === 0
    console.log(JSON.stringify({ ok, expViolations, styleWithoutProv, badStyleJoin, ungatedSensitive, redlineLeaked, spamInStyle, byTone, reasons, sources }, null, 2))
    assert.equal(ok, true, 'Corpus audit failed')
  } else if (argOf('--import-jsonl')) {
    const inPath = resolve(argOf('--import-jsonl'))
    const sourceId = argOf('--source-id', 'jsonl-import')
    const licenseTag = argOf('--license', 'public-authorized')
    const allowStyle = args.includes('--allow-style')
    registerSource(db, {
      source_id: sourceId,
      platform: argOf('--platform', 'jsonl'),
      title: argOf('--title', inPath),
      license_tag: licenseTag,
      collector: 'corpus_cli',
      allow_style: allowStyle,
    })
    const existingIds = new Set(db.prepare('SELECT item_id FROM items').all().map((r) => r.item_id))
    const rawLines = readFileSync(inPath, 'utf8').trim().split(/\r?\n/).filter(Boolean)
    const items = []
    for (let i = 0; i < rawLines.length; i++) {
      const r = JSON.parse(rawLines[i])
      const id = String(r.item_id ?? `${sourceId}-${i + 1}`)
      if (existingIds.has(id)) continue
      items.push({ ...r, item_id: id, source_id: r.source_id ?? sourceId })
    }
    const summary = ingestItems(db, items)
    console.log(JSON.stringify({ ok: true, importedFrom: inPath, skippedExisting: rawLines.length - items.length, summary }, null, 2))
  } else if (argOf('--import-envoy')) {
    const inPath = resolve(argOf('--import-envoy'))
    const sourceId = argOf('--source-id', 'envoy-import')
    registerSource(db, {
      source_id: sourceId,
      platform: 'envoy',
      title: argOf('--title', inPath),
      license_tag: argOf('--license', 'public-authorized'),
      collector: 'envoy-dsh',
      allow_style: false,
    })
    const material = JSON.parse(readFileSync(inPath, 'utf8'))
    const segs = normalizeEnvoySegments(material, { source_id: sourceId })
    const existingIds = new Set(db.prepare('SELECT item_id FROM items').all().map((r) => r.item_id))
    const fresh = segs.filter((x) => !existingIds.has(x.item_id))
    const summary = ingestItems(db, fresh)
    console.log(JSON.stringify({ ok: true, importedFrom: inPath, skippedExisting: segs.length - fresh.length, summary }, null, 2))
  } else if (argOf('--export')) {
    const outPath = resolve(argOf('--export'))
    const res = exportCorpusJsonl(db, outPath)
    console.log(JSON.stringify({ ok: true, ...res }, null, 2))
  } else {
    console.error('Usage: node tools/learning/corpus_cli.mjs --stats | --audit | --import-jsonl <f> | --import-envoy <f> | --export <f>')
    process.exitCode = 1
  }
} finally {
  db.close()
}
