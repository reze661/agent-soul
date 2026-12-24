// Optional timing probe. Compare on the same runtime and machine, never on a live store.
// Pass an unpacked plugin directory to exercise the shipped reader.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
const root=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../',import.meta.url))
const load=name=>import(pathToFileURL(join(root,'packages','core-memoryd',name+'.mjs')))
const {ensureMemorydSchema}=await load('schema')
const {openOwnerStore}=await load('owner-store')
const dir=mkdtempSync(join(tmpdir(),'owner-recall-probe-')), file=join(dir,'fixture.sqlite')
const db=new DatabaseSync(file)
let store
const now=1800000000000
try {
  ensureMemorydSchema(db)
  const m=db.prepare("INSERT INTO memories(id,character,content,owner_id,owner_ref,source_channel,source_channel_id,source_type,created_at,updated_at) VALUES(?,'demo',?,'test','test','onebot','onebot:42:private:10','confirmed-owner',?,?)")
  const r=db.prepare("INSERT INTO raw_messages(id,channel_id,channel,who,is_self,content,at,source) VALUES(?,'onebot:42:private:10','onebot','owner',0,?,?,'owner-span')")
  const e=db.prepare("INSERT INTO memory_evidence(memory_id,message_id,relation,resolved,start,end,created_at) VALUES(?,?,'quote',1,0,?,?)")
  db.exec('BEGIN')
  for(let i=1;i<=12000;i++) {
    const text=i===12000?'长廊边上挂着琥珀风铃':'架子上的蓝色碗碟编号'+i
    const t=now-i*1000
    m.run('f'+i,text,t,t);r.run(i,text,t);e.run('f'+i,i,text.length,t)
  }
  db.exec('COMMIT')
  const b={selfId:'42',ownerId:'10'}
  store=openOwnerStore({...b,ownerRef:'test',character:'demo',format:'native',path:file})
  const times=[]
  for(let j=0;j<7;j++){
    const t=performance.now()
    const hit=store.read(b,j%2?'松林打字机':'琥珀风铃',now)
    times.push(Math.round(performance.now()-t))
    assert.deepEqual(hit.memories,j%2?[]:['长廊边上挂着琥珀风铃'])
    assert.deepEqual(hit.uncertain,[])
  }
  console.log('PASS 12000 quoted facts oldest hit / no-hit (ms)',times)
} finally {store?.close();db.close();rmSync(dir,{recursive:true,force:true})}
