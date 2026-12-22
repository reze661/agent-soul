#!/usr/bin/env node
// Unified CLI for agent-soul: init | start | stop | status | backup | audit | mcp | test
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDataDirs, loadConfig, REPO_ROOT } from '../packages/shared/config.mjs'
import { installTarget, SUPPORTED_TARGETS } from '../packages/shared/installers.mjs'
import { ensureMemorydSchema } from '../packages/core-memoryd/schema.mjs'
import { runBackup } from '../packages/core-memoryd/backup.mjs'
import { ingestItems, openCorpusDb, registerSource } from '../packages/learning-p2/corpus_pipeline.mjs'

const cmd = process.argv[2] || 'help'
const cfg = loadConfig()

function seedCorpus(dbPath) {
  const seedFile = resolve(REPO_ROOT, 'packages/learning-p2/fixtures/synthetic_seed.json')
  const raw = JSON.parse(readFileSync(seedFile, 'utf8'))
  const db = openCorpusDb(dbPath)
  try {
    registerSource(db, {
      source_id: 'starter-synthetic',
      platform: 'synthetic',
      title: 'Starter Synthetic Seed',
      license_tag: 'CC0-1.0',
      collector: 'agent-soul-init',
      allow_style: true,
    })
    const existing = new Set(db.prepare('SELECT item_id FROM items').all().map((r) => r.item_id))
    const fresh = raw
      .filter((item) => !existing.has(item.item_id))
      .map((item) => ({ ...item, source_id: 'starter-synthetic' }))
    if (fresh.length === 0) return { inserted: 0, skipped: raw.length }
    const summary = ingestItems(db, fresh)
    return { inserted: summary.total, accepted_style: summary.accepted_style, knowledge_only: summary.knowledge_only, rejected: summary.rejected }
  } finally {
    db.close()
  }
}

async function healthOf(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
    if (!res.ok) return { ok: false, status: res.status }
    return await res.json()
  } catch (err) {
    return { ok: false, error: String(err?.message || err) }
  }
}

function isPidAlive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

function spawnDetached(name, scriptRel) {
  const script = resolve(REPO_ROOT, scriptRel)
  const logFile = resolve(cfg.paths.logsDir, `${name}.log`)
  const fd = openSync(logFile, 'a')
  const child = spawn(process.execPath, ['--no-warnings', script], {
    cwd: REPO_ROOT,
    detached: true,
    stdio: ['ignore', fd, fd],
    env: process.env,
    windowsHide: true,
  })
  child.unref()
  return { name, pid: child.pid, logFile }
}

function runSub(scriptRel, extraArgs = [], inherit = true) {
  return new Promise((resolveCode) => {
    const child = spawn(process.execPath, ['--no-warnings', resolve(REPO_ROOT, scriptRel), ...extraArgs], {
      cwd: REPO_ROOT,
      stdio: inherit ? 'inherit' : 'pipe',
      env: process.env,
    })
    child.on('exit', (code) => resolveCode(code ?? 0))
  })
}

