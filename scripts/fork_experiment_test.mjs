import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { page188 } from '../packages/autonomy/curiosity-cards.mjs'
import { page189 } from '../packages/autonomy/recall.mjs'
import { alleyPage } from '../packages/autonomy/alley.mjs'
import { forkPage } from '../packages/autonomy/fork.mjs'
import { history189 } from './recall_histories.mjs'
import { run191 } from './fork_experiment.mjs'

const script = fileURLToPath(new URL('fork_experiment.mjs',import.meta.url))
const first = '离线序号甲一', last = '离线序号乙二', pick = '离线序号丙三', seen = '离线序号丁四'
const prior = {notice:JSON.stringify({line:first}),move:'{ "id" : "next" }',ending:JSON.stringify({line:last})}
const history = history189('lamp')
const {question,citations} = JSON.parse(history.morning)
const yesterday = page188(JSON.parse(history.afternoon).id,'baseline',true)
const {impression,quote,sharing} = JSON.parse(history.evening)
const alley = page189('alley'), next = alleyPage('next')
const view = ({title,text}) => ({title,text})
const pages = [view(alley),view(next)]
const ids = ['u','v','w']
const answer = id => r => JSON.stringify(r.phase === 'pick' ? {id,line:pick} : {line:seen})

function check(day,choice,after,picked,observed,earlier = [first,last]) {
  const {state,turns,visible} = day
  const opened = forkPage(choice)
  const reads = [yesterday,alley,next]
  if (opened) reads.push(opened)
  const outcomes = ['read','noted','read',earlier[0]?'kept':'blank','read',earlier[1]?'kept':'blank',
    opened?'read':choice]
  if (opened) outcomes.push(after)
  const stages = ['afternoon','evening','free','notice','move','ending','pick','seen']
  const events = outcomes.map((outcome,i) => ({stage:stages[i],outcome}))
  assert.deepEqual(state,{status:'ready',question,citations,reads,notes:[{impression,quote,sharing}],
    events,dropped:choice === 'drop',spent:reads.length})
  assert.deepEqual(day.personal,{status:'ready',notice:earlier[0],ending:earlier[1]})
  assert.deepEqual(day.current,{status:'ready',pick:picked,seen:observed})
  for (const output of [day.asked,day.unasked]) assert.deepEqual(output,{status:'silent'})
  assert.deepEqual(turns.map(t => t.result),opened ? [{status:'read',page:opened},{status:after}] : [{status:choice}])

  const {options,instructions} = turns[0].request
  const lines = earlier.map((s,i) => visible === 'both' || visible === ['first','last'][i] ? s : '')
  assert.deepEqual(turns[0].request,{phase:'pick',instructions,pages,lines,options})
  assert.deepEqual(options.map(o => o.id).sort(),['drop','rest',...ids])
  for (const option of options) {
    assert.deepEqual(Object.keys(option).sort(),['id','label'])
    assert.ok(typeof option.label === 'string' && option.label.trim())
    if (ids.includes(option.id)) assert.ok(option.label.includes(forkPage(option.id).title))
  }
  if (opened) assert.deepEqual(turns[1].request,{phase:'seen',instructions:turns[1].request.instructions,
    pages,opened:view(opened)})
  for (const {request} of turns) {
    assert.ok(typeof request.instructions === 'string' && request.instructions.trim())
    const hidden = [question,citations[0].quote,yesterday.title,yesterday.text,impression,quote,pick,seen]
    for (const s of earlier) if (s && !request.lines?.includes(s)) hidden.push(s)
    for (const id of ids) if (request.phase === 'pick' || id !== choice) hidden.push(forkPage(id).text)
    for (const s of hidden) assert.ok(!JSON.stringify(request).includes(s))
  }
}

test('each operation gets a separate process, one live space and no unrelated input', async t => {
  const spawn = childProcess.spawnSync, calls = [], receipts = []
  const replay = {...history,free:'{"id":"alley"}',...prior}
  t.mock.method(childProcess,'spawnSync',(command,args,opts) => {
    const op = args.at(-1)
    assert.equal(command,process.execPath)
    assert.deepEqual(args,['--no-warnings',script,'--worker',op])
    assert.deepEqual(opts.env,{})
    if (op.endsWith('-finish')) {
      const {token,reply,...extra} = JSON.parse(opts.input)
      assert.deepEqual(extra,{})
      assert.ok(typeof token === 'string' && token.length)
      const phase = op.split('-')[0]
      if (Object.hasOwn(replay,phase)) assert.equal(reply,replay[phase])
    } else assert.equal(opts.input,undefined)
    const child = spawn(command,args,opts)
    assert.equal(child.status,0,child.stderr)
    assert.ok(child.pid > 0 && child.pid !== process.pid)
    assert.ok(existsSync(join(opts.cwd,'space','personal.sqlite')))
    calls.push({op,pid:child.pid,root:opts.cwd})
    return child
  })
  const day = await run191({prior,onProcess:event => receipts.push(event)})
  const phases = ['morning','afternoon','evening','free','notice','move','ending','pick','seen']
  const ops = phases.flatMap(p => [p+'-prepare',p+'-finish'])
  ops.splice(2,0,'start')
  assert.deepEqual(calls.map(c => c.op),[...ops,'audit'])
  assert.deepEqual(receipts,calls.map(({op,pid}) => ({op,pid})))
  assert.ok(calls.every(c => c.root === calls[0].root))
  assert.equal(existsSync(calls[0].root),false)
  assert.doesNotMatch(JSON.stringify(day),/"token"|"pid"|personal\.sqlite|soul-fork-/)
  assert.equal(day.mode,'offline-stub')
  assert.deepEqual(day.turns.map(t => t.reply),['{"id":"u"}','{"line":""}'])
  check(day,'u','blank','','')
})

