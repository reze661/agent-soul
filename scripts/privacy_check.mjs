// Privacy & secret leak scanner for agent-soul.
// Fails (non-zero exit) if personal identifiers, local private paths, secrets, or runtime DB/log artifacts exist.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..')

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'data', 'backups'])
const TEXT_EXT = /\.(mjs|js|cjs|ts|json|md|txt|yml|yaml|example)$/i

// Construct patterns without embedding raw sensitive strings verbatim in this file.
const FORBIDDEN_CONTENT = [
  { id: 'personal_id_a', re: new RegExp('110' + '63') },
  { id: 'personal_name_cn', re: /\u6210\u6587\u6770/ },
  { id: 'personal_role_cn', re: /\u8001\u7238/ },
  { id: 'legacy_bot_name', re: /\u5927\u80a5\u9c7c/ },
  { id: 'legacy_root_dir', re: new RegExp('e:[\\\\/]+' + '\u9c7c', 'i') },
  { id: 'legacy_dev_dir', re: new RegExp('e:[\\\\/]+' + 'dafeiyu', 'i') },
  { id: 'legacy_backup_dir', re: new RegExp('feiyu' + '-backups', 'i') },
  { id: 'tieba_cookie', re: new RegExp('BDUSS' + '=', 'i') },
  { id: 'stoken_cookie', re: new RegExp('STOKEN' + '=', 'i') },
  { id: 'openai_like_key', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { id: 'github_pat', re: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { id: 'aws_key', re: /\bAKIA[0-9A-Z]{16}\b/ },
]

const FORBIDDEN_BASENAME = /^(?:\.env|soul\.config\.json|cookie\.txt|jar\.txt|pids\.json|autonomy-budget-state\.json)$/i
const FORBIDDEN_EXT = /\.(db|db-wal|db-shm|sqlite|log)$/i

function isGitIgnored(relPath) {
  const r = spawnSync('git', ['check-ignore', '-q', relPath], { cwd: ROOT, stdio: 'ignore' })
  return r.status === 0
}

const findings = []

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const rel = relative(ROOT, full).replace(/\\/g, '/')
    const st = statSync(full)
    if (st.isDirectory()) {
      if (IGNORE_DIRS.has(name)) continue
      walk(full)
      continue
    }
    if (FORBIDDEN_BASENAME.test(name) || FORBIDDEN_EXT.test(name)) {
      // Allow local gitignored runtime configs (.env / soul.config.json); fail if tracked or unignored.
      if ((name === '.env' || name === 'soul.config.json') && isGitIgnored(rel)) continue
      findings.push({ file: rel, rule: 'forbidden_artifact_file' })
      continue
    }
    if (!TEXT_EXT.test(name) && name !== '.gitignore' && name !== '.env.example' && name !== 'LICENSE') continue
    if (rel === 'scripts/privacy_check.mjs') continue
    const text = readFileSync(full, 'utf8')
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      for (const rule of FORBIDDEN_CONTENT) {
        if (rule.re.test(lines[i])) {
          findings.push({ file: rel, line: i + 1, rule: rule.id })
        }
      }
    }
  }
}

walk(ROOT)

if (findings.length > 0) {
  console.error(JSON.stringify({ ok: false, count: findings.length, findings }, null, 2))
  process.exit(1)
}
console.log(JSON.stringify({ ok: true, scannedRoot: ROOT, findings: 0 }))
