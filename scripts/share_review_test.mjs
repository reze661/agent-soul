import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {shareFixture} from './share_fixture.mjs'
const root=resolve(process.argv[2] || fileURLToPath(new URL('..',import.meta.url)))
const home=mkdtempSync(join(tmpdir(),'share-personal-')), baseTime=Date.UTC(2026,11,25,3)
let time=baseTime
const now=()=>time
const fixtures=[]
async function fixture(){
  const f=await shareFixture(root,mkdtempSync(join(home,'case-')),now)
  fixtures.push(f)
  f.c.initiative.mode='deliver'
  return f
}
const list=(s,key)=>s.personalReview(key).cards
const act=(s,key,action='approve',index=0)=>s.personalReview(key,{action,ref:list(s,key)[index].ref})
try {
  const f=await fixture()
  const {policy,c,group,members,keys,save,file,source,add}=f
  const keyFile=join(home,'mine.share-key')
  const generate=(file)=>spawnSync(process.execPath,['--no-warnings',join(root,'scripts/share_review_key.mjs'),file],{encoding:'utf8',windowsHide:true})
  const gen=generate(keyFile)
  assert.equal(gen.status,0,gen.stderr)
  const only=readFileSync(keyFile,'utf8')
  assert.match(only,/^asr1_[a-f0-9]{64}$/)
  assert.equal(JSON.parse(gen.stdout).reviewKeyHash,f.personalKeyHash(only))
  assert(!gen.stdout.includes(only)&&!gen.stderr.includes(only))
  assert.notEqual(generate(keyFile).status,0);assert.equal(readFileSync(keyFile,'utf8'),only)
  assert.notEqual(generate('relative.share-key').status,0)
  assert.notEqual(generate(join(home,'not-a-key.txt')).status,0)
  assert.throws(()=>f.readPolicy(file,{...c,individualReview:false}))
  for (const change of [
    p=>p.groups[0].members[0].approved=[],
    p=>p.groups[0].members[0].reviewKeyHash='',
    p=>p.groups[0].members[1].reviewKeyHash=members[0].reviewKeyHash,
    p=>p.groups[0].members[0].label=members[1].label,
    p=>p.groups[0].label='<script>',
    p=>p.recipient='123456789',
    p=>p.schema=1,
    p=>delete p.groups[0].members[0].label
  ]) {
    const copy=structuredClone(policy);change(copy);writeFileSync(file,JSON.stringify(copy))
    assert.throws(()=>f.readPolicy(file,c));save()
  }
  let s=f.start()
  const first=source(0,101),second=source(1,102),third=source(0,103)
  const card=add([first,second,third])
  const other=add([source(2,107)],'手作社折了一条小船。',false)
  add([source(1,109,false)],'没有回执的稿件不应出现。')
  add([{userId:members[2].id,messageId:first.messageId}],'别人的发言不能冒领。')
  const a=s.personalReview(keys[0]),b=s.personalReview(keys[1]),z=s.personalReview(keys[2])
  assert(!s.personalReview(only));assert(!s.personalReview(''))
  assert.equal(a.cards.length,1);assert.equal(b.cards.length,1)
  assert.equal(a.cards[0].contributors,2);assert.equal(a.cards[0].own.length,2)
  assert.equal(b.cards[0].own.length,1);assert.equal(z.cards.length,1);assert(!z.cards[0].active)
  assert.notEqual(a.cards[0].ref,b.cards[0].ref)
  assert.equal(a.cards[0].version,b.cards[0].version)
  assert.equal(a.cards[0].version,f.cardDigest(policy,group,card).slice(0,16))
  for (const t of [...keys,...members.map(m=>m.reviewKeyHash),members[1].label,other.text,'原话不得','群内回复','messageId','userId','actor','sources'])
    assert(!JSON.stringify(a).includes(t))
  assert(!s.personalReview(keys[1],{ref:a.cards[0].ref,action:'approve'}))
  assert(!s.personalReview(keys[0],{ref:a.cards[0].ref,action:'withdraw'}))
  assert(act(s,keys[0]));assert(!s.story(false))
  assert(!s.personalReview(keys[0],{ref:a.cards[0].ref,action:'approve'}))
  assert(act(s,keys[1]));assert.equal(s.story(false).text,card.text);assert(!s.story(true))
  time+=240000
  const flight=s.story(true),asked=s.story(false)
  assert(flight && asked)
  assert(act(s,keys[0],'withdraw'))
  assert(!flight.valid()&&!asked.valid()&&!asked.claim())
  assert(!s.story(false)&&!s.story(true))
  assert.deepEqual(list(s,keys[0]),[])
  add([first],'换了标题的文稿也不能再用。',false)
  s=f.start()
  assert.deepEqual(list(s,keys[0]),[]);assert.deepEqual(list(s,keys[1]),[])
  assert(!s.story(false)&&!s.story(true))
  assert(act(s,keys[2]));assert(!s.story(true))
  assert(s.story(false).claim());assert(!s.story(false))
  console.log('PASS issuer, strict v2 policy, actor isolation, receipt binding, one vote per contributor, withdrawal on both paths and restart')
  const raw=readFileSync(join(f.dataDir,'group-social.sqlite'))
  for(const t of [...keys,...members.map(m=>m.reviewKeyHash),card.text,other.text,'群内回复',group.label,policy.recipient,'小满'])
    assert(!raw.includes(Buffer.from(t)))
  for (const mode of ['text','revision','active','until','sources','recipient','group','reviewer','grant','expiry','paused','decline','recall','response','departure','ownerGone','ownerRemoved','key','reuse','mismatch','partial','editback','claim']) {
    const x=await fixture()
    const {keys:[one,two],members,group,policy,save}=x
    let y=x.start()
    const p=x.source(0,201),q=x.source(1,202),draft=x.add([p,q])
    const old=list(y,one)[0]
    if (mode==='decline') {
      assert(act(y,one,'decline'));assert.deepEqual(list(y,two),[])
      y=x.start();assert.deepEqual(list(y,one),[]);continue
    }
    assert(act(y,one))
    if (mode==='partial') {
      y=x.start()
      assert(list(y,one)[0].approved && !list(y,two)[0].approved)
      assert(!y.story(false));continue
    }
    assert(act(y,two));time+=240000
    const ready=y.story(true),direct=y.story(false)
    assert(ready && direct,mode)
    switch(mode) {
      case 'text': draft.text='纸飞机落在了圆椅子上。';break
      case 'revision': policy.revision='policy-02';break
      case 'active': draft.active=false;break
      case 'until': draft.until-=1000;break
      case 'sources': draft.sources.reverse();break
      case 'recipient': policy.recipient='小桥';break
      case 'group': group.label='别的社团';break
      case 'reviewer': members[0].label='别的人';break
      case 'grant': members[1].share=false;members[1].proactive=false;members[1].reviewKeyHash='';break
      case 'expiry': time=draft.until;break
      case 'paused':
        x.paused.add('group')
        assert(!y.personalReview(one).canApprove)
        assert(act(y,one,'withdraw'));x.paused.clear();break
      case 'recall': case 'response': y.recall(JSON.stringify([x.c.selfId,'group',group.id,mode==='recall'?'202':'10202']));break
      case 'departure':case 'ownerGone':
        assert(y.leave({post_type:'notice',notice_type:'group_decrease',self_id:627,group_id:710,
          user_id:mode==='ownerGone'?926:611}));break
      case 'ownerRemoved': group.ownerIsMember=false;break
      case 'key': members[1].reviewKeyHash=f.personalKeyHash(only);break
      case 'mismatch': x.c.sessionId='other';break
      case 'editback': {
        const old=draft.text
        draft.text='换了一份新稿。';save();y.status();draft.text=old;save()
        assert(!list(y,one)[0].approved);assert(!list(y,two)[0].approved);break
      }
      case 'reuse': {
        const duplicate=x.add([p],'同一来源也只能用一次。',false)
        assert(act(y,one,'approve',1));assert(!ready.claim());assert(y.story(true).claim())
        assert(!y.story(false));assert(!list(y,one).some(r=>r.text===duplicate.text));continue
      }
      case 'claim': {
        assert(ready.claim());assert(!direct.claim())
        y=x.start();assert(!y.story(false)&&!y.story(true));continue
      }
    }
    save()
    assert(!ready.valid()&&!direct.valid()&&!ready.claim()&&!direct.claim(),mode)
    assert(!y.story(false)&&!y.story(true),mode)
    assert(!y.personalReview(one,{ref:old.ref,action:'approve'}),mode+' replay')
    y=x.start()
    assert(!y.story(false)&&!y.story(true),mode+' restart')
  }
  console.log('PASS version, scope, recipient, member/key rotation, pause, refusal, original/reply recall, expiry, edit/restore and shared once-only claim')
  const locked=await fixture();locked.seed();let ls=locked.start()
  assert(act(ls,locked.keys[0]));assert(act(ls,locked.keys[1]))
  const target=list(ls,locked.keys[0])[0]
  const db=new DatabaseSync(join(locked.dataDir,'group-social.sqlite'))
  try {
    db.exec('BEGIN IMMEDIATE')
    assert(!ls.personalReview(locked.keys[0],{action:'withdraw',ref:target.ref}))
    assert(!ls.story(false))
  } finally {db.exec('ROLLBACK');db.close()}
  ls=locked.start();assert(!ls.story(false));assert.equal(ls.status().state,'unavailable')
  console.log('PASS failed withdrawal leaves sharing blocked across restart')
} finally {
  for(const f of fixtures)f.stop()
  rmSync(home,{recursive:true,force:true})
}
