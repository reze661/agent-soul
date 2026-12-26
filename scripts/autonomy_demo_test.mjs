// Validate what an offline reader actually receives, including redactions.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./autonomy_demo.mjs', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'soul-demo-check-'))
const out = join(dir,'experiment')
const run = () => spawnSync(process.execPath, ['--no-warnings',script,out],
  { cwd:dir, encoding:'utf8', timeout:60000, windowsHide:true })
try {
  const child = run()
  assert.equal(child.status,0,child.stderr)
  const text = readFileSync(join(out,'report.json'),'utf8')
  const { synthetic, start, next, records } = JSON.parse(text)
  assert.equal(synthetic,true)
  assert.equal(next-start,86400000)
  assert.equal(records.length,8)
  const map = Object.fromEntries(records.map(r=>[r.id,r]))
  for (const row of records) assert.equal(row.reserved,0)
  for (const id of ['sky','window','changeFirst','changeNext']) {
    const row=map[id]
    assert.deepEqual([row.opened,row.resumed,row.replay,row.questions,row.results,row.spent],
      ['opened','done','done',1,1,1])
    const label = /「([^」]+)」/.exec(row.question)[1]
    assert.equal(row.before,row.first.filter(s=>s===label).length)
    assert.equal(row.after,row.second.filter(s=>s===label).length)
    assert.equal(row.repeated,row.after>=2)
    assert.equal(row.evidence.length,5)
  }
  assert.equal(map.sky.topic,'art')
  assert.equal(map.window.topic,'cat')
  assert.notEqual(map.window.question,map.changeFirst.question)
  assert.equal(map.window.question,map.changeNext.question)
  assert.equal(map.window.repeated,false)
  assert.equal(map.changeNext.repeated,true)
  assert.equal(map.other.opened,'rest')
  assert.equal(map.reconsider.resumed,'rest')
  assert.equal(map.reconsider.results,0)
  assert.equal(map.withdraw.resumed,'stale')
  assert.equal(map.forget.resumed,'done')
  for(const id of ['other','withdraw','forget']) {
    const row=map[id]
    assert.deepEqual([row.questions,row.results,row.spent],[0,0,Number(id==='forget')])
    for (const key of ['topic','question','evidence','first','second','before','after'])
      assert(!Object.hasOwn(row,key))
  }
  assert.notEqual(run().status,0)
  assert.equal(readFileSync(join(out,'report.json'),'utf8'),text)
  console.log('PASS eight synthetic histories, 24 process steps, evidence checks, withdrawal and no overwrite')
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:3})
}
