import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { commandLife, createLife, viewLife } from '../packages/autonomy/life192.mjs'
import { startHost } from './life_host.mjs'

const html = '<!doctype html><title>临时生活页</title>'
const epoch = Date.UTC(2026, 11, 27, 10)
const start = { type: 'start' }
const quick = { type: 'pace', value: 'quick' }
const json = { 'content-type': 'application/json' }

function fixture(t) {
  const base = mkdtempSync(join(import.meta.dirname, '..', '.life192-host-test-'))
  const directory = join(base, 'new directory')
  const file = join(directory, 'life192.sqlite')
  const hosts = []
  t.after(async () => {
    await Promise.all(hosts.map(host => host.close()))
    rmSync(base, { recursive: true, force: true, maxRetries: 3 })
  })
  let time = epoch
  async function open(options) {
    const host = await startHost({ directory, html, now: () => time, intervalMs: 60000, ...options })
    hosts.push(host)
    return host
  }
  return { base, directory, file, open, setTime(value) { time = value } }
}

function send(host, path, { method = 'GET', body, headers, auth = true } = {}) {
  const url = new URL(host.url)
  return new Promise((resolve, reject) => {
    const req = request({
      host: url.hostname, port: url.port, agent: false, method, path,
      headers: { ...(auth && { authorization: 'Bearer ' + url.hash.slice(1) }), ...headers }
    }, res => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', chunk => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.setTimeout(4000, () => req.destroy(new Error('Loopback timeout')))
    req.end(body)
  })
}

async function api(host, action, path = action ? '/api/act' : '/api/view') {
  const response = await send(host, path, {
    method: path === '/api/view' ? 'GET' : 'POST',
    headers: { origin: new URL(host.url).origin, 'sec-fetch-site': 'same-origin', ...json },
    body: action && JSON.stringify(action)
  })
  assert.equal(response.status, 200, path)
  assert.match(response.headers['content-type'], /^application\/json/)
  return JSON.parse(response.text)
}

function stored(file) {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 1000 })
  try { return db.prepare('SELECT state FROM life WHERE id=1').get()?.state }
  finally { db.close() }
}

test('only the HTML is public, only the public projection crosses the API', async t => {
  const f = fixture(t)
  const host = await f.open()
  assert.match(host.url, /^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/)
  const page = await send(host, '/', { auth: false, headers: { 'sec-fetch-site': 'none' } })
  assert.equal(page.status, 200)
  assert.equal(page.text, html)
  assert.equal(page.headers['cache-control'], 'no-store')
  assert.equal(page.headers['referrer-policy'], 'no-referrer')
  assert.match(page.headers['content-security-policy'], /connect-src 'self'/)
  const initial = createLife(epoch)
  assert.deepEqual(await api(host), viewLife(initial))
  assert.deepEqual(await api(host, start), viewLife(commandLife(initial, start, epoch)))
  const before = stored(f.file)
  for (const path of ['/api/view', '/api/act', '/api/stop']) {
    const options = path === '/api/view' ? {} : { method: 'POST', body: '{}', headers: json }
    for (const headers of [
      { host: 'localhost:1234' }, { origin: 'null' }, { origin: 'http://127.0.0.1:1' },
      { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': 'none' },
      { authorization: 'Bearer fake' }, { authorization: ['Bearer fake', 'Bearer other'] }
    ]) {
      const response = await send(host, path, { ...options, headers: { ...options.headers, ...headers } })
      assert.ok([400, 401, 403].includes(response.status))
      assert.equal(response.headers['access-control-allow-origin'], undefined)
      assert.deepEqual(JSON.parse(response.text), { error: response.status })
    }
    assert.equal((await send(host, path, { ...options, auth: false })).status, 401)
  }
  assert.equal((await send(host, '/', { headers: { host: 'example.invalid' } })).status, 403)
  assert.equal((await send(host, '/api/view?token=test')).status, 404)
  assert.equal((await send(host, '/api/act', { method: 'OPTIONS' })).status, 404)
  assert.equal((await send(host, '/api/stop')).status, 404)
  assert.equal(stored(f.file), before)
})

test('invalid, ambiguous and over-limit POSTs cannot change state or stop the host', async t => {
  const f = fixture(t)
  const host = await f.open()
  const before = stored(f.file)
  async function reject(body, status = 400, headers = json, path = '/api/act') {
    const response = await send(host, path, { method: 'POST', headers, body })
    assert.equal(response.status, status)
    assert.deepEqual(JSON.parse(response.text), { error: status })
  }
  for (const body of [
    '', 'null', '[]', '{}', '{', '{"type":"stop"}', '{"type":"start","extra":true}',
    '{"type":"pause","t\\u0079pe":"start"}', '{"type":"pace","value":1}',
    '{"type":"access","topic":"art","enabled":"false"}', '{"type":"start","__proto__":{}}',
    Buffer.from([0xff, 0xfe])
  ]) await reject(body)
  await reject('{"type":"start"}', 415, {})
  await reject('{"type":"start"}', 415, { 'content-type': 'text/plain' })
  await reject(' '.repeat(4096), 413)
  await reject(' '.repeat(4096), 413, { ...json, 'transfer-encoding': 'chunked' })
  await reject('{"type":"start"}', 400, json, '/api/stop')
  assert.equal(stored(f.file), before)
  assert.deepEqual(await api(host), viewLife(createLife(epoch)))
})

test('GET is pure. With no client, the timer persists one real-time step after reopening', async t => {
  const f = fixture(t)
  const first = await f.open()
  await api(first, quick)
  const starts = await Promise.all(Array.from({ length: 10 }, () => api(first, start)))
  for (const view of starts) {
    assert.equal(view.events.length, 1)
    assert.equal(view.nextAt, epoch + 15000)
  }
  const later = epoch + 9 * 3600000
  f.setTime(later)
  const saved = stored(f.file)
  assert.deepEqual(await api(first), starts[0])
  assert.equal(stored(f.file), saved)
  await Promise.all([first.close(), first.close()])
  const second = await f.open({ intervalMs: 10 })
  assert.notEqual(new URL(second.url).hash, new URL(first.url).hash)
  // Inspect the database directly, without even one browser or HTTP request to the reopened host.
  for (let i = 0; i < 100 && stored(f.file) === saved; i++) await delay(20)
  const persisted = viewLife(JSON.parse(stored(f.file)))
  assert.deepEqual(persisted.events.map(e => e.at), [epoch, later])
  assert.equal(persisted.nextAt, later + 15000)
  await delay(50)
  assert.deepEqual(await api(second), persisted)
  const stale = { authorization: 'Bearer ' + new URL(first.url).hash.slice(1) }
  assert.equal((await send(second, '/api/view', { headers: stale })).status, 401)

  const access = (topic, enabled) => ({ type: 'access', topic, enabled })
  await Promise.all(['cat', 'art', 'harbor'].map(topic => api(second, access(topic, false))))
  const revoked = await api(second)
  assert.deepEqual(revoked.access, { cat: false, art: false, harbor: false })
  assert.equal(revoked.pending, null)
  assert.ok(revoked.events.every(e => e.topic === null))
  const restored = await api(second, access('cat', true))
  assert.deepEqual(restored.events, revoked.events)
  const stopped = await api(second, {}, '/api/stop')
  assert.equal(stopped.running, false)
  assert.equal(stopped.nextAt, null)
  await second.close()
  await assert.rejects(send(second, '/api/view'), { code: 'ECONNREFUSED' })
  f.setTime(later + 300000)
  const third = await f.open({ intervalMs: 10 })
  await delay(40)
  assert.deepEqual(await api(third), stopped)
})

test('the lease excludes other schedulers, survives a bind failure and releases on a hard kill', async t => {
  const f = fixture(t)
  const first = await f.open()
  await assert.rejects(f.open(), { code: 'LIFE_ALREADY_RUNNING' })
  const other = join(f.base, 'other')
  await assert.rejects(f.open({ directory: other, port: Number(new URL(first.url).port) }), { code: 'EADDRINUSE' })
  const retry = await f.open({ directory: other })
  await retry.close()
  await first.close()

  const child = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', [
    'const { startHost } = await import(process.argv[1])',
    'const host = await startHost({ directory: process.argv[2], html: "", now: () => Number(process.argv[3]) })',
    'process.send(host.url)'
  ].join('\n'), new URL('./life_host.mjs', import.meta.url).href, f.directory, String(epoch)], {
    windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  })
  const exited = once(child, 'exit')
  try {
    const [url] = await once(child, 'message', { signal: AbortSignal.timeout(5000) })
    const active = await api({ url }, start)
    await assert.rejects(f.open(), { code: 'LIFE_ALREADY_RUNNING' })
    child.kill('SIGKILL')
    await exited
    const reopened = await f.open()
    assert.deepEqual(await api(reopened), active)
    const response = await send(reopened, '/api/stop', { method: 'POST' })
    assert.equal(response.status, 200)
    assert.equal(JSON.parse(response.text).running, false)
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await exited
  }
})

