// Read-only compatibility with a single, explicitly bound owner store.
// Never initialize a schema, query raw chat history as a session, or update recall counters.
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { dirname, isAbsolute } from 'node:path'

import { eligiblePlans, heldPlanFacts } from './owner-agenda.mjs'
import { checkRetention } from './owner-retention.mjs'
import { rank, unsafe } from './owner-match.mjs'
import { reviewState } from './owner-plan-proof.mjs'
import { validCorrectionContent } from './owner-correction.mjs'

const privateId = n => typeof n === 'string' && /^[1-9]\d{0,15}$/.test(n) && Number.isSafeInteger(Number(n))

export function openOwnerStore({ path, selfId, ownerId, character, ownerRef, format, handoff=null }) {
  if (!isAbsolute(path) || !privateId(selfId) || !privateId(ownerId) || ownerId === selfId ||
      !character?.trim() || !ownerRef?.trim() || !['native','scoped-v2'].includes(format)) throw Error('invalid owner store')
  const native = format === 'native'
  const source = native ? 'onebot' : 'qq'
  const channel = native ? ['onebot',selfId,'private',ownerId].join(':') : 'private:' + ownerId
  const prefix = native ? '' : 'v2_' + createHash('sha256').update('qq/v2/' + channel).digest('hex').slice(0,32) + '_'
  const db = new DatabaseSync(path, {readOnly:true, allowExtension:false})
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=80')
    // Only the embedded, dedicated reader supplies this binding. A staged,
    // rolled back or unrelated DB must never become a read-only shortcut.
    const authorizedFor = scope => {
      if (native) {
        try {checkRetention(db,path)} catch {return false}
      }
      if (!scope) return true
      try {
        const owner = db.prepare('SELECT binding FROM owner_writer WHERE slot=1').get()
        if (!native || !scope.binding || owner?.binding!==scope.binding) return false
        if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_handoff'").get()) return scope.id===''
        const row = db.prepare('SELECT binding,id,state FROM owner_handoff WHERE slot=1').get()
        return !!scope.id && row?.binding===scope.binding && row.id===scope.id && row.state==='active'
      } catch { return false }
    }
    const authorized=()=>authorizedFor(handoff)
    if (!authorized()) throw Error('owner handoff not active')
    const version = db.prepare('PRAGMA data_version')
    const stable = () => version.get().data_version
    const active = [
      "m.status='active' AND m.t_to IS NULL AND m.superseded_by IS NULL AND m.invalid_reason IS NULL",
      "m.visibility IN ('private','normal') AND m.character=$character AND m.source_channel=$source",
      "m.source_channel_id=$channel AND m.created_at<=$now AND (m.t_from IS NULL OR m.t_from<=$now)",
      native ? "m.owner_id=$owner AND (m.owner_ref IS NULL OR m.owner_ref=$owner) AND (m.channel_id IS NULL OR m.channel_id=$channel)" : "m.owner_ref=$owner",
      '(m.legacy_id IS NULL OR m.legacy_id NOT IN (SELECT legacy_id FROM memory_tombstones WHERE legacy_id IS NOT NULL))',
      'm.id NOT IN (SELECT memory_id FROM memory_tombstones WHERE memory_id IS NOT NULL)',
      "(m.legacy_id IS NULL OR m.legacy_id NOT IN (SELECT legacy_id FROM memories WHERE legacy_id IS NOT NULL AND status IN ('retired','forgotten')))",
    ].join(' AND ')
    // Do not take a recency slice before matching. SQLite provides a cursor
    // and the ranker only keeps the best distinct results. A missing or foreign
    // quoted source must never turn into a weaker, still readable substitute.
    // Legacy offsets use UTF-16, whereas SQLite length() counts code points.
    db.function('owner_span',{deterministic:true,directOnly:true},(text,start,end)=>{
      if (typeof text!=='string' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
          start<0 || end>text.length || end-start<2 || end-start>900) return null
      const value=text.slice(start,end)
      return value.trim() && value.isWellFormed() ? value : null
    })
    const evidence = [
      'WITH evidence AS (SELECT e.memory_id,',
      "max(CASE WHEN e.relation='derived' AND e.resolved=0 AND e.message_id IS NULL THEN 1 WHEN e.relation='quote' AND m.content!=owner_span(r.content,e.start,e.end) THEN 1 ELSE 0 END) AS weak,",
      "min(CASE WHEN e.relation='derived' AND e.resolved=0 AND e.message_id IS NULL THEN 1",
      "WHEN e.relation='quote' AND e.resolved=1 AND r.id IS NOT NULL AND r.at<=$now",
      "AND r.channel=$source AND r.channel_id=$channel AND r.is_self=0 AND length(trim(r.content))>0",
      "AND owner_span(r.content,e.start,e.end) IS NOT NULL AND (m.evidence IS NULL OR m.evidence='' OR m.evidence=owner_span(r.content,e.start,e.end)) THEN 1 ELSE 0 END) AS ok",
      // Legacy stores may lack an index on memory_evidence.memory_id.
      // Keep evidence on the outside so each quote looks up its fact by id,
      // instead of scanning the entire evidence table once per matching fact.
      'FROM memory_evidence e CROSS JOIN memories m LEFT JOIN raw_messages r ON r.id=e.message_id',
      'WHERE m.id=e.memory_id AND '+active+' GROUP BY e.memory_id)',
    ].join(' ')
    const verified = native ?
      "(m.source_type NOT IN ('migration','confirmed-owner') OR e.ok=1) AND (m.source_type!='confirmed-owner' OR e.weak=0)" : "1"
    const hasCorrections = native && !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_corrections'").get()
    const correctionJoin = hasCorrections
      ? ' LEFT JOIN owner_corrections oc ON oc.memory_id=m.id'
      : ''
    const correctionText = hasCorrections ? 'coalesce(oc.content,m.content)' : 'm.content'
    const correctionColumn = hasCorrections
      ? ',oc.memory_id AS correction_id,oc.content AS correction_text,oc.version AS correction_version,oc.created_at AS correction_at'
      : ',NULL AS correction_id,NULL AS correction_text,NULL AS correction_version,NULL AS correction_at'
    const facts = db.prepare([evidence,
      `SELECT m.id,${correctionText} AS text,m.created_at AS at,`,
      `coalesce(e.weak,${native?0:1}) AS weak${correctionColumn}`,
      'FROM memories m LEFT JOIN evidence e ON e.memory_id=m.id'+correctionJoin+' WHERE '+active,
      'AND coalesce(e.ok,1)=1 AND '+verified,
      'AND length('+correctionText+') BETWEEN 2 AND 240',
    ].join(' '))
    const base = [
      'SELECT p.id,p.title AS text,p.due_at AS due,coalesce(p.last_touched_at,p.updated_at,p.created_at) AS at',
      'FROM '+prefix+'open_loops p',
      "WHERE p.status='open' AND p.closed_at IS NULL AND p.source_channel_id=$channel AND p.created_at<=$now",
      'AND (p.source_memory_id IS NULL OR EXISTS (SELECT 1 FROM memories m LEFT JOIN evidence e ON e.memory_id=m.id WHERE m.id=p.source_memory_id AND '+active+' AND coalesce(e.ok,1)=1 AND '+verified+'))',
      'AND (p.source_message_id IS NULL OR EXISTS (SELECT 1 FROM raw_messages r WHERE r.id=p.source_message_id',
      'AND r.channel=$source AND r.channel_id=$channel AND r.is_self=0 AND r.at<=$now',
      'AND (p.quote IS NULL OR (length(trim(p.quote))>=2 AND instr(r.content,p.quote)>0))))',
      "AND (p.source_memory_id IS NOT NULL OR p.source_message_id IS NOT NULL OR p.source='manual')",
    ].join(' ')
    const topics=db.prepare(evidence+' '+base+' AND coalesce(p.last_touched_at,p.updated_at,p.created_at)>$now-1209600000')
    const hasReviews=native && !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_plan_reviews'").get()
    const moved=hasReviews ? " OR EXISTS (SELECT 1 FROM owner_plan_reviews pr WHERE pr.plan_id=p.id AND pr.decision='move')" : ''
    const dueRows=native && db.prepare(evidence+' '+base+
      " AND p.kind='followup' AND (p.due_at BETWEEN $now-43200000 AND $now"+moved+") AND p.created_at<=p.due_at"+
      " AND p.title=p.quote AND p.source IN ('migration','reflect') AND EXISTS ("+
      "SELECT 1 FROM raw_messages r WHERE r.id=p.source_message_id AND r.at<=p.due_at AND r.content=p.quote"+
      " AND ((p.source='reflect' AND r.source='owner-span') OR (p.source='migration' AND r.source='migration-span')))"+
      ' ORDER BY p.due_at,p.id')
    const origin=native && db.prepare('SELECT source FROM open_loops WHERE id=?')
    const identity={selfId,ownerId,ownerRef,character}
    const inputBinding=createHash('sha256').update(JSON.stringify(identity)).digest('hex')
    // A standalone reader can also point to an unmigrated dedicated store.
    // No host grant means a migration can never be selected this way.
    const dedicated=native && !handoff && !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='owner_writer'").get()
    const inputScope=handoff ?? (dedicated ? {binding:inputBinding,id:''} : null)
    return Object.freeze({
      authorized,
      // Use the same canonical input key as transfer() and openWriter(). A
      // pending assertion already has a confirmed delivery, even before its
      // reflection commits. A bot's output ID alone is not an owner input.
      seenInput(key) {
        const parts=JSON.parse(key)
        if (!native || typeof parts?.[3]!=='string' ||
            !/^-?[1-9]\d{0,18}$/.test(parts[3]) || key!==JSON.stringify([selfId,'private',ownerId,parts[3]]))
          throw Error('unbound owner input')
        if (!inputScope) return false // ordinary memoryd schema has no owner ledger
        const digest=createHash('sha256').update(inputBinding+'\0'+key).digest('hex')
        db.exec('BEGIN')
        try {
          if (inputScope.binding!==inputBinding || !authorizedFor(inputScope)) throw Error('inactive handoff')
          return !!db.prepare(`SELECT 1 FROM owner_processed WHERE input=?
            UNION ALL SELECT 1 FROM owner_revoked WHERE key=?
            UNION ALL SELECT 1 FROM owner_pending WHERE input=? LIMIT 1`).get(digest,digest,digest)
        } finally { db.exec('ROLLBACK') }
      },
      due(binding, now) {
        if (!native || binding.selfId!==selfId || binding.ownerId!==ownerId || !Number.isSafeInteger(now))return []
        const params={ $owner:ownerRef, $source:source, $channel:channel, $character:character, $now:now }
        const result=[]
        db.exec('BEGIN')
        try {
          if (!authorized()) return []
          const eligible=eligiblePlans(db,identity,handoff,now)
          for (const original of dueRows.iterate(params)) {
            const row=eligible(original)
            if (!row || !Number.isSafeInteger(row.due) || row.due>now || now-row.due>43200000) continue
            if (!Number.isSafeInteger(row.due) || !Number.isSafeInteger(row.at) || row.at>now ||
                typeof row.text!=='string' || unsafe.test(row.text)) continue
            if (origin.get(row.id).source==='reflect') result.push(row)
            else if (handoff?.id && binding.ownerWriter==='agent-soul' && binding.legacyWriterStopped===true &&
                binding.readOwnerStore===true && binding.initiative?.plans===true && binding.initiative.reviewedPlans===true) {
              const reviewed=reviewState(db,row.id,handoff,identity,binding,now,dirname(path))
              if (reviewed?.approval) result.push({...row,approval:reviewed.approval})
            }
          }
          return result
        } finally { db.exec('ROLLBACK') }
      },
      read(binding, query, now) {
        if (binding.selfId !== selfId || binding.ownerId !== ownerId || !Number.isSafeInteger(now)) throw Error('binding mismatch')
        const params = { $owner:ownerRef, $source:source, $channel:channel, $character:character, $now:now }
        // A shared DB can change for unrelated reasons. Recheck the selected
        // records on a commit instead of discarding every pending conversation.
        function select() {
          const revision = stable()
          db.exec('BEGIN')
          try {
            if (!authorized()) throw Error('inactive handoff')
            function* correctedFacts() {
              const held=native && heldPlanFacts(db,identity,handoff,now)
              for (const row of facts.iterate(params)) {
                if (held && held.has(row.id)) continue
                if (row.correction_id!==null) {
                  if (row.correction_version!==1 || !validCorrectionContent(row.correction_text) ||
                      !Number.isSafeInteger(row.correction_at) || row.correction_at<row.at || row.correction_at>now) continue
                  row.text=row.correction_text
                  row.weak=1
                  row.corrected=true
                }
                delete row.correction_id
                delete row.correction_text
                delete row.correction_version
                delete row.correction_at
                yield row
              }
            }
            const matches = rank(correctedFacts(), query, false, now)
            function* activePlans() {
              const eligible=native?eligiblePlans(db,identity,handoff,now):row=>row
              for (const row of topics.iterate(params)) {
                const candidate=eligible(row)
                if (candidate) yield candidate
              }
            }
            const pending = rank(activePlans(), query, true, now)
            const fingerprint = createHash('sha256').update(JSON.stringify([matches,pending])).digest('hex')
            return { revision, fingerprint, uncertain:matches.flatMap((r,i)=>r.weak?[i]:[]), selected:[...matches,...pending].map(r=>JSON.stringify(r)), memories:matches.map(r=>r.text), plans:pending.map(r=>r.text) }
          } finally { db.exec('ROLLBACK') }
        }
        const initial = select()
        let revision = initial.revision, expired = false
        const valid = () => {
          if (expired) return false
          try {
            if (stable() === revision) return authorized()
            const current = select()
            if (current.fingerprint === initial.fingerprint && current.revision === stable()) {
              revision = current.revision
              return true
            }
          } catch { /* unavailable store invalidates all dependent results */ }
          expired = true
          return false
        }
        // After delivery, acquiring an additional fact need not erase history.
        // Losing or replacing a cited row must still invalidate it.
        let retainedVersion=initial.revision, lost=false
        const retained=()=>{
          if(lost)return false
          try {
            if(stable()===retainedVersion)return authorized()
            const next=select()
            if(next.revision===stable() && initial.selected.every(x=>next.selected.includes(x))){
              retainedVersion=next.revision
              return true
            }
          } catch { /* fail closed */ }
          lost=true
          return false
        }
        return { memories:initial.memories, plans:initial.plans, uncertain:initial.uncertain, valid, retained,
          sourceProof:initial.selected.length ? initial.fingerprint : '' }
      },
      close() { db.close() },
    })
  } catch (error) { db.close(); throw error }
}
