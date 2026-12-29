// Isolated end-to-end smoke test for agent-soul (uses temp SOUL_HOME & ephemeral ports; touches zero live files).
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { createMemorydServer } from '../packages/core-memoryd/server.mjs'
import { runStateTick } from '../packages/core-memoryd/state_tick.mjs'
import { runBackup } from '../packages/core-memoryd/backup.mjs'
import { createGuardProxyServer } from '../packages/guard-proxy/server.mjs'
import { createWebUiServer } from '../packages/channels/cli-webui/server.mjs'
import { createOneBotAdapterServer } from '../packages/channels/onebot-qq/server.mjs'
import { ChatArchive } from '../packages/channels/archive/index.mjs'
import { ingestItems, openCorpusDb, registerSource } from '../packages/learning-p2/corpus_pipeline.mjs'
import { loadConfig } from '../packages/shared/config.mjs'
import { installTarget, SUPPORTED_TARGETS } from '../packages/shared/installers.mjs'
import { mountWebRoutes } from '../packages/adapter-dsh/index.js'
import vm from 'node:vm'

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..')

function collectScripts(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules' || name === 'data' || name === 'backups') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) collectScripts(full, out)
    else if (/\.(mjs|js)$/.test(name)) out.push(full)
  }
  return out
}

function listenEphemeral(server) {
  return new Promise((res, rej) => {
    server.once('error', rej)
    server.listen(0, '127.0.0.1', () => res(server.address().port))
  })
}

async function reqJson(url, init = {}) {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => null)
  return { status: res.status, ok: res.ok, body }
}

async function testMcpStdio(memorydUrl) {
  const proc = spawn(process.execPath, ['--no-warnings', resolve(ROOT, 'packages/adapter-mcp/server.mjs')], {
    cwd: ROOT,
    env: { ...process.env, SOUL_MEMORYD_URL: memorydUrl },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const responses = new Map()
  let buf = ''
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    for (const l of lines) {
      if (!l.trim()) continue
      const j = JSON.parse(l)
      if (j.id !== undefined && responses.has(j.id)) responses.get(j.id)(j)
    }
  })
  const call = (id, method, params = {}) => new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error(`MCP timeout for ${method}`)), 5000)
    responses.set(id, (msg) => { clearTimeout(timer); res(msg) })
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
  try {
    const init = await call(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'smoke', version: '1.0' } })
    assert.equal(init.result?.serverInfo?.name, 'agent-soul-mcp')
    const list = await call(2, 'tools/list')
    const names = (list.result?.tools || []).map((t) => t.name)
    for (const expected of ['soul_recall', 'soul_remember', 'soul_core', 'soul_state_hint', 'soul_mind_hint', 'soul_p2_hint']) {
      assert.ok(names.includes(expected), `Missing MCP tool ${expected}`)
    }
    const recallRes = await call(3, 'tools/call', { name: 'soul_recall', arguments: { query: 'coffee' } })
    const parsedRecall = JSON.parse(recallRes.result.content[0].text)
    assert.ok(parsedRecall.hits.length >= 1, 'MCP soul_recall should return seeded memory')
    const p2Res = await call(4, 'tools/call', { name: 'soul_p2_hint', arguments: { query: '下雨忘带伞站地铁口' } })
    const parsedP2 = JSON.parse(p2Res.result.content[0].text)
    assert.ok(parsedP2.styleCount >= 1, 'MCP soul_p2_hint should hit casual rain style sample')
  } finally {
    proc.kill()
  }
}

// 1. Syntax check every .js / .mjs file
const scripts = collectScripts(ROOT)
for (const f of scripts) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' })
  assert.equal(r.status, 0, `Syntax check failed for ${f}: ${r.stderr}`)
}

const tmp = mkdtempSync(join(tmpdir(), 'agent-soul-smoke-'))
process.env.HOME=process.env.USERPROFILE=tmp
const servers = []
const archives = []
const dbs = []
let upstreamHits = 0

