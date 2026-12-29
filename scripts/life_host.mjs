import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, lstatSync, renameSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { advanceLife, commandLife, createLife, viewLife } from '../packages/autonomy/life192.mjs'

const loopback = '127.0.0.1'
const bodyLimit = 2048

function existingFile(path) {
  const entry = lstatSync(path, { throwIfNoEntry: false })
  if (entry && !entry.isFile()) throw new Error('Expected a regular file in the life directory')
  return Boolean(entry)
}

function takeLease(directory) {
  // The file stays put. The OS releases the SQLite lock even after a hard kill.
  const path = join(directory, 'life192.lock')
  existingFile(path)
  const lease = new DatabaseSync(path)
  try {
    lease.exec('BEGIN EXCLUSIVE')
    return lease
  } catch (error) {
    lease.close()
    if (error.errcode === 5) {
      throw Object.assign(new Error('Life is already running in this directory'), { code: 'LIFE_ALREADY_RUNNING' })
    }
    throw error
  }
}

function initialize(path, now) {
  // Publish only a complete database. Never repair or seed an existing file on read failure.
  const initial = createLife(now())
  viewLife(initial)
  const staging = path + '.' + randomBytes(12).toString('hex') + '.tmp'
  const db = new DatabaseSync(staging)
  try {
    try {
      db.exec('CREATE TABLE life (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL) STRICT')
      db.prepare('INSERT INTO life VALUES (1, ?)').run(JSON.stringify(initial))
    } finally {
      db.close()
    }
    renameSync(staging, path)
  } finally {
    rmSync(staging, { force: true })
  }
}

function openStore(directory, now) {
  const path = join(directory, 'life192.sqlite')
  if (!existingFile(path)) initialize(path, now)
  const db = new DatabaseSync(path, { timeout: 1000 })
  try {
    db.exec('PRAGMA secure_delete=ON')
    const read = db.prepare('SELECT state FROM life WHERE id=1')
    const write = db.prepare('UPDATE life SET state=? WHERE id=1')
    function load() {
      const row = read.get()
      if (!row) throw new Error('Missing life state')
      // SyntaxError may quote the saved JSON. A launcher can safely print this error.
      try { return { state: JSON.parse(row.state), raw: row.state } }
      catch { throw new Error('Invalid saved life state') }
    }
    const view = () => viewLife(load().state)
    view() // Validate before opening a port or starting the clock.

    function update(transition) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const { state, raw } = load()
        const next = transition(state, now())
        if (transition === advanceLife && next === state) {
          // A sleeping clock needn't rebuild the entire public history every second.
          db.exec('COMMIT')
          return
        }
        const result = viewLife(next)
        const after = JSON.stringify(next)
        if (raw !== after && write.run(after).changes !== 1) throw new Error('Life update failed')
        db.exec('COMMIT')
        return result
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    }
    return { view, update, close: () => db.close() }
  } catch (error) {
    db.close()
    throw error
  }
}

class RequestError extends Error {
  constructor(status) {
    super()
    this.status = status
  }
}

function checkRequest(req, origin, bearer) {
  const h = req.headers
  for (const name of ['host', 'origin', 'authorization', 'sec-fetch-site', 'content-type']) {
    if (req.headersDistinct[name]?.length > 1) throw new RequestError(400)
  }
  if (req.socket.remoteAddress !== loopback || (h.host !== origin.host && h.host !== loopback + ':' + req.socket.localPort) ||
      (h.origin !== undefined && h.origin !== origin.origin) ||
      (h['sec-fetch-site'] !== undefined && h['sec-fetch-site'] !== 'same-origin' &&
        !(h['sec-fetch-site'] === 'none' && req.url === '/'))) throw new RequestError(403)

  const route = req.method + ' ' + req.url
  if (!['GET /', 'GET /api/view', 'POST /api/act', 'POST /api/stop'].includes(route)) throw new RequestError(404)
  if (route !== 'GET /') {
    const supplied = Buffer.from(h.authorization ?? '')
    if (supplied.length !== bearer.length || !timingSafeEqual(supplied, bearer)) throw new RequestError(401)
  }
  if (Number(h['content-length']) > bodyLimit) throw new RequestError(413)
  if (req.method === 'GET' && (Number(h['content-length']) || h['transfer-encoding'])) throw new RequestError(400)
}

