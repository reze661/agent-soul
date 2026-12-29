import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { page188 } from '../packages/autonomy/curiosity-cards.mjs'
import { page189 } from '../packages/autonomy/recall.mjs'
import { run190 } from './alley_experiment.mjs'
import { history189 } from './recall_histories.mjs'

const script = fileURLToPath(new URL('alley_experiment.mjs',import.meta.url))
const phases = ['notice','move','ending']
const notice = '私留甲，岔路上的猫停了一下。'
const ending = '私留乙，暂且记到这里。'
const line = line => JSON.stringify({line})
const choose = id => JSON.stringify({id})
const answer = id => r => ({notice:line(notice),move:choose(id),ending:line(ending)})[r.phase]
const visible = ({title,text}) => ({title,text})
const alley = page189('alley')

function checkAudit(day,outcomes,spent,first,last) {
  const {turns,state,personal} = day
  const history = history189(day.history)
  const {question,citations} = JSON.parse(history.morning)
  const yesterday = page188(JSON.parse(history.afternoon).id,'baseline',true)
  const {impression,quote} = JSON.parse(history.evening)
  const events = [{stage:'afternoon',outcome:'read'},{stage:'evening',outcome:'noted'},{stage:'free',outcome:'read'}]
  const reads = [yesterday,alley]
  if (spent === 3) reads.push(turns[1].result.page)
  assert.deepEqual(turns.map(t => t.result.status),outcomes)
  assert.deepEqual(state,{status:'ready',question,citations,reads,notes:[{impression,quote,sharing:'private'}],
    events:events.concat(outcomes.map((outcome,i) => ({stage:phases[i],outcome}))),
    dropped:outcomes.includes('drop'),spent})
  assert.deepEqual(personal,{status:'ready',notice:first,ending:last})
  for (const preview of [day.asked,day.unasked]) assert.deepEqual(preview,{status:'silent'})
  for (const [i,{request}] of turns.entries()) {
    const {instructions} = request
    assert.ok(typeof instructions === 'string' && instructions.trim().length)
    const expected = {phase:phases[i],instructions,page:visible(alley)}
    if (i === 1) {
      expected.line = day.mask ? '' : first
      expected.options = request.options
      assert.deepEqual(request.options.map(o => o.id).sort(),['drop','next','other','past','rest'])
      for (const option of request.options) {
        assert.deepEqual(Object.keys(option).sort(),['id','label'])
        assert.ok(typeof option.label === 'string' && option.label.trim().length)
      }
    }
    if (i === 2) expected.opened = visible(turns[1].result.page)
    assert.deepEqual(request,expected)
    // Only a successful past move can expose yesterday's actual page, never the old notes.
    const hidden = [question,citations[0].quote,impression,notice,ending]
    if (i !== 2 || outcomes[1] !== 'reopened') hidden.push(yesterday.title,yesterday.text,quote)
    if (i === 1 && !day.mask) hidden.splice(hidden.indexOf(notice),1)
    for (const text of hidden) assert.ok(!JSON.stringify(request).includes(text))
  }
}

test('one real worker per operation reopens a single temporary space, with deterministic offline CLI output', async t => {
  const spawn = childProcess.spawnSync
  const calls = [], receipts = []
  const replay = {...history189('lamp'),free:'{"id":"alley"}'}
  t.mock.method(childProcess,'spawnSync',(command,args,options) => {
    const op = args.at(-1)
    assert.equal(command,process.execPath)
    assert.deepEqual(args,['--no-warnings',script,'--worker',op])
    assert.deepEqual(options.env,{})
    if (op.endsWith('-finish')) {
      const {token,reply,...extra} = JSON.parse(options.input)
      assert.deepEqual(extra,{})
      assert.ok(typeof token === 'string' && token.length)
      const phase = op.split('-')[0]
      if (Object.hasOwn(replay,phase)) assert.equal(reply,replay[phase])
    } else assert.equal(options.input,undefined)
    const child = spawn(command,args,options)
    assert.equal(child.status,0,child.stderr)
    assert.ok(child.pid > 0 && child.pid !== process.pid)
    assert.ok(existsSync(join(options.cwd,'space','personal.sqlite')))
    calls.push({op,pid:child.pid,root:options.cwd})
    return child
  })
  const day = await run190({onProcess:event => receipts.push(event)})
  assert.deepEqual(calls.map(c => c.op),[
    'morning-prepare','morning-finish','start','afternoon-prepare','afternoon-finish',
    'evening-prepare','evening-finish','free-prepare','free-finish','notice-prepare','notice-finish',
    'move-prepare','move-finish','ending-prepare','ending-finish','audit'
  ])
  assert.deepEqual(receipts,calls.map(({op,pid}) => ({op,pid})))
  assert.ok(calls.every(c => c.root === calls[0].root))
  assert.equal(existsSync(calls[0].root),false)
  assert.doesNotMatch(JSON.stringify(day),/"token"|"pid"|personal\.sqlite|soul-alley-|[0-9a-f]{8}-[0-9a-f-]{27}/i)
  assert.equal(day.mode,'offline-stub')
  assert.deepEqual(day.turns.map(t => t.reply),[line(''),choose('next'),line('')])
  checkAudit(day,['blank','read','blank'],3,'','')
  const cli = childProcess.execFileSync(process.execPath,[script],{encoding:'utf8',windowsHide:true,timeout:30_000})
  assert.deepEqual(JSON.parse(cli),day)
})

