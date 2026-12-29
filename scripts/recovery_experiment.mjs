// Synthetic only. The parent checks outcomes. Workers receive no target choice.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { history, start } from './autonomy_probe.mjs'

const script = fileURLToPath(import.meta.url)
const hour = 3_600_000, intervalMs = 3 * hour
const settled = start + hour, evening = start + 2 * hour, morning = evening + 12 * hour
const soulId = 'synthetic-recovery-experiment'
const samples = {
  cat: [['纸箱','靠垫','纸箱','纸箱','纸箱'], ['纸箱','花架','窗边','纸箱','纸箱']],
  art: [['橙','灰','橙','蓝'], ['灰','紫','橙','浅黄']]
}
const topics = Object.keys(samples)
const digest = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex')

function snapshot(space, at) {
  const { budget, spent, reserved, observations, results, questions } = space.inspect(at)
  const { items } = space.idleHistory(at)
  assert.equal(reserved, 0)
  assert.equal(spent, 1 + items.length)
  assert.equal(results.length, spent)
  const { question,before,after,verified } = results[0]
  const prior = { topic:questions.find(q => q.id===question).topic,before,after,verified }
  if (items.length) {
    const q = questions.find(q => q.id === results[1].question)
    assert.ok([1,2].every(n => q.evidence.includes('ready-'+q.topic+'-'+n)))
  }
  const fingerprints = Object.fromEntries(observations.map(r => [r.ref,r.fingerprint]))
  return { prior, budget, spent, items, fingerprints }
}

// Reproduce the 185 rest-miss evidence before scheduling either driver.
function night(space, { legacy, weak, topic }) {
  assert.equal(space.configure({enabled:true,budget:4},start).status, 'enabled')
  function observe(key, ref, value, observedAt, now) {
    const labels = Array.isArray(value)
    assert.equal(space.observe({ topic:key, ref, value, observedAt, expiresAt:evening+240*hour,
      revision:1, origin:'synthetic', actor:'self', scope:'self',
      kind:labels?'sample':'impression', depth:labels?'labels':'reaction' },now).status,'observed')
  }
  function profile(key, age, now) {
    history(key).forEach(({at,impression},i) => observe(key,'look-'+key+'-'+i,impression,at-age*hour,now))
  }
  profile(topic,weak?24:0,start)
  const focus = topic === 'cat' ? '水盆' : '云'
  observe(topic,'old-first',[focus,focus,'甲',focus],start,start)
  const q = space.begin(start)
  assert.equal(q.status,'opened')
  observe(topic,'old-second',['乙','丙','丁','戊'],settled,settled)
  const lease = space.claim(q.id,settled)
  assert.equal(lease.status,'claimed')
  assert.equal(space.finish(lease.token,settled).status,'done')
  profile(topic === 'cat' ? 'art' : 'cat',24,settled)
  for (const key of topics) samples[key].forEach((value,i) =>
    observe(key,'ready-'+key+'-'+(i+1),value,evening-(2-i)*60000,evening))
  const schedule = legacy ? space.scheduleIdle : space.scheduleRecovery
  const clock = schedule({enabled:true,intervalMs},evening)
  assert.equal(clock.nextAt,evening+intervalMs)
  const seed = snapshot(space,evening)
  assert.deepEqual(seed.prior,{topic,before:3,after:0,verified:settled})
  assert.deepEqual([seed.budget,seed.spent,seed.items],[4,1,[]])
  return seed
}

// These counterexamples only remove resources or restrict action after rest.
function restrict(space, control) {
  const at = morning + hour
  if (control === 'budget') return assert.equal(space.configure({enabled:true,budget:1},at).status,'enabled')
  for (const topic of topics) {
    if (control === 'withdraw') assert.equal(space.withdraw('ready-'+topic+'-2',1,at).status,'withdrawn')
    else assert.equal(space.decideIntent({topic,mode:control,
      until:control === 'pause' ? morning+12*hour : null},at).status,'recorded')
  }
}

function check(space, { offset, control, diagnostic }) {
  if (control) restrict(space,control)
  const at = morning + offset*hour
  const clock = space.clockState()
  const options = space.idleOptions(at)
  assert.deepEqual(space.clockState(),clock)
  const event = diagnostic ? null : space.wake(at,clock.generation)
  if (event) {
    assert.equal(event.nextAt,at+intervalMs)
    assert.equal(event.missed,Math.floor((at-clock.nextAt)/intervalMs))
    assert.equal(event.reviewed,true)
  }
  const state = snapshot(space,at)
  const replay = event ? space.wake(at,clock.generation).status : null
  assert.equal(replay,event?'early':null)
  assert.deepEqual(snapshot(space,at),state)
  const { checks, reviews } = space.clockState()
  assert.equal(checks,clock.checks+Number(Boolean(event)))
  assert.equal(reviews,checks)
  return { offset, options, event, replay, checks, state }
}

function worker(phase) {
  assert.equal(relative(dirname(process.cwd()),realpathSync(tmpdir())),'')
  return JSON.parse(readFileSync(0,'utf8')).map(job => {
    assert.ok(Number.isSafeInteger(job.index) && job.index >= 0)
    const args = {directory:resolve(String(job.index)),soulId}
    const space = phase === 'night' ? createSpace({...args,now:start}) : openSpace(args)
    try {
      if (phase === 'night') return night(space,job)
      if (phase === 'reopen') return snapshot(space,morning+job.offset*hour)
      return check(space,job)
    } finally { space.close() }
  })
}