async function readAction(req, stop) {
  const type = req.headers['content-type']
  if (req.headers['content-encoding'] !== undefined ||
      (type !== undefined && !/^application\/json(?:;\s*charset=utf-8)?$/i.test(type))) throw new RequestError(415)
  const chunks = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > bodyLimit) throw new RequestError(413)
    chunks.push(chunk)
  }
  if (stop && bytes === 0) return { type: 'pause' }
  if (!type) throw new RequestError(415)
  try {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
    const action = JSON.parse(raw)
    if (!action || typeof action !== 'object' || Array.isArray(action)) throw new Error()
    // Like the local DSH panel, accept only flat objects with unambiguous keys.
    const names = Array.from(raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)).filter(m => m[1])
    if (names.length !== Object.keys(action).length || (stop && names.length)) throw new Error()
    return stop ? { type: 'pause' } : action
  } catch {
    throw new RequestError(400)
  }
}

export async function startHost({ directory, html, port = 0, now = Date.now, intervalMs = 1000 }) {
  if (typeof directory !== 'string' || !isAbsolute(directory) || /^[\\/]{2}/.test(directory) ||
      typeof html !== 'string' || typeof now !== 'function' ||
      !Number.isInteger(port) || port < 0 || port > 65535 ||
      !Number.isInteger(intervalMs) || intervalMs < 1 || intervalMs > 2147483647) throw new TypeError('Invalid life host options')

  const token = randomBytes(32).toString('base64url')
  const bearer = Buffer.from('Bearer ' + token)
  mkdirSync(directory, { recursive: true })
  const lease = takeLease(directory)
  let store, origin, timer, closing
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 5000 }, handle)

  function close() {
    if (closing) return closing
    clearInterval(timer)
    closing = new Promise((resolve, reject) => {
      // An incomplete POST must not keep the process alive during shutdown.
      const force = setTimeout(() => server.closeAllConnections(), 750)
      force.unref()
      server.close(() => {
        clearTimeout(force)
        resolve()
      })
      try {
        try { store?.close() } finally { lease.close() }
      } catch (error) {
        reject(error)
      }
    })
    return closing
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
    try {
      if (closing) throw new RequestError(503)
      checkRequest(req, origin, bearer)
      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(html)
      }
      const stop = req.url === '/api/stop'
      let view
      if (req.method === 'GET') {
        view = store.view()
      } else {
        const action = await readAction(req, stop)
        if (closing) throw new RequestError(503)
        view = store.update((state, at) => {
          try { return commandLife(state, action, at) } catch (error) {
            if (error instanceof TypeError) throw new RequestError(400)
            throw error
          }
        })
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...(stop && { Connection: 'close' }) })
      res.end(JSON.stringify(view))
      if (stop) await close()
    } catch (error) {
      if (res.headersSent || res.destroyed) return
      const status = error instanceof RequestError ? error.status : 500
      res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' })
      res.end(JSON.stringify({ error: status }))
    }
  }

  try {
    store = openStore(directory, now)
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, loopback, () => {
        server.off('error', reject)
        resolve()
      })
    })
    const address = 'http://' + loopback + ':' + server.address().port
    origin = new URL(address)
    timer = setInterval(() => {
      try {
        store.update(advanceLife)
      } catch {
        console.error('Life clock stopped after a storage or engine error. Check the local database before restarting.')
        void close()
      }
    }, intervalMs)
    return { url: address + '/#' + token, close }
  } catch (error) {
    await close()
    throw error
  }
}
