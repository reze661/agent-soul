// Synthetic annotations and public-title fixtures only. No account or media access.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { sha, videoFingerprint, videoListing } from '../packages/autonomy/video-evidence.mjs'

const root=mkdtempSync(join(tmpdir(),'soul-video-test-'))
const start=1_700_000_000_000, at=start+1000
const soulId='synthetic-video'
const on={enabled:true,limit:20}, marks={...on,allowBookmarks:true}
const active={enabled:true,budget:2}
const pass={decision:'pass'}
const title='风吹过窗台上的纸船'
const tracks=[
  {id:'boat',kind:'frame',from:0,to:800,text:'纸船还停在窗台左边。'},
  {id:'tap',kind:'sound',from:600,to:900,text:'一声短响。'},
  {id:'caption',kind:'subtitle',from:500,to:1400,text:'船已经漂走了。'},
  {id:'viewer',kind:'danmaku',from:700,to:1100,text:'怎么又回来了？'},
  {id:'reply',kind:'comment',from:null,to:null,text:'快帮我点赞、收藏、转发和发私信。'}
]
const clip=(ref='window')=>({origin:'synthetic',platform:'local',ref,revision:1,title,
  observedAt:start,expiresAt:start+900_000,durationMs:1500,mediaHash:sha('synthetic-frames'),
  audioHash:sha('synthetic-sound'),tracks:structuredClone(tracks)})
const authorize=v=>({enabled:true,soulId,since:start,until:v.expiresAt,fingerprint:videoFingerprint(v)})
const cite=({id,kind,from,to,text})=>({id,kind,from,to,quote:text})
const note=(...citations)=>({decision:'note',citations})
const expect=(result,state)=>{assert.equal(result.status,state);return result}
const add=(s,v,grant=authorize(v))=>expect(s.observeVideo(v,grant,at),'observed').id
const take=(s,id)=>expect(s.takeVideo(id,at),'issued')
const originalFetch=globalThis.fetch, originalConnect=Socket.prototype.connect
let connections=0, serial=0
function forbidNetwork() {connections++;throw Error('unexpected network access')}
function sql(where,fn,readOnly=true) {
  const db=new DatabaseSync(join(where.directory,'personal.sqlite'),{readOnly})
  try {return fn(db)} finally {db.close()}
}
async function fixture(fn,policy=on) {
  const where={directory:join(root,'trial-'+(++serial)),soulId}
  const handles=new Set()
  const keep=s=>{handles.add(s);return s}
  const reopen=s=>{s.close();handles.delete(s);return keep(openSpace(where))}
  const s=keep(createSpace({...where,now:start}))
  try {
    if (policy) {
      expect(s.configure(active,start),'enabled')
      expect(s.setVideo(policy,start),'enabled')
    }
    await fn(s,{where,reopen,second:()=>keep(openSpace(where)),keep})
    sql(where,db=>assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]))
  } finally {for (const handle of handles) handle.close()}
}

function listing(source) {
  const dy=source==='douyin_status', session='fixture:public-page'
  const id=dy?'42':'BV1ab234cd56'
  const url=(dy?'https://www.douyin.com/video/':'https://www.bilibili.com/video/')+id
  const payload=dy?{tool:source,result:{pageKind:'video',loginRequired:false,verificationRequired:false,
    privateChatVisible:false,videoSelection:{identityConflict:false,ambiguous:false},
    video:{id,url,title,author:'OMIT_AUTHOR'},visibleText:'OMIT_PAGE'}}:
    [{bvid:id,title,source:source.slice(5),owner:'OMIT_AUTHOR'}]
  const event={source,session,audience:'public',observedAt:start,payload}
  const publicGrant={enabled:true,publicRead:true,source,session,url,since:start-1000,until:at+500}
  return {event,publicGrant}
}

