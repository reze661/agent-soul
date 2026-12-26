// A finite replay of five recorded responses. No inference or network calls.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { askOnce } from '../packages/autonomy/inquiry.mjs'
import { start } from './autonomy_probe.mjs'

const fixture = JSON.parse(readFileSync(new URL('./fixtures/autonomy_inquiry.json',import.meta.url),'utf8'))
const day = 86_400_000

async function replay(root, trial) {
  const {id,records,reply,expected} = trial
  assert.match(id,/^[a-z]{1,16}$/)
  const config = {directory:join(root,id),soulId:'synthetic-'+id}
  let space = createSpace({...config,now:start})
  let calls = 0
  try {
    space.configure({enabled:true,budget:1},start)
    const clock = space.schedule({enabled:true,intervalMs:1_000},start)
    space.setInquiry({enabled:true,limit:1},start)
    for (const {n,kind,depth,text} of records) {
      const row = {origin:'synthetic',actor:'self',scope:'self',topic:'open',kind,depth,
        ref:'record-'+n,revision:1,observedAt:start-(kind==='past'?day:0)-n,
        expiresAt:start+10*day,value:text}
      assert.equal(space.observe(row,start).status,'observed')
    }
    const tick = space.wake(clock.nextAt,clock.generation)
    assert.equal(tick.status,'inquiry-ready')
    const provider = request => {
      calls++
      assert.deepEqual(request,{instructions:fixture.instructions,records})
      return structuredClone(reply)
    }
    const result = await askOnce(space,provider,()=>clock.nextAt)
    assert.equal(result.status,expected)
    const saved = space.inquiries(clock.nextAt)
    assert.equal(saved.used,1)
    assert.equal(saved.questions.length,Number(expected==='asked'))
    space.close()
    space = null
    space = openSpace(config)
    assert.deepEqual(space.inquiries(tick.nextAt),saved)
    const again = space.wake(tick.nextAt,clock.generation)
    assert.equal(again.status,'quiet')
    assert.equal((await askOnce(space,provider,()=>tick.nextAt)).status,'empty')
    assert.equal(calls,1)
    const sample = saved.questions[0]
    if (sample) {
      assert.equal(sample.question,reply.question)
      const ref = 'record-'+sample.citations[0].n
      assert.equal(space.withdraw(ref,1,tick.nextAt).status,'withdrawn')
      assert.equal(space.inquiries(tick.nextAt).questions.length,0)
    }
    // Only the already public fixture is included in this report.
    return {id,records,reply,status:result.status,used:saved.used,reopened:true,
      next:again.status,removedAfterWithdrawal:sample ? true : null}
  } finally { space?.close() }
}

export async function demonstrate(root) {
  assert.equal(fixture.synthetic,true)
  assert.equal(fixture.format,1)
  const trials = []
  for (const trial of fixture.trials) trials.push(await replay(root,trial))
  return {synthetic:true,mode:'recorded-replay',instructions:fixture.instructions,trials}
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(),'soul-inquiry-'))
  if (process.argv[2]) mkdirSync(root)
  const report = await demonstrate(root)
  const output = join(root,'inquiry-report.json')
  writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  for (const trial of report.trials)
    console.log(trial.id,trial.status,trial.reply.question ?? '—',trial.next)
  console.log(report.mode,output)
}
