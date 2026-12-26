// One explicit research opportunity for an active synthetic question.
// Provider calls and loopback reads never run under a SQLite write lock.
import { randomUUID } from 'node:crypto'
import { fingerprint, observation, timestamp } from './choice.mjs'
import { validateProposal } from './inquiry.mjs'
import { digest, findTitles, outcome, pickPrompt, plan, planPrompt, readPage, selection } from './search-reader.mjs'

export const SEARCH_TTL = 120_000
const status = status => ({status})
const schema = `
  CREATE TABLE search_control (
    slot INTEGER PRIMARY KEY CHECK(slot=1), enabled INTEGER NOT NULL,
    allowance INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  INSERT INTO search_control VALUES(1,0,0,0);
  CREATE TABLE search_jobs (
    id TEXT PRIMARY KEY, root TEXT NOT NULL UNIQUE REFERENCES inquiry_jobs(id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK(state IN ('issued','done','closed')),
    deadline INTEGER NOT NULL, context TEXT NOT NULL, result TEXT, proof TEXT,
    offered INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE UNIQUE INDEX search_single ON search_jobs((1)) WHERE state='issued';
  CREATE TABLE search_links (
    job TEXT NOT NULL REFERENCES search_jobs(id) ON DELETE CASCADE,
    ref TEXT PRIMARY KEY, ordinal INTEGER NOT NULL, UNIQUE(job,ordinal)
  ) STRICT;
  CREATE TRIGGER search_pause AFTER UPDATE OF enabled,allowance ON inquiry_control BEGIN
    UPDATE search_jobs SET state='closed' WHERE state='issued';
    UPDATE search_control SET enabled=0 WHERE NEW.enabled=0;
  END;
  CREATE TRIGGER search_change AFTER UPDATE OF policy ON space BEGIN
    UPDATE search_jobs SET state='closed' WHERE state='issued';
  END;
  CREATE TRIGGER search_reschedule AFTER UPDATE OF generation,next_at ON wake_clock
    WHEN NEW.next_at IS NULL OR OLD.generation<>NEW.generation BEGIN
    UPDATE search_jobs SET state='closed' WHERE state='issued';
    UPDATE search_control SET enabled=0 WHERE NEW.next_at IS NULL;
  END;
  CREATE TRIGGER search_arrival AFTER INSERT ON observations WHEN NEW.topic='open' BEGIN
    UPDATE search_jobs SET state='closed' WHERE state='issued';
  END;
  CREATE TRIGGER search_reconsider AFTER INSERT ON inquiry_reviews BEGIN
    UPDATE search_jobs SET state='closed' WHERE state='issued';
  END;
  CREATE TRIGGER search_drop BEFORE DELETE ON search_jobs BEGIN
    DELETE FROM observations WHERE ref IN (SELECT ref FROM search_links WHERE job=OLD.id);
  END;
  CREATE TRIGGER search_revoke AFTER DELETE ON observations
    WHEN EXISTS (SELECT 1 FROM search_links WHERE ref=OLD.ref) BEGIN
    UPDATE sources SET withdrawn=1 WHERE ref IN
      (SELECT ref FROM search_links WHERE job=(SELECT job FROM search_links WHERE ref=OLD.ref));
    UPDATE search_jobs SET state='closed',result=NULL,proof=NULL
      WHERE id=(SELECT job FROM search_links WHERE ref=OLD.ref);
    DELETE FROM observations WHERE ref IN
      (SELECT ref FROM search_links WHERE job=(SELECT job FROM search_links WHERE ref=OLD.ref));
    DELETE FROM search_links WHERE job=(SELECT job FROM search_links WHERE ref=OLD.ref);
  END;
`

