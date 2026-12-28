// Offline only. One durable attempt per (trusted local directory, id).
import { createHash } from 'node:crypto'
import { addAbortListener } from 'node:events'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { advanceRetention, checkRetention, retentionSchema } from '../core-memoryd/owner-retention.mjs'
import { approvedPublicQuery, replayPublicSearch } from './public-search.mjs'

const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
const report = (id, status, requests = 0, sources = []) => ({id, mode:'replay', status, requests, sources})
const digest = (...fields) => createHash('sha256').update(JSON.stringify(fields)).digest('hex')
const visible = status => status === 'read' || status === 'headline'

function snapshot(menu) {
  if (!Array.isArray(menu) || !menu.length) throw Error('menu')
  const items = []
  for (let i = 0; i < menu.length; i++) {
    const item = Object.getOwnPropertyDescriptor(menu, i)?.value
    if (!item || typeof item !== 'object' || Reflect.ownKeys(item).length !== 3) throw Error('item')
    const props = Object.getOwnPropertyDescriptors(item)
    const n = props.n?.value, provider = props.provider?.value, query = props.query?.value
    if (n !== i+1 || !['wikipedia','europepmc'].includes(provider) ||
        !approvedPublicQuery(query, undefined, provider)) throw Error('preset')
    items.push(Object.freeze({n, provider, query}))
  }
  return Object.freeze(items)
}

function location(dir, id, create) {
  if (typeof id !== 'string' || !id || !id.isWellFormed() || id.includes('\0') ||
      typeof dir !== 'string' || !isAbsolute(dir) || /^[/\\]{2}/.test(dir)) throw Error('local choice required')
  const path = resolve(dir), rel = relative(root, path)
  if (!rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))) throw Error('outside repository only')
  if (create) mkdirSync(path, {recursive:true, mode:0o700})
  const folder = lstatSync(path, {throwIfNoEntry:false})
  if (!folder && !create) return null
  if (!folder?.isDirectory() || relative(realpathSync.native(path), path)) throw Error('invalid choice directory')
  const file = join(path, 'search-choice.sqlite')
  const stat = lstatSync(file, {throwIfNoEntry:false})
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('invalid choice file')
  return stat || create ? file : null
}

// The very short final admission lock orders entry to the fixture callback
// against a concurrent withdrawal. A callback re-entering a public API has
// necessarily already started. Never keep a lock across an await.
let releaseAdmission
function open(dir, id, create = true) {
  releaseAdmission?.()
  const file = location(dir, id, create)
  if (!file) return null
  const db = new DatabaseSync(file)
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE')
    try {
      checkRetention(db, file)
      const result = action()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }
  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON')
    if (create) transaction(() => {
      db.exec(retentionSchema)
      db.exec(`CREATE TABLE IF NOT EXISTS choices (
        id TEXT PRIMARY KEY, requests INTEGER NOT NULL DEFAULT 0 CHECK(requests BETWEEN 0 AND 2),
        state TEXT NOT NULL CHECK(state IN
          ('active','skipped','headline','read','rejected','empty','missing','error','timeout','revoked')),
        evidence TEXT, proof TEXT,
        CHECK((state IN ('headline','read')) = (evidence IS NOT NULL AND proof IS NOT NULL))
      ) STRICT`)
    })
  } catch (error) {
    db.close()
    throw error
  }
  const row = () => db.prepare('SELECT * FROM choices WHERE id=?').get(id)
  const active = () => db.prepare("SELECT 1 FROM choices WHERE id=? AND state='active'").get(id)
  function project(record) {
    if (!record) return null
    const {state, requests, evidence, proof} = record
    if (state === 'active') return report(id, 'error', requests)
    if (!visible(state)) return report(id, state, requests)
    if (proof !== digest(id, state, requests, evidence)) return report(id, 'error', requests)
    return report(id, state, requests, JSON.parse(evidence).sources)
  }
  function admit(visitor) {
    db.exec('BEGIN IMMEDIATE')
    let locked = true
    const release = () => {
      if (!locked) return
      locked = false
      releaseAdmission = undefined
      db.exec('ROLLBACK') // no writes in this critical section
    }
    try {
      checkRetention(db, file)
      releaseAdmission = release
      return visitor(release)
    } finally { release() }
  }
  return {
    close: () => db.close(),
    active,
    visit: visitor => admit(release => {
      const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='choices'").get()
      return visitor(exists ? project(row()) : null, release)
    }),
    read: () => transaction(() => {
      const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='choices'").get()
      return exists ? project(row()) : null
    }),
    claim: () => transaction(() => {
      const added = db.prepare("INSERT INTO choices(id,state) VALUES(?,'active') ON CONFLICT(id) DO NOTHING").run(id)
      if (added.changes) advanceRetention(db, file)
      return !!added.changes
    }),
    dispatch: deadline => transaction(() => {
      if (!active()) return 'revoked'
      if (performance.now() >= deadline) return 'timeout'
      db.prepare('UPDATE choices SET requests=requests+1 WHERE id=?').run(id)
    }),
    undoDispatch: () => transaction(() => {
      db.prepare('UPDATE choices SET requests=requests-1 WHERE id=?').run(id)
    }),
    enter(check, send, request) {
      // Reservation has already committed. Recheck under the same writer lock
      // used by revoke. Release at the first field read, synchronous re-entry,
      // return or throw, whichever happens first. A transport may synchronously
      // consult a peer after inspecting the request, or return a pending promise.
      let entered = false
      try {
        return admit(release => {
          const fields = {}
          for (const key of Object.keys(request)) {
            Object.defineProperty(fields, key, {enumerable:true, configurable:true,
              get() { release(); return request[key] },
              set(value) { release(); request[key] = value }
            })
          }
          check()
          entered = true
          return send(fields)
        })
      } finally {
        if (!entered) this.undoDispatch()
      }
    },
    revoke: () => transaction(() => {
      const changed = db.prepare(`INSERT INTO choices(id,state) VALUES(?,'revoked')
        ON CONFLICT(id) DO UPDATE SET state='revoked', evidence=NULL, proof=NULL WHERE state!='revoked'`).run(id)
      if (changed.changes) advanceRetention(db, file)
      return {id, status:'revoked'}
    }),
    finish: (result, chosen, deadline, signal) => transaction(() => {
      const record = row()
      if (record.state !== 'active') return project(record)
      const state = signal?.aborted ? 'revoked' : performance.now() >= deadline ? 'timeout' : result.status
      const evidence = visible(state) ? JSON.stringify({chosen, selected:result.selected, sources:result.sources}) : null
      const proof = evidence && digest(id, state, record.requests, evidence)
      db.prepare("UPDATE choices SET state=?, evidence=?, proof=? WHERE id=? AND state='active'")
        .run(state, evidence, proof, id)
      if (state === 'revoked') advanceRetention(db, file)
      return project(row())
    })
  }
}

