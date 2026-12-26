// Research fixture only. No host, live database, model, browser or delivery adapter.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { summarize } from '../packages/persona/interests.mjs'

const script = fileURLToPath(import.meta.url)
const day = 86_400_000
export const start = Date.parse('2026-05-08T18:00:00+08:00')
const hash = data => createHash('sha256').update(data).digest('hex')
const save = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
const topics = {
  art: { label: '晚霞里有几种颜色', frames: [['杏','蓝','蓝','紫'], ['杏','杏','蓝','蓝']] },
  cat: { label: '小猫来过几个地方', frames: [['窗边','窗边','纸箱','窗边'], ['纸箱','椅背','椅背','窗边']] }
}

// The history and the two available activities are authored test data.
export function history(topic, actor = 'self') {
  const text = {
    art: ['这段光影很美', '我喜欢这组配色', '傍晚的画面真好看'],
    cat: ['小猫伸爪好可爱', '猫咪趴在窗边好好玩', '猫爪勾住纸箱真有趣']
  }
  return text[topic].map((impression, i) => ({
    actor, impression, at: start - [26, 23, 1][i] * 3_600_000
  }))
}

export function prepare(dir) {
  mkdirSync(dir) // Refuse an existing output directory, even when empty.
  for (const [topic, data] of Object.entries(topics)) {
    data.frames.forEach((samples, i) => save(join(dir, topic + '-' + (i + 1) + '.json'), samples))
  }
}

function observe(topic, n) {
  const source = topic + '-' + n + '.json'
  const bytes = readFileSync(source)
  const samples = JSON.parse(bytes)
  if (!Array.isArray(samples) || samples.length !== 4 ||
      samples.some(s => typeof s !== 'string' || !s.trim() || s.length > 12)) throw Error('bad sample')
  return { source, sha256: hash(bytes), distinct: new Set(samples).size }
}

function tick({ now, rows, granted, stopped, budget }) {
  const rest = reason => ({ outcome: 'rest', reason })
  if (stopped !== false || granted !== true || !Number.isSafeInteger(budget) || budget < 1) return rest('closed')
  if (!Number.isSafeInteger(now) || ![start, start + day].includes(now)) return rest('outside-window')
  const later = now === start + day
  const file = later ? 'result.json' : 'question.json'
  if (existsSync(file) || existsSync('result.json')) return rest('already-recorded')
  const eligible = rows.filter(row => row.actor === 'self')
  const ranked = summarize(eligible, now).filter(item => Object.hasOwn(topics, item.key))
  if (!ranked.length) return rest('no-interest')
  if (ranked[0].score === ranked[1]?.score) return rest('tie')
  const { key: topic, hits, days } = ranked[0]
  const title = topics[topic].label
  const question = title + '，下一组会更多吗？'
  let record
  try {
    if (!later) {
      const first = observe(topic, 1)
      record = { outcome: 'open', at: now, topic, hits, days, question, first }
    } else {
      if (!existsSync('question.json')) return rest('no-question')
      const previous = JSON.parse(readFileSync('question.json', 'utf8'))
      if (previous.topic !== topic) return rest('interest-changed')
      const first = observe(topic, 1)
      if (previous.at !== start || previous.question !== question || previous.outcome !== 'open' ||
          previous.first?.source !== first.source || previous.first.sha256 !== first.sha256 ||
          previous.first.distinct !== first.distinct) return rest('invalid-evidence')
      const second = observe(topic, 2)
      record = { outcome: 'finished', at: now, topic, hits, days, question: previous.question,
        first, second, difference: second.distinct - first.distinct }
    }
  } catch {
    return rest('invalid-evidence')
  }
  try {
    save(file, record)
  } catch (err) {
    if (err.code === 'EEXIST') return rest('already-recorded')
    throw err
  }
  return record
}

// Each simulated date gets a fresh process. Only the test clock, controls and
// impressions arrive over stdin. The open question must come from disk.
export function step(dir, rows, date = 1, overrides = {}) {
  const input = JSON.stringify({ rows, now: start + (date - 1) * day,
    granted: true, stopped: false, budget: 1, ...overrides })
  const child = spawnSync(process.execPath, [script, '--fixture-tick'], {
    cwd: dir, input, encoding: 'utf8', timeout: 10000, windowsHide: true
  })
  if (child.error || child.status !== 0) throw child.error || Error(child.stderr)
  return JSON.parse(child.stdout)
}

export function run(root) {
  const art = history('art'), cat = history('cat')
  const cases = [
    ['art', art], ['cat', cat], ['other', history('cat', 'owner')], ['empty', []],
    ['tie', [...art, ...cat]], ['withdrawn', art, { granted: false }],
    ['stop', cat, { stopped: true }], ['budget', art, { budget: 0 }],
    ['reconsider', art, { rows: [...art, { actor: 'self', impression: '配色看腻了', at: start + 1 }] }]
  ]
  const report = []
  for (const [id, rows, next] of cases) {
    const dir = join(root, id)
    prepare(dir)
    save(join(dir, 'inputs.json'), { rows, next: next ?? {} })
    const first = step(dir, rows)
    const second = step(dir, rows, 2, next)
    const replay = step(dir, rows, 2, next)
    report.push({ id, first, second, replay })
  }
  save(join(root, 'report.json'), report)
  return report
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  const output = process.argv[2]
  if (output === '--fixture-tick') {
    process.stdout.write(JSON.stringify(tick(JSON.parse(readFileSync(0, 'utf8')))))
  } else {
    const root = output ? resolve(output) : mkdtempSync(join(tmpdir(), 'soul-probe-'))
    if (output) mkdirSync(root)
    for (const { id, first, second, replay } of run(root)) {
      console.log(id, first.topic ?? first.reason, second.difference ?? second.reason, replay.reason)
    }
    console.log(join(root, 'report.json'))
  }
}
