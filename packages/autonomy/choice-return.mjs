// Offline, host-scheduled return to a single 182 replay. No delivery channel.
import { createHash } from 'node:crypto'
import { addAbortListener } from 'node:events'
import { lstatSync, realpathSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { advanceRetention, checkRetention, retentionSchema } from '../core-memoryd/owner-retention.mjs'
import { readChoice, withCurrentChoice } from './search-choice.mjs'

const digest = (...fields) => createHash('sha256').update(JSON.stringify(fields)).digest('hex')
const silent = () => ({status:'silent'})
const actions = ['continue','hold','drop']
const permissions = ['private','on_request']

// Only 182 validates the underlying replay and its revocation generation.
function eligible(report) {
  return report?.mode === 'replay' && ['headline','read'].includes(report.status) &&
    report.sources.length > 0
}

// This separate file never receives prose, links, the raw id or a copy of the
// replay. A null decision is a permanent claim, including after a process dies.
function store({dir,id}, operation, entry) {
  const folder = realpathSync.native(dir)
  if (relative(folder, resolve(dir))) throw Error('invalid directory')
  const file = join(folder, 'choice-return.sqlite')
  const stat = lstatSync(file, {throwIfNoEntry:false})
  if (!stat && operation !== 'claim') return null
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('invalid file')
  const db = new DatabaseSync(file)
  const key = digest(id)
  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
    checkRetention(db, file)
    let result
    if (operation === 'claim') {
      db.exec(retentionSchema)
      db.exec(`CREATE TABLE IF NOT EXISTS returns (
        key TEXT PRIMARY KEY, n INTEGER CHECK(n BETWEEN 1 AND 3),
        action TEXT CHECK(action IN ('continue','hold','drop')),
        sharing TEXT CHECK(sharing IN ('private','on_request')), proof TEXT
      ) STRICT`)
      result = db.prepare('INSERT INTO returns(key) VALUES(?) ON CONFLICT(key) DO NOTHING').run(key).changes
    } else if (operation === 'finish') {
      const {n,action,sharing,proof,deadline,signal} = entry
      if (!signal?.aborted && performance.now() < deadline) {
        result = db.prepare('UPDATE returns SET n=?,action=?,sharing=?,proof=? WHERE key=? AND proof IS NULL')
          .run(n,action,sharing,proof,key).changes
      }
    } else {
      result = db.prepare('SELECT n,action,sharing,proof FROM returns WHERE key=? AND proof IS NOT NULL').get(key)
    }
    if (result && operation !== 'read') advanceRetention(db, file)
    db.exec('COMMIT')
    return result
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
  }
}

// Reject accessors, inherited fields, symbol keys and supplemental instructions.
function fields(value, names) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      Reflect.ownKeys(value).length !== names.length) return []
  const props = Object.getOwnPropertyDescriptors(value)
  return names.map(name => Object.hasOwn(props,name) ? props[name].value : undefined)
}

function proof(key, report, {n,action,sharing}) {
  return digest(realpathSync.native(key.dir), report, n, action, sharing)
}

