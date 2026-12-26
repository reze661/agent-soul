// Privacy & secret leak scanner for agent-soul.
// Fails (non-zero exit) if personal identifiers, local private paths, secrets, or runtime DB/log artifacts exist.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..')

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'data', 'backups'])
const TEXT_EXT = /\.(mjs|js|cjs|ts|json|md|txt|yml|yaml|html|css|svg|example)$/i

// Maintainer-specific terms stay outside version control. Never echo the values.
const localTerms = (process.env.AGENT_SOUL_PRIVATE_TERMS || '').split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
const FORBIDDEN_CONTENT = [
  ...localTerms.map(value => ({ id: 'local_private_term', re: { test: line => line.includes(value) } })),
  { id: 'windows_user_path', re: /\b[a-z]:[\\/]+Users[\\/]+(?!Public\b|Default\b|example\b|demo\b)[^\\/\s]+[\\/]/i },
  { id: 'unix_user_path', re: /\/(?:home|Users)\/(?!example\b|demo\b)[^/\s]+\/[^/\s]/ },
  { id: 'private_key_material', re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { id: 'tieba_cookie', re: new RegExp('BDUSS' + '=', 'i') },
  { id: 'stoken_cookie', re: new RegExp('STOKEN' + '=', 'i') },
  { id: 'openai_like_key', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { id: 'personal_share_key', re: /asr1_[a-f0-9]{64}/i },
  { id: 'github_pat', re: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { id: 'aws_key', re: /\bAKIA[0-9A-Z]{16}\b/ },
]

const FORBIDDEN_BASENAME = /^(?:\.env|soul\.config\.json|cookie\.txt|jar\.txt|pids\.json|autonomy-budget-state\.json)$/i
const FORBIDDEN_EXT = /\.(db|db-wal|db-shm|sqlite|sqlite-wal|sqlite-shm|sqlite-journal|retention|generation|share-key|log)$/i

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
