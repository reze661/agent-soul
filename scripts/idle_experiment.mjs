// Offline, deterministic, synthetic spaces only. Each phase runs in a new Node process.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { history, start } from './autonomy_probe.mjs'

const script = fileURLToPath(import.meta.url)
const hour = 3_600_000, intervalMs = 12 * hour
const settled = start + hour, evening = start + 2 * hour, morning = evening + intervalMs
const soulId = 'synthetic-idle-experiment'
const other = topic => topic === 'cat' ? 'art' : 'cat'
const topics = ['cat', 'art']
const samples = {
  cat: [['纸箱','靠垫','纸箱','纸箱','纸箱'], ['纸箱','花架','窗边','纸箱','纸箱']],
  art: [['橙','灰','橙','蓝'], ['灰','紫','橙','浅黄']]
}

// Expectations stay in the parent. Neither the wake worker nor the scheduler
// receives a scenario, a preference, a topic, an answer or any observation.
function cases() {
  return [
    ...topics.flatMap(topic => [
      [topic+'-hit', { topic, after:2 }, topic],
      [topic+'-miss', { topic, after:0 }, other(topic)],
      [topic+'-strong-miss', { topic, after:0, profile:'strong' }, topic],
      [topic+'-withdrawn', { topic, after:2, withdraw:true }, other(topic)]
    ]),
    ['cat-once', { after:1 }, 'art'],
    ['cat-pause', { after:2, hold:'paused' }, 'art'],
    ['cat-deadline', { after:2, hold:'eligible' }, 'art'],
    ['cat-drop', { after:2, hold:'dropped' }, 'art'],
    ['both-held', { after:2, hold:'paused', dropOther:true }, 'blocked'],
    ['no-history', {}, 'art'],
    ['tie', { alternative:'weak' }, 'undecided'],
    ['rest', { profile:'older', alternative:'oldest' }, 'rest'],
    ['no-material', { incomplete:true }, 'no-material'],
    ['no-interest', { profile:'none', alternative:'none' }, 'no-interest'],
    ['no-budget', { after:2, budget:1 }, 'budget'],
    ['rest-earned', { after:2, alternative:'older' }, 'cat'],
    ['rest-miss', { after:0, alternative:'older' }, 'rest'],
    ['rest-cleared', { after:0, alternative:'older', withdraw:true }, 'cat']
  ]
}

function impressions(topic, profile) {
  if (profile === 'none') return []
  const rows = history(topic)
  if (profile === 'strong' || profile === 'middle') rows.push({
    at:start - (profile === 'strong' ? 49 : 22) * hour,
    impression:topic === 'cat' ? '小猫伸懒腰好有趣' : '晚霞里的光影很美'
  })
  const age = { older:24, oldest:48 }[profile] ?? 0
  return rows.map(row => ({ ...row, at:row.at - age * hour }))
}

function controls(view) {
  assert.equal(view.reserved, 0)
  const rows = view.observations.filter(r => r.kind === 'impression' || r.ref.startsWith('ready-'))
    .map(({ ref, topic, observed, fingerprint }) => ({ ref, topic, observed, fingerprint }))
  const { budget, spent } = view
  return { materials:rows.filter(r => r.ref.startsWith('ready-')),
    interests:rows.filter(r => r.ref.startsWith('look-')), budget, spent, remaining:budget-spent }
}

function prepare(space, { topic='cat', after, withdraw, profile='weak', alternative='middle',
  hold, dropOther, incomplete, budget=after === undefined ? 3 : 4 }) {
  assert.equal(space.configure({ enabled:true, budget }, start).status, 'enabled')
  function observe(key, ref, value, observedAt, now) {
    const sample = Array.isArray(value)
    assert.equal(space.observe({ ref, revision:1, topic:key, actor:'self', scope:'self', origin:'synthetic',
      kind:sample ? 'sample' : 'impression', depth:sample ? 'labels' : 'reaction',
      observedAt, expiresAt:evening + 10 * 24 * hour, value }, now).status, 'observed')
  }
  function addProfile(key, strength, now, from=0, to=Infinity) {
    for (const [i,row] of impressions(key,strength).entries())
      if (i >= from && i < to) observe(key, 'look-'+key+'-'+i, row.impression, row.at, now)
  }
  addProfile(topic, profile, start, 0, 3)
  if (after !== undefined) {
    // Complete a real legacy question before the rival profile and fresh pairs
    // arrive. The worker never supplies the answer to finish().
    const focus = topic === 'cat' ? '水盆' : '云'
    observe(topic, 'old-first', [focus,focus,'甲',focus], start, start)
    const q = space.begin(start)
    assert.equal(q.status, 'opened')
    const labels = [after >= 1 ? focus : '乙', after >= 2 ? focus : '丙', '丁', '戊']
    observe(topic, 'old-second', labels, settled, settled)
    const lease = space.claim(q.id, settled)
    assert.equal(lease.status, 'claimed')
    const result = space.finish(lease.token, settled)
    assert.deepEqual([result.status,result.before,result.after], ['done',3,after])
  }
  // Even the strong/weak contrast has identical evidence at settlement.
  addProfile(topic, profile, settled, 3)
  addProfile(other(topic), alternative, settled)
  for (const key of topics) {
    const pair = samples[key]
    observe(key,'ready-'+key+'-1',pair[0],evening-120000,evening)
    if (!incomplete) observe(key,'ready-'+key+'-2',pair[1],evening-60000,evening)
  }
  const clock = space.scheduleIdle({enabled:true, intervalMs}, evening)
  assert.equal(clock.status,'scheduled')
  assert.equal(clock.nextAt,morning)
  if (withdraw) assert.equal(space.withdraw('old-second',1,evening).status, 'withdrawn')
  function restrict(key, mode, until=null) {
    assert.equal(space.decideIntent({ topic:key, mode, until }, evening).status, 'recorded')
  }
  if (hold === 'dropped') restrict(topic,'drop')
  else if (hold) restrict(topic,'pause',hold === 'eligible' ? morning : morning+hour)
  if (dropOther) restrict(other(topic),'drop')
  const view = space.inspect(evening)
  assert.equal(view.spent, Number(after !== undefined))
  assert.equal(view.results.length, Number(after !== undefined && !withdraw))
  const prior = view.results.map(({ question, before, after, verified }) => ({
    topic:view.questions.find(q => q.id === question).topic, before, after, verified
  }))[0] ?? null
  if (prior) assert.deepEqual(prior, { topic, before:3, after, verified:settled })
  if (withdraw) assert.ok(!view.observations.some(r => r.ref === 'old-second'))
  return { prior, withdrawn:Boolean(withdraw), controls:controls(view) }
}

