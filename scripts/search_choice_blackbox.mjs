import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '..')
const fixtures = JSON.parse(readFileSync(join(__dirname, 'fixtures/search-choice/cases.json'), 'utf8'))
const targetPath = join(repoRoot, 'packages/autonomy/search-choice.mjs')

function makeResponse(statusCode, bodyObj) {
  const raw = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj)
  const buf = Buffer.from(raw, 'utf8')
  const stream = Readable.from([buf])
  stream.statusCode = statusCode
  stream.headers = {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(buf.length)
  }
  stream.complete = true
  return stream
}

function createCountingSend({ mode = 'normal', delayMs = 0 } = {}) {
  let count = 0
  const calls = []
  const send = async (opts) => {
    count++
    calls.push({ hostname: opts.hostname, path: opts.path })
    if (delayMs > 0) {
      await new Promise((resolveDelay, rejectDelay) => {
        const t = setTimeout(resolveDelay, delayMs)
        opts.signal?.addEventListener('abort', () => {
          clearTimeout(t)
          rejectDelay(new Error('aborted'))
        }, { once: true })
      })
    }
    if (opts.signal?.aborted) throw new Error('aborted')
    if (mode === 'error') return makeResponse(500, { error: 'simulated' })
    const isWiki = opts.hostname === 'zh.wikipedia.org'
    if (isWiki) {
      if (opts.path.includes('list=search')) return makeResponse(200, fixtures.wikipedia.search)
      if (opts.path.includes('pageids=')) {
        return makeResponse(200, mode === 'missing' ? fixtures.wikipedia.missingDetail : fixtures.wikipedia.detail)
      }
    } else {
      if (opts.path.includes('resultType=lite')) {
        return makeResponse(200, mode === 'empty' ? fixtures.europepmc.emptySearch : fixtures.europepmc.search)
      }
      if (opts.path.includes('resultType=core')) {
        return makeResponse(200, fixtures.europepmc.detail)
      }
    }
    return makeResponse(404, { error: 'unexpected' })
  }
  return { send, getCount: () => count, calls }
}

