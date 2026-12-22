// Unified config loader for agent-soul (zero hardcoded user paths or personal IDs).
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = resolve(HERE, '..', '..')

let dotenvLoaded = false
export function loadDotEnv(envPath = resolve(REPO_ROOT, '.env')) {
  if (dotenvLoaded) return
  dotenvLoaded = true
  if (!existsSync(envPath)) return
  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = val
  }
}

export function deepMerge(base, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch
  const out = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    out[k] = (v && typeof v === 'object' && !Array.isArray(v) && base?.[k] && typeof base[k] === 'object')
      ? deepMerge(base[k], v)
      : v
  }
  return out
}

export function resolveFromRoot(p, baseDir = REPO_ROOT) {
  if (!p) return baseDir
  return isAbsolute(p) ? p : resolve(baseDir, p)
}

export function loadConfig({ configPath = null, skipEnv = false } = {}) {
  if (!skipEnv) loadDotEnv()
  const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
  const examplePath = resolve(REPO_ROOT, 'soul.config.example.json')
  const base = existsSync(examplePath) ? readJson(examplePath) : {}
  const chosenPath = configPath
    ? resolve(configPath)
    : (process.env.SOUL_CONFIG ? resolve(process.env.SOUL_CONFIG) : resolve(REPO_ROOT, 'soul.config.json'))
  const userCfg = existsSync(chosenPath) ? readJson(chosenPath) : {}
  const cfg = deepMerge(base, userCfg)

  const dataDir = process.env.SOUL_HOME
    ? resolve(process.env.SOUL_HOME)
    : resolveFromRoot(cfg.dataDir || './data')
  const backupDir = resolveFromRoot(cfg.backupDir || './backups')

  if (process.env.LLM_BASE_URL) cfg.llm.baseURL = process.env.LLM_BASE_URL
  if (process.env.LLM_MODEL) cfg.llm.model = process.env.LLM_MODEL
  if (process.env.EMBEDDING_BASE_URL) {
    cfg.embedding.baseURL = process.env.EMBEDDING_BASE_URL
    cfg.embedding.enabled = true
  }
  if (process.env.EMBEDDING_MODEL) cfg.embedding.model = process.env.EMBEDDING_MODEL
  if (process.env.SOUL_MEMORYD_PORT) cfg.ports.memoryd = Number(process.env.SOUL_MEMORYD_PORT)
  if (process.env.SOUL_GUARD_PORT) cfg.ports.guardProxy = Number(process.env.SOUL_GUARD_PORT)
  if (process.env.SOUL_WEBUI_PORT) cfg.ports.webUi = Number(process.env.SOUL_WEBUI_PORT)
  if (process.env.SOUL_ONEBOT_PORT) cfg.ports.onebot = Number(process.env.SOUL_ONEBOT_PORT)

  const paths = {
    configPath: chosenPath,
    dataDir,
    backupDir,
    memorydDb: process.env.MEMORYD_DB || resolve(dataDir, 'memoryd.db'),
    archiveDb: process.env.CHAT_ARCHIVE_DB || resolve(dataDir, 'chat-archive.db'),
    corpusDb: process.env.P2_CORPUS_DB || resolve(dataDir, 'learning_corpus.db'),
    stopFile: process.env.GUARD_PROXY_STOP_FILE || resolve(dataDir, 'STOP'),
    budgetState: process.env.GUARD_PROXY_BUDGET_STATE || resolve(dataDir, 'autonomy-budget-state.json'),
    accessLog: process.env.MEMORYD_ACCESS_LOG || resolve(dataDir, 'memoryd-access.log'),
    guardLog: process.env.GUARD_PROXY_LOG || resolve(dataDir, 'llm-guard-proxy.log'),
    logsDir: resolve(dataDir, 'logs'),
    pidsFile: resolve(dataDir, 'pids.json'),
  }

  return { ...cfg, paths }
}

export function ensureDataDirs(cfg) {
  mkdirSync(cfg.paths.dataDir, { recursive: true })
  mkdirSync(cfg.paths.logsDir, { recursive: true })
  mkdirSync(cfg.paths.backupDir, { recursive: true })
}

export function readApiKey(envName, fallback = '') {
  loadDotEnv()
  if (!envName) return fallback
  const v = process.env[envName]
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : fallback
}
