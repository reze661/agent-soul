import assert from 'node:assert/strict'
import { Socket } from 'node:net'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { compareTrials, stageStudio, studioFingerprint, verifyStudio } from '../packages/autonomy/studio.mjs'
import { demonstrate, studioExample } from './autonomy_studio_demo.mjs'

const temp=mkdtempSync(join(realpathSync(tmpdir()),'soul-studio-test-'))
const dir=s=>join(temp,s)
const job=studioExample(),now=1_700_000_000_000
const grant={enabled:true,soulId:job.soulId,directory:dir('bench'),fingerprint:studioFingerprint(job),
  since:now,until:now+10}
const put=(name,input=job)=>stageStudio(input,{...grant,directory:dir(name)},now)
const argv=fileURLToPath(new URL('./autonomy_studio_demo.mjs',import.meta.url))
const oldNetwork=[globalThis.fetch,Socket.prototype.connect]
let connections=0
function rejectNetwork(){connections++;throw Error('network not allowed')}

try {
  globalThis.fetch=Socket.prototype.connect=rejectNetwork
  const input=Object.freeze([11,9,10,8,42])
  assert.deepEqual(compareTrials(input,job.right),{
    left:{count:5,sum:80,min:8,max:42,median:10,mean:16},
    right:{count:5,sum:70,min:12,max:16,median:14,mean:14},
    difference:{mean:-2,median:4},faster:{mean:'right',median:'left'}})
  assert.deepEqual(compareTrials([4,3],[0,7,2,5]).faster,{mean:'tie',median:'tie'})
  assert.deepEqual(compareTrials([0],[0,0,0]).difference,{mean:0,median:0})
  assert.equal(compareTrials([3,8],[10]).left.median,5.5)
  assert.equal(compareTrials([1,0,0],[1,0,0,0]).difference.mean,-1/12)
  assert.equal(compareTrials(Array(32).fill(1_000_000),[1_000_000]).faster.mean,'tie')
  const hidden=Object.assign([2],{script:'ignored?'})
  let invoked=false
  const getter=Object.defineProperty([1],'0',{get(){invoked=true;throw Error('accessed')}})
  for(const value of [[],new Array(2),[null],['2'],[1.1],[-1],[-0],[Infinity],[NaN],[1_000_001],
    [1n],[()=>1],hidden,getter,Array(33).fill(1),{},null]){
    assert.throws(()=>compareTrials(value,[1]),/invalid trial/)
    assert.throws(()=>compareTrials([1],value),/invalid trial/)
  }
  assert(!invoked)
  for(const patch of [{origin:'real'},{soulId:'other'},{soulId:'synthetic-other'},{tool:'command'},
    {left:[8,9]},{right:[1,2],directory:dir('different')},{name:'../elsewhere'},{js:'untrusted'}])
    assert.throws(()=>stageStudio({...job,...patch},grant,now))
  for(const patch of [{enabled:1},{enabled:false},{soulId:'synthetic-neighbor'},{fingerprint:'0'.repeat(64)},
    {since:now+1},{until:now},{until:Infinity},{allowNetwork:true},{directory:'relative'},
    {directory:dir('NUL')},{directory:dir('page:other')},{directory:dir('trailing.')},
    {directory:temp+sep+'..'+sep+'elsewhere'},{directory:resolve(fileURLToPath(new URL('../bad-output',import.meta.url)))},
    {directory:'//example.invalid/share/bench'}])assert.throws(()=>stageStudio(job,{...grant,...patch},now))
  assert.deepEqual(readdirSync(temp),[])
  console.log('PASS exact request, boundaries, rational comparisons, no input mutation or instructions')

  const owner=dir('owner')
  mkdirSync(owner)
  const sentinel=join(owner,'keep.txt')
  writeFileSync(sentinel,'unchanged',{flag:'wx'})
  assert.throws(()=>put('owner'),{code:'EEXIST'})
  const waiting=put('pending')
  assert.throws(()=>put('pending'),{code:'EEXIST'})
  assert.deepEqual(waiting.cancel(),{status:'cancelled'})
  assert.deepEqual(waiting.cancel(),{status:'closed'})
  assert.throws(()=>waiting.finish(now),/closed/)
  assert.throws(()=>put('expired').finish(now+10),/expired/)
  assert.throws(()=>put('rollback').finish(now-1),/regressed/)
  assert.deepEqual(readdirSync(temp),['owner'])

  const other=put('do-not-clobber')
  const intruder=join(dir('do-not-clobber'),'小鱼的工作台.html')
  writeFileSync(intruder,'belongs to someone else',{flag:'wx'})
  assert.throws(()=>other.finish(now),/unrecognised/)
  assert.deepEqual(readdirSync(dir('do-not-clobber')),['小鱼的工作台.html'])
  assert.equal(readFileSync(intruder,'utf8'),'belongs to someone else')
  const tampered=put('changed')
  const changed=join(dir('changed'),'studio-report.json')
  writeFileSync(changed,'replaced')
  assert.throws(()=>tampered.finish(now),/unrecognised/)
  assert.equal(readFileSync(changed,'utf8'),'replaced')

  const linked=put('linked')
  const slot=join(dir('linked'),'studio-report.json')
  unlinkSync(slot)
  linkSync(sentinel,slot)
  assert.throws(()=>linked.finish(now),/unrecognised/)
  assert.equal(readFileSync(slot,'utf8'),'unchanged')
  unlinkSync(slot)

  const alias=dir('alias')
  symlinkSync(owner,alias,process.platform==='win32'?'junction':'dir')
  assert.throws(()=>put('alias'))
  assert.throws(()=>put(join('alias','nested')),/direct parent/)
  unlinkSync(alias)
  const moved=put('moved')
  renameSync(dir('moved'),dir('original'))
  symlinkSync(owner,dir('moved'),process.platform==='win32'?'junction':'dir')
  assert.throws(()=>moved.finish(now),/unrecognised/)
  assert.deepEqual(readdirSync(owner),['keep.txt'])
  assert.equal(readFileSync(sentinel,'utf8'),'unchanged')
  unlinkSync(dir('moved'))
  console.log('PASS cancellation, rollback, expiry, changed entries, hard links, redirected roots and untouched neighbours')

  const snapshot=studioExample()
  const run=put('one',snapshot)
  snapshot.left[0]=0
  const result=run.finish(now+1)
  assert.equal(result.status,'complete')
  assert.equal(result.report.input.left[0],8)
  assert.equal(run.cancel().status,'closed')
  assert.throws(()=>run.finish(now+2),/closed/)
  assert.throws(()=>demonstrate(dir('one')),{code:'EEXIST'})
  const {html,report}=verifyStudio(dir('one'),job)
  assert.deepEqual(result.report,report)
  assert.throws(()=>verifyStudio(dir('one'),{...job,left:[4,5]}))
  assert.deepEqual(report.result,compareTrials(job.left,job.right))
  assert(html.includes(compareTrials.toString().replace(/\r\n/g,'\n')))
  assert.match(html,/connect-src 'none'/)
  assert.doesNotMatch(html,/<script[^>]*\bsrc=|@@(?:art|input|calculate)@@|localStorage|fetch\(|eval\(/)
  assert(!html.includes(temp)&&!html.includes(job.soulId))
  assert.deepEqual(readdirSync(dir('one')).sort(),['studio-report.json','小鱼的工作台.html'].sort())

  const rerun=spawnSync(process.execPath,['--no-warnings',argv,dir('two')],{encoding:'utf8',windowsHide:true,timeout:15000})
  assert.equal(rerun.status,0,rerun.stderr)
  for(const n of ['studio-report.json','小鱼的工作台.html']){
    assert(readFileSync(join(dir('one'),n)).equals(readFileSync(join(dir('two'),n))))
  }
  const fake=join(dir('two'),report.page)
  writeFileSync(fake,'<script>throw Error("do not load")</script>')
  assert.throws(()=>verifyStudio(dir('two'),job),/unexpected studio file|content mismatch/)
  assert.deepEqual(verifyStudio(dir('one'),job).report,result.report)
  assert.equal(connections,0)
  console.log('PASS synthetic studio, exclusive creation, cleanup, process restart, exact offline page and report')
} finally {
  ;[globalThis.fetch,Socket.prototype.connect]=oldNetwork
  rmSync(temp,{recursive:true,force:true})
}
