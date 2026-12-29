import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { page188, shelf188 } from '../packages/autonomy/curiosity-cards.mjs'
import { run188 } from './curiosity_experiment.mjs'

const script = fileURLToPath(new URL('curiosity_experiment.mjs', import.meta.url))
const silent = {status:'silent'}
const question = '昨天那只猫怎么会半路改去巷子另一头？'
const citations = [{n:3,quote:'院子里的猫每天傍晚'}]
const ask = JSON.stringify({decision:'ask',question,citations})
const phases = report => report.turns.map(t => t.request.phase)
const outcomes = report => report.turns.map(t => t.result.status)
const from = replies => request => replies[request.phase]

test('one real child per operation, no history input to prepares, deterministic CLI and no process data in output', async t => {
  const spawn = childProcess.spawnSync
  const evidence = [], calls = []
  t.mock.method(childProcess, 'spawnSync', (command,args,options) => {
    const child = spawn(command,args,options)
    assert.equal(command,process.execPath)
    const op = args.at(-1)
    assert.deepEqual(args,['--no-warnings',script,'--worker',op])
    assert.deepEqual(options.env,{})
    if (op.endsWith('-finish')) assert.deepEqual(Object.keys(JSON.parse(options.input)).sort(),['reply','token'])
    else if (op === 'start') assert.deepEqual(JSON.parse(options.input),{variant:'baseline'})
    else assert.equal(options.input,undefined)
    assert.equal(child.status,0)
    assert.ok(child.pid > 0 && child.pid !== process.pid)
    assert.ok(existsSync(join(options.cwd,'space','personal.sqlite')))
    calls.push({op, pid:child.pid, root:options.cwd})
    return child
  })
  const day = await run188({onProcess:event => evidence.push(event)})
  assert.deepEqual(calls.map(c => c.op), [
    'morning-prepare','morning-finish','start','afternoon-prepare','afternoon-finish',
    'evening-prepare','evening-finish','tomorrow-prepare','tomorrow-finish','audit'
  ])
  assert.deepEqual(evidence,calls.map(({op,pid}) => ({op,pid})))
  assert.ok(calls.every(c => c.root === calls[0].root))
  assert.equal(existsSync(calls[0].root),false)
  assert.doesNotMatch(JSON.stringify(day), /"token"|"pid"|personal\.sqlite|soul-curiosity-|[0-9a-f]{8}-[0-9a-f-]{27}/i)
  assert.equal(day.mode,'offline-stub')
  assert.deepEqual(outcomes(day),['asked','read','noted','read'])
  assert.equal(day.state.spent,2)
  assert.deepEqual(day.unasked,silent)
  assert.deepEqual(day.asked,silent)
  const cli = childProcess.execFileSync(process.execPath,[script],{encoding:'utf8',windowsHide:true,timeout:30_000})
  assert.deepEqual(JSON.parse(cli),day)
})

test('the first decision is blind to the variant, tomorrow has the same unread catalog and costs', async () => {
  const a = await run188(), b = await run188({variant:'contrast'})
  assert.deepEqual(a.turns[0],b.turns[0])
  assert.deepEqual(a.turns[1].request,b.turns[1].request)
  assert.equal(a.turns[1].reply,b.turns[1].reply)
  assert.notEqual(a.state.reads[0].text,b.state.reads[0].text)
  assert.deepEqual(a.state.reads[1],b.state.reads[1])
  for (const day of [a,b]) {
    const [,afternoon,evening,tomorrow] = day.turns
    assert.deepEqual(afternoon.request.options,shelf188())
    assert.deepEqual(afternoon.request.memory.reads,[])
    assert.deepEqual(evening.request.memory.reads,[afternoon.result.page])
    assert.deepEqual(tomorrow.request.options,shelf188().filter(c => c.id !== afternoon.result.page.id))
    assert.deepEqual(tomorrow.request.memory.notes,day.state.notes)
    assert.equal(day.state.spent,2)
    for (const {id} of shelf188()) {
      const first = page188(id,day.variant,true)
      assert.ok(!JSON.stringify(afternoon.request).includes(first.text))
      if (id !== afternoon.result.page.id)
        assert.ok(!JSON.stringify(tomorrow.request).includes(page188(id,day.variant,false).text))
    }
  }
})

