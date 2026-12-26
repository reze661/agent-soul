// Synthetic expression candidate review. Uses a temporary SQLite file and
// owner-shaped source spans only. No model, QQ account, network or real data.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureMemorydSchema } from '../packages/core-memoryd/schema.mjs'
import {
  ensureMindSchema, upsertExpression, useExpression, reviewExpression,
  listExpressionReviews, getExpression,
} from '../packages/core-memoryd/mind.mjs'

const dir = mkdtempSync(join(tmpdir(), 'expression-review-'))
const db = new DatabaseSync(join(dir, 'memoryd.sqlite'))
const now = 1_735_000_000_000
try {
  ensureMemorydSchema(db)
  ensureMindSchema(db)
  const sourceId = Number(db.prepare(`INSERT INTO raw_messages
    (channel_id, channel, who, is_self, content, at, source)
    VALUES ('onebot:2:private:10','onebot','owner',0,?,?,?)`).run(
    '我喜欢用“轻轻的”来接梗', now, 'owner-span').lastInsertRowid)
  const candidate = upsertExpression(db, {
    content: '轻轻的', kind: 'style', situation: '朋友轻松接梗时',
    meaning: '语气柔和一点', example: '轻轻的就好', source: 'reflect',
    sourceMessageId: sourceId, sourceChannelId: 'onebot:2:private:10',
    sourceText: '轻轻的', status: 'candidate',
  }, now)
  assert.equal(candidate.ok, true)
  const id = candidate.expression.id
  assert.equal(useExpression(db, id, now + 1).error, 'not_active')
  assert.equal(getExpression(db, id).hits, 0)

  const approved = reviewExpression(db, id, { action: 'approve', reviewer: 'owner', note: '原话核对过' }, now + 2)
  assert.equal(approved.ok, true)
  assert.equal(approved.expression.status, 'active')
  assert.equal(useExpression(db, id, now + 3).ok, true)
  assert.equal(getExpression(db, id).hits, 1)
  const history = listExpressionReviews(db, id)
  assert.equal(history.length, 1)
  assert.deepEqual({ ...history[0] }, {
    id: history[0].id, expressionId: id, action: 'approve', fromStatus: 'candidate',
    toStatus: 'active', reviewer: 'owner', note: '原话核对过',
    sourceMessageId: sourceId, sourceChannelId: 'onebot:2:private:10',
    sourceText: '轻轻的', at: now + 2,
  })

  const retired = reviewExpression(db, id, { action: 'retire', reviewer: 'owner' }, now + 4)
  assert.equal(retired.expression.status, 'retired')
  assert.equal(useExpression(db, id, now + 5).error, 'not_active')
  assert.equal(reviewExpression(db, id, { action: 'retire', reviewer: 'owner' }, now + 6).already, true)
  assert.equal(reviewExpression(db, id, { action: 'approve', reviewer: 'owner' }).error, 'invalid_transition')

  const badSourceId = Number(db.prepare(`INSERT INTO raw_messages
    (channel_id, channel, who, is_self, content, at, source)
    VALUES ('onebot:2:private:10','onebot','owner',0,?,?,?)`).run(
    '旧说法仍在', now + 10, 'owner-span').lastInsertRowid)
  const bad = upsertExpression(db, { content: '旧说法', source: 'reflect', sourceMessageId: badSourceId,
    sourceChannelId: 'onebot:2:private:10', sourceText: '旧说法', status: 'candidate' }, now + 10)
  db.prepare("UPDATE raw_messages SET content='原话已经变了' WHERE id=?").run(badSourceId)
  assert.equal(reviewExpression(db, bad.expression.id, { action: 'approve', reviewer: 'owner' }).error, 'source_unverified')
  assert.equal(reviewExpression(db, bad.expression.id, { action: 'reject', reviewer: 'owner' }).ok, true)
  assert.equal(reviewExpression(db, bad.expression.id, { action: 'reject', reviewer: 'owner' }).already, true)
  assert.equal(useExpression(db, bad.expression.id).error, 'not_active')
  console.log('expression review tests passed')
} finally {
  db.close()
  rmSync(dir, { recursive: true, force: true })
}
