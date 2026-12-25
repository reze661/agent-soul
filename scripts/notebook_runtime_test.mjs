// Exercise the production plugin through a real loopback server. Every identity,
// credential, message and SQLite database belongs to this temporary fixture.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..'))
const load = name => import(pathToFileURL(join(root, 'packages', name)))
const { openWriter, ownerLocation } = await load('core-memoryd/owner-writer.mjs')
const { apply } = await load('dsh-plugin/index.mjs')

const loop = '127.0.0.1'
const prefix = '/api/agent-soul-runtime'
const home = mkdtempSync(join(tmpdir(), 'notebook-runtime-'))
const dataDir = join(home, 'data')
const configPath = join(home, 'runtime.json')
const handoffId = 'synthetic-notebook-handoff'
const ownerId = '10', selfId = '42'
const persona = { ownerId: 'fixture-owner', characterId: 'fixture-character', timezoneOffsetHours: 8 }
const sessionId = 'synthetic-notebook-session'
const configRevision = 'synthetic-config-revision'
const fact = '今天午饭吃了青团', withdrawn = '这是撤回的合成记忆'
const at = Date.now() - 5000
const sourceAt = text => text === fact ? at : at - 1000
const panelKey = 'PANEL-KEY-157-abcdefghijklmnopqrstuvwxyz'
const notebookKey = 'NOTEBOOK-KEY-157-abcdefghijklmnopqrstuvwxyz'
const adapterToken = 'ADAPTER-TOKEN-157-abcdefghijklmnopqrstuvwxyz'
const modelKey = 'MODEL-KEY-157-abcdefghijklmnopqrstuvwxyz'
const env = {
  TEST_NOTEBOOK_ADAPTER_TOKEN: adapterToken, TEST_NOTEBOOK_MODEL_KEY: modelKey,
  AGENT_SOUL_PANEL_KEY: panelKey, AGENT_SOUL_NOTEBOOK_KEY: notebookKey,
}
const saved = new Map(Object.keys(env).map(k => [k, process.env[k]]))
const privateValues = [home, dataDir, configPath, sessionId, configRevision, handoffId,
  persona.ownerId, persona.characterId, ...Object.values(env)]
const keyFor = n => JSON.stringify([selfId, 'private', ownerId, String(n)])

// Only fixture setup and explicit revocation use the production writer.
const fixture = {
  paths: { dataDir }, persona,
  channels: { onebot: { selfId, ownerId, ownerWriter: 'agent-soul', legacyWriterStopped: true, handoffId: '' } },
}
const location = ownerLocation(fixture)
function withWriter(fn) {
  const writer = openWriter(fixture, () => at)
  try { fn(writer) } finally { writer.close() }
}
function editFixture(fn) {
  const db = new DatabaseSync(location.path, { allowExtension: false })
  try { fn(db) } finally { db.close() }
}
function seed() {
  mkdirSync(dataDir)
  withWriter(writer => {
    for (const [n, text] of [[1, fact], [3, withdrawn]]) {
      const result = writer.save([{ input: keyFor(n), output: keyFor(n + 1), text, at: sourceAt(text) }],
        sessionId, { items: [{ source: 0, kind: 'fact', quote: text }] }, () => true)
      assert.equal(result.fact, 1)
    }
  })
  editFixture(db => {
    db.exec('CREATE TABLE owner_handoff (slot INTEGER PRIMARY KEY, binding TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL)')
    db.prepare("INSERT INTO owner_handoff VALUES(1,?,?,'active')").run(location.binding, handoffId)
  })
  fixture.channels.onebot.handoffId = handoffId
}

const listen = (server, port = 0) => new Promise((accept, reject) => {
  server.once('error', reject)
  server.listen(port, loop, () => {
    server.off('error', reject)
    accept(server.address().port)
  })
})
async function close(server) {
  if (server.listening) await new Promise((accept, reject) => {
    server.close(error => error ? reject(error) : accept())
    server.closeAllConnections()
  })
}
async function probePort(port) {
  const probe = createServer()
  try { return await listen(probe, port) } finally { await close(probe) }
}

