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
process.env.HOME=process.env.USERPROFILE=home
const dataDir = join(home, 'data')
const configPath = join(home, 'runtime.json')
const handoffId = 'synthetic-notebook-handoff'
const ownerId = '10', selfId = '42'
const persona = { ownerId: 'fixture-owner', characterId: 'fixture-character', timezoneOffsetHours: 8 }
const sessionId = 'synthetic-notebook-session'
const configRevision = 'synthetic-config-revision'
const fact = '今天午饭吃了青团', withdrawn = '这是撤回的合成记忆'
const expression = '合成表达只应计数'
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
const privateValues = [home, dataDir, configPath, sessionId, configRevision, handoffId, expression,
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
      // The first source has two raw spans. The second should never count either of them.
      const items = [{ source: 0, kind: 'fact', quote: text }]
      if (text === fact) items.push({ source: 0, kind: 'expression', quote: expression })
      const input = items.map(item => item.quote).join('，')
      const result = writer.save([{ input: keyFor(n), output: keyFor(n + 1), text: input, at: sourceAt(text) }],
        sessionId, { items }, () => true)
      assert.equal(result.fact, 1)
      assert.equal(result.expression, Number(text === fact))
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
    req.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
  })
  const chunks = []
  for await (const chunk of res) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  assert.equal(res.statusCode, status, method + ' ' + path + ' HTTP status')
  if (route) {
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.match(res.headers['content-type'], /^application\/json\b/i)
    if (method === 'POST' && ['/notebook', '/notebook/impact', '/notebook/correction'].includes(path)) {
      assert.equal(res.headers['x-content-type-options'], 'nosniff')
    }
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
  assert.doesNotMatch(JSON.stringify(info), /"(ownerId|selfId|sessionId|handoffId|memories|diary|people|key|ref|counts|related)":/)
  assert.equal(info.version, 161)
  assert.equal(info.notebookImpact, info.notebook)
  assert.equal(info.notebookCorrection, info.notebook)
  assert.equal(info.notebookApply, false)
  return info
}
const post = (code, body, headers) => api('POST', '/notebook', code, body, headers)
const impact = (code, body, headers) => api('POST', '/notebook/impact', code, body, headers)
const fakeRef = '0'.repeat(64)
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
    else {
      await post(403, body)
      await post(403, { ...body, schema: 2 })
      await impact(403, { ...body, ref: fakeRef })
      await api('POST', '/notebook/correction', 403, { ...body, ref: fakeRef })
    }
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
async function read(body, expected, schema = 1) {
  const before = today()
  const result = await post(200, schema === 2 ? { ...body, schema } : body)
  assert([before, today()].includes(result.today))
  const refs = []
  const memories = expected.map((text, i) => {
    const memory = { text, at: sourceAt(text), source: 'native' }
    if (schema === 2) {
      memory.ref = result.memories[i].ref
      assert.match(memory.ref, /^[a-f0-9]{64}$/)
      refs.push(memory.ref)
    }
    return memory
  })
  assert.equal(new Set(refs).size, refs.length)
  assert.deepEqual(result, {
    schema, today: result.today, offsetMinutes: 480, diary: [], people: [], truncated: false, memories,
  })
  assertReadOnly()
  return refs
}