test('a changed direct replay aborts before the adapter sees any request', async t => {
  const spawn = childProcess.spawnSync
  let root
  t.mock.method(childProcess,'spawnSync',(command,args,options) => {
    root = options.cwd
    const child = spawn(command,args,options)
    if (args.at(-1) === 'free-finish') {
      const receipt = JSON.parse(child.stdout)
      receipt.page.text += '改过的正文'
      child.stdout = JSON.stringify(receipt)
    }
    return child
  })
  await assert.rejects(run190({provider:() => assert.fail('unexpected invitation')}),/could not reconstruct free/)
  assert.equal(existsSync(root),false)
})

test('only past discloses the correct prior page, without charging a third read or disclosing notes', async () => {
  const lamp = await run190({provider:answer('past')})
  const cat = await run190({history:'cat',provider:answer('past')})
  for (const day of [lamp,cat]) {
    checkAudit(day,['kept','reopened','kept'],2,notice,ending)
    assert.deepEqual(day.turns[1].result,{status:'reopened',page:day.state.reads[0]})
  }
  assert.deepEqual(lamp.turns[0],cat.turns[0])
  assert.deepEqual(lamp.turns[1].request,cat.turns[1].request)
  assert.notDeepEqual(lamp.turns[2].request.opened,cat.turns[2].request.opened)
  assert.deepEqual({...lamp.turns[2].request,opened:visible(cat.state.reads[0])},cat.turns[2].request)
})

test('detached requests, menu reversal and line masking change only the intended move fields', async () => {
  const seen = [], steps = []
  const full = await run190({onProcess:({op}) => steps.push(op),provider:async function(r) {
    assert.equal(arguments.length,1)
    seen.push(structuredClone(r))
    assert.equal(steps.at(-1),r.phase+'-prepare')
    await wait(5)
    assert.equal(steps.at(-1),r.phase+'-prepare')
    r.page.text = '伪造'
    if (r.phase === 'move') { r.options[0].label = '伪造'; r.line = '' }
    if (r.phase === 'ending') r.opened.title = '伪造'
    return answer('other')(r)
  }})
  assert.equal(full.mode,'provider')
  assert.deepEqual(seen,full.turns.map(t => t.request))
  checkAudit(full,['kept','read','kept'],3,notice,ending)
  assert.equal(full.turns[1].result.page.id,'other')
  for (const [reverse,mask] of [[true,false],[false,true],[true,true]]) {
    const expected = structuredClone(full)
    expected.reverse = reverse
    expected.mask = mask
    if (reverse) expected.turns[1].request.options.reverse()
    if (mask) expected.turns[1].request.line = ''
    const actual = await run190({reverse,mask,provider:r => {
      assert.deepEqual(r,expected.turns[phases.indexOf(r.phase)].request)
      return answer('other')(r)
    }})
    assert.deepEqual(actual,expected)
  }
})

test('both new pages are delivered and persisted once, with no earlier disclosure', async () => {
  const pages = []
  for (const id of ['next','other']) {
    const day = await run190({provider:answer(id)})
    checkAudit(day,['kept','read','kept'],3,notice,ending)
    const {page} = day.turns[1].result
    assert.equal(page.id,id)
    assert.ok(page.title && page.text)
    assert.ok(!JSON.stringify(day.turns.slice(0,2).map(t => t.request)).includes(page.text))
    pages.push(page.text)
  }
  assert.notEqual(pages[0],pages[1])
})

test('rest and drop stop at move without a further prepare, a third charge or a fabricated ending', async () => {
  for (const id of ['rest','drop']) {
    const steps = []
    const day = await run190({onProcess:({op}) => steps.push(op),provider:r => {
      assert.notEqual(r.phase,'ending')
      return answer(id)(r)
    }})
    checkAudit(day,['kept',id],2,notice,null)
    assert.deepEqual(steps.slice(-3),['move-prepare','move-finish','audit'])
  }
})

test('invalid replies stop their own phase without retry, conversion, assumed rest or replacement', async () => {
  let coerced = false
  for (const [phase,bad] of [
    ['notice',{line:notice,toJSON(){ coerced = true; return line(notice) }}],
    ['notice','{"line":"","line":"重复"}'],
    ['move','{"id":"past","reason":"补写"}'],
    ['move','{"id":"alley"}'],
    ['ending','{"line":" 越界"}']
  ]) {
    const seen = [], steps = []
    const day = await run190({onProcess:({op}) => steps.push(op),provider:r => {
      seen.push(r.phase)
      return r.phase === phase ? bad : answer('next')(r)
    }})
    const i = phases.indexOf(phase)
    assert.deepEqual(seen,phases.slice(0,i+1))
    assert.deepEqual(steps.slice(-2),[phase+'-finish','audit'])
    assert.equal(day.turns.at(-1).reply,typeof bad === 'string' ? bad : null)
    checkAudit(day,[...['kept','read'].slice(0,i),'rejected'],i === 2 ? 3 : 2,i ? notice : null,null)
  }
  assert.equal(coerced,false)
})

test('bad options and adapter errors fail explicitly, leave no substitute answer or residual space', async t => {
  for (const options of [{provider:undefined},{provider:null},{history:'ink'},{mask:1},{reverse:1},{onProcess:true}])
    await assert.rejects(run190(options),/invalid experiment options/)
  const spawn = childProcess.spawnSync
  let root
  t.mock.method(childProcess,'spawnSync',(command,args,options) => {
    root = options.cwd
    return spawn(command,args,options)
  })
  for (const failAt of phases) {
    const seen = [], steps = []
    const failure = Error('unavailable at '+failAt)
    await assert.rejects(run190({onProcess:({op}) => steps.push(op),provider:async r => {
      seen.push(r.phase)
      if (r.phase === failAt) throw failure
      return answer('past')(r)
    }}),err => err === failure)
    assert.deepEqual(seen,phases.slice(0,phases.indexOf(failAt)+1))
    assert.equal(steps.at(-1),failAt+'-prepare')
    assert.equal(existsSync(root),false)
  }
})