function run(root) {
  function phase(name,jobs) {
    const child = spawnSync(process.execPath,['--no-warnings',script,name],{
      cwd:root,input:JSON.stringify(jobs),encoding:'utf8',windowsHide:true,timeout:60000
    })
    if (child.error) throw child.error
    assert.equal(child.status,0,child.stderr)
    return JSON.parse(child.stdout)
  }
  const plan = [
    {id:'idle-185',legacy:true,times:[0,3,12]},
    {id:'rested',times:[0,3,12],choice:'cat'},
    {id:'skip-middle',times:[0,12],choice:'cat'},
    {id:'diagnostic-only-first',times:[0,12],diagnose:true},
    {id:'late-first',times:[12]},
    {id:'weak',times:[0,12],weak:true},
    {id:'late-after-rest',times:[0,24]},
    {id:'swap',times:[0,3,12],topic:'art',choice:'art'},
    {id:'pause-expiry',times:[0,3,12],control:'pause'},
    {id:'dropped',times:[0,12],control:'drop'},
    {id:'withdrawn-pairs',times:[0,12],control:'withdraw'},
    {id:'exhausted',times:[0,12],control:'budget'}
  ]
  const seeds = phase('night',plan.map(({legacy,weak,topic='cat'},index) => ({index,legacy,weak,topic})))
  const logs = plan.map(() => [])
  for (const offset of [0,3,12,24]) {
    const jobs = plan.flatMap(({times,diagnose,control},index) => times.includes(offset) ?
      [{index,offset,diagnostic:diagnose && offset===0,control:offset===times[1]?control:null}] : [])
    phase('check',jobs).forEach((row,i) => logs[jobs[i].index].push(row))
  }
  const persisted = phase('reopen',plan.map(({times},index) => ({index,offset:times.at(-1)})))
  const ready = rows => Object.fromEntries(Object.entries(rows).filter(([ref]) => ref.startsWith('ready-')))
  const materials = ready(seeds[0].fingerprints)
  assert.equal(Object.keys(materials).length,4)
  const cases = plan.map(({id,topic='cat',weak,legacy,diagnose,control,choice},index) => {
    const seed = seeds[index]
    assert.deepEqual(ready(seed.fingerprints),materials,id)
    if (!weak && topic==='cat') assert.deepEqual(seed,seeds[0],id)
    assert.deepEqual(persisted[index],logs[index].at(-1).state,id)
    const first = logs[index][0]
    const rested = !legacy && first.offset===0 && first.event?.status==='rest'
    const steps = logs[index].map(({offset,options,event,replay,checks,state}) => {
      const { budget, spent, items, fingerprints } = state
      assert.deepEqual(state.prior,seed.prior,id)
      const held = offset>0 && control
      const expected = { ...seed.fingerprints }
      if (held==='withdraw') for (const key of topics) delete expected['ready-'+key+'-2']
      assert.deepEqual(fingerprints,expected,id)
      assert.equal(budget,held==='budget'?1:4,id)
      const done = offset===12 && choice
      const status = ({pause:'blocked',drop:'blocked',withdraw:'no-material',budget:'budget'})[held] ??
        (done?'done':'rest')
      assert.equal(options.status,done?'ready':status,id)
      assert.equal(options.topic,done || null,id)
      assert.equal(event?.status,diagnose && offset===0 ? undefined : status,id)
      const [before,after] = topic==='cat' ? [4,3] : [2,1]
      assert.deepEqual(items,done?[{topic,before,after,verified:morning+offset*hour}]:[],id)
      assert.equal(spent,done?2:1,id)
      const availability = ({pause:offset===12?'eligible':'paused',drop:'dropped',withdraw:'no-material'})[held] ?? 'ready'
      assert.deepEqual(options.candidates.map(c=>c.topic),topics,id)
      for (const c of options.candidates) {
        assert.equal(c.availability,availability,id)
        const factor = rested && !held ? 2**(-offset/3) : 1
        const bonus = c.topic===topic ? -(1-(13+offset)/168)*factor : 0
        const base = 3-(15+offset+(weak || c.topic!==topic?24:0))/72
        assert.ok(Math.abs(c.base-base)<1e-9 && Math.abs(c.bonus-bonus)<1e-9,id)
        assert.equal(c.score,c.base+c.bonus,id)
      }
      return {offset,options,event,replay,checks,budget,spent,activity:items[0]??null,sources:digest(fingerprints)}
    })
    return {id,mode:legacy?'idle':'recovery',prior:seed.prior,
      sources:digest(seed.fingerprints),steps}
  })
  const last = id => cases.find(row => row.id===id).steps.at(-1)
  assert.deepEqual(last('rested').options,last('skip-middle').options)
  assert.deepEqual(last('idle-185').options,last('diagnostic-only-first').options)
  assert.deepEqual(last('idle-185').options,last('late-first').options)
  return {synthetic:true,evening,morning,intervalMs,materials,cases,
    limits:['前夜、各观察点和末次复读均为独立进程。offset 为距次日首次计划观察点的小时数。',
      '仅用预置印象与标签。分数来自唤醒前诊断，活动与支出来自实际结算。没有后台运行、模型或日常输入。']}
}

function main() {
  if (process.argv.length===3 && ['night','check','reopen'].includes(process.argv[2])) return worker(process.argv[2])
  assert.equal(process.argv.length,2)
  const parent = realpathSync(tmpdir())
  const root = mkdtempSync(join(parent,'soul-recovery-'))
  try { return run(root) }
  finally {
    assert.equal(dirname(realpathSync(root)),parent)
    rmSync(root,{recursive:true,force:true,maxRetries:3})
  }
}

if (process.argv[1] && resolve(process.argv[1])===script) process.stdout.write(JSON.stringify(main())+'\n')