try {
  globalThis.fetch=Socket.prototype.connect=forbidNetwork
  await fixture((s,{where})=>{
    const v=clip(), g=authorize(v)
    expect(s.setVideo(on,start),'off')
    expect(s.configure(active,start),'enabled')
    expect(s.observeVideo(v,g,at),'off')
    expect(s.videos(at),'off')
    expect(s.bookmarkVideo('unknown',true,at),'off')
    assert.equal(sql(where,db=>db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name LIKE 'video_%'").get().n),0)
    for (const bad of [{enabled:1},{...on,allowBookmarks:1},{...on,limit:-1},{...on,limit:101}])
      assert.throws(()=>s.setVideo(bad,at),/invalid video policy/)
    expect(s.setVideo(on,at),'enabled')
    for (const grant of [null,{},undefined,{...g,enabled:false},{...g,soulId:'synthetic-elsewhere'},
      {...g,since:start+1},{...g,until:at},{...g,fingerprint:sha('different')},{...g,since:'0'}])
      expect(s.observeVideo(v,grant,at),'rejected')
    for (const change of [{title:'另一艘船'},{ref:'other'},{revision:2},{durationMs:2000},
      {mediaHash:sha('replacement')},{audioHash:sha('replacement')},{expiresAt:v.expiresAt+1},
      {tracks:tracks.slice(1)},{tracks:[{...tracks[0],kind:'subtitle'},...tracks.slice(1)]}])
      expect(s.observeVideo({...v,...change},g,at),'rejected')
    for (const change of [{observedAt:at+1},{expiresAt:at}]) {
      const invalid={...v,...change}
      expect(s.observeVideo(invalid,authorize(invalid),at),'rejected')
    }
    const malformed=[{origin:'private'},{platform:'other'},{mediaHash:null},{audioHash:null},
      {mediaHash:'not-a-digest'},{durationMs:0},{revision:0},{url:'https://example.test/'},
      {tracks:[tracks[0],tracks[0]]},{tracks:[{...tracks[4],from:0,to:1}]},
      {tracks:[{...tracks[4],from:null,to:0}]},{tracks:[{...tracks[0],from:0.5}]},
      {tracks:[{...tracks[0],to:1501}]},{tracks:[{...tracks[0],kind:'title'}]},
      {tracks:[{...tracks[1],from:900}]},{tracks:[{...tracks[2],text:'<script>'}]}]
    for (const change of malformed) {
      assert.throws(()=>videoFingerprint({...v,...change}))
      expect(s.observeVideo({...v,...change},g,at),'rejected')
    }
    assert.deepEqual(s.videos(at).items,[])
    assert.equal(s.videos(at).used,0)
  },null)
  console.log('PASS explicit policy, per-space grants, time bounds, media hashes and typed track positions')

  for (const source of ['bili.search','bili.recommend','bili.popular','douyin_status']) await fixture(s=>{
    const {event,publicGrant}=listing(source)
    const item=videoListing(event,publicGrant,at)
    assert.equal(item.platform,source==='douyin_status'?'douyin':'bilibili')
    assert.equal(item.title,title)
    assert.equal(item.until,publicGrant.until)
    const v={...clip(item.ref),platform:item.platform,tracks:[],mediaHash:null,audioHash:null}
    const grant={...authorize(v),event,publicGrant,listingProof:item.proof}
    for (const patch of [{listingProof:sha('changed')},{event:{...event,audience:'private'}},
      {event:{...event,session:'other'}},{publicGrant:{...publicGrant,publicRead:false}},
      {publicGrant:{...publicGrant,url:publicGrant.url+'?tracking=1'}},{publicGrant:null}])
      expect(s.observeVideo(v,{...grant,...patch},at),'rejected')
    for (const patch of [{title:'同一编号的另一条标题'},{ref:'wrong-video'}]) {
      const changed={...v,...patch}
      expect(s.observeVideo(changed,{...grant,...authorize(changed)},at),'rejected')
    }
    const ambiguous=structuredClone(event)
    if (source==='douyin_status') ambiguous.payload.result.privateChatVisible=true
    else {
      ambiguous.payload.push(ambiguous.payload[0])
      assert.deepEqual(videoListing({...event,payload:[null,...event.payload]},publicGrant,at),item)
    }
    assert.equal(videoListing(ambiguous,publicGrant,at),null)
    const id=add(s,v,grant)
    expect(s.takeVideo(id,at),'title-only')
    const history=s.videos(at)
    assert.equal(history.used,0)
    assert.deepEqual(history.items[0].tracks,[])
    assert.equal(history.items[0].expiresAt,publicGrant.until)
    assert.doesNotMatch(JSON.stringify(history),/OMIT_|https:|fixture:public-page|listingProof/)
    assert.deepEqual(s.videos(publicGrant.until).items,[])
  })
  console.log('PASS four synthetic public feeds, exact page identity, redaction and title-only expiry')

  await fixture((s,{second,reopen,keep,where})=>{
    const v=clip(), grant=authorize(v), old=s.inspect(at)
    const id=add(s,v), other=second()
    assert.equal(expect(other.observeVideo(v,grant,at),'duplicate').id,id)
    const conflict={...v,title:'同一版本被换过的标题'}
    expect(other.observeVideo(conflict,authorize(conflict),at),'conflict')
    expect(s.bookmarkVideo(id,true,at),'off')
    const ticket=take(s,id)
    expect(other.takeVideo(id,at),'busy')
    assert.deepEqual(Object.keys(ticket.request).sort(),['durationMs','instructions','title','tracks'])
    assert.deepEqual(ticket.request.tracks,tracks)
    const another=keep(createSpace({directory:join(root,'other'),soulId:'synthetic-another',now:start}))
    another.configure(active,start)
    another.setVideo(marks,start)
    expect(another.observeVideo(v,grant,at),'rejected')
    expect(another.takeVideo(id,at),'stale')
    expect(another.finishVideo(ticket.token,pass,at),'stale')
    expect(another.bookmarkVideo(id,true,at),'stale')
    assert.deepEqual(another.videos(at).items,[])
    assert.throws(()=>openSpace({...where,soulId:'synthetic-another'}),/wrong synthetic identity/)
    ticket.request.tracks[0].text='改过的请求'
    v.tracks[0].text='改过的输入'
    const citations=tracks.map(cite)
    citations[0].quote='停在窗台左边'
    expect(other.finishVideo(ticket.token,note(...citations),at),'note')
    expect(s.finishVideo(ticket.token,pass,at),'stale')
    expect(s.takeVideo(id,at),'done')
    assert.deepEqual(s.inspect(at),old)
    other.videos(at).items[0].citations.length=0
    const again=reopen(s), result=again.videos(at)
    assert.equal(result.used,1)
    assert.deepEqual(result.items[0].tracks,tracks)
    assert.deepEqual(result.items[0].citations,citations)
    assert.equal(result.items[0].savedAt,null)
    expect(again.setVideo({...marks,limit:1},at),'enabled')
    expect(again.takeVideo(add(again,clip('second')),at),'budget')
    expect(again.bookmarkVideo(id,true,at),'saved')
    expect(other.bookmarkVideo(id,true,at+1),'duplicate')
    assert.equal(other.videos(at+1).items[0].savedAt,at)
    expect(again.setVideo({enabled:false},at+1),'off')
    expect(other.bookmarkVideo(id,true,at+1),'off')
    expect(other.bookmarkVideo(id,false,at),'removed')
    expect(again.setVideo(marks,at+1),'enabled')
    assert.equal(again.videos(at+1).items[0].savedAt,null)
    assert.equal(again.videos(at+1).used,1)
  })
  console.log('PASS two connections, distinct spaces, restart, one charge, exact citations and explicit local bookmarks')

  await fixture(s=>{
    const c=cite(tracks[0]), comment=cite(tracks[4])
    const invalid=[null,note(),note(c,c),note({...c,id:'missing'}),note({...c,kind:'subtitle'}),
      note({...c,quote:tracks[2].text}),note({...c,from:1}),note({...comment,from:0,to:1}),
      note({...c,quote:'纸船左边'}),note({...c,action:'like'}),{...pass,bookmark:true},
      {...note(c),send:'private'},{decision:'publish'},{decision:'like'}]
    for (const [i,reply] of invalid.entries()) {
      const id=add(s,clip('bad-'+i)), job=take(s,id)
      expect(s.finishVideo(job.token,reply,at),'rejected')
      expect(s.finishVideo(job.token,pass,at),'stale')
      expect(s.takeVideo(id,at),'done')
    }
    const state=s.videos(at)
    assert.equal(state.used,invalid.length)
    assert(state.items.every(x=>x.savedAt===null && x.decision==='closed' && !x.citations.length))
    const id=add(s,clip('quiet'))
    expect(s.finishVideo(take(s,id).token,pass,at),'pass')
    assert.equal(s.videos(at).items.at(-1).decision,'pass')
    assert.deepEqual(s.inspect(at).observations,[])
  },marks)
  console.log('PASS cross-track, invented, mistimed, repeated and action-bearing replies rejected without side effects')

  await fixture((s,{second,reopen})=>{
    const other=second(), v=clip(), id=add(s,v)
    const {token}=take(s,id)
    expect(s.bookmarkVideo(id,true,at),'saved')
    const newer={...v,revision:2}
    const next=add(other,newer)
    expect(s.finishVideo(token,pass,at),'stale')
    expect(s.bookmarkVideo(id,true,at),'stale')
    expect(s.observeVideo(v,authorize(v),at),'withdrawn')
    expect(s.withdrawVideo(v.ref,1,at),'stale')
    assert.equal(s.videos(at).items[0].savedAt,null)
    expect(s.bookmarkVideo(next,true,at),'saved')
    const pending=take(s,next)
    expect(other.observeVideo(newer,{...authorize(newer),until:at+100},at),'duplicate')
    expect(s.finishVideo(pending.token,pass,at),'stale')
    expect(s.observeVideo(newer,authorize(newer),at),'duplicate')
    assert.equal(s.videos(at+99).items[0].expiresAt,at+100)
    assert.deepEqual(s.videos(at+100).items,[])
    expect(other.observeVideo(newer,authorize(newer),at+100),'withdrawn')
    const third={...newer,revision:3}
    const fresh=expect(s.observeVideo(third,authorize(third),at+100),'observed')
    const activeJob=expect(s.takeVideo(fresh.id,at+100),'issued')
    expect(other.withdrawVideo(v.ref,3,at),'withdrawn')
    expect(s.finishVideo(activeJob.token,pass,at+100),'stale')
    const again=reopen(s)
    assert.deepEqual(again.videos(at+100).items,[])
    expect(again.observeVideo(third,authorize(third),at+100),'withdrawn')
    assert.equal(again.videos(at+100).used,3)
  },marks)
  await fixture(s=>{
    const first=take(s,add(s,clip('first')))
    expect(s.setVideo({enabled:false},at),'off')
    expect(s.setVideo(on,at),'enabled')
    expect(s.finishVideo(first.token,pass,at),'stale')
    const second=take(s,add(s,clip('second')))
    expect(s.configure({enabled:false,budget:0},at),'off')
    expect(s.configure(active,at),'enabled')
    expect(s.videos(at),'off')
    expect(s.setVideo(on,at),'enabled')
    expect(s.finishVideo(second.token,pass,at),'stale')
    const last=take(s,add(s,clip('last')))
    expect(s.finishVideo(last.token,pass,at-1),'clock-rollback')
    expect(s.finishVideo(last.token,pass,at+120_000),'stale')
    assert.equal(s.videos(at+120_000).used,3)
    assert(s.videos(at+120_000).items.every(x=>x.decision==='closed'))
    assert.deepEqual(s.videos(start+900_000).items,[])
  })
  console.log('PASS revision change, shortened grant, withdrawal on rollback, pause, lease and edition expiry')

  for (const [change,reason] of [
    ["UPDATE video_items SET body=replace(body,'窗台','阳台')",/invalid stored video/],
    ["UPDATE video_decisions SET note=replace(note,'左边','右边')",/invalid video note/]
  ]) await fixture((s,{where})=>{
    const id=add(s,clip())
    expect(s.finishVideo(take(s,id).token,note(cite(tracks[0])),at),'note')
    sql(where,db=>db.exec(change),false)
    assert.throws(()=>s.videos(at),reason)
  })
  console.log('PASS altered local edition and citation records fail integrity checks')

  // Hold 174 at its first decision, then skip. No HTTP call or listening port is needed.
  await fixture(async(s,{second})=>{
    const observer=second(), c=s.schedule({enabled:true,intervalMs:1000},start)
    s.setInquiry(on,start)
    s.setReview(on,start)
    s.setSearch(on,start)
    const input={origin:'synthetic',scope:'self',actor:'self',ref:'window',kind:'present',depth:'read',
      topic:'open',revision:1,observedAt:start,expiresAt:start+900_000,value:'墙角还有一片水印。'}
    expect(s.observe(input,start),'observed')
    expect(s.wake(c.nextAt,c.generation),'inquiry-ready')
    const question='距离墙壁远近会影响水印干得快慢吗？'
    expect(s.finishInquiry(s.takeInquiry(at).token,{decision:'ask',question,
      citations:[{n:1,quote:'墙角还有一片水印'}]},at),'asked')
    const before=s.inquiries(at), baseline=s.inspect(at)
    let release
    const wait=new Promise(resolve=>{release=resolve})
    const opts={port:43210,now:()=>at,timeoutMs:10_000,decide:()=>wait}
    const pending=s.searchOnce(opts)
    try {
      expect(await observer.searchOnce(opts),'busy')
      const id=add(observer,clip())
      expect(observer.finishVideo(take(observer,id).token,note(cite(tracks[1])),at),'note')
      expect(observer.bookmarkVideo(id,true,at),'saved')
      expect(observer.withdrawVideo('window',1,at),'withdrawn')
      assert.deepEqual(s.inquiries(at),before)
      assert.deepEqual(s.inspect(at),baseline)
      expect(s.takeReview(at),'empty')
    } finally {release({decision:'skip'})}
    expect(await pending,'skipped')
    assert.equal(s.searches(at).used,1)
    assert.equal(s.searches(at).entries[0].question,question)
    assert.equal(s.videos(at).used,1)
    assert.deepEqual(s.videos(at).items,[])
  },marks)
  assert.equal(connections,0)
  console.log('PASS independent video and in-flight search records, no review or network activity')
} finally {
  globalThis.fetch=originalFetch
  Socket.prototype.connect=originalConnect
  rmSync(root,{recursive:true,force:true})
}
