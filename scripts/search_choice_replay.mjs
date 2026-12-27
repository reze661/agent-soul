import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '..')
const fixtures = JSON.parse(readFileSync(join(__dirname, 'fixtures/search-choice/cases.json'), 'utf8'))
const targetPath = join(repoRoot, 'packages/autonomy/search-choice.mjs')

function makeResponse(statusCode, bodyObj) {
  const buf = Buffer.from(JSON.stringify(bodyObj), 'utf8')
  const stream = Readable.from([buf])
  stream.statusCode = statusCode
  stream.headers = { 'content-type': 'application/json; charset=utf-8', 'content-length': String(buf.length) }
  stream.complete = true
  return stream
}

function createReplaySend() {
  let count = 0
  const send = async (opts) => {
    count++
    if (opts.hostname === 'zh.wikipedia.org') {
      if (opts.path.includes('list=search')) return makeResponse(200, fixtures.wikipedia.search)
      if (opts.path.includes('pageids=')) return makeResponse(200, fixtures.wikipedia.detail)
    } else {
      if (opts.path.includes('resultType=lite')) return makeResponse(200, fixtures.europepmc.search)
      if (opts.path.includes('resultType=core')) return makeResponse(200, fixtures.europepmc.detail)
    }
    return makeResponse(404, { error: 'not found' })
  }
  return { send, getCount: () => count }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

function summarizeProjection(label, proj, transportCount) {
  const searched = proj.requests > 0 ? '是' : '否'
  const readItem = (proj.sources ?? []).find(s => s.text !== null)
  const viewType = proj.status === 'revoked'
    ? '已撤回（无来源、无引文）'
    : readItem
      ? `引文（1条）：${readItem.text} [hash: ${readItem.hash}]`
      : proj.sources?.length
        ? `仅标题（${proj.sources.length}条）：${proj.sources.map(s => s.title).join(' / ')}`
        : '无'
  return { label, id: proj.id, status: proj.status, searched, requests: proj.requests, transportCount, viewType }
}

function renderHtml(rows, isStub) {
  const badge = isStub
    ? '<p style="color:#b45309;font-weight:bold;">[STUB_MODE] 当前使用纯合成替身自测，尚未集成 A 的 search-choice.mjs。</p>'
    : '<p style="color:#15803d;font-weight:bold;">[LIVE_MODULE] 已连接 packages/autonomy/search-choice.mjs。</p>'
  const trs = rows.map(r => `<tr>
    <td>${escapeHtml(r.label)}</td>
    <td><code>${escapeHtml(r.status)}</code></td>
    <td>${escapeHtml(r.searched)}</td>
    <td>${r.requests} (传输计数: ${r.transportCount})</td>
    <td>${escapeHtml(r.viewType)}</td>
  </tr>`).join('\n')
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>182-B 离线回放</title>
<style>body{font-family:system-ui,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem;line-height:1.5}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:.5rem .75rem;text-align:left}
th{background:#f3f4f6}</style></head>
<body>
<h1>182-B 离线可控检索回放</h1>
${badge}
<table>
<thead><tr><th>场景</th><th>状态</th><th>是否检索</th><th>请求次数</th><th>第一屏可见内容（仅受限投影）</th></tr></thead>
<tbody>${trs}</tbody>
</table>
</body></html>`
}

async function main() {
  let api
  let isStub = false
  if (existsSync(targetPath)) {
    api = await import(pathToFileURL(targetPath).href)
  } else {
    isStub = true
    const mem = new Map()
    api = {
      async runChoice({ id, menu, choose, select, send }) {
        const c = await choose({ menu })
        if (c === null) { const r = { id, mode: 'replay', status: 'skipped', requests: 0, sources: [] }; mem.set(id, r); return r }
        await send({ hostname: 'zh.wikipedia.org', path: '/w/api.php?action=query&list=search' })
        const sources = fixtures.wikipedia.search.query.search.map((x, i) => ({ n: i + 1, id: String(x.pageid), title: x.title, depth: 'headline', text: null, quote: x.title, hash: 'h' + (i + 1) }))
        const s = await select({ titles: sources.map(({ n, title }) => ({ n, title })) })
        if (s === null) { const r = { id, mode: 'replay', status: 'headline', requests: 1, sources }; mem.set(id, r); return r }
        await send({ hostname: 'zh.wikipedia.org', path: '/w/api.php?action=query&prop=info|extracts&pageids=36214' })
        sources[s - 1] = { ...sources[s - 1], depth: 'intro', text: fixtures.wikipedia.detail.query.pages[0].extract, quote: fixtures.wikipedia.detail.query.pages[0].extract, hash: 'read-36214' }
        const r = { id, mode: 'replay', status: 'read', requests: 2, sources }; mem.set(id, r); return r
      },
      async readChoice({ id }) { return mem.get(id) ?? null },
      async revokeChoice({ id }) { const r = { id, mode: 'replay', status: 'revoked', requests: mem.get(id)?.requests ?? 0, sources: [] }; mem.set(id, r); return { id, status: 'revoked' } }
    }
  }

  const outDir = mkdtempSync(join(tmpdir(), 'search-choice-replay-'))
  const t1 = createReplaySend()
  const rSkip = await api.runChoice({ dir: outDir, id: 'replay-skip', menu: fixtures.menu, choose: async () => null, select: async () => 1, send: t1.send })
  const t2 = createReplaySend()
  const rHead = await api.runChoice({ dir: outDir, id: 'replay-head', menu: fixtures.menu, choose: async () => 1, select: async () => null, send: t2.send })
  const t3 = createReplaySend()
  const rRead = await api.runChoice({ dir: outDir, id: 'replay-read', menu: fixtures.menu, choose: async () => 1, select: async () => 1, send: t3.send })
  await api.revokeChoice({ dir: outDir, id: 'replay-read' })
  const rRev = await api.readChoice({ dir: outDir, id: 'replay-read' })

  const rows = [
    summarizeProjection('1. 不查 (skipped)', rSkip, t1.getCount()),
    summarizeProjection('2. 只看标题 (headline)', rHead, t2.getCount()),
    summarizeProjection('3. 打开一条 (read)', rRead, t3.getCount()),
    summarizeProjection('4. 撤回后重读 (revoked)', rRev, 0)
  ]
  const htmlPath = join(outDir, 'search-choice-replay.html')
  writeFileSync(htmlPath, renderHtml(rows, isStub), 'utf8')

  console.log(isStub ? '[STUB_MODE] 离线回放（纯合成替身，非集成通过）' : '[LIVE_MODULE] 离线回放')
  console.table(rows)
  console.log('HTML replay:', htmlPath)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