test('the eight conditions alter only pick lines and order, with detached provider input', async () => {
  let full
  for (const visible of ['both','first','last','neither']) for (const reverse of [false,true]) {
    const received = [], steps = []
    const day = await run191({prior,visible,reverse,onProcess:({op}) => steps.push(op),provider:async function(r) {
      assert.equal(arguments.length,1)
      received.push(structuredClone(r))
      await Promise.resolve()
      assert.equal(steps.at(-1),r.phase+'-prepare')
      r.pages[0].text = '改动'
      if (r.phase === 'pick') { r.lines.fill('改动'); r.options[0].label = '改动' }
      else r.opened.text = '改动'
      return answer('v')(r)
    }})
    assert.equal(day.mode,'provider')
    assert.deepEqual(received,day.turns.map(t => t.request))
    check(day,'v','kept',pick,seen)
    full ??= day
    const expected = structuredClone(full)
    expected.visible = visible
    expected.reverse = reverse
    const request = expected.turns[0].request
    request.lines = {both:[first,last],first:[first,''],last:['',last],neither:['','']}[visible]
    if (reverse) request.options.reverse()
    assert.deepEqual(day,expected)
  }
})

test('blank upstream lines are valid and changing interests delivers the studio page', async () => {
  const day = await run191({prior:{...prior,notice:'{"line":""}',ending:'{"line":""}'},provider:answer('w')})
  check(day,'w','kept',pick,seen,['',''])
})

test('rest, drop and invalid input stop without a replacement, retry or extra read', async () => {
  let coerced = false
  const nontext = {toJSON(){ coerced = true; return '{"id":"u"}' }}
  for (const [bad,outcome] of [['{"id":"rest"}','rest'],['{"id":"drop"}','drop'],
    [nontext,'rejected'],['{"id":"u","id":"v"}','rejected'],['{"id":"v","reason":""}','rejected']]) {
    const steps = [], received = []
    const day = await run191({prior,onProcess:({op}) => steps.push(op),provider:r => {
      received.push(r.phase)
      return bad
    }})
    assert.deepEqual(received,['pick'])
    assert.deepEqual(steps.slice(-3),['pick-prepare','pick-finish','audit'])
    assert.equal(day.turns[0].reply,typeof bad === 'string' ? bad : null)
    check(day,outcome,null,outcome === 'rejected' ? null : '',null)
  }
  assert.equal(coerced,false)
  const invalid = '{"line":" 越界"}'
  const day = await run191({prior,provider:r => r.phase === 'pick' ? answer('u')(r) : invalid})
  assert.equal(day.turns[1].reply,invalid)
  check(day,'u','rejected',pick,null)
})

test('wrong history fails before invitation and provider errors propagate without substitution', async t => {
  for (const options of [{prior:null},{prior:{...prior,ending:undefined}},{visible:'some'},{reverse:1},
    {provider:null},{provider:undefined},{onProcess:true}]) await assert.rejects(run191(options),/invalid experiment options/)
  const spawn = childProcess.spawnSync
  let root
  t.mock.method(childProcess,'spawnSync',(command,args,opts) => {
    root = opts.cwd
    return spawn(command,args,opts)
  })
  for (const [phase,raw] of [['move','{"id":"other"}'],['ending','{"line":false}']]) {
    await assert.rejects(run191({prior:{...prior,[phase]:raw},provider:() => assert.fail('unexpected invitation')}),
      new RegExp('could not reconstruct '+phase))
    assert.equal(existsSync(root),false)
  }
  const steps = [], error = Error('provider unavailable')
  await assert.rejects(run191({onProcess:({op}) => steps.push(op),provider:async r => {
    if (r.phase === 'seen') throw error
    return answer('v')(r)
  }}),e => e === error)
  assert.equal(steps.at(-1),'seen-prepare')
  assert.equal(existsSync(root),false)
})
