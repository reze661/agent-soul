// A notebook read never acquires a writer lease, initializes a schema or opens a legacy file.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { readAgenda, checkPlanAction } from './owner-agenda.mjs'
import { checkRetention } from './owner-retention.mjs'
import { ownerLocation } from './owner-writer.mjs'
import { validCorrectionContent } from './owner-correction.mjs'

const LIMIT = 200
const requiredTables = [
  'memories', 'memory_evidence', 'memory_tombstones', 'raw_messages',
  'owner_writer', 'owner_handoff', 'owner_processed', 'owner_artifact', 'owner_revoked',
]

function unavailable() {
  throw Error('owner notebook unavailable')
}

const nonempty = value => typeof value === 'string' && !!value.trim()

function checkAccess(c) {
  const preview = c?.ownerWriter === 'disabled' &&
    c.deliveryEnabled === false && c.allowReflection === false
  const live = c?.ownerWriter === 'agent-soul' &&
    c.deliveryEnabled === true && c.allowReflection === true
  if (!preview && !live) unavailable()

  if (c.enabled !== true || c.paused !== false || c.backfill !== false ||
      c.allowOwnerContext !== true || c.legacyWriterStopped !== true ||
      c.readOwnerStore !== true || c.notebook?.enabled !== true || c.notebook.readOwnerStore !== true ||
      !nonempty(c.handoffId) || !nonempty(c.sessionId) || !nonempty(c.revision) ||
      !Array.isArray(c.allowedPrivateUsers) || c.allowedPrivateUsers.length !== 1 ||
      c.allowedPrivateUsers[0] !== c.ownerId) unavailable()
}

function checkHandoff(db, binding, handoffId, impact) {
  const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
  const tables = impact ? [...requiredTables, 'open_loops', 'expressions', 'working_mind'] : requiredTables
  if (!tables.every(name => table.get(name))) unavailable()
  const handoff = db.prepare('SELECT id, binding, state FROM owner_handoff WHERE slot=1').get()
  const writer = db.prepare('SELECT binding FROM owner_writer WHERE slot=1').get()
  if (handoff?.state !== 'active' || handoff.id !== handoffId ||
      handoff.binding !== binding || writer?.binding !== binding) unavailable()
}

// The writer stores offsets in UTF-16 units. SQLite length() counts code points.
function completeQuote(text, end) {
  return Number(typeof text === 'string' && text.length >= 2 && text.length <= 240 &&
    text.length === end && !!text.trim() && text.isWellFormed())
}

// Both a mapped turn and a synthetic local fallback can have a full quote.
// Only the importer sees the original turn mapping. Bind its attestation to the
// new memory ID and the exact owner input, quote, timestamp and handoff.
export function factProof(binding, handoffId, id, text, at, source) {
  return createHash('sha256')
    .update(JSON.stringify([binding, handoffId, id, text, at, source]))
    .digest('hex')
}