async function preview(payload, expressions = 0) {
  const { ref } = typeof payload === 'string' ? JSON.parse(payload) : payload
  assert.deepEqual(await impact(200, payload), {
    schema: 1, ref,
    counts: { facts: 1, plans: 0, closedPlans: 0, quotes: 1 + expressions, expressions, minds: 0 },
    related: [], unlisted: false, legacy: { configured: false, diary: 0, people: 0 },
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
  let oldRevision, oldRef
  await cycle(active, async body => {
    oldRevision = body.revision
    await api('GET', '/notebook', 404)
    await api('GET', '/notebook/impact', 404)
    const [ref, other] = await read(body, [fact, withdrawn], 2)
    oldRef = ref
    const selected = { ...body, ref }
    await preview(selected, 1)
    const draftResponse = await api('POST', '/notebook/correction', 200, selected)
    assert.equal(draftResponse.kind, 'correction-draft')
    assert.equal(draftResponse.ref, ref)
    assert.equal(draftResponse.revision, body.revision)
    assert.equal(draftResponse.writerActive, false)
    assert.equal(draftResponse.rechecked, false)
    assert.match(draftResponse.digest, /^[a-f0-9]{64}$/)
    const checked = { ...selected, digest: draftResponse.digest }
    const draft = (code, payload, headers) => api('POST', '/notebook/correction', code, payload, headers)
    assert.deepEqual(await draft(200, checked), { ...draftResponse, rechecked: true })
    assertReadOnly()
    await draft(409, { ...checked, ref: other })
    await draft(409, { ...checked, digest: fakeRef })
    await draft(409, { ...checked, revision: 'old' })
    await draft(403, { ...checked, key: panelKey })
    await draft(403, checked, { origin: null })
    await draft(413, JSON.stringify(checked).padEnd(1025))
    for (const extra of [{ digest: null }, { text: fact }, { write: true }, { ref: 1 }, { confirm: true }, { digest: 'oops' }])
      await draft(400, { ...selected, ...extra })
    await draft(400, '{"digest":"' + fakeRef + '",' + JSON.stringify(checked).slice(1))
    await api('GET', '/notebook/correction', 404)
    await api('POST', '/notebook/correction/apply', 404, checked)
    mutateFixture(() => editFixture(db => db.exec('UPDATE expressions SET updated_at=updated_at+1')))
    await draft(409, checked)
    await draft(200, selected)
    assertReadOnly()
    await preview({ ...body, ref: other })
    await api('POST', '/notebook/forget', 404, selected)
    await api('POST', '/notebook/impact?confirm=1', 404, selected)
    for (const headers of [
      { 'x-agent-soul': null }, { 'content-type': 'text/plain' }, { origin: null },
      { origin: 'https://example.invalid' }, { 'sec-fetch-site': 'cross-site' },
      { host: '127.0.0.1:1', origin: 'http://127.0.0.1:2' },
      { host: 'example.invalid', origin: 'http://example.invalid' },
    ]) {
      await post(403, body, headers)
      await impact(403, selected, headers)
    }
    for (const key of ['X' + notebookKey.slice(1), panelKey, adapterToken, modelKey]) {
      await post(403, { ...body, key })
      await impact(403, { ...selected, key })
    }
    for (const schema of [null, 1, 3, '2', true]) await post(400, { ...body, schema })
    await post(400, { ...selected, schema: 2 })
    for (const extra of [{ text: fact }, { id: 1 }, { path: location.path }, { action: 'forget' },
      { confirm: true }, { schema: 2 }]) await impact(400, { ...selected, ...extra })
    for (const invalid of ['{', body, { key: body.key, ref }, { revision: body.revision, ref },
      { ...selected, key: 1 }, { ...selected, revision: 1 }]) await impact(400, invalid)
    for (const invalid of [null, 0, [], '', fact, 'A'.repeat(64), 'g'.repeat(64), ref.slice(1), ref + '0']) {
      await impact(400, { ...body, ref: invalid })
    }
    const raw = JSON.stringify(selected)
    await impact(400, '{"ref":"' + fakeRef + '",' + raw.slice(1))
    await impact(400, '{"r\\u0065f":"' + fakeRef + '",' + raw.slice(1))
    const malformed = Buffer.from(raw)
    malformed[malformed.indexOf(notebookKey)] = 0xff
    await impact(400, malformed)
    await impact(409, { ...body, ref: fakeRef })
    await post(400, { ...body, extra: true })
    await post(400, { key: notebookKey })
    await post(400, '{')
    const boundary = JSON.stringify(body).padEnd(1024, ' ')
    await post(413, boundary + ' ')
    await post(413, boundary + ' ', { 'transfer-encoding': 'chunked' })
    await read(boundary, [fact, withdrawn])
    const impactBoundary = JSON.stringify(selected).padEnd(1024, ' ')
    await impact(413, impactBoundary + ' ')
    await impact(413, impactBoundary + ' ', { 'transfer-encoding': 'chunked' })
    await preview(impactBoundary, 1)
  })
  await cycle(active, async body => {
    await post(409, { ...body, revision: oldRevision })
    await post(409, { ...body, revision: oldRevision, schema: 2 })
    await read(body, [fact, withdrawn])
    const [ref, revokedRef] = await read(body, [fact, withdrawn], 2)
    assert.notEqual(ref, oldRef)
    await impact(409, { ...body, ref, revision: oldRevision })
    await impact(409, { ...body, ref: oldRef })
    await preview({ ...body, ref: revokedRef })
    mutateFixture(() => withWriter(writer => assert.equal(writer.revokeMessage(keyFor(3)), true)))
    await impact(409, { ...body, ref: revokedRef })
    await api('POST', '/notebook/correction', 409, { ...body, ref: revokedRef })
    await read(body, [fact])
    const [remaining] = await read(body, [fact], 2)
    await preview({ ...body, ref: remaining }, 1)
    const stopFile = join(dataDir, 'STOP')
    writeFileSync(stopFile, 'synthetic-stop\n', { flag: 'wx' })
    try {
      await impact(403, { ...body, ref: remaining })
      await api('POST', '/notebook/correction', 403, { ...body, ref: remaining })
      await post(403, body)
      const info = await status()
      assert.equal(info.phase, 'stopped')
      assert.equal(info.notebook, false)
    } finally { rmSync(stopFile) }
  })
  await cycle(active, async body => {
    await read(body, [fact])
    const [ref] = await read(body, [fact], 2)
    mutateFixture(() => editFixture(db => db.exec("UPDATE owner_handoff SET binding='invalid' WHERE slot=1")))
    await impact(403, { ...body, ref })
    await post(403, body)
    const info = await status()
    assert.equal(info.issue, 'store_inactive')
    assert.equal(info.notebook, false)
  })
  for (const name of ['memoryd.db', 'chat-archive.db', 'legacy.db']) assert(!existsSync(join(dataDir, name)))
  console.log('PASS loopback notebook HTTP, private status, bounded JSON, stale revision, native evidence, revocation, STOP and invalid binding')
  console.log('PASS schema 1/2, read-only impact counts, strict request fields, stale and revoked references')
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
