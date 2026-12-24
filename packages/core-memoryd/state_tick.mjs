// Standalone id-cursor state ticker (consumes raw_messages strictly by monotonic id — zero missed late messages).
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { loadConfig } from '../shared/config.mjs'
import { ensureMemorydSchema } from './schema.mjs'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const decay = (cur, base, halfLifeMs, dtMs) => base + (cur - base) * Math.pow(0.5, dtMs / halfLifeMs)

export function advanceAffect(state, msgs, now, tzOffsetH = 8) {
  const elapsed = now - state.ts
  const h = (((now / 3_600_000) + tzOffsetH) % 24 + 24) % 24
  const asleep = h >= 23.5 || h < 7.5
  let { energy, valence, arousal, social, curiosity, tension } = state
  let lastInboundAt = Number.isFinite(Number(state.last_inbound_at)) ? Number(state.last_inbound_at) : null

  const dtH = elapsed / 3_600_000
  valence = decay(valence, 0.1, 2 * 3_600_000, elapsed)
  arousal = decay(arousal, 0.3, 40 * 60_000, elapsed)
  energy = asleep ? clamp(energy + 0.35 * dtH, 0, 1) : clamp(energy - 0.06 * dtH, 0, 1)
  social = clamp(social + 0.09 * (1 - social) * dtH, 0, 0.98)
  curiosity = clamp(decay(curiosity, 0.35, 3 * 3_600_000, elapsed) + 0.02 * dtH, 0, 1)

  for (const m of msgs) {
    if (m.is_self) {
      tension = clamp(tension - 0.6, 0, 1)
    } else {
      const gap = lastInboundAt !== null ? m.at - lastInboundAt : 60 * 60_000
      if (gap > 30 * 60_000) {
        social = clamp(social - 0.35, 0.12, 0.98)
        arousal = clamp(arousal + 0.12, 0, 1)
        valence = clamp(valence + 0.02, -1, 1)
      } else {
        arousal = clamp(arousal + 0.02, 0, 1)
      }
      lastInboundAt = lastInboundAt !== null ? Math.max(lastInboundAt, m.at) : m.at
    }
  }

  return { energy, valence, arousal, social, curiosity, tension, lastInboundAt, last_inbound_at:lastInboundAt, ts:now }
}

export function runStateTick(db, { now = Date.now(), tzOffsetH = 8, minElapsedMs = 30_000 } = {}) {
  const state = db.prepare('SELECT * FROM affect_state WHERE id=1').get()
  if (!state) return { skipped: true, reason: 'no_state' }
  const elapsed = now - state.ts
  if (elapsed < minElapsedMs) return { skipped: true, reason: 'elapsed' }

  const curRow = db.prepare('SELECT last_raw_id FROM state_tick_cursor WHERE id=1').get()
  const lastRawId = curRow ? Number(curRow.last_raw_id) : 0
  const msgs = db.prepare('SELECT id, is_self, at FROM raw_messages WHERE id > ? AND at <= ? ORDER BY at ASC, id ASC').all(lastRawId, now)
  const nextRawId = msgs.reduce((m, r) => Math.max(m, Number(r.id)), lastRawId)

  const { energy, valence, arousal, social, curiosity, tension, lastInboundAt } = advanceAffect(state, msgs, now, tzOffsetH)

  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(`INSERT OR REPLACE INTO affect_state (id, ts, energy, valence, arousal, social, curiosity, tension, focus, last_inbound_at, updated_at)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
      .run(now, +energy.toFixed(3), +valence.toFixed(3), +arousal.toFixed(3), +social.toFixed(3), +curiosity.toFixed(3), +tension.toFixed(3), lastInboundAt, now)
    db.prepare('INSERT OR REPLACE INTO affect_log (ts, energy, valence, arousal, social, curiosity, tension, note) VALUES (?,?,?,?,?,?,?,?)')
      .run(now, +energy.toFixed(3), +valence.toFixed(3), +arousal.toFixed(3), +social.toFixed(3), +curiosity.toFixed(3), +tension.toFixed(3), msgs.length ? `msgs:${msgs.length}` : null)
    db.prepare('INSERT OR REPLACE INTO state_tick_cursor (id, last_raw_id, updated_at) VALUES (1, ?, ?)').run(nextRawId, now)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return { skipped: false, processedMsgs: msgs.length, lastRawIdBefore: lastRawId, lastRawIdAfter: nextRawId }
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const cfg = loadConfig()
  const db = new DatabaseSync(cfg.paths.memorydDb)
  ensureMemorydSchema(db, cfg.persona)
  const tick = () => runStateTick(db, { tzOffsetH: cfg.persona?.timezoneOffsetHours ?? 8 })
  tick()
  if (!process.argv.includes('--once')) {
    setInterval(tick, Number(process.env.TICK_MS || 5 * 60_000))
    console.log('agent-soul state-tick running (every 5 min)')
  }
}
