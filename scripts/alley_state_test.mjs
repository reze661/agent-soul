import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createSpace } from '../packages/autonomy/space.mjs'
import { START, seed188 } from '../packages/autonomy/curiosity-cards.mjs'
import { parse188 } from '../packages/autonomy/curiosity.mjs'
import { history189 } from './recall_histories.mjs'

const day=START+24*3600000, D=day+600000
const line='{"line":"试着把当时的停顿想成一幅素描。"}'
const next='{"id":"next"}'
function setup(t) {
  const parent=mkdtempSync(join(realpathSync(tmpdir()),'alley-transaction-'))
  const directory=join(parent,'space')
  const s=createSpace({directory,soulId:'synthetic-alley-state',now:START})
  let db
  t.after(()=>{
    db?.close()
    s.close()
    rmSync(parent,{recursive:true,force:true,maxRetries:3})
  })
  const {token}=seed188(s,3), yesterday=history189('lamp')
  assert.equal(s.finishInquiry(token,parse188(yesterday.morning),START+1001).status,'asked')
  assert.equal(s.start190('baseline',START+1002).status,'ready')
  for(const [phase,h] of [['afternoon',4],['evening',11]]) {
    const now=START+h*3600000
    const {token}=s.prepare188(now)
    assert.equal(s.finish188(token,yesterday[phase],now+1).status,phase==='evening'?'noted':'read')
  }
  assert.equal(s.finish189(s.prepare189(day).token,'{"id":"alley"}',day+1).status,'read')
  db=new DatabaseSync(join(directory,'personal.sqlite'))
  return {s,db,ticket:s.prepare190(D).token}
}

for(const stage of ['notice','ending']) {
  test('private '+stage+' rolls back with its ticket on failed event update',t=>{
    const {s,db,ticket}=setup(t)
    let token=ticket
    if(stage==='ending'){
      assert.equal(s.finish190(ticket,'{"line":""}',D+1).status,'blank')
      assert.equal(s.finish190(s.prepare190(D+2).token,next,D+3).status,'read')
      token=s.prepare190(D+4).token
    }
    db.exec("CREATE TRIGGER abort_line AFTER UPDATE OF outcome ON shelf_steps WHEN NEW.outcome='kept' BEGIN SELECT RAISE(ABORT,'abort_line'); END")
    assert.throws(()=>s.finish190(token,line,D+5),/abort_line/)
    assert.equal(s.state190(D+6)[stage],null)
    assert.equal(s.prepare190(D+7).status,'empty')
    db.exec('DROP TRIGGER abort_line')
    assert.equal(s.finish190(token,line,D+8).status,'kept')
    assert.equal(s.finish190(token,line,D+9).status,'stale')
    const value=JSON.parse(line).line
    assert.equal(s.state190(D+10)[stage],value)
    assert(!JSON.stringify(s.state188(D+11)).includes(value))
    assert.deepEqual(s.preview188(true,D+12),{status:'silent'})
  })
}

test('failed new-page write cannot create a ghost read, charge or ending',t=>{
  const {s,db,ticket}=setup(t)
  assert.equal(s.finish190(ticket,line,D+1).status,'kept')
  const {token}=s.prepare190(D+2)
  db.exec("CREATE TRIGGER abort_move AFTER UPDATE OF page ON shelf_steps WHEN NEW.stage='move' AND NEW.page IS NOT NULL BEGIN SELECT RAISE(ABORT,'abort_move'); END")
  assert.throws(()=>s.finish190(token,next,D+3),/abort_move/)
  const before=s.state188(D+4)
  assert.deepEqual([before.spent,before.reads.length,before.events.at(-1).outcome],[2,2,'issued'])
  assert.equal(s.prepare190(D+5).status,'empty')
  db.exec('DROP TRIGGER abort_move')
  const {page}=s.finish190(token,next,D+6)
  assert.equal(page.id,'next')
  assert.equal(s.finish190(token,next,D+7).status,'stale')
  const after=s.state188(D+8)
  assert.deepEqual([after.spent,after.reads.length,after.reads.at(-1)],[3,3,page])
  assert.equal(s.prepare190(D+9).request.opened.text,page.text)
})