const factsSql = `
  WITH single_evidence AS (
    SELECT memory_id, min(id) AS id FROM memory_evidence
    GROUP BY memory_id HAVING count(*) = 1
  ), links AS (
    SELECT kind, item, min(batch) AS batch, min(source) AS source
    FROM owner_artifact WHERE kind IN ('fact', 'quote')
    GROUP BY kind, item HAVING count(*) = 1
  )
  SELECT m.content AS text, r.at, m.id, m.legacy_id, m.created_at, m.t_from, m.evidence,
    e.id AS evidence_id, e.created_at AS evidence_at, r.id AS message_id,
    p.batch, p.input, p.output, p.session, p.at AS processed_at,
    CASE m.source_type WHEN 'migration' THEN 'migration' ELSE 'native' END AS source
  FROM single_evidence one
  JOIN memories m ON m.id = one.memory_id
  JOIN memory_evidence e ON e.id = one.id
  JOIN raw_messages r ON r.id = e.message_id
  JOIN links f ON f.kind = 'fact' AND f.item = m.id
  JOIN links q ON q.kind = 'quote' AND q.item = CAST(r.id AS TEXT)
    AND q.batch = f.batch AND q.source = f.source
  JOIN owner_processed p ON p.batch = f.batch AND p.input = f.source
  WHERE m.kind = 'fact'
    AND m.status = 'active' AND m.t_to IS NULL AND m.superseded_by IS NULL AND m.invalid_reason IS NULL
    AND m.character = $character AND m.owner_id = $owner AND m.owner_ref = $owner
    AND m.source_channel = 'onebot' AND m.source_channel_id = $channel AND m.channel_id = $channel
    AND m.visibility = 'private' AND typeof(m.created_at) = 'integer' AND m.created_at BETWEEN 1 AND $now
    AND (m.t_from IS NULL OR m.t_from <= $now)
    AND m.id NOT IN (SELECT memory_id FROM memory_tombstones WHERE memory_id IS NOT NULL)
    AND e.relation = 'quote' AND e.resolved = 1 AND e.start = 0
    AND r.channel = 'onebot' AND r.channel_id = $channel
    AND r.who = 'owner' AND r.is_self = 0 AND typeof(r.at) = 'integer' AND r.at BETWEEN 1 AND $now
    AND r.content = m.content AND instr(m.content, char(0)) = 0 AND complete_quote(m.content, e.end)
    AND (m.evidence IS NULL OR m.evidence = '' OR m.evidence = m.content)
    AND p.input <> p.output
    AND (
      (m.source_type = 'confirmed-owner' AND m.legacy_id IS NULL
        AND r.source = 'owner-span' AND p.session <> 'migration')
      OR
      (m.source_type = 'migration' AND r.source = 'migration-span' AND p.session = 'migration'
        AND p.at = r.at AND typeof(m.legacy_id) = 'integer' AND m.legacy_id BETWEEN 1 AND 9007199254740991
        AND m.legacy_id NOT IN (SELECT legacy_id FROM memory_tombstones WHERE legacy_id IS NOT NULL)
        AND m.legacy_id NOT IN (
          SELECT legacy_id FROM memories WHERE legacy_id IS NOT NULL AND status IN ('retired', 'forgotten')
        )
        AND EXISTS (
          SELECT 1 FROM owner_artifact proof
          WHERE proof.batch = f.batch AND proof.source = f.source AND proof.kind = 'fact-proof'
            AND proof.item = fact_proof(m.id, m.content, r.at, f.source)
        ))
    )
    AND NOT EXISTS (SELECT 1 FROM owner_revoked v WHERE v.key IN (p.input, p.output))
  ORDER BY r.at DESC, m.content, m.id
  LIMIT $limit
`

function readFacts(db, { identity, binding }, handoffId, now) {
  const { selfId, ownerId, ownerRef, character } = identity
  const options = { deterministic: true, directOnly: true }
  db.function('complete_quote', options, completeQuote)
  db.function('fact_proof', options, (id, text, at, source) =>
    factProof(binding, handoffId, id, text, at, source))
  return db.prepare(factsSql).all({
    $channel: ['onebot', selfId, 'private', ownerId].join(':'),
    $owner: ownerRef, $character: character, $now: now, $limit: LIMIT + 1,
  })
}