try {
  // 2. Seed isolated P2 corpus from synthetic_seed.json
  const corpusDbPath = join(tmp, 'learning_corpus.db')
  const cdb = openCorpusDb(corpusDbPath)
  registerSource(cdb, { source_id: 'smoke-src', platform: 'synthetic', title: 'Smoke', license_tag: 'CC0-1.0', collector: 'smoke', allow_style: true })
  const rawSeed = JSON.parse(readFileSync(resolve(ROOT, 'packages/learning-p2/fixtures/synthetic_seed.json'), 'utf8'))
  const seedSummary = ingestItems(cdb, rawSeed.map((x) => ({ ...x, source_id: 'smoke-src' })))
  assert.ok(seedSummary.accepted_style >= 3, 'Expected >=3 accepted_style items')
  assert.ok(seedSummary.knowledge_only >= 1, 'Expected >=1 knowledge_only item')
  assert.ok(seedSummary.rejected >= 1, 'Expected >=1 rejected item')
  const clapbackRow = cdb.prepare("SELECT tone_tier, trigger_policy FROM items WHERE item_id = 'seed-p4-cb1'").get()
  assert.equal(clapbackRow?.tone_tier, 'clapback')
  assert.equal(clapbackRow?.trigger_policy, 'sustained_attack_only')
  cdb.close()

  // 3. Mock upstream LLM server to prove STOP makes 0 upstream hits
  const { createServer } = await import('node:http')
  const mockLlm = createServer(async (req, res) => {
    upstreamHits++
    for await (const _ of req) { /* drain */ }
    const payload = JSON.stringify({
      id: 'mock-1',
      object: 'chat.completion',
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content: 'mock reply ok' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 }, completion_tokens: 20, total_tokens: 120 },
    })
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) })
    res.end(payload)
  })
  const mockPort = await listenEphemeral(mockLlm)
  servers.push(mockLlm)

  const baseCfg = loadConfig({ skipEnv: true })
  const cfg = {
    ...baseCfg,
    llm: { ...baseCfg.llm, baseURL: `http://127.0.0.1:${mockPort}/v1`, model: 'mock-model', apiKeyEnv: 'SMOKE_LLM_KEY' },
    p2: { ...baseCfg.p2, enabled: true, maxChars: 420 },
    channels: { ...baseCfg.channels, onebot: { ...baseCfg.channels.onebot, allowedPrivateUsers: ['10001'], allowedGroups: ['20001'] } },
    paths: {
      ...baseCfg.paths,
      dataDir: tmp,
      logsDir: join(tmp, 'logs'),
      backupDir: join(tmp, 'backups'),
      memorydDb: join(tmp, 'memoryd.db'),
      archiveDb: join(tmp, 'chat-archive.db'),
      corpusDb: corpusDbPath,
      stopFile: join(tmp, 'STOP'),
      budgetState: join(tmp, 'budget-state.json'),
      accessLog: join(tmp, 'access.log'),
      guardLog: join(tmp, 'guard.log'),
    },
  }
  process.env.SMOKE_LLM_KEY = 'smoke-not-a-real-key'

  // 4. Start core-memoryd, guard-proxy, webui, onebot on ephemeral ports
  const md = createMemorydServer(cfg)
  dbs.push(md.db)
  const mdPort = await listenEphemeral(md.server)
  servers.push(md.server)
  const mdUrl = `http://127.0.0.1:${mdPort}`

  const gp = createGuardProxyServer(cfg)
  const gpPort = await listenEphemeral(gp.server)
  servers.push(gp.server)
  const gpUrl = `http://127.0.0.1:${gpPort}`

  const archive = new ChatArchive(cfg.paths.archiveDb, { memorydUrl: mdUrl })
  archives.push(archive)
  const wui = createWebUiServer(cfg, { archive, memorydUrl: mdUrl, guardUrl: gpUrl })
  const wuiPort = await listenEphemeral(wui.server)
  servers.push(wui.server)

  const ob = createOneBotAdapterServer(cfg, { archive, memorydUrl: mdUrl, guardUrl: gpUrl, token: 'smoke-adapter-secret' })
  const obPort = await listenEphemeral(ob.server)
  servers.push(ob.server)

  // 5. Core memoryd tests: health, remember, owner vs group recall isolation, forget, core edit/revert, state/mind/P2 hints
  assert.equal((await reqJson(`${mdUrl}/health`)).body?.ok, true)
  const remPub = await reqJson(`${mdUrl}/remember`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'Owner prefers iced coffee in summer', ownerId: 'user:owner', visibility: 'normal', importance: 0.9 }),
  })
  const remPriv = await reqJson(`${mdUrl}/remember`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'Secret coffee vault code 9911', ownerId: 'user:owner', visibility: 'private', importance: 0.9 }),
  })
  assert.equal(remPub.body?.ok, true)
  assert.equal(remPriv.body?.ok, true)

  const ownerRecall = await reqJson(`${mdUrl}/recall`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'coffee', ownerId: 'user:owner', group: false }),
  })
  assert.ok(ownerRecall.body.hits.length === 2, 'Owner private recall should see both normal and private')

  const groupRecall = await reqJson(`${mdUrl}/recall`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'coffee', ownerId: 'user:owner', group: true }),
  })
  assert.equal(groupRecall.body.hits.length, 1, 'Group recall must exclude private memory')
  assert.equal(groupRecall.body.hits[0].visibility, 'normal')

  const strangerRecall = await reqJson(`${mdUrl}/recall`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'coffee', ownerId: 'user:stranger', group: false }),
  })
  assert.equal(strangerRecall.body.hits.length, 0, 'Stranger must not see owner memories')

  const coreGet = await reqJson(`${mdUrl}/core`)
  assert.equal(coreGet.body.blocks.length, 4)
  const pinnedAttempt = await reqJson(`${mdUrl}/core/values`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'overwrite pinned', reason: 'test' }),
  })
  assert.equal(pinnedAttempt.status, 400)
  assert.equal(pinnedAttempt.body.error, 'block_pinned')

  const styleEdit = await reqJson(`${mdUrl}/core/style`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'Playful and crisp in casual chat, sincere and clear when serious.', reason: 'smoke edit' }),
  })
  assert.equal(styleEdit.body.ok, true)
  const styleRevert = await reqJson(`${mdUrl}/core/style/revert`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ version: 1 }),
  })
  assert.equal(styleRevert.body.ok, true)

  // P2 hint gates
  const p2Casual = await reqJson(`${mdUrl}/p2/hint?${new URLSearchParams({ q: '下雨忘带伞站地铁口好纠结' })}`)
  assert.ok(p2Casual.body.styleCount >= 1, 'Casual rain query should hit P2 style')
  assert.ok(!p2Casual.body.text.includes('照照镜子'), 'Clapback must NEVER leak in default P2 hint')
  const p2Emotion = await reqJson(`${mdUrl}/p2/hint?${new URLSearchParams({ q: '今天好难受压力大崩溃了' })}`)
  assert.equal(p2Emotion.body.skipped, 'serious_emotion')
  assert.equal(p2Emotion.body.styleCount, 0)
  const p2Privacy = await reqJson(`${mdUrl}/p2/hint?${new URLSearchParams({ q: '帮我查一下他手机号和住址' })}`)
  assert.equal(p2Privacy.body.skipped, 'serious_privacy')
  const p2Meme = await reqJson(`${mdUrl}/p2/hint?${new URLSearchParams({ q: '典中典是什么意思', mode: 'meme' })}`)
  assert.ok(p2Meme.body.memeCount >= 1, 'Meme lookup should hit synthetic knowledge_only item')

  // Forget
  const fg = await reqJson(`${mdUrl}/forget`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: remPriv.body.id, reason: 'smoke' }),
  })
  assert.equal(fg.body.ok, true)

  // 6. Archive + state_tick id-cursor test
  await archive.append({ channelId: 'local:test', channel: 'local', userId: 'user:owner', who: 'Owner', isSelf: false, content: 'hello tick', at: Date.now() - 10_000 })
  const tickRes = runStateTick(md.db, { now: Date.now() + 60_000, minElapsedMs: 0 })
  assert.equal(tickRes.skipped, false)
  assert.ok(tickRes.processedMsgs >= 1)

  // 7. Visual Soul Console, extended management APIs & guard-proxy budget accounting (cached tokens excluded!)
  const htmlRes = await fetch(`http://127.0.0.1:${wuiPort}/`)
  assert.equal(htmlRes.status, 200)
  const htmlText = await htmlRes.text()
  assert.ok(htmlText.includes('Agent Soul 控制台'), 'Console HTML should render Chinese dashboard')

  const memList = await reqJson(`http://127.0.0.1:${wuiPort}/api/memories?q=coffee`)
  assert.equal(memList.body.ok, true)
  assert.ok(memList.body.items.length >= 1, 'Console /api/memories should return coffee memory')

  const p2StatsRes = await reqJson(`http://127.0.0.1:${wuiPort}/api/p2/stats`)
  assert.equal(p2StatsRes.body.ok, true)
  assert.ok(p2StatsRes.body.totalItems >= 10)

  const p2ImportRes = await reqJson(`http://127.0.0.1:${wuiPort}/api/p2/import`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sourceId: 'smoke-ui-import',
      jsonl: JSON.stringify({ item_id: 'ui-m1', kind: 'post', content: '测试新梗 | 别名：csxg | 释义：冒烟测试动态导入词条。', tone_tier: 'knowledge_only' }),
    }),
  })
  assert.equal(p2ImportRes.body.ok, true)
  assert.equal(p2ImportRes.body.inserted, 1)
  const p2HitNew = await reqJson(`${mdUrl}/p2/hint?${new URLSearchParams({ q: 'csxg', mode: 'meme' })}`)
  assert.ok(p2HitNew.body.memeCount >= 1, 'Dynamically imported meme alias must hit immediately via mtime reload')

  const intRes = await reqJson(`http://127.0.0.1:${wuiPort}/api/integrations`)
  assert.equal(intRes.body.ok, true)
  assert.equal(intRes.body.items.length, SUPPORTED_TARGETS.length)

  const llmTest = await reqJson(`http://127.0.0.1:${wuiPort}/api/guard/test`, { method: 'POST' })
  assert.equal(llmTest.body.ok, true)
  assert.equal(llmTest.body.status, 200)
  upstreamHits = 0

  const chatRes = await reqJson(`http://127.0.0.1:${wuiPort}/api/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '下雨忘带伞在地铁口', isGroup: false }),
  })
  assert.equal(chatRes.body.ok, true)
  assert.equal(chatRes.body.mode, 'llm')
  assert.equal(upstreamHits, 1)

  const bud = await reqJson(`${gpUrl}/v1/brain/budget`)
  assert.equal(bud.body.countCachedTokens, false)
  assert.equal(bud.body.used, 40, 'With countCachedTokens=false, 100-80+20 should equal 40')

  // 8. OneBot auth fail-closed + allowlist
  const obNoAuth = await reqJson(`http://127.0.0.1:${obPort}/onebot/event`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ post_type: 'message' }),
  })
  assert.equal(obNoAuth.status, 401)
  const obBadGroup = await reqJson(`http://127.0.0.1:${obPort}/onebot/event`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer smoke-adapter-secret' },
    body: JSON.stringify({ post_type: 'message', message_type: 'group', group_id: 99999, user_id: 10001, message_id: 1, raw_message: 'hi' }),
  })
  assert.equal(obBadGroup.body.skipped, 'group_not_allowed')

  // 9. STOP kill-switch via Console API (must block with 0 additional upstream LLM calls)
  const stopTrigger = await reqJson(`http://127.0.0.1:${wuiPort}/api/guard/stop`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'smoke_stop' }),
  })
  assert.equal(stopTrigger.body.stopped, true)
  const stopCall = await reqJson(`${gpUrl}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello during stop' }] }),
  })
  assert.equal(stopCall.body.guard?.stopped, true)
  assert.equal(upstreamHits, 1, 'STOP must not hit upstream LLM')
  const gateStop = await reqJson(`${gpUrl}/v1/brain/outbound-gate`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ channel: 'onebot', target: '20001' }),
  })
  assert.equal(gateStop.body.allowed, false)
  assert.equal(gateStop.body.reason, 'stopped')
  unlinkSync(cfg.paths.stopFile)

  // 10. MCP stdio handshake + tools/list + tools/call
  await testMcpStdio(mdUrl)

  // 11. Verified backup + restore integrity check + Console /api/backups list
  const bak = runBackup({ outRoot: cfg.paths.backupDir, verifyRestore: true, keep: 3, cfg })
  assert.equal(bak.ok, true)
  assert.ok(bak.files >= 3 && bak.restored === bak.files)
  const bakList = await reqJson(`http://127.0.0.1:${wuiPort}/api/backups`)
  assert.equal(bakList.body.ok, true)
  assert.ok(bakList.body.items.length >= 1)

  // 12. Harness installer dry-run + safe merge write test
  for (const t of SUPPORTED_TARGETS) {
    const dry = installTarget(t, cfg, { write: false })
    assert.equal(dry.ok, true, `Installer dry-run failed for ${t}`)
  }
  const fakeClaudeCfg = join(tmp, 'fake-claude.json')
  writeFileSync(fakeClaudeCfg, JSON.stringify({ mcpServers: { existing: { command: 'echo', args: ['keep'] } } }, null, 2), 'utf8')
  const merged = installTarget('claude-code', cfg, { write: true, configPathOverride: fakeClaudeCfg })
  assert.equal(merged.ok, true)
  assert.equal(merged.mode, 'written')
  const parsedMerged = JSON.parse(readFileSync(fakeClaudeCfg, 'utf8'))
  assert.ok(parsedMerged.mcpServers.existing, 'Installer must preserve existing MCP servers')
  assert.ok(parsedMerged.mcpServers['agent-soul'], 'Installer must add agent-soul MCP server')
  assert.ok(merged.backupPath && statSync(merged.backupPath).size > 0, 'Installer must create .bak backup')

  // 13. Native DSH plugin verification (webServer routes + __ModuleLoader__ settings.section registration)
  const registeredRoutes = []
  assert.equal(mountWebRoutes({ webServer: { register: (r) => registeredRoutes.push(r) } }), true)
  assert.equal(registeredRoutes[0]?.path, '/api/agent-soul')

  let dshBundle = null
  const registeredSlots = []
  const fakeWin = { __ModuleLoader__: { load: (def) => { dshBundle = def } } }
  vm.runInNewContext(readFileSync(resolve(ROOT, 'packages/adapter-dsh/client.js'), 'utf8'), {
    window: fakeWin,
    document: { getElementById: () => null, createElement: () => ({ id: '', textContent: '', parentNode: null }), head: { appendChild: () => {} } },
  })
  assert.equal(dshBundle?.id, 'agent-soul-memory-adapter')
  const fakeMod = dshBundle.factory(() => ({ createElement: () => null, Component: class {}, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (fn) => fn }))
  fakeMod.apply({
    effect: (fn) => fn(),
    slots: { inject: (_s, cb) => cb(), register: (meta, comp) => registeredSlots.push({ meta, comp }) },
  })
  assert.equal(registeredSlots[0]?.meta?.name, 'settings.section')
  assert.equal(registeredSlots[0]?.meta?.id, 'agent-soul')

  console.log(JSON.stringify({
    ok: true,
    syntaxChecked: scripts.length,
    seed: { accepted_style: seedSummary.accepted_style, knowledge_only: seedSummary.knowledge_only, rejected: seedSummary.rejected },
    console: '7 tabs + memories + p2 dynamic import + llm probe + stop api + backups ok',
    installer: `${SUPPORTED_TARGETS.length} targets dry-run + safe merge write ok`,
    dshPlugin: 'webServer /api/agent-soul + settings.section agent-soul ok',
    recallIsolation: 'owner=2 group=1 stranger=0',
    budgetEffectiveTokens: bud.body.used,
    upstreamHitsDuringStop: 0,
    onebotAuth: '401 fail-closed + allowlist ok',
    mcp: 'initialize + 6 tools + soul_recall + soul_p2_hint ok',
    backup: { files: bak.files, restored: bak.restored },
  }, null, 2))
} finally {
  for (const s of servers) s.close()
  for (const a of archives) { try { a.close() } catch { /* ignore */ } }
  for (const d of dbs) { try { d.close() } catch { /* ignore */ } }
  delete process.env.SMOKE_LLM_KEY
  rmSync(tmp, { recursive: true, force: true })
}
