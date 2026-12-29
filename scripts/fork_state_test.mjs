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

const D=START+24*3600000+600000, T=START+24*3600000+1200000
const line='{"id":"v","line":"想比较另一晚的路。"}'
function setup(t) {
 const root=mkdtempSync(join(realpathSync(tmpdir()),'fork-191-state-')),directory=join(root,'space')
 const s=createSpace({directory,soulId:'synthetic-fork-state',now:START});let db
 t.after(()=>{db?.close();s.close();rmSync(root,{recursive:true,force:true,maxRetries:3})})
 const h=history189('lamp'),{token}=seed188(s,4)
 assert.equal(s.finishInquiry(token,parse188(h.morning),START+1001).status,'asked')
 assert.equal(s.start191('baseline',START+1002).status,'ready')
 for(const [phase,at] of [['afternoon',START+4*3600000],['evening',START+11*3600000]]) {
   const w=s.prepare188(at);assert.equal(s.finish188(w.token,h[phase],at+1).status,phase==='evening'?'noted':'read')
 }
 assert.equal(s.finish189(s.prepare189(START+24*3600000).token,'{"id":"alley"}',START+24*3600000+1).status,'read')
 assert.equal(s.finish190(s.prepare190(D).token,'{"line":"先留一句。"}',D+1).status,'kept')
 assert.equal(s.finish190(s.prepare190(D+2).token,'{"id":"next"}',D+3).status,'read')
 assert.equal(s.finish190(s.prepare190(D+4).token,'{"line":"再记一句。"}',D+5).status,'kept')
 db=new DatabaseSync(join(directory,'personal.sqlite'))
 return {s,db,ticket:s.prepare191(T).token}
}
test('pick write and ticket roll back together',t=>{
 const {s,db,ticket}=setup(t)
 db.exec("CREATE TRIGGER abort_pick AFTER UPDATE OF outcome ON shelf_steps WHEN NEW.stage='pick' AND NEW.outcome='read' BEGIN SELECT RAISE(ABORT,'abort_pick'); END")
 assert.throws(()=>s.finish191(ticket,line,T+1),/abort_pick/)
 assert.equal(s.state191(T+2).pick,null);assert.equal(s.state188(T+2).spent,3)
 assert.equal(s.prepare191(T+3).status,'empty')
 db.exec('DROP TRIGGER abort_pick')
 assert.equal(s.finish191(ticket,line,T+4).status,'read')
 assert.equal(s.finish191(ticket,line,T+5).status,'stale')
 assert.equal(s.state191(T+6).pick,'想比较另一晚的路。')
})
test('seen write rolls back without adding a page or fee',t=>{
 const {s,db,ticket}=setup(t)
 assert.equal(s.finish191(ticket,line,T+1).status,'read')
 const seen=s.prepare191(T+2);assert.equal(seen.request.phase,'seen')
 db.exec("CREATE TRIGGER abort_seen AFTER UPDATE OF outcome ON shelf_steps WHEN NEW.stage='seen' AND NEW.outcome='kept' BEGIN SELECT RAISE(ABORT,'abort_seen'); END")
 assert.throws(()=>s.finish191(seen.token,'{"line":"新的一句。"}',T+3),/abort_seen/)
 assert.equal(s.state188(T+4).spent,4);assert.equal(s.state188(T+4).reads.length,4)
 assert.equal(s.state191(T+4).seen,null);assert.equal(s.prepare191(T+5).status,'empty')
 db.exec('DROP TRIGGER abort_seen')
 assert.equal(s.finish191(seen.token,'{"line":"新的一句。"}',T+6).status,'kept')
 assert.equal(s.state191(T+7).seen,'新的一句。')
})