// Pure synthetic stub used ONLY when A's packages/autonomy/search-choice.mjs is not yet present.
function createSyntheticStub() {
  const storePath = (dir, id) => join(dir, `${id}.json`)
  const writeRec = (dir, rec) => writeFileSync(storePath(dir, rec.id), JSON.stringify(rec), 'utf8')
  const readRec = (dir, id) => {
    const p = storePath(dir, id)
    if (!existsSync(p)) return null
    return JSON.parse(readFileSync(p, 'utf8'))
  }
  return {
    isStub: true,
    async runChoice({ dir, id, menu, choose, select, send, signal, timeoutMs = 20_000 }) {
      if (readRec(dir, id)) {
        return { id, mode: 'replay', status: 'rejected', requests: 0, sources: [] }
      }
      if (signal?.aborted) {
        const rec = { id, mode: 'replay', status: 'revoked', requests: 0, sources: [] }
        writeRec(dir, rec)
        return rec
      }
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort('timeout'), timeoutMs)
      signal?.addEventListener('abort', () => ac.abort('revoked'), { once: true })
      let requests = 0
      try {
        const choice = await choose({ menu: structuredClone(menu) }, ac.signal)
        if (ac.signal.aborted) throw ac.signal.reason
        if (choice === null) {
          const rec = { id, mode: 'replay', status: 'skipped', requests: 0, sources: [] }
          writeRec(dir, rec)
          return rec
        }
        if (!Number.isSafeInteger(choice) || choice < 1 || choice > menu.length) {
          const rec = { id, mode: 'replay', status: 'rejected', requests: 0, sources: [] }
          writeRec(dir, rec)
          return rec
        }
        const entry = menu[choice - 1]
        requests++
        const isWiki = entry.provider === 'wikipedia'
        const res1 = await send({
          hostname: isWiki ? 'zh.wikipedia.org' : 'www.ebi.ac.uk',
          path: isWiki ? `/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(entry.query)}` : `/europepmc/webservices/rest/search?resultType=lite&query=${encodeURIComponent(entry.query)}`,
          signal: ac.signal
        })
        if (ac.signal.aborted) throw ac.signal.reason
        const chunks1 = []
        for await (const c of res1) chunks1.push(c)
        const data1 = JSON.parse(Buffer.concat(chunks1).toString('utf8'))
        if (res1.statusCode !== 200 || data1.error) {
          const rec = { id, mode: 'replay', status: 'error', requests, sources: [] }
          writeRec(dir, rec)
          return rec
        }
        const rawRows = isWiki ? (data1.query?.search ?? []) : (data1.resultList?.result ?? [])
        if (!rawRows.length) {
          const rec = { id, mode: 'replay', status: 'empty', requests, sources: [] }
          writeRec(dir, rec)
          return rec
        }
        const sources = rawRows.slice(0, 3).map((r, i) => ({
          n: i + 1,
          id: String(r.pageid ?? r.id),
          title: r.title,
          status: 'headline',
          depth: 'headline',
          text: null,
          quote: r.title,
          hash: 'stub-hash-' + (i + 1)
        }))
        const sel = await select({ titles: sources.map(({ n, title }) => ({ n, title })) }, ac.signal)
        if (ac.signal.aborted) throw ac.signal.reason
        if (sel === null) {
          const rec = { id, mode: 'replay', status: 'headline', requests, sources }
          writeRec(dir, rec)
          return rec
        }
        if (!Number.isSafeInteger(sel) || sel < 1 || sel > sources.length) {
          const rec = { id, mode: 'replay', status: 'rejected', requests, sources: [] }
          writeRec(dir, rec)
          return rec
        }
        requests++
        const target = sources[sel - 1]
        const res2 = await send({
          hostname: isWiki ? 'zh.wikipedia.org' : 'www.ebi.ac.uk',
          path: isWiki ? `/w/api.php?action=query&prop=info|extracts&pageids=${target.id}` : `/europepmc/webservices/rest/search?resultType=core&query=EXT_ID:${target.id}`,
          signal: ac.signal
        })
        if (ac.signal.aborted) throw ac.signal.reason
        const chunks2 = []
        for await (const c of res2) chunks2.push(c)
        const data2 = JSON.parse(Buffer.concat(chunks2).toString('utf8'))
        const detailRow = isWiki ? data2.query?.pages?.[0] : data2.resultList?.result?.[0]
        const text = isWiki ? detailRow?.extract : detailRow?.abstractText
        if (!detailRow || detailRow.missing || !text) {
          const rec = { id, mode: 'replay', status: 'missing', requests, sources }
          writeRec(dir, rec)
          return rec
        }
        sources[sel - 1] = {
          ...target,
          status: 'read',
          depth: isWiki ? 'intro' : 'abstract',
          text,
          quote: text,
          hash: 'stub-read-hash-' + target.id
        }
        const rec = { id, mode: 'replay', status: 'read', requests, sources }
        writeRec(dir, rec)
        return rec
      } catch (err) {
        const status = ac.signal.reason === 'timeout' ? 'timeout' : ac.signal.aborted ? 'revoked' : 'error'
        const rec = { id, mode: 'replay', status, requests, sources: [] }
        writeRec(dir, rec)
        return rec
      } finally {
        clearTimeout(timer)
      }
    },
    async readChoice({ dir, id }) {
      return readRec(dir, id)
    },
    async revokeChoice({ dir, id }) {
      const rec = readRec(dir, id)
      if (rec) writeRec(dir, { ...rec, status: 'revoked', sources: [] })
      return { id, status: 'revoked' }
    }
  }
}

async function loadApi() {
  if (existsSync(targetPath)) {
    const mod = await import(pathToFileURL(targetPath).href)
    return { ...mod, isStub: false }
  }
  return createSyntheticStub()
}

