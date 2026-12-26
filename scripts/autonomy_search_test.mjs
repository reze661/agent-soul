// Search permissions, input shapes, query-dependent results, races and adverse HTTP.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { digest } from '../packages/autonomy/search-reader.mjs'
import { demonstrate } from './autonomy_search_demo.mjs'
import { startFixture, rankTitles } from './synthetic_search.mjs'
import { start } from './autonomy_probe.mjs'

const root=mkdtempSync(join(tmpdir(),'soul-search-test-'))
const at=start+2000
const on={enabled:true,limit:3}
const input={origin:'synthetic',scope:'self',actor:'self',ref:'stairs',kind:'present',depth:'read',
  topic:'open',revision:1,observedAt:start,expiresAt:start+900_000,value:'石阶外侧的湿痕先褪去，墙角还有一片水印。'}
const reply={decision:'ask',question:'距离墙壁远近会影响水印干得快慢吗？',citations:[{n:1,quote:'墙角还有一片水印'}]}
const search={decision:'search',query:'石阶 雨后'}
const read={decision:'read',items:[1]}
const decide=({stage})=>stage==='plan'?search:read
const options=port=>({port,decide,now:()=>at,timeoutMs:3000})
let sequence=0
async function fixture(mode,fn,override) {
  const where={directory:join(root,'trial-'+(++sequence)),soulId:'synthetic-search'}
  const s=createSpace({...where,now:start})
  let server
  try {
    s.configure({enabled:true,budget:2},start)
    assert.equal(s.setSearch(on,start).status,'off')
    const c=s.schedule({enabled:true,intervalMs:1000},start)
    s.setInquiry(on,start)
    s.observe(input,start)
    assert.equal(s.wake(c.nextAt,c.generation).status,'inquiry-ready')
    const job=s.takeInquiry(c.nextAt)
    assert.equal(s.finishInquiry(job.token,reply,c.nextAt).status,'asked')
    server=await startFixture(mode,override)
    const opts=options(server.port)
    assert.equal((await s.searchOnce(opts)).status,'off')
    assert.equal(s.setSearch(on,at).status,'enabled')
    const tick=s.wake(at,c.generation)
    assert.equal(tick.status,'search-ready')
    assert(!JSON.stringify(tick).includes('石阶'))
    await fn(s,opts,server.requests,where)
  } finally {s.close(); await server?.close()}
}