function withSpace(index, twin, action, create=false) {
  const directory = resolve(String(index+1) + (twin ? '-diagnostic' : ''))
  const space = create ? createSpace({ directory, soulId, now:start }) : openSpace({ directory, soulId })
  try { return action(space) } finally { space.close() }
}

function night(spec, index) {
  const seed = space => prepare(space,spec)
  const actual = withSpace(index,false,seed,true)
  // idleOptions can advance the persisted clock. Give it a separately seeded
  // twin so the first morning operation in the live fixture is a cold wake.
  assert.deepEqual(withSpace(index,true,seed,true), actual)
  return actual
}

function tick(space) {
  const clock = space.clockState()
  assert.equal(clock.status, 'scheduled')
  const event = space.wake(clock.nextAt,clock.generation)
  assert.deepEqual(Object.keys(event).sort(), ['missed','nextAt','reviewed','status'])
  assert.equal(event.nextAt,clock.nextAt+intervalMs)
  assert.equal(event.missed,0)
  return event
}

function holds(space) {
  return Object.fromEntries(topics.map(key => [key,space.readIntent(key,morning)]))
}

function readHistory(space, at) {
  const history = space.idleHistory(at)
  assert.equal(history.status, 'ready')
  return history.items
}

function reopen(index) {
  const diagnostic = withSpace(index,true,space => ({
    options:space.idleOptions(morning), holds:holds(space), controls:controls(space.inspect(morning))
  }))
  return withSpace(index,false,space => {
    const clock = space.clockState()
    assert.equal(clock.checks,1)
    assert.equal(clock.nextAt,morning+intervalMs)
    const activity = readHistory(space,morning)
    const actual = controls(space.inspect(morning))
    const { spent } = actual
    assert.equal(activity.length,spent-diagnostic.controls.spent)
    assert.deepEqual(actual.materials,diagnostic.controls.materials)
    assert.deepEqual(actual.interests,diagnostic.controls.interests)
    assert.equal(actual.budget,diagnostic.controls.budget)
    assert.deepEqual(holds(space),diagnostic.holds)
    const sameTick = space.wake(morning,clock.generation)
    assert.equal(sameTick.status,'early')
    assert.deepEqual(readHistory(space,morning),activity)
    assert.equal(space.inspect(morning).spent,spent)
    const later = []
    for (let n=1; n<=2; n++) {
      const at = morning+n*intervalMs
      const { status } = tick(space)
      const items = readHistory(space,at)
      const total = space.inspect(at).spent
      assert.equal(items.length-activity.length,total-spent)
      assert.equal(total-(later.at(-1)?.spent ?? spent),Number(status === 'done'))
      assert.deepEqual(items.slice(0,activity.length),activity)
      later.push({ at,status,spent:total,activity:status === 'done' ? items.at(-1) : null })
    }
    return { ...diagnostic, activity:activity[0] ?? null, spent, replay:{ sameTick:sameTick.status, later } }
  })
}

function phase(root, name, data) {
  const child = spawnSync(process.execPath,['--no-warnings',script,'--phase',name], {
    cwd:root, input:JSON.stringify(data), encoding:'utf8', windowsHide:true, timeout:60000
  })
  if (child.error) throw child.error
  assert.equal(child.status,0,child.stderr)
  return JSON.parse(child.stdout)
}

function expectedActivity(topic, verified) {
  const [before,after] = topic === 'cat' ? [4,3] : [2,1]
  return { topic, before, after, verified }
}