// Child-process worker mode for process boundary test
if (process.argv[2] === '--child') {
  const [, , , op, dir, id] = process.argv
  const api = await loadApi()
  if (op === 'run') {
    const t = createCountingSend()
    const res = await api.runChoice({
      dir,
      id,
      menu: fixtures.menu,
      choose: async () => 1,
      select: async () => 1,
      send: t.send
    })
    console.log(JSON.stringify({ res, transportCount: t.getCount() }))
  } else if (op === 'read') {
    const res = await api.readChoice({ dir, id })
    console.log(JSON.stringify({ res }))
  } else if (op === 'revoke') {
    const res = await api.revokeChoice({ dir, id })
    console.log(JSON.stringify({ res }))
  }
  process.exit(0)
}

async function main() {
  const api = await loadApi()
  console.log(api.isStub
    ? '[STUB_MODE] packages/autonomy/search-choice.mjs not found; running against pure synthetic stub (NOT integration pass)'
    : '[LIVE_MODULE] Testing packages/autonomy/search-choice.mjs')

  const workDir = mkdtempSync(join(tmpdir(), 'search-choice-bb-'))
  try {
    // 1. 0 / 1 / 2 requests
    {
      const t0 = createCountingSend()
      const r0 = await api.runChoice({ dir: workDir, id: 'case-skip', menu: fixtures.menu, choose: async () => null, select: async () => 1, send: t0.send })
      assert.equal(r0.status, 'skipped')
      assert.equal(r0.requests, 0)
      assert.equal(t0.getCount(), 0)
      assert.deepEqual(r0.sources, [])

      const t1 = createCountingSend()
      const r1 = await api.runChoice({ dir: workDir, id: 'case-headline', menu: fixtures.menu, choose: async () => 1, select: async () => null, send: t1.send })
      assert.equal(r1.status, 'headline')
      assert.equal(r1.requests, 1)
      assert.equal(t1.getCount(), 1)
      assert.ok(r1.sources.length <= 3 && r1.sources.length >= 1)
      assert.ok(r1.sources.every(s => s.depth === 'headline' && s.text === null))

      const t2 = createCountingSend()
      const r2 = await api.runChoice({ dir: workDir, id: 'case-read', menu: fixtures.menu, choose: async () => 1, select: async () => 1, send: t2.send })
      assert.equal(r2.status, 'read')
      assert.equal(r2.requests, 2)
      assert.equal(t2.getCount(), 2)
      const readItems = r2.sources.filter(s => s.text !== null)
      assert.equal(readItems.length, 1)
    }

    // 2. Invalid choice / forged source / out-of-bounds index
    {
      for (const badChoice of [0, 99, -1, '极光', { provider: 'wikipedia', query: 'evil' }, 1.5]) {
        const t = createCountingSend()
        const r = await api.runChoice({ dir: workDir, id: `bad-c-${String(badChoice)}`, menu: fixtures.menu, choose: async () => badChoice, select: async () => 1, send: t.send })
        assert.equal(r.status, 'rejected')
        assert.equal(t.getCount(), 0)
      }
      for (const badSel of [0, 99, -1, '1']) {
        const t = createCountingSend()
        const r = await api.runChoice({ dir: workDir, id: `bad-s-${String(badSel)}`, menu: fixtures.menu, choose: async () => 1, select: async () => badSel, send: t.send })
        assert.equal(r.status, 'rejected')
        assert.equal(t.getCount(), 1, 'illegal select must not trigger 2nd request')
      }
    }

    // 3. Empty / Error / Missing
    {
      const tEmpty = createCountingSend({ mode: 'empty' })
      const rEmpty = await api.runChoice({ dir: workDir, id: 'case-empty', menu: fixtures.menu, choose: async () => 3, select: async () => 1, send: tEmpty.send })
      assert.equal(rEmpty.status, 'empty')
      assert.equal(tEmpty.getCount(), 1)

      const tErr = createCountingSend({ mode: 'error' })
      const rErr = await api.runChoice({ dir: workDir, id: 'case-error', menu: fixtures.menu, choose: async () => 1, select: async () => 1, send: tErr.send })
      assert.equal(rErr.status, 'error')
      assert.ok(rErr.sources.every(s => !s.text))

      const tMiss = createCountingSend({ mode: 'missing' })
      const rMiss = await api.runChoice({ dir: workDir, id: 'case-missing', menu: fixtures.menu, choose: async () => 1, select: async () => 1, send: tMiss.send })
      assert.equal(rMiss.status, 'missing')
      assert.ok(rMiss.sources.every(s => !s.text))
    }

    // 4. Duplicate id
    {
      const tDup = createCountingSend()
      const rDup = await api.runChoice({ dir: workDir, id: 'case-read', menu: fixtures.menu, choose: async () => 1, select: async () => 1, send: tDup.send })
      assert.equal(rDup.status, 'rejected')
      assert.equal(rDup.requests, 0)
      assert.equal(tDup.getCount(), 0)
      assert.deepEqual(rDup.sources, [])
      const orig = await api.readChoice({ dir: workDir, id: 'case-read' })
      assert.equal(orig.status, 'read')
    }

    // 5. Timeout & Revoke
    {
      const ac = new AbortController()
      const tRev = createCountingSend({ delayMs: 80 })
      setTimeout(() => ac.abort(), 15)
      const rRev = await api.runChoice({ dir: workDir, id: 'case-abort', menu: fixtures.menu, choose: async () => 1, select: async () => 1, send: tRev.send, signal: ac.signal })
      assert.equal(rRev.status, 'revoked')
      assert.deepEqual(rRev.sources, [])

      const tTo = createCountingSend({ delayMs: 80 })
      const rTo = await api.runChoice({ dir: workDir, id: 'case-timeout', menu: fixtures.menu, choose: async () => 1, select: async () => 1, send: tTo.send, timeoutMs: 20 })
      assert.equal(rTo.status, 'timeout')
      assert.deepEqual(rTo.sources, [])

      const rev1 = await api.revokeChoice({ dir: workDir, id: 'case-read' })
      assert.deepEqual(rev1, { id: 'case-read', status: 'revoked' })
      const rev2 = await api.revokeChoice({ dir: workDir, id: 'case-read' })
      assert.deepEqual(rev2, { id: 'case-read', status: 'revoked' })
      const afterRev = await api.readChoice({ dir: workDir, id: 'case-read' })
      assert.equal(afterRev.status, 'revoked')
      assert.deepEqual(afterRev.sources, [])
      assert.equal(await api.readChoice({ dir: workDir, id: 'non-existent-id' }), null)
    }

    // 6. Process boundary (run -> exit -> read -> exit -> revoke -> exit -> read)
    {
      const runChild = (op, id) => {
        const out = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--child', op, workDir, id], { encoding: 'utf8' })
        assert.equal(out.status, 0, out.stderr)
        return JSON.parse(out.stdout.trim())
      }
      const p1 = runChild('run', 'proc-1')
      assert.equal(p1.res.status, 'read')
      assert.equal(p1.transportCount, 2)

      const p2 = runChild('read', 'proc-1')
      assert.equal(p2.res.status, 'read')
      assert.equal(p2.res.sources.filter(s => s.text !== null).length, 1)

      const p3 = runChild('revoke', 'proc-1')
      assert.deepEqual(p3.res, { id: 'proc-1', status: 'revoked' })

      const p4 = runChild('read', 'proc-1')
      assert.equal(p4.res.status, 'revoked')
      assert.deepEqual(p4.res.sources, [])
    }

    console.log('ALL BLACKBOX CHECKS PASSED' + (api.isStub ? ' (STUB_MODE)' : ''))
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
