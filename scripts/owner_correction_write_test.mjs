import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { checkCorrectionSnapshot, validCorrectionContent } from '../packages/core-memoryd/owner-correction.mjs'
import { openOwnerStore } from '../packages/core-memoryd/owner-store.mjs'
import { readCorrectionSnapshot, readNotebookIndex } from '../packages/core-memoryd/owner-notebook.mjs'
import { openWriter, ownerLocation } from '../packages/core-memoryd/owner-writer.mjs'

const dir=mkdtempSync(join(tmpdir(),'owner-correction-write-'))
process.env.HOME=process.env.USERPROFILE=dir
mkdirSync(dir,{recursive:true})
const c={enabled:true,ownerId:'10',selfId:'42',sessionId:'correction-session',revision:'correction-revision',
  allowedPrivateUsers:['10'],allowedGroups:[],allowOwnerContext:true,allowModelProcessing:true,allowReflection:true,
  readOwnerStore:true,ownerWriter:'agent-soul',legacyWriterStopped:true,paused:false,backfill:false,deliveryEnabled:true,
  handoffId:'',notebook:{enabled:true,readOwnerStore:true,allowCorrections:true,legacyDbPath:'',legacyReviewPath:'',legacyReviewSha256:''}}
const cfg={channels:{onebot:c},paths:{dataDir:dir},persona:{ownerId:'fixture-owner',characterId:'fixture-character'}}
const key=n=>JSON.stringify(['42','private','10',String(n)])
const fact='今天午饭吃了青团'
const replacement='今天午饭吃了青团，后来又喝了茶'
const now=Date.now()+10000
const secret=randomBytes(32)
let first,writer,reader
try {
  mkdirSync(dir,{recursive:true})
  writer=openWriter(cfg,()=>now)
  writer.save([{input:key(1),output:key(2),text:fact,at:now-1000}],c.sessionId,
    {items:[{source:0,kind:'fact',quote:fact}]},()=>true)
  writer.close();writer=null
  const location=ownerLocation(cfg)
  const db=new DatabaseSync(location.path)
  db.exec('CREATE TABLE owner_handoff (slot INTEGER PRIMARY KEY, binding TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL)')
  db.prepare("INSERT INTO owner_handoff VALUES(1,?,'correction-handoff','active')").run(location.binding)
  db.close()
  c.handoffId='correction-handoff'
  writer=openWriter(cfg,()=>now)
  const index=readNotebookIndex(cfg,now,secret,true)
  assert.equal(index.memories.length,1)
  const ref=index.memories[0].ref
  const legacy={diary:[],people:[]}
  const evidence=readCorrectionSnapshot(cfg,now,secret,ref)
  assert.equal(evidence.writerActive,true)
  first=checkCorrectionSnapshot(secret,c.revision,evidence,legacy)
  const checked=checkCorrectionSnapshot(secret,c.revision,evidence,legacy,first.digest)
  assert.equal(checked.rechecked,true)
  const receipt=writer.correct({secret,revision:c.revision,ref,digest:checked.digest,content:replacement,legacy,confirmed:true},()=>true)
  assert.deepEqual(receipt,{schema:1,kind:'correction-committed',ok:true})
  const raw=new DatabaseSync(location.path,{readOnly:true})
  try {
    assert.equal(raw.prepare('SELECT content FROM memories').get().content,fact)
    assert.equal(raw.prepare('SELECT content FROM raw_messages').get().content,fact)
    assert.equal(raw.prepare("SELECT action FROM memory_events WHERE action='correct'").get().action,'correct')
    assert.equal(raw.prepare('SELECT content FROM owner_corrections').get().content,replacement)
  } finally { raw.close() }
  reader=openOwnerStore({path:location.path,format:'native',handoff:{binding:location.binding,id:c.handoffId},selfId:c.selfId,
    ownerId:c.ownerId,character:cfg.persona.characterId,ownerRef:cfg.persona.ownerId})
  const recalled=reader.read(c,'青团',now)
  assert.deepEqual(recalled.memories,[replacement])
  assert.deepEqual(recalled.uncertain,[0])
  assert.equal(reader.read(c,fact,now).memories[0],replacement)
  const corrupt=new DatabaseSync(location.path)
  corrupt.prepare('UPDATE owner_corrections SET version=2').run()
  corrupt.close()
  assert.deepEqual(reader.read(c,'青团',now).memories,[])
  assert.throws(()=>writer.correct({secret,revision:c.revision,ref,digest:checked.digest,content:'第二次修正',legacy,confirmed:true},()=>true),/unavailable|rejected/)
  assert.throws(()=>writer.correct({secret,revision:c.revision,ref,digest:checked.digest,content:'不要记这条',legacy,confirmed:true},()=>true),/rejected/)
  const id=new DatabaseSync(location.path,{readOnly:true})
  let memoryId
  try { memoryId=id.prepare('SELECT id FROM memories').get().id } finally { id.close() }
  assert.equal(writer.forget(memoryId),true)
  const after=new DatabaseSync(location.path,{readOnly:true})
  try { assert.equal(after.prepare('SELECT count(*) n FROM owner_corrections').get().n,0) } finally { after.close() }
  assert(validCorrectionContent(replacement))
  console.log('PASS explicit correction writes an overlay, keeps raw evidence unchanged, marks recall uncertain, rejects reuse and retires with the source')
} finally {
  reader?.close();writer?.close();rmSync(dir,{recursive:true,force:true})
}