export async function decideReturn({dir,id,decide,signal,timeoutMs = 15_000}) {
  const key = {dir,id}, control = new AbortController()
  if (typeof decide !== 'function' || (signal !== undefined && !(signal instanceof AbortSignal)) ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) return {status:'rejected'}
  const deadline = performance.now() + timeoutMs
  let timer, poll, listener, closed = false
  try {
    const report = await readChoice(key)
    if (!eligible(report)) return {status:'unavailable'}
    if (!store(key, 'claim')) return {status:'rejected'}
    const fingerprint = digest(report)
    const unchanged = live => digest(live) === fingerprint
    const interrupted = Promise.withResolvers()
    function stop(reason) {
      interrupted.resolve(null)
      control.abort(reason)
    }
    if (signal) listener = addAbortListener(signal, () => stop('revoked'))
    if (signal?.aborted) return {status:'revoked'}
    if (performance.now() >= deadline) return {status:'timeout'}
    timer = setTimeout(() => stop('timeout'), Math.ceil(deadline - performance.now()))
    poll = setInterval(() => {
      try { if (!withCurrentChoice(key,unchanged)) stop('revoked') } catch { stop('error') }
    }, 50)
    // Admit the callback synchronously under the same lock as withdrawal.
    // A callback may defer first access until after an await or re-enter 182.
    const pending = withCurrentChoice(key,(live,release) => {
      if (!unchanged(live) || signal?.aborted) return {status:'revoked'}
      if (performance.now() >= deadline) return {status:'timeout'}
      const input = Object.freeze({get sources() {
        release()
        if (closed) return Object.freeze([])
        return withCurrentChoice(key,fresh => {
          if (!unchanged(fresh) || control.signal.aborted || signal?.aborted || performance.now() >= deadline)
            return Object.freeze([])
          return Object.freeze(fresh.sources.map(({n,depth,title,text}) => Object.freeze({n,depth,title,text})))
        })
      }})
      try { return {value:decide(input,control.signal)} } catch { return {status:'rejected'} }
    })
    if (pending.status) return pending
    let result
    try { result = await Promise.race([pending.value, interrupted.promise]) }
    catch { return {status:'rejected'} }
    const [n,action,sharing] = fields(result, ['n','action','sharing'])
    if (control.signal.aborted) return {status:control.signal.reason}
    if (!withCurrentChoice(key,unchanged) || signal?.aborted) return {status:'revoked'}
    if (performance.now() >= deadline) return {status:'timeout'}
    if (!Number.isSafeInteger(n) || n < 1 || n > report.sources.length || report.sources[n-1]?.n !== n ||
        !actions.includes(action) || !permissions.includes(sharing)) return {status:'rejected'}
    const entry = {n,action,sharing}
    const saved = store(key, 'finish', {...entry,proof:proof(key,report,entry),deadline,signal})
    if (!saved) return {status:signal?.aborted ? 'revoked' : 'timeout'}
    return {status:withCurrentChoice(key,unchanged) ? 'recorded' : 'revoked'}
  } catch { return {status:'error'} }
  finally {
    closed = true
    clearTimeout(timer)
    clearInterval(poll)
    listener?.[Symbol.dispose]()
  }
}

function lookup(key, previous) {
  // Let 182 validate the local scope first. The sidecar lock may block, so
  // always fetch the actual evidence after that lock has been released.
  if (!previous && !withCurrentChoice(key,eligible)) return null
  const entry = store(key, 'read')
  if (!entry || (previous && previous.proof !== entry.proof)) return null
  return withCurrentChoice(key,report => {
    if (!eligible(report) || entry.proof !== proof(key,report,entry)) return null
    const {n,action,sharing} = entry
    const source = report.sources[n-1]
    if (!source || source.n !== n || !actions.includes(action) || !permissions.includes(sharing)) return null
    return {action,sharing,source,proof:entry.proof}
  })
}

// Internal bookkeeping only. This API is never a sharing authorization.
export async function readReturn({dir,id}) {
  try {
    const record = lookup({dir,id})
    if (!record) return null
    const {action,sharing,source:{n,depth,hash}} = record
    return {status:'recorded',n,action,sharing,depth,hash}
  } catch { return null }
}

function authorized(current) {
  const approval = current()
  if (approval instanceof Promise) {
    approval.catch(() => {})
    return false
  }
  const gates = fields(approval, ['asked','free','permitted','willing'])
  return gates.length === 4 && gates.every(value => value === true)
}

export async function previewReturn({dir,id,current}) {
  const key = {dir,id}
  try {
    const record = lookup(key)
    if (record?.sharing !== 'on_request' || record.action === 'drop') return silent()
    // Only a trusted local host supplies current(). Never cache its answer.
    if (!authorized(current)) return silent()
    // Let withdrawals queued by current() run before the final synchronous read.
    await nextTurn()
    const live = lookup(key,record)
    if (!live || !authorized(current)) return silent()
    // The host may have changed permissions or revoked the source while
    // the sidecar was busy. Check again without yielding before handoff.
    if (!withCurrentChoice(key, report => eligible(report) &&
        proof(key,report,{...live,n:live.source.n}) === live.proof)) return silent()
    return {status:'preview',action:live.action,source:live.source}
  } catch { return silent() }
}
