// Verified SQLite snapshot backup (VACUUM INTO + SHA-256 manifest + PRAGMA integrity_check).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from '../shared/config.mjs'

const sha256File = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')

function snapshotSqlite(srcPath, dstPath) {
  const src = new DatabaseSync(`file:${srcPath.replace(/\\/g, '/')}?mode=ro`, { readOnly: true })
  try {
    src.exec(`VACUUM INTO '${dstPath.replace(/\\/g, '/')}'`)
  } finally {
    src.close()
  }
  const check = new DatabaseSync(dstPath, { readOnly: true })
  try {
    const integrity = check.prepare('PRAGMA integrity_check').get()?.integrity_check
    assert.equal(integrity, 'ok', `integrity_check failed for ${dstPath}: ${integrity}`)
    const tables = check.prepare("SELECT count(*) c FROM sqlite_master WHERE type='table'").get().c
    return { integrity, tables, bytes: statSync(dstPath).size, sha256: sha256File(dstPath) }
  } finally {
    check.close()
  }
}

export function runBackup({ outRoot = null, verifyRestore = true, keep = 14, cfg = null } = {}) {
  const appCfg = cfg ?? loadConfig()
  const root = resolve(outRoot || appCfg.paths.backupDir)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const snapDir = join(root, `snap-${stamp}`)
  mkdirSync(snapDir, { recursive: true })

  const manifest = { version: 'agent-soul-backup-v1', createdAt: new Date().toISOString(), files: [] }
  for (const [name, src] of [
    ['memoryd.db', appCfg.paths.memorydDb],
    ['chat-archive.db', appCfg.paths.archiveDb],
    ['learning_corpus.db', appCfg.paths.corpusDb],
  ]) {
    if (!existsSync(src)) {
      manifest.files.push({ name, kind: 'sqlite', skipped: true })
      continue
    }
    const info = snapshotSqlite(src, join(snapDir, name))
    manifest.files.push({ name, kind: 'sqlite', ...info })
  }

  for (const [name, src] of [['autonomy-budget-state.json', appCfg.paths.budgetState]]) {
    if (!existsSync(src)) continue
    const dst = join(snapDir, name)
    copyFileSync(src, dst)
    manifest.files.push({ name, kind: 'file', bytes: statSync(dst).size, sha256: sha256File(dst) })
  }

  writeFileSync(join(snapDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')

  let restored = 0
  if (verifyRestore) {
    const tmp = mkdtempSync(join(tmpdir(), 'agent-soul-restore-'))
    try {
      for (const f of manifest.files) {
        if (f.skipped) continue
        const dst = join(tmp, f.name)
        copyFileSync(join(snapDir, f.name), dst)
        assert.equal(sha256File(dst), f.sha256, `SHA mismatch on ${f.name}`)
        if (f.kind === 'sqlite') {
          const v = new DatabaseSync(dst, { readOnly: true })
          try {
            assert.equal(v.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
          } finally { v.close() }
        }
        restored++
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  const snaps = readdirSync(root).filter((d) => d.startsWith('snap-')).sort()
  while (snaps.length > keep) {
    rmSync(join(root, snaps.shift()), { recursive: true, force: true })
  }
  return { ok: true, snapDir, files: manifest.files.filter((f) => !f.skipped).length, restored }
}

export function listBackups(cfg = null) {
  const appCfg = cfg ?? loadConfig()
  const root = resolve(appCfg.paths.backupDir)
  if (!existsSync(root)) return []
  return readdirSync(root)
    .filter((d) => d.startsWith('snap-'))
    .sort()
    .reverse()
    .slice(0, 30)
    .map((name) => {
      const mPath = join(root, name, 'manifest.json')
      let manifest = null
      if (existsSync(mPath)) {
        try { manifest = JSON.parse(readFileSync(mPath, 'utf8')) } catch { manifest = null }
      }
      return {
        name,
        path: join(root, name),
        createdAt: manifest?.createdAt ?? null,
        files: (manifest?.files || []).filter((f) => !f.skipped).map((f) => ({ name: f.name, bytes: f.bytes, integrity: f.integrity })),
      }
    })
}
