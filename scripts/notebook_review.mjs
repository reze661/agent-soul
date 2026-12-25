// Offline review only. Do not load the service, its environment or its secrets.
import { createHash } from 'node:crypto'
import {
  closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  inspectLegacyNotebookCandidates, LEGACY_NOTEBOOK_LIMITS, readReviewedNotebook,
} from '../packages/core-memoryd/legacy-notebook.mjs'

const root = realpathSync.native(fileURLToPath(new URL('..', import.meta.url)))
const check = ok => { if (!ok) throw Error('invalid input') }
const outside = (parent, path) => {
  const rel = relative(parent, path)
  return isAbsolute(rel) || rel.startsWith('..' + sep)
}

// Validate names before any filesystem calls. Check each parent separately so
// even an existing link to an otherwise valid local directory is refused.
function localName(input) {
  check(typeof input === 'string' && isAbsolute(input) && !/^[/\\]{2}/.test(input))
  const tail = input.replace(/^[A-Za-z]:[/\\]/, '')
  check(!/[:\x00-\x1f]/.test(tail) && !tail.split(/[/\\]/).includes('..'))
  if (process.platform === 'win32') {
    check(/^[A-Za-z]:[/\\]/.test(input))
    for (const part of tail.split(/[/\\]/)) {
      check(!/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))
    }
  }
  const path = resolve(input)
  const parents = []
  for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) parents.push(dir)
  for (const dir of parents.reverse()) check(lstatSync(dir).isDirectory())
  const actual = join(realpathSync.native(dirname(path)), basename(path))
  check(!/^[/\\]{2}/.test(actual) && outside(root, actual))
  return actual
}

function plainFile(path) {
  const st = lstatSync(path, { bigint: true })
  check(st.isFile() && st.nlink === 1n)
  return st
}

function readBounded(path, limit) {
  const st = plainFile(path)
  check(st.size > 0n && st.size <= BigInt(limit))
  const same = other => other.isFile() && other.nlink === 1n && other.ino === st.ino && other.dev === st.dev &&
    other.size === st.size && other.mtimeNs === st.mtimeNs && other.ctimeNs === st.ctimeNs
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    check(same(fstatSync(fd, { bigint: true })))
    const bytes = Buffer.alloc(Number(st.size))
    for (let offset = 0; offset < bytes.length;) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, null)
      check(n > 0)
      offset += n
    }
    check(same(fstatSync(fd, { bigint: true })) && same(plainFile(path)))
    return bytes
  } finally { closeSync(fd) }
}

function config(input) {
  const file = localName(input)
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(readBounded(file, 131072))
  const user = JSON.parse(raw, (key, value) => {
    check(!['__proto__', 'prototype', 'constructor'].includes(key))
    return value
  })
  check(user?.version === 1)
  const c = user.channels.onebot
  const dataDir = localName(user.dataDir)
  const dir = lstatSync(dataDir, { throwIfNoEntry: false })
  check(!dir || dir.isDirectory())
  const ownerRoot = dir ? realpathSync.native(dataDir) : dataDir
  const legacyDbPath = localName(c.notebook.legacyDbPath)
  const legacyReviewPath = localName(c.notebook.legacyReviewPath)
  for (const path of [legacyDbPath, legacyReviewPath]) {
    check(outside(ownerRoot, path) && relative(file, path) !== '')
  }
  for (const suffix of ['', '-wal', '-journal', '-shm']) check(relative(legacyDbPath + suffix, legacyReviewPath) !== '')
  plainFile(legacyDbPath)
  // ownerLocation supplies the same missing persona defaults as the DSH loader.
  return {
    paths: { dataDir: ownerRoot },
    persona: { ownerId: user.persona?.ownerId, characterId: user.persona?.characterId },
    channels: { onebot: {
      ownerId: c.ownerId, selfId: c.selfId, handoffId: c.handoffId,
      notebook: { legacyDbPath, legacyReviewPath, legacyReviewSha256: '' },
    } },
  }
}

function prepare(cfg) {
  const path = cfg.channels.onebot.notebook.legacyReviewPath
  check(!lstatSync(path, { throwIfNoEntry: false }))
  const overview = inspectLegacyNotebookCandidates(cfg)
  const draft = {
    ...overview,
    items: overview.items.map(item => ({
      ...item, selected: false, ownerChecked: false, privacyChecked: false,
      revocationChecked: false, dateChecked: false,
    })),
  }
  const bytes = Buffer.from(JSON.stringify(draft, null, 2) + '\n')
  check(bytes.length <= LEGACY_NOTEBOOK_LIMITS.maxReviewBytes && localName(path) === path)
  writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 })
  return { candidates: draft.items.length }
}

function verify(cfg) {
  const notebook = cfg.channels.onebot.notebook
  const bytes = readBounded(notebook.legacyReviewPath, LEGACY_NOTEBOOK_LIMITS.maxReviewBytes)
  const legacyReviewSha256 = createHash('sha256').update(bytes).digest('hex')
  // Pin the proposed hash only in this process. The operator updates the
  // runtime configuration separately after checking both approved counts.
  notebook.legacyReviewSha256 = legacyReviewSha256
  const { diary, people } = readReviewedNotebook(cfg)
  return { legacyReviewSha256, diary: diary.length, people: people.length }
}

const [, , command, file] = process.argv
if (process.argv.length !== 4 || !['prepare', 'verify'].includes(command)) {
  console.error('Usage: node scripts/notebook_review.mjs prepare|verify <absolute-config.json>')
  process.exitCode = 2
} else {
  try {
    const cfg = config(file)
    console.log(JSON.stringify(command === 'prepare' ? prepare(cfg) : verify(cfg)))
  } catch {
    // Never print paths, configuration strings, SQLite diagnostics or text.
    console.error(command === 'prepare' ? 'Cannot prepare notebook review.' : 'Cannot verify notebook review.')
    process.exitCode = 1
  }
}
