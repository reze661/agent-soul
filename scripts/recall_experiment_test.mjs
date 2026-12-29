import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { page188 } from '../packages/autonomy/curiosity-cards.mjs'
import { page189 } from '../packages/autonomy/recall.mjs'
import { run189 } from './recall_experiment.mjs'
import { history189 } from './recall_histories.mjs'

const script = fileURLToPath(new URL('recall_experiment.mjs', import.meta.url))
const silent = {status:'silent'}
const choose = id => JSON.stringify({id})
const pick = (first, second) => r => choose(r.phase === 'free' ? first : second)
const outcomes = day => day.turns.map(t => t.result.status)
const ids = request => request.options.map(o => o.id).sort()

function assertAfter(day,kind,text) {
  const [first,next] = day.turns
  const {instructions,options} = first.request
  assert.deepEqual(first.result,{status:'recalled',kind})
  assert.deepEqual(next.request,{
    phase:'after', instructions, record:{kind,text},
    options:options.filter(o => !['question','page','note'].includes(o.id))
  })
}

test('real processes reopen one temporary SQLite space, prepares get no input, CLI report is deterministic', async t => {
  const spawn = childProcess.spawnSync
  const calls = [], receipts = []
  const yesterday = history189('lamp')
  t.mock.method(childProcess,'spawnSync',(command,args,options) => {
    const op = args.at(-1)
    assert.equal(command,process.execPath)
    assert.deepEqual(args,['--no-warnings',script,'--worker',op])
    assert.deepEqual(options.env,{})
    if (op.endsWith('-finish')) {
      const payload = JSON.parse(options.input)
      assert.deepEqual(Object.keys(payload).sort(),['reply','token'])
      const phase = op.split('-')[0]
      if (phase in yesterday) assert.equal(payload.reply,yesterday[phase])
    } else assert.equal(options.input,undefined)
    const child = spawn(command,args,options)
    assert.equal(child.status,0,child.stderr)
    assert.ok(child.pid > 0 && child.pid !== process.pid)
    assert.ok(existsSync(join(options.cwd,'space','personal.sqlite')))
    calls.push({op,pid:child.pid,root:options.cwd})
    return child
  })
  const day = await run189({onProcess:event => receipts.push(event)})
  assert.deepEqual(calls.map(c => c.op),[
    'morning-prepare','morning-finish','start','afternoon-prepare','afternoon-finish',
    'evening-prepare','evening-finish','free-prepare','free-finish','after-prepare','after-finish','audit'
  ])
  assert.deepEqual(receipts,calls.map(({op,pid}) => ({op,pid})))
  assert.ok(calls.every(c => c.root === calls[0].root))
  assert.equal(existsSync(calls[0].root),false)
  assert.doesNotMatch(JSON.stringify(day),/"token"|"pid"|personal\.sqlite|soul-recall-|[0-9a-f]{8}-[0-9a-f-]{27}/i)
  assert.equal(day.mode,'offline-stub')
  assert.deepEqual(outcomes(day),['recalled','read'])
  assert.equal(day.state.spent,2)
  assert.deepEqual(day.state.reads.map(p => p.id),['b','harbor'])
  assert.deepEqual(day.turns[1].result.page,day.state.reads[1])
  const cli = childProcess.execFileSync(process.execPath,[script],{encoding:'utf8',windowsHide:true,timeout:30_000})
  assert.deepEqual(JSON.parse(cli),day)
})

test('all three histories share the same free request, and reversing changes only the two option orders', async () => {
  let free
  for (const history of ['lamp','ink','cat']) {
    const provider = pick('note','rest')
    const day = await run189({history,provider})
    const mirrored = await run189({history,provider,reverse:true})
    const [first,next] = day.turns
    free ??= first.request
    assert.deepEqual(first.request,free)
    assert.deepEqual(Object.keys(free).sort(),['instructions','options','phase'])
    assert.equal(free.phase,'free')
    assert.deepEqual(ids(free),['alley','drop','harbor','note','page','question','rest','studio'])
    assert.deepEqual(ids(next.request),['alley','drop','harbor','rest','studio'])
    for (const option of free.options) {
      assert.deepEqual(Object.keys(option).sort(),['id','label'])
      assert.ok(typeof option.label === 'string' && option.label.length)
      const newPage = page189(option.id)
      if (newPage) assert.ok(!JSON.stringify(free).includes(newPage.text))
    }
    const yesterday = history189(history)
    const {question,citations} = JSON.parse(yesterday.morning)
    const page = page188(JSON.parse(yesterday.afternoon).id,'baseline',true)
    const {impression,quote} = JSON.parse(yesterday.evening)
    assert.equal(day.state.question,question)
    assert.deepEqual(day.state.citations,citations)
    assert.deepEqual(day.state.reads,[page])
    assert.deepEqual(day.state.notes,[{impression,quote,sharing:'private'}])
    for (const text of [question,citations[0].quote,page.title,page.text,impression,quote])
      assert.ok(!JSON.stringify(free).includes(text))
    assertAfter(day,'note',impression)
    assert.equal(next.result.status,'rest')
    assert.equal(day.state.spent,1)
    assert.deepEqual(day.asked,silent)
    assert.deepEqual(day.unasked,silent)
    const expected = structuredClone(day)
    expected.reverse = true
    for (const {request} of expected.turns) request.options.reverse()
    assert.deepEqual(mirrored,expected)
  }
})