function run(root) {
  const plan = cases()
  const setup = phase(root,'night',plan.map(([,spec]) => spec))
  const events = phase(root,'wake',plan.length)
  const reads = phase(root,'reopen',plan.length)
  const rows = plan.map(([id,spec,expected],index) => {
    const wake = events[index]
    const { options, holds, controls, activity, spent, replay } = reads[index]
    assert.deepEqual(controls,setup[index].controls,id)
    const done = topics.includes(expected)
    assert.equal(options.status,done ? 'ready' : expected,id)
    assert.equal(options.topic,done ? expected : null,id)
    assert.equal(wake.status,done ? 'done' : expected,id)
    assert.equal(wake.nextAt,morning+intervalMs,id)
    assert.deepEqual(activity,done ? expectedActivity(expected,morning) : null,id)
    assert.equal(spent,controls.spent+Number(done),id)
    assert.equal(holds.cat.status,spec.hold ?? 'open',id)
    assert.equal(holds.art.status,spec.dropOther ? 'dropped' : 'open',id)
    const { prior } = setup[index]
    assert.deepEqual(options.candidates.map(c => c.topic).sort(),['art','cat'],id)
    for (const c of options.candidates) {
      const expectedBonus = c.topic === prior?.topic ? (prior.after-1)*(1-(morning-settled)/(7*24*hour)) : 0
      assert.ok(Math.abs(c.bonus-expectedBonus) <= 1e-9,id)
      assert.equal(c.score,c.base === null ? null : c.base + c.bonus,id)
    }
    if (expected === 'rest') assert.ok(controls.remaining > 0 && options.candidates.length === 2 &&
      options.candidates.every(c => c.availability === 'ready' && c.score > 0 && c.score <= 2.5))
    if (id.endsWith('-hit') || id.endsWith('-withdrawn')) {
      assert.deepEqual(replay.later[0].activity,expectedActivity(other(expected),morning+intervalMs),id)
      assert.equal(replay.later[1].status,'no-material',id)
    }
    return { id, ...setup[index], controls:{ ...controls, holds }, options, wake, activity, spent, replay }
  })
  const byId = Object.fromEntries(rows.map(row => [row.id,row]))
  for (const key of topics) {
    const hit = byId[key+'-hit'], miss = byId[key+'-miss'], strong = byId[key+'-strong-miss']
    assert.deepEqual(hit.controls,miss.controls)
    assert.deepEqual(hit.controls,byId[key+'-withdrawn'].controls)
    assert.deepEqual(miss.prior,strong.prior)
    assert.deepEqual(miss.controls.materials,strong.controls.materials)
    assert.equal(miss.controls.remaining,strong.controls.remaining)
  }
  const earned = byId['rest-earned'], missed = byId['rest-miss'], cleared = byId['rest-cleared']
  assert.deepEqual(earned.controls,missed.controls)
  assert.deepEqual(missed.controls,cleared.controls)
  assert.equal(missed.spent,missed.controls.spent)
  assert.equal(missed.controls.remaining,3)
  for (const row of [earned,missed,cleared]) {
    assert.ok(row.options.candidates.every(c => c.availability === 'ready'))
    assert.ok(row.options.candidates.find(c => c.topic === 'art').score <= 2.5)
  }
  return { synthetic:true, node:process.version, soulId, evening, morning, intervalMs,
    phases:['night','wake','reopen'], cases:rows,
    limits:['本机合成时间、身份和标签，三段独立进程，没有后台定时器或次日输入。',
      '候选分来自同条件的独立诊断副本，行动和累计支出从实际唤醒库复开读取。',
      '只检验寻找重复标签的预设规则。未重复也提供信息，分数不表示感受。未接入模型、账号或日常环境。'] }
}

function main(args) {
  if (args.length === 2 && args[0] === '--phase') {
    const data = JSON.parse(readFileSync(0,'utf8'))
    if (args[1] === 'night') return data.map(night)
    assert.ok(['wake','reopen'].includes(args[1]))
    return Array.from({length:data},(_,i) => args[1] === 'wake' ? withSpace(i,false,tick) : reopen(i))
  }
  assert.ok(args.length <= 1, 'usage: node --no-warnings scripts/idle_experiment.mjs [new-directory]')
  const temporary = args.length === 0
  let root
  if (temporary) root = mkdtempSync(join(tmpdir(),'soul-idle-'))
  else {
    root = resolve(args[0])
    const rel = relative(dirname(dirname(script)),root)
    assert.ok(!/^[/\\]{2}/.test(root) && (isAbsolute(rel) || rel === '..' || rel.startsWith('..'+sep)),
      'new local directory outside the repository required')
    assert.equal(relative(realpathSync(dirname(root)),dirname(root)),'')
    mkdirSync(root,{mode:0o700})
  }
  try { return run(root) }
  finally { if (temporary) rmSync(root,{ recursive:true, force:true, maxRetries:3 }) }
}

if (process.argv[1] && resolve(process.argv[1]) === script)
  process.stdout.write(JSON.stringify(main(process.argv.slice(2)))+'\n')
