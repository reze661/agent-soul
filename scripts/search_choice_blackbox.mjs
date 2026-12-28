// Offline black-box checks. All articles, identifiers and excerpts are fictional.
// Count as the transport is entered, before it can block, fail or be cancelled.
// Reference: Undici 6.28.0 lib/mock/mock-utils.js (MIT), no upstream code included.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { replayPublicSearch } from '../packages/autonomy/public-search.mjs'
import { runChoice, readChoice, revokeChoice } from '../packages/autonomy/search-choice.mjs'

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/search-choice/cases.json', import.meta.url), 'utf8'))
const { menu, wikipedia, europepmc } = fixtures
const trials = []
const sha = value => createHash('sha256').update(value).digest('hex')

function response(statusCode, data) {
  const buf = Buffer.from(JSON.stringify(data))
  return Object.assign(Readable.from([buf]), { statusCode, complete: true,
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': String(buf.length) } })
}

function createCountingSend(mode = 'normal', onRequest = () => {}) {
  const calls = []
  async function send(opts) {
    calls.push({ method: opts.method, hostname: opts.hostname, path: opts.path, aborted: opts.signal?.aborted })
    await onRequest(calls.length)
    // A deliberately uncooperative peer can still supply a valid body after cancellation.
    if (mode === 'error') return response(500, { error: 'simulated' })
    const params = new URL(opts.path, 'https://fixture.invalid').searchParams
    if (opts.hostname === 'zh.wikipedia.org') {
      if (params.get('list') === 'search') return response(200, wikipedia.search)
      if (params.has('pageids')) return response(200, mode === 'missing' ? wikipedia.missingDetail : wikipedia.detail)
    } else if (opts.hostname === 'www.ebi.ac.uk') {
      if (params.get('resultType') === 'lite') return response(200, mode === 'empty' ? europepmc.emptySearch : europepmc.search)
      if (params.get('resultType') === 'core') return response(200, europepmc.detail)
    }
    return response(404, { error: 'unexpected request' })
  }
  return { send, calls }
}

function checkCount(calls, result, expected) {
  assert.equal(calls.length, expected, 'unexpected number of transport calls')
  assert.equal(result.requests, calls.length, 'request count differs from transport')
}

function checkWire(calls, choice) {
  for (const [i, call] of calls.entries()) {
    const wiki = choice === 1
    assert.equal(call.aborted, false)
    assert.equal(call.method, 'GET')
    assert.equal(call.hostname, wiki ? 'zh.wikipedia.org' : 'www.ebi.ac.uk')
    const url = new URL(call.path, 'https://fixture.invalid')
    assert.equal(url.pathname, wiki ? '/w/api.php' : '/europepmc/webservices/rest/search')
    const p = url.searchParams
    if (wiki) {
      assert.equal(p.get(i ? 'pageids' : 'srsearch'), i ? '920006731' : '极光')
      assert.equal(p.get(i ? 'prop' : 'list'), i ? 'info|extracts' : 'search')
    } else {
      const expected = i ? europepmc.detail : choice === 3 ? europepmc.emptySearch : europepmc.search
      assert.equal(p.get('query'), expected.request.queryString)
      assert.equal(p.get('resultType'), expected.request.resultType)
    }
  }
}

function checkEvidence(result, choice, status) {
  assert.equal(result.mode, 'replay')
  assert.equal(result.status, status)
  assert.doesNotMatch(JSON.stringify(result), /INDEX_ONLY_DECOY|第二句|second sentence/)
  if (status !== 'read' && status !== 'headline') {
    assert.ok(result.sources.every(s => s.depth === 'headline' && s.text === null))
    if (['revoked', 'timeout', 'skipped'].includes(status)) assert.deepEqual(result.sources, [])
    return
  }
  const wiki = choice === 1
  const rows = wiki ? wikipedia.search.query.search : europepmc.search.resultList.result
  assert.equal(result.sources.length, rows.length)
  for (const [i, s] of result.sources.entries()) {
    assert.equal(s.n, i + 1)
    assert.equal(s.title, rows[i].title)
    assert.equal(s.id, String(rows[i].pageid ?? rows[i].id))
    assert.equal(s.hash, sha(s.quote))
    if (status === 'read' && i === (wiki ? 0 : 1)) {
      assert.equal(s.status, 'read')
      assert.equal(s.depth, wiki ? 'intro' : 'abstract')
      assert.equal(s.text, wiki ? '薄荷湾的纸船托起三片青色光帆' : 'Two clockwork larks chirped beside a floating lantern.')
      assert.equal(s.quote, s.text)
      assert.equal(s.url, wiki ? 'https://zh.wikipedia.org/w/index.php?curid=920006731&oldid=970002177'
        : 'https://europepmc.org/article/MED/930005827')
    } else {
      assert.equal(s.depth, 'headline')
      assert.equal(s.status, 'headline')
      assert.equal(s.text, null)
      assert.equal(s.quote, s.title)
    }
  }
}

function observe(t, result, choice, status, count) {
  checkCount(t.calls, result, count)
  checkWire(t.calls, choice)
  checkEvidence(result, choice, status)
  trials.push(() => checkCount(t.calls, result, count))
}

function child(op, dir, id) {
  const proc = spawnSync(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url), '--child', op, dir, id],
    { encoding: 'utf8', windowsHide: true, timeout: 10000 })
  if (proc.error) throw proc.error
  assert.equal(proc.status, 0, proc.stderr)
  return JSON.parse(proc.stdout)
}