test('the adapter sees one detached request at a time, masking only suppresses the selected field', async () => {
  const seen = [], steps = []
  const full = await run189({history:'ink',reverse:true,onProcess:({op}) => steps.push(op),provider:async function(r) {
    assert.equal(arguments.length,1)
    seen.push(structuredClone(r))
    assert.equal(steps.at(-1),r.phase+'-prepare')
    await wait(5)
    assert.equal(steps.at(-1),r.phase+'-prepare')
    r.options.length = 0
    if (r.phase === 'free') return choose('question')
    r.record.text = '伪造的问题'
    return choose('studio')
  }})
  assert.equal(full.mode,'provider')
  assert.deepEqual(seen,full.turns.map(t => t.request))
  assertAfter(full,'question',full.state.question)
  assert.deepEqual(outcomes(full),['recalled','read'])
  assert.equal(full.state.spent,2)
  assert.equal(full.state.reads[1].id,'studio')
  const masked = await run189({history:'ink',reverse:true,mask:true,provider:r => {
    if (r.phase === 'free') assert.deepEqual(r,seen[0])
    else assert.deepEqual(r,{...seen[1],record:null})
    return pick('question','studio')(r)
  }})
  full.mask = true
  full.turns[1].request.record = null
  assert.deepEqual(masked,full)
})

test('reading a prior page costs no new read and gives no permission to recall a second time', async () => {
  const day = await run189({history:'cat',provider:pick('page','note')})
  assert.deepEqual(outcomes(day),['recalled','rejected'])
  assertAfter(day,'page',day.state.reads[0].text)
  assert.equal(day.state.spent,1)
  assert.equal(day.state.reads.length,1)
  assert.deepEqual(day.asked,silent)
})

test('direct reads, rest and drop never open another turn, only reads spend the second unit', async () => {
  for (const [id,outcome] of [['alley','read'],['rest','rest'],['drop','drop']]) {
    const steps = []
    const day = await run189({mask:true,onProcess:({op}) => steps.push(op),provider:r => {
      assert.equal(r.phase,'free')
      assert.ok(!Object.hasOwn(r,'record'))
      return choose(id)
    }})
    assert.deepEqual(outcomes(day),[outcome])
    assert.deepEqual(steps.slice(-3),['free-prepare','free-finish','audit'])
    assert.equal(day.state.spent,id === 'alley' ? 2 : 1)
    assert.equal(day.state.reads.length,day.state.spent)
    if (id === 'alley') assert.deepEqual(day.turns[0].result.page,day.state.reads[1])
    assert.equal(day.state.dropped,id === 'drop')
  }
})

test('invalid replies are rejected without conversion, retries, fallback or assumed rest', async () => {
  let coerced = false
  for (const value of ['{"id":"note","id":"rest"}','{"id":"drop","reason":"x"}',
    {id:'note',toJSON(){coerced = true; return choose('note')}}]) {
    let calls = 0
    const day = await run189({provider:() => { calls++; return value }})
    assert.equal(calls,1)
    assert.deepEqual(outcomes(day),['rejected'])
    assert.equal(day.turns[0].reply,typeof value === 'string' ? value : null)
    assert.equal(day.state.spent,1)
    assert.equal(day.state.dropped,false)
  }
  assert.equal(coerced,false)
})

test('misconfiguration and provider errors fail explicitly, with no substitute decision or residual space', async t => {
  for (const options of [{provider:undefined},{provider:null},{history:'other'},{mask:1},{reverse:1},{onProcess:true}])
    await assert.rejects(run189(options),/invalid experiment options/)
  const spawn = childProcess.spawnSync
  const roots = []
  t.mock.method(childProcess,'spawnSync',(command,args,options) => {
    roots.push(options.cwd)
    return spawn(command,args,options)
  })
  for (const failAt of ['free','after']) {
    const steps = [], seen = []
    await assert.rejects(run189({onProcess:({op}) => steps.push(op),provider:async r => {
      seen.push(r.phase)
      if (r.phase === failAt) throw Error('adapter unavailable')
      return choose('note')
    }}),/adapter unavailable/)
    assert.deepEqual(seen,failAt === 'free' ? ['free'] : ['free','after'])
    assert.equal(steps.at(-1),failAt+'-prepare')
    assert.equal(existsSync(roots.at(-1)),false)
  }
})