switch (cmd) {
  case 'init': {
    ensureDataDirs(cfg)
    const cfgDst = resolve(REPO_ROOT, 'soul.config.json')
    const cfgSrc = resolve(REPO_ROOT, 'soul.config.example.json')
    const envDst = resolve(REPO_ROOT, '.env')
    const envSrc = resolve(REPO_ROOT, '.env.example')
    const created = []
    if (!existsSync(cfgDst) && existsSync(cfgSrc)) { copyFileSync(cfgSrc, cfgDst); created.push('soul.config.json') }
    if (!existsSync(envDst) && existsSync(envSrc)) { copyFileSync(envSrc, envDst); created.push('.env') }
    const mdb = new DatabaseSync(cfg.paths.memorydDb)
    ensureMemorydSchema(mdb, cfg.persona)
    mdb.close()
    const seed = seedCorpus(cfg.paths.corpusDb)
    console.log(JSON.stringify({ ok: true, created, dataDir: cfg.paths.dataDir, memorydDb: cfg.paths.memorydDb, corpusSeed: seed }, null, 2))
    break
  }

  case 'start': {
    ensureDataDirs(cfg)
    if (existsSync(cfg.paths.pidsFile)) {
      const prev = JSON.parse(readFileSync(cfg.paths.pidsFile, 'utf8'))
      const alive = (prev.services || []).filter((s) => isPidAlive(s.pid))
      if (alive.length > 0) {
        console.log(JSON.stringify({ ok: false, error: 'already_running', alive }))
        process.exit(1)
      }
    }
    const services = [
      spawnDetached('core-memoryd', 'packages/core-memoryd/server.mjs'),
      spawnDetached('guard-proxy', 'packages/guard-proxy/server.mjs'),
      spawnDetached('state-tick', 'packages/core-memoryd/state_tick.mjs'),
    ]
    if (cfg.channels?.webUi?.enabled !== false) {
      services.push(spawnDetached('cli-webui', 'packages/channels/cli-webui/server.mjs'))
    }
    if (cfg.channels?.onebot?.enabled === true) {
      services.push(spawnDetached('onebot-qq', 'packages/channels/onebot-qq/server.mjs'))
    }
    writeFileSync(cfg.paths.pidsFile, JSON.stringify({ startedAt: new Date().toISOString(), services }, null, 2), 'utf8')
    await new Promise((r) => setTimeout(r, 1200))
    const status = {
      memoryd: await healthOf(`http://127.0.0.1:${cfg.ports.memoryd}/health`),
      guardProxy: await healthOf(`http://127.0.0.1:${cfg.ports.guardProxy}/health`),
      ...(cfg.channels?.webUi?.enabled !== false ? { webUi: await healthOf(`http://127.0.0.1:${cfg.ports.webUi}/health`) } : {}),
      ...(cfg.channels?.onebot?.enabled === true ? { onebot: await healthOf(`http://127.0.0.1:${cfg.ports.onebot}/health`) } : {}),
    }
    console.log(JSON.stringify({ ok: true, services, status }, null, 2))
    break
  }

  case 'stop': {
    if (!existsSync(cfg.paths.pidsFile)) {
      console.log(JSON.stringify({ ok: true, note: 'no pids.json found' }))
      break
    }
    const data = JSON.parse(readFileSync(cfg.paths.pidsFile, 'utf8'))
    const results = []
    for (const s of data.services || []) {
      let stopped = false
      if (isPidAlive(s.pid)) {
        try { process.kill(s.pid, 'SIGTERM'); stopped = true } catch { /* ignore */ }
      }
      results.push({ name: s.name, pid: s.pid, signalSent: stopped })
    }
    try { unlinkSync(cfg.paths.pidsFile) } catch { /* ignore */ }
    console.log(JSON.stringify({ ok: true, results }, null, 2))
    break
  }

  case 'status': {
    const out = {
      memoryd: await healthOf(`http://127.0.0.1:${cfg.ports.memoryd}/health`),
      guardProxy: await healthOf(`http://127.0.0.1:${cfg.ports.guardProxy}/health`),
      webUi: await healthOf(`http://127.0.0.1:${cfg.ports.webUi}/health`),
      onebot: await healthOf(`http://127.0.0.1:${cfg.ports.onebot}/health`),
    }
    console.log(JSON.stringify(out, null, 2))
    break
  }

  case 'backup': {
    console.log(JSON.stringify(runBackup({ cfg }), null, 2))
    break
  }

  case 'audit': {
    process.exit(await runSub('packages/learning-p2/corpus_cli.mjs', ['--db', cfg.paths.corpusDb, '--audit']))
    break
  }

  case 'install': {
    const target = process.argv[3] || ''
    if (!target || target === 'list') {
      console.log(JSON.stringify({ ok: true, supported: SUPPORTED_TARGETS, usage: 'node bin/agent-soul.mjs install <target> [--write] [--config <path>]' }, null, 2))
      break
    }
    const write = process.argv.includes('--write')
    const cfgIdx = process.argv.indexOf('--config')
    const configPathOverride = cfgIdx >= 0 && process.argv[cfgIdx + 1] ? process.argv[cfgIdx + 1] : null
    const res = installTarget(target, cfg, { write, configPathOverride })
    console.log(JSON.stringify(res, null, 2))
    if (!res.ok) process.exit(1)
    break
  }

  case 'mcp': {
    await import('../packages/adapter-mcp/server.mjs')
    break
  }

  case 'test': {
    process.exit(await runSub('scripts/smoke_test.mjs'))
    break
  }

  default: {
    console.log([
      'agent-soul CLI',
      'Usage: node bin/agent-soul.mjs <command>',
      '  init    Create config/.env from examples, init SQLite schemas, seed starter P2 corpus',
      '  start   Start core-memoryd, guard-proxy, state-tick, webUi (and optional onebot)',
      '  stop    Stop background services recorded in data/pids.json',
      '  status  Query health endpoints',
      '  backup  Snapshot SQLite DBs with SHA-256 manifest + restore verification',
      '  audit   Run P2 learning corpus safety & provenance audit',
      '  install Generate or safely merge config for dsh | claude-code | codex | cursor | opencode | mcp',
      '  mcp     Start stdio JSON-RPC 2.0 MCP server',
      '  test    Run isolated end-to-end smoke test suite',
    ].join('\n'))
  }
}