// Match owner-writer's forget -> revoke -> retire. Proof and review markers
// are metadata, not additional entities. Never follow a link outside this set,
// even when two inputs in the batch have the same timestamp or identical text.
const impactSql = `
  WITH affected AS (
    SELECT kind, item FROM owner_artifact
    WHERE batch = $batch AND (source = $input OR source IS NULL)
      AND kind IN ('fact', 'plan', 'quote', 'expression', 'mind')
  ), edges(child, child_id, parent, parent_id) AS (
    SELECT 'fact', memory_id, 'quote', CAST(message_id AS TEXT)
      FROM memory_evidence WHERE message_id IS NOT NULL
    UNION ALL SELECT 'plan', id, 'quote', CAST(source_message_id AS TEXT)
      FROM open_loops WHERE source_message_id IS NOT NULL
    UNION ALL SELECT 'plan', id, 'fact', source_memory_id
      FROM open_loops WHERE source_memory_id IS NOT NULL
    UNION ALL SELECT 'expression', id, 'quote', CAST(source_message_id AS TEXT)
      FROM expressions WHERE source_message_id IS NOT NULL
  ), conflicts AS (
    SELECT 1 FROM owner_processed WHERE output = $input OR input = $output
    UNION ALL
    SELECT 1 FROM owner_artifact a JOIN affected s USING (kind, item) WHERE a.batch <> $batch
    UNION ALL
    SELECT 1 FROM edges e
      LEFT JOIN affected c ON c.kind = e.child AND c.item = e.child_id
      LEFT JOIN affected p ON p.kind = e.parent AND p.item = e.parent_id
      WHERE (c.item IS NULL) <> (p.item IS NULL)
  )
  SELECT CASE
    WHEN a.kind = 'fact' AND m.character = $character AND m.owner_id = $owner AND m.owner_ref = $owner
      AND m.source_channel = 'onebot' AND m.source_channel_id = $channel AND m.channel_id = $channel
      AND m.visibility = 'private' AND m.source_type = $factSource THEN 'facts'
    WHEN a.kind = 'plan' AND p.source_channel_id = $channel AND p.source = $planSource
      AND (p.source_message_id IS NOT NULL OR p.source_memory_id IS NOT NULL)
      THEN CASE p.status WHEN 'open' THEN 'plans' WHEN 'closed' THEN 'closedPlans' END
    WHEN a.kind = 'quote' AND CAST(r.id AS TEXT) = a.item AND r.at = $at AND r.source = $quoteSource
      AND r.channel = 'onebot' AND r.channel_id = $channel AND r.who = 'owner' AND r.is_self = 0
      AND typeof(r.content) = 'text' AND r.content <> '' THEN 'quotes'
    WHEN a.kind = 'expression' AND x.source_channel_id = $channel AND x.source = 'reflect'
      AND x.source_message_id IS NOT NULL AND x.status = 'candidate' THEN 'expressions'
    WHEN a.kind = 'mind' AND CAST(w.id AS TEXT) = a.item AND w.prompt_version = 'owner-v1'
      AND w.created_at = $processedAt THEN 'minds'
  END AS category, count(*) AS n
  FROM affected a
  LEFT JOIN memories m ON a.kind = 'fact' AND m.id = a.item
  LEFT JOIN open_loops p ON a.kind = 'plan' AND p.id = a.item
  LEFT JOIN raw_messages r ON a.kind = 'quote' AND r.id = a.item
  LEFT JOIN expressions x ON a.kind = 'expression' AND x.id = a.item
  LEFT JOIN working_mind w ON a.kind = 'mind' AND w.id = a.item
  WHERE NOT EXISTS (SELECT 1 FROM conflicts)
  GROUP BY category
`

function impactFor(db, identity, rows, selected) {
  const { batch, input, output, source, at, processed_at } = selected
  const migrated = source === 'migration'
  const { selfId, ownerId, ownerRef, character } = identity
  const counts = { facts: 0, plans: 0, closedPlans: 0, quotes: 0, expressions: 0, minds: 0 }
  for (const { category, n } of db.prepare(impactSql).all({
    $batch: batch, $input: input, $output: output, $at: at, $processedAt: processed_at,
    $channel: ['onebot', selfId, 'private', ownerId].join(':'), $owner: ownerRef, $character: character,
    $factSource: migrated ? 'migration' : 'confirmed-owner',
    $planSource: migrated ? 'migration' : 'reflect', $quoteSource: migrated ? 'migration-span' : 'owner-span',
  })) {
    // A missing entity or an out-of-scope artifact has a NULL category.
    if (!Object.hasOwn(counts, category)) unavailable()
    counts[category] = n
  }
  const related = rows.filter(row => row !== selected && row.batch === batch && row.input === input)
    .map(row => row.ref)
  // Conflicting links suppress the entire aggregate, including the selected fact.
  if (counts.facts < related.length + 1 || counts.quotes < 1) unavailable()
  return { counts, related, unlisted: counts.facts > related.length + 1 }
}