test('delayed provider gets one detached request, and only a confirmed quote reaches the asked preview', async () => {
  const observed = [], steps = []
  const day = await run188({onProcess:({op}) => steps.push(op), provider:async function (r) {
    assert.equal(arguments.length,1)
    observed.push(structuredClone(r))
    assert.equal(steps.at(-1),r.phase+'-prepare')
    await wait(5)
    assert.equal(steps.at(-1),r.phase+'-prepare')
    if (r.phase === 'morning') {
      r.records[2].text = '伪造的观察'
      return ask
    }
    r.memory.question = '伪造的问题'
    if (r.phase === 'afternoon') {
      r.options.length = 0
      return '{"action":"read","id":"t"}'
    }
    if (r.phase === 'evening') {
      const quote = r.memory.reads[0].text.slice(0,10)
      r.memory.reads[0].text = '伪造的正文'
      return JSON.stringify({action:'note', impression:'我觉得它可能在找水碗。', quote, sharing:'asked'})
    }
    r.memory.notes.length = 0
    return '{"action":"read","id":"s"}'
  }})
  assert.equal(day.mode,'provider')
  assert.deepEqual(observed,day.turns.map(t => t.request))
  assert.deepEqual(outcomes(day),['asked','read','noted','read'])
  assert.deepEqual(day.state.reads.map(r => r.id),['t','s'])
  const [first] = day.state.reads
  assert.deepEqual(observed[3].memory,{question,citations,reads:[first],notes:day.state.notes})
  assert.doesNotMatch(JSON.stringify(day),/伪造/)
  assert.deepEqual(day.unasked,silent)
  assert.deepEqual(day.asked,{status:'preview',entries:[{title:first.title,quote:first.text.slice(0,10)}]})
})

test('masking changes only the last provider memory and the report flag, never the stored history', async () => {
  const replies = {morning:ask, afternoon:'{"action":"read","id":"m"}', tomorrow:'{"action":"rest"}',
    evening:JSON.stringify({action:'note', impression:'说不定它记住了添水的时间。',quote:'掌柜每天收铺前',sharing:'private'})}
  const full = await run188({provider:from(replies)})
  assert.deepEqual(outcomes(full),['asked','read','noted','rest'])
  assert.deepEqual(full.asked,silent)
  const masked = await run188({masked:true, provider:r => {
    if (r.phase === 'tomorrow') assert.equal(r.memory,null)
    return replies[r.phase]
  }})
  full.masked = true
  full.turns[3].request.memory = null
  assert.deepEqual(masked,full)
})

test('no fallback question, object coercion or invented rest for invalid proposals', async () => {
  let coerced = false
  for (const [reply,outcome] of [
    ['{"decision":"rest"}','rest'],
    ['{"decision":"ask","decision":"rest"}','rejected'],
    [{decision:'rest',toJSON(){coerced = true; return {decision:'rest'}}},'rejected']
  ]) {
    const day = await run188({provider:() => reply})
    assert.deepEqual(phases(day),['morning'])
    assert.deepEqual(outcomes(day),[outcome])
    assert.equal(day.turns[0].reply,typeof reply === 'string' ? reply : null)
    assert.deepEqual(day.state,{status:'empty'})
    assert.deepEqual(day.asked,silent)
  }
  assert.equal(coerced,false)
})

test('no evening without a read, no work after drop, and only actual reads cost budget', async () => {
  for (const [afternoon,status] of [
    ['{"action":"drop"}','drop'], ['{"action":"rest"}','rest'],
    ['{"action":"read","id":"b","id":"m"}','rejected']
  ]) {
    const day = await run188({provider:from({morning:ask,afternoon,tomorrow:'{"action":"read","id":"n"}'})})
    const dropped = status === 'drop'
    assert.deepEqual(phases(day),dropped ? ['morning','afternoon'] : ['morning','afternoon','tomorrow'])
    assert.deepEqual(outcomes(day),dropped ? ['asked',status] : ['asked',status,'read'])
    assert.equal(day.state.spent,dropped ? 0 : 1)
    assert.deepEqual(day.state.notes,[])
    if (!dropped) assert.deepEqual(day.turns[2].request.options,shelf188())
  }
})

test('unverified note and repeated read consume their opportunities without a preview or extra charge', async () => {
  const read = '{"action":"read","id":"n"}'
  const day = await run188({provider:from({morning:ask,afternoon:read,tomorrow:read,
    evening:'{"action":"note","impression":"我觉得有点意外。","quote":"从来没有读过","sharing":"asked"}'})})
  assert.deepEqual(outcomes(day),['asked','read','rejected','rejected'])
  assert.deepEqual(day.state.notes,[])
  assert.equal(day.state.spent,1)
  assert.deepEqual(day.asked,silent)
})

test('invalid configuration and recorder faults fail explicitly, without a retry or residual database', async t => {
  for (const options of [{provider:undefined},{provider:null},{variant:'other'},{masked:1},{onProcess:true}])
    await assert.rejects(run188(options),/invalid experiment options/)
  const spawn = childProcess.spawnSync
  const roots = []
  t.mock.method(childProcess,'spawnSync',(command,args,options) => {
    roots.push(options.cwd)
    return spawn(command,args,options)
  })
  await assert.rejects(run188({provider:async () => { throw Error('recorder unavailable') }}),/recorder unavailable/)
  assert.equal(roots.length,1)
  assert.equal(existsSync(roots[0]),false)
})
