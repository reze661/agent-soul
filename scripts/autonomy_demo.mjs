// Run only self-contained synthetic scenarios. The demo never opens a
// caller-supplied existing directory or imports the host configuration.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { history, start } from './autonomy_probe.mjs'

const script = fileURLToPath(import.meta.url)
const day = 86_400_000
const next = start + day
const samples = {
  art: [['杏','蓝','蓝','紫'], ['蓝','杏','蓝','蓝']],
  cat: [['窗边','窗边','纸箱','窗边'], ['纸箱','椅背','椅背','窗边']]
}
const cases = {
  sky: { topic: 'art' }, window: { topic: 'cat' },
  changeFirst: { topic:'cat', first:['纸箱','窗边','纸箱','纸箱'] },
  changeNext: { topic:'cat', second:['窗边','窗边','窗边','椅背'] },
  other: { topic:'cat', actor:'owner' }, reconsider: { topic:'cat', negative:true },
  withdraw: { topic:'cat', revoke:true }, forget: { topic:'art', forget:true }
}

function step(id, phase) {
  const test = cases[id]
  const opts = { directory:join(process.cwd(),id), soulId:'synthetic-' + id.toLowerCase() }
  const api = phase === 'open' ? createSpace({ ...opts, now:start }) : openSpace(opts)
  const common = { origin:'synthetic', scope:'self', actor:'self', revision:1, expiresAt:start+10*day }
  const sample = (topic, sequence, at, value) => api.observe({
    ...common, topic, ref:topic+'-'+sequence, kind:'sample', depth:'labels', observedAt:at, value
  }, at)
  try {
    if (phase === 'open') {
      api.configure({ enabled:true, budget:1 }, start)
      for (const [i,r] of history(test.topic,test.actor).entries()) {
        api.observe({ ...common, ref:'impression-'+i, actor:r.actor, topic:test.topic, kind:'impression',
          depth:'reaction', observedAt:r.at, value:r.impression }, start)
      }
      for (const [topic, pair] of Object.entries(samples))
        sample(topic,1,start,topic === test.topic && test.first ? test.first : pair[0])
      return { action:api.begin(start).status, view:api.inspect(start) }
    }
    const prior = api.inspect(next).questions[0]
    if (phase === 'resume') {
      for (const [topic, pair] of Object.entries(samples))
        sample(topic,2,next,topic === test.topic && test.second ? test.second : pair[1])
      if (test.negative) api.observe({ ...common, ref:'changed', topic:test.topic, kind:'impression',
        depth:'reaction', observedAt:next, value:'小猫看腻了' }, next)
      const claim = prior ? api.claim(prior.id,next) : { status:'rest' }
      if (test.revoke) api.withdraw(test.topic+'-1',1,next)
      const final = claim.token ? api.finish(claim.token,next) : claim
      if (test.forget) api.withdraw('impression-1',1,next)
      return { action:final.status, view:api.inspect(next) }
    }
    return { action:prior ? api.claim(prior.id,next).status : 'absent', view:api.inspect(next) }
  } finally { api.close() }
}

function launch(directory, id, phase) {
  const child = spawnSync(process.execPath,['--no-warnings',script,'--fixture',id,phase],
    { cwd:directory, encoding:'utf8', timeout:15000, windowsHide:true })
  if (child.status !== 0) throw child.error || Error(child.stderr)
  return JSON.parse(child.stdout)
}

function run(output) {
  const root = output ? resolve(output) : mkdtempSync(join(tmpdir(),'soul-demo-'))
  if (output) mkdirSync(root)
  const records = []
  for (const [id, test] of Object.entries(cases)) {
    const opened = launch(root,id,'open')
    const resumed = launch(root,id,'resume')
    const replay = launch(root,id,'replay')
    // Never export removed evidence or old snapshots in the summary.
    const view = replay.view, question = view.questions[0]
    const result = view.results[0]
    const row = { id, opened:opened.action, resumed:resumed.action, replay:replay.action,
      questions:view.questions.length, results:view.results.length, spent:view.spent, reserved:view.reserved }
    if (question && !test.forget && !test.revoke) {
      Object.assign(row,{ topic:question.topic, question:question.prompt,
        first:test.first || samples[question.topic][0], evidence:question.evidence })
      if (result) Object.assign(row,{ second:test.second || samples[question.topic][1],
        before:result.before, after:result.after, repeated:result.repeated })
    }
    records.push(row)
    console.log(id,row.opened,row.resumed,row.replay,'results='+row.results,'spent='+row.spent)
  }
  writeFileSync(join(root,'report.json'), JSON.stringify({ synthetic:true, start, next, records },null,2)+'\n',{flag:'wx'})
  console.log(join(root,'report.json'))
}

if (process.argv[2] === '--fixture') {
  const [, , , id, phase] = process.argv
  if (!Object.hasOwn(cases,id) || !['open','resume','replay'].includes(phase)) throw Error('unknown fixture')
  process.stdout.write(JSON.stringify(step(id,phase)))
} else {
  run(process.argv[2])
}