export function searchStore({db,get,all,run,transaction,inquiry}) {
  const table = name => !!get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?",name)
  const installed = () => table('search_control')
  const control = () => get('SELECT * FROM search_control WHERE slot=1')
  const allowed = state => state.enabled && installed() && control().enabled && inquiry.canObserve()
  function setSearch({enabled,limit=0},now) {
    if (typeof enabled !== 'boolean' || !Number.isSafeInteger(limit) || limit<0 || limit>100)
      throw Error('invalid search policy')
    return transaction(now,state=>{
      if (enabled && (!state.enabled || !inquiry.canObserve() || !table('inquiry_reviews'))) return status('off')
      if (!installed()) {
        if (!enabled) return status('off')
        db.exec(schema)
      }
      const prior=control()
      if (prior.enabled!==Number(enabled) || prior.allowance!==limit) {
        run("UPDATE search_jobs SET state='closed' WHERE state='issued'")
        run(`DELETE FROM inquiry_reviews WHERE state!='settled' AND id IN
          (SELECT i.review FROM inquiry_review_inputs i JOIN search_links l ON l.ref=i.ref)`)
        run('UPDATE search_control SET enabled=?,allowance=?',Number(enabled),limit)
      }
      return status(enabled?'enabled':'off')
    },!enabled)
  }

  function expire(at) {
    if (installed()) run("UPDATE search_jobs SET state='closed' WHERE state='issued' AND deadline<=?",at)
  }

  // Never silently switch to an older question or bypass a pending review.
  function current() {
    if (get('SELECT 1 FROM inquiry_fresh LIMIT 1') ||
        get("SELECT 1 FROM inquiry_reviews WHERE state!='settled'") ||
        get("SELECT 1 FROM inquiry_jobs WHERE state!='asked'")) return null
    const q=get("SELECT id,question FROM inquiry_jobs WHERE state='asked' ORDER BY opened DESC,rowid DESC LIMIT 1")
    if (!q) return null
    const last=get("SELECT decision FROM inquiry_reviews WHERE question_id=? AND state='settled' ORDER BY opened DESC,rowid DESC LIMIT 1",q.id)
    return last && last.decision!=='continue' ? null : q
  }

  function evidence(q) {
    const rows=all(`SELECT o.*,i.n,i.quote,i.fingerprint AS expected FROM inquiry_inputs i
      JOIN observations o ON o.ref=i.ref WHERE i.job=? ORDER BY i.n`,q.id)
    const citations=[]
    const records=rows.map((row,i)=>{
      if (row.n!==i+1 || row.fingerprint!==row.expected || fingerprint(row)!==row.expected ||
          row.origin!=='synthetic' || row.scope!=='self' || row.actor!=='self' || row.topic!=='open')
        throw Error('invalid search evidence')
      if (row.quote!==null) citations.push({n:row.n,quote:row.quote})
      return {kind:row.kind,text:JSON.parse(row.content)}
    })
    if (validateProposal({decision:'ask',question:q.question,citations},records).status!=='asked')
      throw Error('invalid search question')
    const context=digest(JSON.stringify([q.id,q.question,rows.map(r=>[r.ref,r.expected,r.quote])]))
    return {context,expires:Math.min(...rows.map(r=>r.expires))}
  }

  function availability(state) {
    if (!allowed(state)) return status('off')
    if (get("SELECT 1 FROM search_jobs WHERE state='issued'")) return status('busy')
    const q=current()
    if (!q || get('SELECT 1 FROM search_jobs WHERE root=?',q.id)) return status('empty')
    const policy=control()
    if (!state.budget || policy.used>=policy.allowance) return status('budget')
    return {status:'ready',q}
  }
  const ready = state => availability(state).status==='ready'

  function claim(now) {
    return transaction(now,(state,at)=>{
      const offer=availability(state)
      if (offer.status!=='ready') return offer
      const {q}=offer, id=randomUUID()
      const {context}=evidence(q)
      run("INSERT INTO search_jobs(id,root,state,deadline,context) VALUES(?,?,'issued',?,?)",
        id,q.id,timestamp(at+SEARCH_TTL),context)
      run('UPDATE search_control SET used=used+1')
      return {status:'issued',id,question:q.question}
    })
  }

  function check(id,now,result) {
    return transaction(now,(state,at)=>{
      if (!allowed(state)) return status('stale')
      const job=get("SELECT * FROM search_jobs WHERE id=? AND state='issued'",id)
      const q=current()
      if (!job || !q || job.root!==q.id || job.context!==evidence(q).context) return status('stale')
      if (!result) return status('issued')
      if (result.status==='rejected' || result.status==='timeout') {
        run("UPDATE search_jobs SET state='closed' WHERE id=?",id)
        return status(result.status)
      }
      const body=JSON.stringify({id,questionId:q.id,question:q.question,at,query:null,sources:[],partial:false,...result})
      run("UPDATE search_jobs SET state='done',result=?,proof=? WHERE id=?",body,digest(job.context+body),id)
      return {status:result.status,id}
    })
  }

  // A competing connection may have advanced the persisted clock. Cancellation
  // is permitted on rollback, but never commits provider data or restores credit.
  function cancel(id,at) {
    transaction(at,()=>run("UPDATE search_jobs SET state='closed' WHERE id=? AND state='issued'",id),true)
  }

  async function searchOnce({port,decide,now=Date.now,timeoutMs=10_000}) {
    if (!Number.isSafeInteger(port) || port<1024 || port>65535 || typeof decide!=='function' ||
        typeof now!=='function' || !Number.isSafeInteger(timeoutMs) || timeoutMs<1 || timeoutMs>SEARCH_TTL)
      throw Error('explicit local replay options required')
    let last=timestamp(now()), regressed=false
    const sample=()=>{
      const at=timestamp(now())
      if (at<last) regressed=true
      last=at
      return at
    }
    const ticket=claim(last)
    if (ticket.status!=='issued') return ticket
    const {id,question}=ticket
    const controller=new AbortController(), {signal}=controller
    const live=()=>{
      if (signal.aborted || regressed) return false
      const at=sample()
      return !regressed && check(id,at).status==='issued'
    }
    const ask=async context=>structuredClone(await decide({question,...context},signal))
    async function work() {
      const intent=plan(await ask({stage:'plan',instructions:planPrompt}))
      if (intent.status!=='search') return intent
      if (!live()) return status('stale')
      const {query}=intent
      let list
      try { list=await findTitles(port,query,signal,sample) }
      catch { return {status:'error',query} }
      if (!live()) return status('stale')
      const {sources,partial}=list
      if (sources.length) {
        const titles=sources.map(({title},i)=>({n:i+1,title}))
        const picks=selection(await ask({stage:'select',instructions:pickPrompt,titles}),titles.length)
        if (!picks) return status('rejected')
        for (const n of picks) {
          if (!live()) return status('stale')
          sources[n-1]=await readPage(port,sources[n-1],signal,sample)
        }
      }
      return {query,sources,partial:partial || (sources.some(s=>s.status==='read') &&
        sources.some(s=>s.status==='error' || s.status==='missing')),status:outcome(sources)}
    }
    let timer, result
    try {
      const timeout=new Promise(resolve=>{
        timer=setTimeout(()=>{resolve(status('timeout'));controller.abort()},timeoutMs)
      })
      result=await Promise.race([timeout,work()])
    } catch { result=status('rejected') }
    finally {clearTimeout(timer)}
    try {
      const at=sample()
      if (regressed) return status('clock-rollback')
      if (result.status==='stale') return result
      return check(id,at,result)
    } finally { cancel(id,last) }
  }

  function unpack(job) {
    const q=get('SELECT id,question FROM inquiry_jobs WHERE id=?',job.root)
    if (!q || job.context!==evidence(q).context || job.proof!==digest(job.context+job.result))
      throw Error('invalid search record')
    const entry=JSON.parse(job.result)
    if (entry.id!==job.id || entry.questionId!==job.root || entry.question!==q.question ||
        entry.sources.some(s=>s.quote!==(s.text??s.title) || s.hash!==digest(s.quote)))
      throw Error('invalid search provenance')
    return entry
  }
  function searches(now) {
    return transaction(now,state=>{
      if (!allowed(state)) return status('off')
      const {used,allowance}=control()
      const entries=all("SELECT * FROM search_jobs WHERE state='done' ORDER BY rowid").map(unpack)
      return {status:'ready',used,limit:allowance,entries}
    })
  }

  // Separate, explicit handoff. Pin all successfully read texts together,
  // including conflicting ones. Never turn an index title or failure into evidence.
  function offerSearch(id,now) {
    return transaction(now,(state,at)=>{
      if (!allowed(state) || !get('SELECT enabled FROM inquiry_review_control WHERE slot=1')?.enabled)
        return status('off')
      const job=get("SELECT * FROM search_jobs WHERE id=? AND state='done'",id)
      if (!job || job.offered || job.root!==current()?.id) return status('stale')
      const entry=unpack(job)
      if (entry.status!=='read' || entry.partial) return status('incomplete')
      const policy=get('SELECT * FROM inquiry_review_control WHERE slot=1')
      if (policy.used>=policy.allowance) return status('inquiry-review-budget')
      const {expires}=evidence({id:entry.questionId,question:entry.question})
      for (const [i,source] of entry.sources.entries()) {
        if (source.depth!=='read') continue
        const ref='lookup-'+id+'-'+(i+1)
        const row=observation({ref,revision:1,kind:'present',depth:'read',topic:'open',
          actor:'self',scope:'self',observedAt:source.at,expiresAt:expires,value:source.text},at)
        run('INSERT INTO sources VALUES(?,1,0)',ref)
        run(`INSERT INTO observations(ref,revision,topic,kind,depth,scope,actor,observed,expires,content,fingerprint)
          VALUES(?,1,'open','present','read','self','self',?,?,?,?)`,ref,row.observed,expires,row.content,row.fingerprint)
        run('INSERT INTO search_links VALUES(?,?,?)',id,ref,i+1)
      }
      const offer=inquiry.reviewQueue(state,at)
      if (offer?.status!=='inquiry-review-ready' ||
          get("SELECT question_id FROM inquiry_reviews WHERE state='ready'")?.question_id!==job.root)
        throw Error('search review mismatch')
      // The batch is pinned to this one review. Never recycle it as a new
      // free-form inquiry when a newer observation or a pause cancels review.
      run('DELETE FROM inquiry_fresh WHERE ref IN (SELECT ref FROM search_links WHERE job=?)',id)
      run('UPDATE search_jobs SET offered=1 WHERE id=?',id)
      return offer
    })
  }

  function withdrawSearch(id,now) {
    return transaction(now,()=>{
      if (!installed() || typeof id!=='string' || !get('SELECT 1 FROM search_jobs WHERE id=?',id))
        return status('absent')
      run("UPDATE search_jobs SET state='closed',result=NULL,proof=NULL WHERE id=?",id)
      run('DELETE FROM observations WHERE ref IN (SELECT ref FROM search_links WHERE job=?)',id)
      run('DELETE FROM search_links WHERE job=?',id)
      return status('withdrawn')
    },true)
  }

  return {installed,expire,ready,api:{setSearch,searchOnce,searches,offerSearch,withdrawSearch}}
}