async function worker(op, dir, id) {
  const t = createCountingSend()
  let result
  if (op === 'run') result = await runChoice({ dir, id, menu, choose: () => 1, select: () => 1, send: t.send })
  else if (op === 'read') result = await readChoice({ dir, id })
  else if (op === 'revoke') result = await revokeChoice({ dir, id })
  else assert.fail('unrecognized child operation')
  console.log(JSON.stringify({ result, calls: t.calls }))
}

async function within(task) {
  let timer
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('test barrier timed out')), 7000)
    })])
  } finally { clearTimeout(timer) }
}

async function interrupted(dir, kind, stage, count) {
  const id = kind + '-' + stage
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  const controller = new AbortController()
  let late = false
  async function hold(point, answer) {
    if (stage === point) {
      entered.resolve()
      await release.promise
      late = true
    }
    return answer
  }
  const t = createCountingSend('normal', n => hold(n === 1 ? 'index' : 'detail'))
  const job = runChoice({ dir, id, menu, signal: controller.signal, timeoutMs: kind === 'timeout' ? 250 : 4000,
    choose: () => hold('choose', 1), select: () => hold('select', 1), send: t.send })
  const status = kind === 'timeout' ? 'timeout' : 'revoked'
  let result
  try {
    await within(Promise.race([entered.promise, job.then(() => assert.fail('stage not reached: ' + id))]))
    assert.equal(t.calls.length, count, id)
    if (kind === 'abort') controller.abort()
    if (kind === 'withdraw') assert.deepEqual(child('revoke', dir, id), { result: { id, status }, calls: [] })
    result = await within(job)
    observe(t, result, 1, status, count)
    assert.equal(late, false)
  } finally {
    release.resolve()
    // Preserve the failing assertion if the test interrupted an open SQLite job.
    if (!result) {
      controller.abort()
      await within(job).catch(() => {})
    }
  }
  await nextTurn()
  await nextTurn()
  assert.equal(late, true, 'the delayed callback must actually finish')
  checkCount(t.calls, result, count)
  assert.deepEqual(await readChoice({ dir, id }), result)
  assert.deepEqual(child('read', dir, id), { result, calls: [] })
}