// Trusted, local consumers only. Pass only the limited projection to the
// visitor. A returned Promise does not prolong the synchronous handoff.
export function withCurrentChoice({dir, id}, visitor) {
  const store = open(dir, id, false)
  try { return store ? store.visit(visitor) : visitor(null, () => {}) }
  finally { store?.close() }
}

export async function readChoice({dir, id}) {
  const store = open(dir, id, false)
  try { return store?.read() ?? null } finally { store?.close() }
}

export async function revokeChoice({dir, id}) {
  const store = open(dir, id)
  try { return store.revoke() } finally { store.close() }
}

export async function runChoice(options) {
  const start = performance.now()
  const {dir, id, menu, choose, select, send, signal, timeoutMs = 20_000} = options
  const store = open(dir, id)
  let timer, poll, listener
  try {
    if (!store.claim()) return report(id, 'rejected')
    const validSignal = signal instanceof AbortSignal
    const invalid = () => store.finish({status:'rejected'}, null, Infinity, validSignal ? signal : undefined)
    if ((signal !== undefined && !validSignal) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 ||
        timeoutMs > 30_000 || ![choose, select, send].every(fn => typeof fn === 'function') ||
        Reflect.ownKeys(options).some(k => !['dir','id','menu','choose','select','send','signal','timeoutMs'].includes(k)))
      return invalid()
    let items, chosen
    try { items = snapshot(menu) } catch { return invalid() }

    const deadline = start + timeoutMs
    const control = new AbortController(), token = control.signal
    const interrupted = Promise.withResolvers()
    function stop(status) {
      control.abort(status)
      interrupted.resolve({status})
    }
    function check() {
      token.throwIfAborted()
      if (signal?.aborted || !store.active()) stop('revoked')
      else if (performance.now() >= deadline) stop('timeout')
      token.throwIfAborted()
    }
    if (signal) listener = addAbortListener(signal, () => stop('revoked'))
    timer = setTimeout(() => stop('timeout'), Math.max(0, deadline - performance.now()))
    // Observe a revocation from another process even when the callback never settles.
    poll = setInterval(() => {
      try { check() } catch { if (!token.aborted) stop('error') }
    }, 20)

    async function work() {
      check()
      let n
      try { n = await choose({menu:items}, token) } catch { return {status:'rejected'} }
      check()
      if (n === null) return {status:'skipped'}
      if (!Number.isSafeInteger(n) || n < 1 || n > items.length) return {status:'rejected'}
      chosen = items[n-1]
      const {provider, query} = chosen
      return replayPublicSearch({
        provider, query, signal:token, timeoutMs:Math.max(1, Math.ceil(deadline - performance.now())),
        select(input, inner) {
          check()
          return select(input, inner)
        }
      }, request => {
        check()
        const reason = store.dispatch(deadline)
        if (reason) { stop(reason); token.throwIfAborted() }
        // A synchronous disk flush can outlast the remaining budget. The timer
        // cannot fire during that flush, so recheck before crossing the boundary.
        try { check() } catch (error) { store.undoDispatch(); throw error }
        return store.enter(check, send, request)
      })
    }
    const result = await Promise.race([work().catch(() => ({status:'error'})), interrupted.promise])
    return store.finish(token.aborted ? {status:token.reason} : result, chosen, deadline, signal)
  } finally {
    clearTimeout(timer)
    clearInterval(poll)
    listener?.[Symbol.dispose]()
    store.close()
  }
}