// Recompute the source, affected records and lease in the same read transaction.
// Keep raw IDs, lease tokens and non-visible content inside the keyed snapshot.
function correctionSnapshot(db, c, now, secret, selected, impact) {
  const { counts, related, unlisted } = impact
  if (unlisted || counts.facts !== related.length + 1) unavailable()
  const { text, at, source, ref, batch, input } = selected
  const { token, until_ms } = db.prepare('SELECT token,until_ms FROM owner_writer WHERE slot=1').get()
  const lease = nonempty(token) && Number.isSafeInteger(until_ms) && until_ms > now ? token : null
  // This is an observation only. A future write must prove ownership again.
  const writerActive = c.ownerWriter === 'agent-soul' && lease !== null
  const mac = createHmac('sha256', secret)
  const bind = value => mac.update(JSON.stringify(value)).update('\0')
  bind(['owner-correction-snapshot-v1', selected, impact, c.ownerWriter, lease])
  const scope = 'batch=? AND (source=? OR source IS NULL)'
  for (const link of db.prepare('SELECT * FROM owner_artifact WHERE ' + scope + ' ORDER BY kind,item').iterate(batch, input))
    bind(['link', link])
  // Equal counts can mask a changed title, due time, evidence note or shared mood.
  // Only these fixed tables participate. No table name comes from the request.
  for (const [kind, table, expected] of [
    ['fact', 'memories', counts.facts], ['quote', 'raw_messages', counts.quotes],
    ['plan', 'open_loops', counts.plans + counts.closedPlans], ['expression', 'expressions', counts.expressions],
    ['mind', 'working_mind', counts.minds], ['fact', 'memory_evidence', counts.facts],
  ]) {
    const key = table === 'memory_evidence' ? 'memory_id' : 'id'
    const query = 'SELECT * FROM ' + table + ' WHERE ' + key +
      ' IN (SELECT item FROM owner_artifact WHERE ' + scope + ' AND kind=?) ORDER BY id'
    let seen = 0
    for (const row of db.prepare(query).iterate(batch, input, kind)) {
      bind([table, row])
      seen++
    }
    if (seen !== expected) unavailable()
  }
  for (const [kind,table,key] of [['fact','owner_corrections','memory_id'],['plan','owner_plan_reviews','plan_id']]) {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table)) continue
    const query='SELECT * FROM '+table+' WHERE '+key+' IN (SELECT item FROM owner_artifact WHERE '+scope+' AND kind=?) ORDER BY '+key
    for (const row of db.prepare(query).iterate(batch,input,kind)) bind([table,row])
  }
  return { selected: { text, at, source, ref }, impact: { schema: 1, ref, ...impact },
    snapshot: mac.digest('hex'), writerActive }
}

function notebookSelection(db, location, c, now, index) {
  // Check permission, the visible list and all affected rows in one snapshot.
  const { binding, identity } = location
  const impact = index && Object.hasOwn(index, 'ref')
  checkRetention(db,location.path)
  checkHandoff(db, binding, c.handoffId, impact || !!index?.agenda)
  if (index?.agenda) return readAgenda(db,location,c,now,index.secret)
  if (index?.request) return decisionSnapshot(db,location,c,now,index)
  const rows = readFacts(db, location, c.handoffId, now)
  const truncated = rows.length > LIMIT
  if (truncated) rows.pop()
  if (index) {
    // Look up revisions only for already visible, verified facts. Older stores
    // have no correction table until their first accepted manual correction.
    const corrections = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_corrections'").get()
      ? db.prepare('SELECT content,created_at,version FROM owner_corrections WHERE memory_id=?') : null
    for (const row of rows) {
      const revision = corrections?.get(row.id)
      if (revision) {
        if (revision.version !== 1 || !validCorrectionContent(revision.content) ||
            !Number.isSafeInteger(revision.created_at) || revision.created_at < row.created_at ||
            revision.created_at > now) unavailable()
        row.correction = { text: revision.content, at: revision.created_at }
      }
      row.ref = createHmac('sha256', index.secret)
        .update(JSON.stringify(['owner-notebook-v1', binding, c.handoffId, c.sessionId, c.revision, row]))
        .digest('hex')
    }
    if (impact) {
      const requested = Buffer.from(index.ref, 'hex')
      const selected = rows.find(row => timingSafeEqual(Buffer.from(row.ref, 'hex'), requested))
      if (!selected) unavailable()
      const result = impactFor(db, identity, rows, selected)
      if (!index.correction) {
        if (c.notebook.readPlans===true) result.agenda=readAgenda(db,location,c,now,index.secret,{source:selected})
        const known=result.counts.plans===0 || result.agenda?.plans.length===result.counts.plans
        if (c.notebook.allowForgetting===true && !result.unlisted && known) {
          const snap=correctionSnapshot(db,c,now,index.secret,selected,result)
          if (snap.writerActive) result.guard=snap.snapshot
        }
        if (index.forgetTarget) return {guard:result.guard,input:selected.input,batch:selected.batch}
        return result
      }
      const evidence = correctionSnapshot(db, c, now, index.secret, selected, result)
      if (!index.target) return evidence
      if (selected.correction) unavailable()
      return { memoryId: selected.id, evidence }
    }
  }
  const memories = rows.map(({ text, at, source, ref, correction }) => {
    if (!index) return { text, at, source }
    return index.corrections && correction ? { text, at, source, ref, correction } : { text, at, source, ref }
  })
  return { memories, truncated }
}