const json=(res,body,status=200,type='application/json')=>{
  res.writeHead(status,{'Content-Type':type})
  res.end(typeof body==='string'?body:JSON.stringify(body))
  return true
}
const url='https://example.test/article/window-log'
const title='雨后观察小记'
const good={title,url}
const envelope=(results,unresponsive_engines=[])=>({results,unresponsive_engines})
try {
  const report=await demonstrate(root)
  assert.equal(report.scenarios.length,7)
  assert.equal(report.trials.length,2)
  const html=readFileSync(join(root,'小鱼去查了什么.html'),'utf8')
  assert(html.includes('胶点以外') && !/<(?:script|img|iframe)\s+src=/i.test(html))
  const asset=readFileSync(new URL('../packages/companion-ui/chibi.png',import.meta.url))
  const cover=html.match(/\.cover\s*\{[^}]*url\(data:image\/png;base64,([A-Za-z0-9+/=]+)\)/)
  assert(cover && html.includes('img-src data:') && html.includes("connect-src 'none'"))
  assert(Buffer.from(cover[1],'base64').equals(asset),'the notebook cover must use the original illustration')
  assert.equal(html.split('data:image/png;base64,').length,2)
  for(const trial of [...report.scenarios,...report.trials]) {
    for(const src of trial.sources) assert.equal(src.hash,digest(src.quote))
  }
  assert.deepEqual(rankTitles('渡口 木椅'),['ferry'])
  assert.deepEqual(rankTitles('不存在的植物'),[])
  assert.deepEqual(rankTitles('纸张卷曲 湿度变化'),['paper-damp','lamp'])
  console.log('PASS seven loopback scenarios, two recorded decisions, query ranking, review and restart')

  const invalid=[null,{decision:'search',query:'user@example.test'},{...search,url},
    {decision:'search',query:'账号 123456789'}, {decision:'search',query:'\n石阶'},
    {decision:'skip',action:'read'}]
  for (const bad of invalid) await fixture('read',async(s,opts,requests)=>{
    assert.equal((await s.searchOnce({...opts,decide:()=>bad})).status,'rejected')
    assert.equal(requests.length,0)
    assert.equal(s.searches(at).used,1)
    assert.equal((await s.searchOnce(opts)).status,'empty')
  })
  for(const items of [[0],[1,1],[2],[1,2,3],[],['1']]) await fixture('read',async(s,opts,requests)=>{
    const bad=({stage})=>stage==='plan'?search:{decision:'read',items}
    assert.equal((await s.searchOnce({...opts,decide:bad})).status,'rejected')
    assert.equal(requests.length,1)
    assert.equal(s.searches(at).entries.length,0)
  })
  await fixture('read',async(s,opts,requests)=>{
    s.setSearch({enabled:true,limit:0},at)
    assert.equal((await s.searchOnce(opts)).status,'budget')
    s.setSearch(on,at)
    await assert.rejects(s.searchOnce({...opts,port:80}))
    assert.equal(requests.length,0)
    assert.equal(s.searches(at).used,0)
  })
  console.log('PASS opt-in, budget, no retries, invalid decisions and out-of-range selections')

  const badSearch=[
    res=>json(res,envelope([],['timeout'])),res=>json(res,{}),res=>json(res,'{'),
    res=>json(res,envelope([{title,url:'https://other.test/article/window-log'}])),
    res=>json(res,envelope([{title,url:url+'?x=1'}])),res=>json(res,envelope([good,good])),
    res=>json(res,envelope([{title:'<img>',url}])),res=>json(res,envelope([]),200,'text/html'),
    res=>json(res,' '.repeat(17000)),res=>json(res,{},404),
    res=>{res.writeHead(302,{Location:'/article/window-log'});res.end();return true}
  ]
  for (const respond of badSearch) await fixture('read',async(s,opts,requests)=>{
    const result=await s.searchOnce(opts)
    assert.equal(result.status,'error')
    assert.equal(requests.length,1)
    assert.equal(s.searches(at).entries[0].sources.length,0)
  },(_req,res)=>respond(res))
  for (const body of [{url,text:'仅有摘要'},{url:url+'-other',text:'记录内容足够长，但地址和用户所选择的那个条目完全对不上。'},
    {url,excerpt:'只有摘要没有正文，即使命中了很多词也不把这段当成原文。'}]) {
    await fixture('read',async(s,opts)=>{
      assert.equal((await s.searchOnce(opts)).status,'error')
      const [saved]=s.searches(at).entries
      assert.equal(saved.sources[0].text,null)
      assert.equal(saved.sources[0].depth,'headline')
    },(req,res)=>req.url.startsWith('/article/') && json(res,body))
  }
  await fixture('read',async(s,opts,requests)=>{
    const result=await s.searchOnce({...opts,decide:r=>{
      assert(!JSON.stringify(r).includes('摘要不应流入'))
      assert(!JSON.stringify(r).includes('example.test'))
      return decide(r)
    }})
    assert.equal(result.status,'read')
    const [entry]=s.searches(at).entries
    assert(entry.partial)
    s.setReview(on,at)
    assert.equal(s.offerSearch(entry.id,at).status,'incomplete')
    assert.equal(requests.length,2)
  },(req,res)=>req.url.startsWith('/search?') &&
    json(res,envelope([{...good,content:'摘要不应流入'}],['upstream timeout'])))
  console.log('PASS missing, malformed, oversized, redirects, title-only replies, mixed engine failures and exact page identity')

  await fixture('read',async(s,opts,requests,where)=>{
    const second=openSpace(where)
    try {
      let release
      const wait=new Promise(done=>{release=done})
      const pending=s.searchOnce({...opts,decide:()=>wait})
      assert.equal((await second.searchOnce(opts)).status,'busy')
      second.withdraw('stairs',1,at)
      release(search)
      assert.equal((await pending).status,'stale')
      assert.equal(requests.length,0)
      assert.deepEqual(second.searches(at).entries,[])
    } finally {second.close()}
  })
  for (const action of ['stop','pause','change','withdraw','reschedule','expiry','newer']) {
    await fixture('read',async(s,opts,requests)=>{
      const result=await s.searchOnce({...opts,decide:r=>{
        if(r.stage==='plan')return search
        if(action==='stop')s.schedule({enabled:false},at)
        if(action==='pause')s.setSearch({enabled:false},at)
        if(action==='change')s.observe({...input,revision:2},at)
        if(action==='withdraw')s.withdraw('stairs',1,at)
        if(action==='reschedule')s.schedule({enabled:true,intervalMs:2000},at)
        if(action==='expiry')s.inspect(at+120000)
        if(action==='newer')s.observe({...input,ref:'additional'},at)
        return read
      }})
      assert.equal(result.status,'stale',action)
      assert.equal(requests.length,1)
      assert.equal(s.searches(at+120001).entries?.length??0,0)
    })
  }
  await fixture('read',async(s,opts,requests)=>{
    let release,aborted=false
    const pending=s.searchOnce({...opts,timeoutMs:20,decide:(_,signal)=>{
      signal.addEventListener('abort',()=>{aborted=true})
      return new Promise(resolve=>{release=resolve})
    }})
    assert.equal((await pending).status,'timeout')
    assert(aborted)
    release(search)
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(requests.length,0)
    assert.equal(s.searches(at).entries.length,0)
  })
  await fixture('read',async(s,opts)=>{
    const samples=[0,1,2,3,4,999,5]
    const result=await s.searchOnce({...opts,now:()=>at+samples.shift()})
    assert.equal(result.status,'clock-rollback')
    assert.equal(s.searches(at+1000).entries.length,0)
  })
  await fixture('read',async(s,opts,requests,where)=>{
    const times=[at,at-1,at-1]
    assert.equal((await s.searchOnce({...opts,now:()=>times.shift()})).status,'clock-rollback')
    assert.equal(requests.length,0)
    const db=new DatabaseSync(join(where.directory,'personal.sqlite'),{readOnly:true})
    try {assert.equal(db.prepare('SELECT state FROM search_jobs').get().state,'closed')} finally {db.close()}
  })
  console.log('PASS competing connection, withdrawal, new revision, pause, expiry, cancellation and clock rollback')

  await fixture('read',async(s,opts,requests,where)=>{
    await s.searchOnce(opts)
    const db=new DatabaseSync(join(where.directory,'personal.sqlite'))
    try {db.exec("UPDATE search_jobs SET result=replace(result,'石阶','台阶')")} finally {db.close()}
    assert.throws(()=>s.searches(at),/invalid search record/)
  })
  for(const mode of ['empty','headline','broken','error','skip']) {
    await fixture(mode,async(s,opts)=>{
      s.setReview(on,at)
      const result=await s.searchOnce({...opts,decide:r=>mode==='skip'?{decision:'skip'}:
        r.stage==='plan'?search:mode==='headline'?{decision:'stop'}:read})
      assert.equal(s.offerSearch(result.id,at).status,'incomplete')
      assert.equal(s.takeReview(at).status,'empty')
      assert.equal(s.inquiries(at).reviewUsed,0)
      assert.equal(s.searches(start+900000).entries.length,0)
    })
  }
  console.log('PASS integrity mismatch, no title-only review, no false conclusion and expiry cleanup')
} finally { rmSync(root,{recursive:true,force:true}) }