test('stop commits pause before releasing the lease even with an unfinished POST', { timeout: 6000 }, async t => {
  const f = fixture(t)
  const host = await f.open()
  await api(host, start)
  const url = new URL(host.url)
  const pending = request({
    host: url.hostname, port: url.port, agent: false, method: 'POST', path: '/api/act',
    headers: { ...json, authorization: 'Bearer ' + url.hash.slice(1), 'transfer-encoding': 'chunked' }
  })
  pending.on('error', () => {}) // Shutdown is expected to disconnect this client.
  const disconnected = once(pending, 'close').catch(error => {
    assert.equal(error.code, 'ECONNRESET')
  })
  try {
    pending.write('{"type":')
    await delay(30)
    const paused = await api(host, {}, '/api/stop')
    assert.equal(paused.running, false)
    assert.deepEqual(viewLife(JSON.parse(stored(f.file))), paused)
    await Promise.all([host.close(), host.close(), disconnected])
    const reopened = await f.open()
    assert.deepEqual(await api(reopened), paused)
  } finally {
    pending.destroy()
  }
})

test('corrupt, incomplete or missing state is never silently reinitialized', async t => {
  const f = fixture(t)
  const host = await f.open()
  await api(host, start)
  const db = new DatabaseSync(f.file)
  try {
    const broken = '{"private":"must never reach the client"'
    db.prepare('UPDATE life SET state=?').run(broken)
    for (const [path, options] of [
      ['/api/view', {}], ['/api/act', { method: 'POST', headers: json, body: JSON.stringify(start) }],
      ['/api/stop', { method: 'POST' }]
    ]) {
      const response = await send(host, path, options)
      assert.equal(response.status, 500)
      assert.deepEqual(JSON.parse(response.text), { error: 500 })
      assert.equal(stored(f.file), broken)
    }
    await host.close()
    await assert.rejects(f.open(), { message: 'Invalid saved life state' })
    assert.equal(stored(f.file), broken)
    db.prepare('UPDATE life SET state=?').run('{"v":1}')
    await assert.rejects(f.open())
    assert.equal(stored(f.file), '{"v":1}')
    db.exec('DELETE FROM life')
    await assert.rejects(f.open())
    assert.equal(stored(f.file), undefined)
  } finally {
    db.close()
  }
  for (const content of ['', 'broken life database']) {
    writeFileSync(f.file, content)
    await assert.rejects(f.open())
    assert.equal(readFileSync(f.file, 'utf8'), content)
  }
})