let route, webPort, onebotPort, observer, expectedVersion
const cleanups = []
const ctx = {
  effect(fn) { cleanups.push(fn()) },
  webServer: { register(spec) {
    assert.equal(route, undefined)
    route = spec
    return () => {
      assert.equal(route, spec)
      route = undefined
    }
  } },
}
const web = createServer((req, res) => {
  if (!route) return res.writeHead(404).end('{"ok":false}')
  route.handler(req, res).catch(error => res.destroy(error))
})

function assertReadOnly() {
  const lease = observer.prepare('SELECT token,until_ms FROM owner_writer WHERE slot=1').get()
  assert.equal(lease.token, null)
  assert.equal(lease.until_ms, 0)
  // A transient acquisition followed by release would also change data_version.
  assert.equal(observer.prepare('PRAGMA data_version').get().data_version, expectedVersion, 'runtime changed the owner database')
}
function mutateFixture(fn) {
  assertReadOnly()
  fn()
  expectedVersion = observer.prepare('PRAGMA data_version').get().data_version
  assertReadOnly()
}

async function api(method, path, status, body, overrides = {}) {
  const host = loop + ':' + webPort
  const headers = { host, origin: 'http://' + host, connection: 'close',
    'x-agent-soul': 'panel', 'content-type': 'application/json', ...overrides }
  for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k]
  const res = await new Promise((accept, reject) => {
    const req = request({ hostname: loop, port: webPort, path: prefix + path, method,
      headers, agent: false, signal: AbortSignal.timeout(5000) }, accept)
    req.on('error', reject)
    req.end(typeof body === 'string' ? body : JSON.stringify(body))
  })
  const chunks = []
  for await (const chunk of res) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  assert.equal(res.statusCode, status, method + ' ' + path + ' HTTP status')
  if (route) {
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.match(res.headers['content-type'], /^application\/json\b/i)
  }
  for (const value of [...privateValues, location.binding]) {
    assert(!text.includes(JSON.stringify(value).slice(1, -1)), 'response exposed private configuration')
  }
  if (path !== '/notebook' || status !== 200) {
    assert(!text.includes(fact) && !text.includes(withdrawn), 'response exposed owner memories')
  }
  const parsed = JSON.parse(text)
  if (status !== 200) assert.deepEqual(parsed, { ok: false })
  return parsed
}
async function status() {
  const info = await api('GET', '/status', 200)
  assert.doesNotMatch(JSON.stringify(info), /"(ownerId|selfId|sessionId|handoffId|memories|diary|people|key)":/)
  return info
}
const post = (code, body, headers) => api('POST', '/notebook', code, body, headers)
const revisions = new Set()
async function cycle({ enabled, key, available }, exercise) {
  const cfg = {
    version: 1, dshRuntime: { enabled: true }, dataDir, ports: { onebot: onebotPort }, persona,
    llm: { model: 'fixture', apiKeyEnv: 'TEST_NOTEBOOK_MODEL_KEY' },
    channels: { onebot: {
      enabled: true, host: loop, transport: 'http', selfId, ownerId, sessionId, revision: configRevision,
      allowOwnerContext: true, allowedPrivateUsers: [ownerId], allowedGroups: [],
      ownerWriter: 'disabled', deliveryEnabled: false, allowReflection: false,
      readOwnerStore: true, legacyWriterStopped: true, handoffId, tokenEnv: 'TEST_NOTEBOOK_ADAPTER_TOKEN',
      ...(enabled === undefined ? {} : { notebook: { enabled, readOwnerStore: true } }),
    } },
  }
  writeFileSync(configPath, JSON.stringify(cfg) + '\n', 'utf8')
  if (key === undefined) delete process.env.AGENT_SOUL_NOTEBOOK_KEY
  else process.env.AGENT_SOUL_NOTEBOOK_KEY = key
  try {
    await Promise.all([apply(ctx, { configPath }), apply(ctx, { configPath })])
    assert.equal(cleanups.length, 1)
    assert.equal(route.path, prefix)
    assert.equal(route.auth, 'required')
    const info = await status()
    assert.equal(info.phase, 'running', info.issue)
    assert.equal(info.checks.memory, 'reader')
    assert.equal(info.checks.model, 'skipped')
    assert.equal(info.modules.reflection, false)
    assert.equal(info.delivery, false)
    assert.equal(info.notebook, available)
    assert.match(info.revision, /^[a-f0-9]{32}$/)
    assert(!revisions.has(info.revision), 'revision reused across mounts')
    revisions.add(info.revision)
    assertReadOnly()
    const body = { key: key ?? notebookKey, revision: info.revision }
    if (available) await exercise(body)
    else await post(403, body)
  } finally {
    while (cleanups.length) await cleanups.pop()()
  }
  assert.equal(route, undefined)
  await api('GET', '/status', 404)
  assert.equal(await probePort(onebotPort), onebotPort)
  const lock = new DatabaseSync(join(dataDir, 'dsh-runtime.sqlite'))
  try { lock.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE; ROLLBACK') } finally { lock.close() }
  assertReadOnly()
}

const today = () => new Date(Date.now() + 480 * 60000).toISOString().slice(0, 10)
async function read(body, expected) {
  const before = today()
  const result = await post(200, body)
  assert([before, today()].includes(result.today))
  assert.deepEqual(result, {
    schema: 1, today: result.today, offsetMinutes: 480, diary: [], people: [], truncated: false,
    memories: expected.map(text => ({ text, at: sourceAt(text), source: 'native' })),
  })
  assertReadOnly()
}

try {
  Object.assign(process.env, env)
  seed()
  observer = new DatabaseSync(location.path, { readOnly: true, allowExtension: false })
  expectedVersion = observer.prepare('PRAGMA data_version').get().data_version
  webPort = await listen(web)
  onebotPort = await probePort()
  await cycle({ key: notebookKey, available: false }) // Omitted notebook configuration defaults to off.
  await cycle({ enabled: false, key: notebookKey, available: false })
  for (const key of [undefined, 'short', 'x'.repeat(129), 'x'.repeat(32) + ' ', panelKey, adapterToken, modelKey]) {
    await cycle({ enabled: true, key, available: false })
  }
  console.log('PASS notebook defaults off and rejects missing, invalid or reused credentials')

  const active = { enabled: true, key: notebookKey, available: true }
  let oldRevision
  await cycle(active, async body => {
    oldRevision = body.revision
    await api('GET', '/notebook', 404)
    for (const headers of [
      { 'x-agent-soul': null }, { 'content-type': 'text/plain' }, { origin: null },
      { origin: 'https://example.invalid' }, { 'sec-fetch-site': 'cross-site' },
      { host: '127.0.0.1:1', origin: 'http://127.0.0.1:2' },
    ]) await post(403, body, headers)
    await post(403, { ...body, key: 'X' + notebookKey.slice(1) })
    await post(403, { ...body, key: panelKey })
    await post(400, { ...body, extra: true })
    await post(400, { key: notebookKey })
    await post(400, '{')
    const boundary = JSON.stringify(body).padEnd(1024, ' ')
    await post(413, boundary + ' ')
    await post(413, boundary + ' ', { 'transfer-encoding': 'chunked' })
    await read(boundary, [fact, withdrawn])
  })
  await cycle(active, async body => {
    await post(409, { ...body, revision: oldRevision })
    await read(body, [fact, withdrawn])
    mutateFixture(() => withWriter(writer => assert.equal(writer.revokeMessage(keyFor(3)), true)))
    await read(body, [fact])
    const stopFile = join(dataDir, 'STOP')
    writeFileSync(stopFile, 'synthetic-stop\n', { flag: 'wx' })
    try {
      await post(403, body)
      const info = await status()
      assert.equal(info.phase, 'stopped')
      assert.equal(info.notebook, false)
    } finally { rmSync(stopFile) }
  })
  await cycle(active, async body => {
    await read(body, [fact])
    mutateFixture(() => editFixture(db => db.exec("UPDATE owner_handoff SET binding='invalid' WHERE slot=1")))
    await post(403, body)
    const info = await status()
    assert.equal(info.issue, 'store_inactive')
    assert.equal(info.notebook, false)
  })
  for (const name of ['memoryd.db', 'chat-archive.db', 'legacy.db']) assert(!existsSync(join(dataDir, name)))
  console.log('PASS loopback notebook HTTP, private status, bounded JSON, stale revision, native evidence, revocation, STOP and invalid binding')
  console.log('PASS', revisions.size, 'read-only plugin lifecycles on one directory and port, with route and lock release')
} finally {
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  try { await close(web) } finally {
    observer?.close()
    rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
}