// Only the active writer receives the private ID, using its own locked connection.
// No second connection or gap between verifying the source and recording the edit.
export function correctionTarget(db, cfg, now, secret, ref) {
  const c = cfg?.channels?.onebot
  checkAccess(c)
  if (!db.isTransaction || !Number.isSafeInteger(now) || now <= 0 ||
      !Buffer.isBuffer(secret) || secret.length !== 32 || typeof ref !== 'string' ||
      !/^[a-f0-9]{64}$/.test(ref)) unavailable()
  return notebookSelection(db, ownerLocation(cfg), c, now, { secret, ref, correction: true, target: true })
}

function readNotebook(cfg, now, index) {
  let db
  try {
    if (!Number.isSafeInteger(now) || now <= 0) unavailable()
    const impact = index && Object.hasOwn(index, 'ref')
    if (index && (!Buffer.isBuffer(index.secret) || index.secret.length !== 32)) unavailable()
    if (impact && (typeof index.ref !== 'string' || !/^[a-f0-9]{64}$/.test(index.ref))) unavailable()
    const c = cfg?.channels?.onebot
    checkAccess(c)
    // ownerLocation validates both account IDs, their inequality and the absolute data directory.
    const location = ownerLocation(cfg)
    const { path, identity } = location
    if (!nonempty(identity.ownerRef) || !nonempty(identity.character) || !lstatSync(path).isFile()) unavailable()
    db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=80; BEGIN')
    return notebookSelection(db, location, c, now, index)
  } catch {
    unavailable()
  } finally {
    try { if (db?.isTransaction) db.exec('ROLLBACK') } catch {}
    try { db?.close() } catch {}
  }
}

export function readOwnerNotes(cfg, now = Date.now()) {
  return readNotebook(cfg, now)
}

export function readNotebookIndex(cfg, now, secret, corrections = false) {
  return readNotebook(cfg, now, { secret, corrections: corrections === true })
}

export function readCorrectionSnapshot(cfg, now, secret, ref) {
  return readNotebook(cfg, now, { secret, ref, correction: true })
}

export function readOwnerImpact(cfg, now, secret, ref) {
  return readNotebook(cfg, now, { secret, ref })
}

// The browser sees opaque handles. The keyed proof includes the active lease,
// host revision, decision and exact scope. No bearer token or row id leaves here.
function decisionSnapshot(db,location,c,now,index) {
  const {secret,ref,request}=index
  const {action,due,revision,guard,legacy}=request
  const writer=db.prepare('SELECT token,until_ms FROM owner_writer WHERE slot=1').get()
  if (c.ownerWriter!=='agent-soul' || !nonempty(writer.token) || writer.until_ms<=now ||
      !nonempty(revision) || !Array.isArray(legacy?.diary) || !Array.isArray(legacy?.people)) unavailable()
  let target
  if (action==='forget') {
    if (due!==null || c.notebook.allowForgetting!==true) unavailable()
    target=notebookSelection(db,location,c,now,{secret,ref,forgetTarget:true})
    if (!target.guard || target.guard!==guard) unavailable()
  } else {
    if (c.notebook.allowPlanReview!==true || guard!==ref) unavailable()
    const {info}=readAgenda(db,location,c,now,secret,{target:ref})
    checkPlanAction(info,action,due,now)
    target={info}
  }
  const digest=createHmac('sha256',secret).update(JSON.stringify([
    'owner-decision-v1',revision,location.binding,c.handoffId,c.sessionId,c.revision,writer.token,
    action,due,ref,guard,legacy.diary,legacy.people,c.notebook.legacyReviewSha256,
  ])).digest('hex')
  return index.target?{...target,digest}:{digest}
}
export function decisionTarget(db,cfg,now,request) {
  const c=cfg.channels.onebot
  checkAccess(c)
  if (!db.isTransaction || !Buffer.isBuffer(request.secret) || request.secret.length!==32 ||
      !Number.isSafeInteger(now) || now<=0 || !/^[a-f0-9]{64}$/.test(request.ref)) unavailable()
  return notebookSelection(db,ownerLocation(cfg),c,now,{secret:request.secret,ref:request.ref,request,target:true})
}
export function readDecisionSnapshot(cfg,now,request) {
  return readNotebook(cfg,now,{secret:request.secret,ref:request.ref,request})
}
export function readOwnerAgenda(cfg,now,secret) {
  return readNotebook(cfg,now,{secret,agenda:true})
}