async function main(dir) {
  // Negative control: a module reporting a plausible count must fail if one more
  // call reached the transport. This exercises the same oracle as every real case.
  for (const requests of [0, 1, 2]) {
    const t = createCountingSend()
    for (let i = 0; i <= requests; i++) await t.send({ hostname: 'fixture.invalid', path: '/extra' })
    assert.throws(() => checkCount(t.calls, { requests }, requests), /unexpected number of transport calls/)
  }
  // Independently prove both fixture transcripts against the actual 181 reader.
  for (const choice of [1, 2]) {
    const { provider, query } = menu[choice - 1]
    const t = createCountingSend()
    const r = await replayPublicSearch({ provider, query, select: () => choice }, t.send)
    observe(t, r, choice, 'read', 2)
  }
  async function trial(id, status, count, choice = 1, selected = 1, mode = 'normal') {
    const t = createCountingSend(mode)
    const inputs = [], selections = []
    const result = await runChoice({ dir, id, menu: structuredClone(menu), send: t.send,
      choose: async data => { inputs.push(structuredClone(data)); return choice },
      select: async data => { selections.push(structuredClone(data)); return selected } })
    assert.deepEqual(Object.keys(result).sort(), ['id', 'mode', 'requests', 'sources', 'status'])
    assert.equal(result.id, id)
    observe(t, result, choice, status, count)
    if (id !== 'case-read' || status !== 'rejected') {
      assert.deepEqual(inputs, [{ menu }])
      assert.deepEqual(await readChoice({ dir, id }), result)
    }
    if (count === 2 || status === 'headline' || (count === 1 && status === 'rejected')) {
      const rows = choice === 1 ? wikipedia.search.query.search : europepmc.search.resultList.result
      assert.deepEqual(selections, [{ titles: rows.map(({ title }, i) => ({ n: i + 1, title })) }])
    } else assert.deepEqual(selections, [])
    return result
  }
  await trial('case-skip', 'skipped', 0, null)
  await trial('case-headline', 'headline', 1, 1, null)
  const original = await trial('case-read', 'read', 2)
  await trial('other-headline', 'headline', 1, 2, null)
  await trial('other-read', 'read', 2, 2, 2)
  const invalid = [0, 99, -1, '极光', { provider: 'wikipedia', query: 'evil' }, 1.5]
  for (const [i, value] of invalid.entries()) await trial('bad-c-' + i, 'rejected', 0, value)
  for (const [i, value] of [0, 99, -1, '1', { n: 1 }, [1]].entries()) await trial('bad-s-' + i, 'rejected', 1, 1, value)
  await trial('case-empty', 'empty', 1, 3, 1, 'empty')
  await trial('case-error', 'error', 1, 1, 1, 'error')
  await trial('case-missing', 'missing', 2, 1, 1, 'missing')
  const duplicate = await trial('case-read', 'rejected', 0)
  assert.deepEqual(duplicate.sources, [])
  assert.deepEqual(await readChoice({ dir, id: 'case-read' }), original)

  for (const kind of ['abort', 'withdraw', 'timeout']) {
    for (const [stage, count] of [['choose', 0], ['index', 1], ['select', 1], ['detail', 2]]) {
      await interrupted(dir, kind, stage, count)
    }
  }
  const key = { dir, id: 'case-read' }
  for (let i = 0; i < 2; i++) assert.deepEqual(await revokeChoice(key), { id: key.id, status: 'revoked' })
  checkEvidence(await readChoice(key), 1, 'revoked')
  assert.equal(await readChoice({ dir, id: 'non-existent-id' }), null)

  const id = 'proc-1'
  const first = child('run', dir, id)
  observe(first, first.result, 1, 'read', 2)
  assert.deepEqual(child('read', dir, id), { result: first.result, calls: [] })
  assert.deepEqual(child('revoke', dir, id), { result: { id, status: 'revoked' }, calls: [] })
  const after = child('read', dir, id)
  checkEvidence(after.result, 1, 'revoked')
  assert.deepEqual(after.calls, [])
  await nextTurn()
  for (const check of trials) check()
  console.log('Offline black-box checks passed: both 181 providers, 0/1/2 sends, 3 extra-call controls, 12 late completions, process restart and withdrawal')
}

if (process.argv[2] === '--child') await worker(...process.argv.slice(3))
else {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), 'search-choice-bb-'))
  try { await main(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}
