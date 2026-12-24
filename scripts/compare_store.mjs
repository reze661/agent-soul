import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { openOwnerStore } from '../packages/core-memoryd/owner-store.mjs'
const root=process.argv[2]
const load=name=>import(pathToFileURL(join(root,name)))
const {ingest,forget}=await load('ingest.js')
const {scopedMind}=await load('scope.mjs')
const {ensureMindSchema}=await load('mind.mjs')
const base=mkdtempSync(join(tmpdir(),'legacy-owner-')),path=join(base,'fixture.db')
const db=new DatabaseSync(path)
let store
try {
  // Derive the column list from the trusted old writer. No production DB is opened.
  const src=readFileSync(join(root,'ingest.js'),'utf8')
  db.exec('CREATE TABLE vector_index_meta(id); CREATE TABLE raw_messages(id,channel,channel_id,is_self,at,content); CREATE TABLE memory_tombstones(legacy_id UNIQUE,memory_id,at,reason); CREATE TABLE memory_vectors(memory_id,blob)')
  for(const table of ['memories','memory_evidence']){
    const cols=src.split('INSERT INTO '+table+' (')[1].split(')')[0];assert(/^[a-z_,\s]+$/.test(cols))
    db.exec('CREATE TABLE '+table+' ('+cols+')')
  }
  const channel='private:10',now=Date.now()
  const scoped=scopedMind(db,channel)
  ensureMindSchema(scoped)
  const item={legacyId:7,content:'自助餐约在北门见',kind:'fact',sourceChannel:'qq',sourceChannelId:channel}
  const result=await ingest(db,{items:[item,{...item,legacyId:8,sourceChannelId:'private:11',content:'自助餐不能串到这里'}],now:now-1000})
  assert.equal(result.inserted,2)
  const m=db.prepare('SELECT character,owner_ref,id FROM memories WHERE legacy_id=7').get()
  const put=scoped.prepare('INSERT INTO open_loops(id,title,source_channel_id,source_memory_id,source_message_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
  put.run('a','自助餐带上学生证',channel,m.id,null,now-1000,now-1000)
  db.exec("INSERT INTO raw_messages VALUES(1,'qq','private:11',0,1,'other')")
  put.run('b','自助餐跨来源',channel,null,1,now-1000,now-1000)
  store=openOwnerStore({path,selfId:'2',ownerId:'10',character:m.character,ownerRef:m.owner_ref,format:'scoped-v2'})
  const read=()=>store.read({selfId:'2',ownerId:'10'},'明天去吃自助餐',now)
  const before=read()
  assert.deepEqual(before.memories,[item.content])
  assert.deepEqual(before.plans,['自助餐带上学生证'])
  assert(forget(db,7).tombstone)
  await ingest(db,{items:[item],upsert:true})
  assert(!before.valid())
  assert.deepEqual(read().memories,[])
  assert.deepEqual(read().plans,[])
  console.log('PASS scoped-v2 with actual legacy ingest, scoped mind, source mismatch, forget and delayed replay')
} finally {
  store?.close();db.close();rmSync(base,{recursive:true,force:true})
}
