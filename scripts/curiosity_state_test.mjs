import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, realpathSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { START, seed188 } from '../packages/autonomy/curiosity-cards.mjs'
import { parse188 } from '../packages/autonomy/curiosity.mjs'

const at = START+4*3600000, next = START+24*3600000
const read = '{"action":"read","id":"n"}'
const script = fileURLToPath(import.meta.url)

function setup(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()),'fish-overnight-'))
  const config = {directory:join(root,'space'),soulId:'synthetic-overnight'}
  const s = createSpace({...config,now:START})
  t.after(()=>{s.close();rmSync(root,{recursive:true,force:true,maxRetries:3})})
  const {token} = seed188(s)
  const proposal = {decision:'ask',question:'为什么两条小鲸鱼只有一条变了颜色？',citations:[{n:2,quote:'右边那张的尾巴变绿了'}]}
  assert.equal(s.finishInquiry(token,proposal,START+1001).status,'asked')
  assert.equal(s.start188('baseline',START+1002).status,'ready')
  return {s,config}
}

function race(config,token) {
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--no-warnings',script,'--finish'],{
      windowsHide:true,env:{},stdio:['pipe','pipe','pipe'],timeout:20000
    })
    let out='',err=''
    child.stdout.on('data',b=>{out+=b})
    child.stderr.on('data',b=>{err+=b})
    child.on('error',reject)
    child.on('close',code=>code===0 ? resolve(out) : reject(Error(err)))
    child.stdin.end(JSON.stringify({config,token}))
  })
}

if (process.argv[2]==='--finish') {
  const {config,token}=JSON.parse(readFileSync(0,'utf8'))
  const s=openSpace(config)
  try { process.stdout.write(s.finish188(token,read,at+1).status) }
  finally { s.close() }
} else {
  test('two independent processes submitting one ticket cannot double-charge', async t=>{
    const {s,config}=setup(t)
    const {token}=s.prepare188(at)
    const outcomes=await Promise.all([race(config,token),race(config,token)])
    assert.deepEqual(outcomes.sort(),['read','stale'])
    assert.equal(s.inspect(at+2).spent,1)
    assert.equal(s.state188(at+2).reads.length,1)
  })

  test('late storage failure rolls back both spending and the read, then the same ticket can settle once', t=>{
    const {s,config}=setup(t)
    const {token}=s.prepare188(at)
    const db = new DatabaseSync(join(config.directory,'personal.sqlite'))
    try {
      db.exec("CREATE TRIGGER simulate_failure AFTER UPDATE OF page ON shelf_steps WHEN NEW.page IS NOT NULL BEGIN SELECT RAISE(ABORT,'storage error'); END")
      assert.throws(()=>s.finish188(token,read,at+1),/storage error/)
      assert.equal(s.inspect(at+1).spent,0)
      assert.deepEqual(s.state188(at+1).reads,[])
      db.exec('DROP TRIGGER simulate_failure')
      assert.equal(s.finish188(token,read,at+2).status,'read')
      assert.equal(s.finish188(token,read,at+3).status,'stale')
      assert.equal(s.inspect(at+4).spent,1)
    } finally { db.close() }
  })

  test('changing and restoring the inquiry allowance invalidates both issued stages', t=>{
    for (const stage of [at,next]) {
      const {s,config}=setup(t)
      if (stage===next) assert.equal(s.finish188(s.prepare188(at).token,read,at+1).status,'read')
      const w=s.prepare188(stage), other=openSpace(config)
      assert.equal(w.status,'issued')
      try {
        other.setInquiry({enabled:true,limit:2},stage+1)
        other.setInquiry({enabled:true,limit:1},stage+1)
      } finally {other.close()}
      assert.deepEqual(s.finish188(w.token,'{"action":"read","id":"s"}',stage+2),{status:'stale'})
      assert.equal(s.inspect(stage+2).spent,stage===next?1:0)
      assert.deepEqual(s.state188(stage+2),{status:'empty'})
      assert.deepEqual(s.preview188(true,stage+2),{status:'silent'})
    }
  })

  test('stored notes and pages disappear with their source even after reopening', t=>{
    const {s,config}=setup(t)
    const {page}=s.finish188(s.prepare188(at).token,read,at+1)
    const evening=START+11*3600000
    const note={action:'note',impression:'我想知道底下那一笔是什么时候画的。',quote:page.text.slice(0,8),sharing:'asked'}
    assert.equal(s.finish188(s.prepare188(evening).token,JSON.stringify(note),evening+1).status,'noted')
    assert.deepEqual(s.preview188(true,evening+1),{status:'preview',entries:[{title:page.title,quote:note.quote}]})
    const old=s.prepare188(next)
    s.withdraw('ink',1,next)
    const other=openSpace(config)
    try {
      assert.deepEqual(other.preview188(true,next),{status:'silent'})
      assert.deepEqual(other.state188(next),{status:'empty'})
      assert.equal(other.finish188(old.token,read,next).status,'stale')
      assert.equal(other.inspect(next).spent,1)
    } finally {other.close()}
  })

  test('bounded JSON rejects duplicates including nested and escaped keys, allows punctuation', ()=>{
    const record={quote:'测量值为 3:1，“A:B”',note:'里面有 "a:b"'}
    assert.deepEqual(parse188(JSON.stringify(record)),record)
    for(const x of ['{"a":1,"a":2}','{"arr":[{"a":0,"\\u0061":1}]}','{}{}'.repeat(1),' '.repeat(4097)+'{}',null,{},'null','[]'])
      assert.equal(parse188(x),null)
  })
}
