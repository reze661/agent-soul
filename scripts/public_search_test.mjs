// Offline only. All records below are invented and use an in-memory wire format.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { approvedPublicQuery, publicIPv4, publicSearch, replayPublicSearch } from '../packages/autonomy/public-search.mjs'
import { demonstrate } from './public_search_demo.mjs'
import { promptSearch } from './public_search_prompt.mjs'

const query = 'birdsong'
const rows = ['Notes on a quiet morning.', 'Notes on a noisy morning.'].map((title,i) => ({
  source:'MED', id:String(i+101), title, isOpenAccess:'Y', abstractText:'DO NOT TREAT AN INDEX SNIPPET AS EVIDENCE.',
  fullTextUrlList:{url:'http://127.0.0.1/private'}
}))
const text = 'An observer noted three sounds in the synthetic example.'
const detail = {...rows[1], abstractText:text + ' This second sentence is deliberately omitted.'}
const pick = () => 2
const options = {query, select:pick}

function wire(request, {items, status = 200, headers, chunks, complete = true, patch} = {}) {
  const url = new URL(request.path, 'https://www.ebi.ac.uk')
  const params = url.searchParams
  const resultType = params.get('resultType')
  const list = items ?? (resultType === 'lite' ? rows : [detail])
  const data = {request:{queryString:params.get('query'), resultType, pageSize:Number(params.get('pageSize'))},
    hitCount:list.length, resultList:{result:list}, nextPageUrl:'https://untrusted.example/never'}
  patch?.(data)
  const res = Readable.from(chunks ?? [Buffer.from(JSON.stringify(data))])
  return Object.assign(res, {statusCode:status, complete,
    headers:{'content-type':'application/json;charset=UTF-8', 'set-cookie':'session=ignored', ...headers}})
}
const replay = (index, entry, opts = options) => replayPublicSearch(opts, request =>
  wire(request, request.path.includes('resultType=lite') ? index : entry))

const headings=await replay({}, {}, {query})
assert.deepEqual(headings.sources.map(x=>x.status),['headline','headline'])
const pickerError=await replay({}, {}, {query,select(){throw Error('no choice')}})
assert.equal(pickerError.status,'rejected')
assert.equal(pickerError.requests,1)
assert.equal(pickerError.selected,null)

// No approval, approval mismatch and operator/account syntax cause zero sends.
assert.equal((await publicSearch()).status, 'off')
assert.equal((await publicSearch({query, live:'true'})).status, 'off')
assert.equal((await publicSearch(Object.assign(Object.create({live:true}),{query}))).status, 'off')
assert.equal((await demonstrate([])).requests, 0)
for (const bad of ['dawn chorus','@person','a@example.org','https://example.org','a/b','aa AND bb',
  'TITLE:rain','12345a','a12 34 56','猫 OR 鸟','!rain','a b c d e f g h','X'.repeat(49),'x\nY','a\u200bb']) {
  const refusal = await publicSearch({live:true, query:bad})
  assert.equal(refusal.status, 'rejected')
  assert.equal(refusal.query, null)
  assert.equal(refusal.requests, 0)
  if (bad !== 'dawn chorus') assert.equal(approvedPublicQuery(bad, bad), false)
}
assert.equal((await publicSearch({live:true, query, approveQuery:'different'})).requests, 0)
assert.equal((await publicSearch({live:true, query, url:'https://example.org/'})).requests, 0)
assert.equal((await publicSearch({live:true, query, timeoutMs:30_001})).requests, 0)
assert.equal((await replayPublicSearch({live:true, query}, () => assert.fail())).status, 'rejected')
assert.equal(approvedPublicQuery('晨间 鸟鸣', '晨间 鸟鸣'), true)
assert.equal((await replay({}, {}, {query:'dawn chorus', approveQuery:'dawn chorus'})).status, 'headline')
for (const args of [['--live','--query','dawn chorus'], ['--live','--read','4'], ['--live','--live'],
  ['--live','--query','birdsong','--approve-query','sky'], ['--live','--approve-query','birdsong'],
  ['--live','--query','a@b','--approve-query','a@b'], ['--live','--url','http://localhost']])
  await assert.rejects(demonstrate(args))

for (const ip of ['::1','::ffff:127.0.0.1','0.0.0.0','10.2.3.4','100.64.1.1','127.0.0.1',
  '169.254.169.254','172.16.0.2','192.168.1.4','192.0.2.3','198.18.2.3','198.51.100.4',
  '203.0.113.99','224.0.0.3','255.255.255.255','0x7f000001','127.1']) assert.equal(publicIPv4(ip), false, ip)
assert.equal(publicIPv4('193.62.193.80'), true)

const sent = []
const read = await replayPublicSearch({query, select:({titles}) => {
  assert.deepEqual(titles, rows.map(({title},i) => ({n:i+1,title})))
  titles[1].title = 'Edited outside the reader.'
  return 2
}}, request => { sent.push(request); return wire(request) })
assert.equal(read.status, 'read')
assert.equal(read.mode, 'replay')
assert.equal(read.selected, 2)
assert.equal(read.requests, 2)
assert.equal(sent.length, 2)
assert.deepEqual(read.sources.map(s => s.depth), ['headline','abstract'])
assert.equal(read.sources[0].text, null)
assert.equal(read.sources[1].title, rows[1].title)
assert.equal(read.sources[1].url, 'https://europepmc.org/article/MED/102')
assert.equal(read.sources[1].text, text)
assert.equal(read.sources[1].hash, createHash('sha256').update(text).digest('hex'))
assert.doesNotMatch(JSON.stringify(read), /SNIPPET|127\.0\.0\.1|untrusted|second sentence/)
for (const req of sent) {
  assert.equal(req.method, 'GET')
  assert.equal(req.protocol, 'https:')
  assert.equal(req.hostname, 'www.ebi.ac.uk')
  assert.equal(req.port, 443)
  assert.equal(req.agent, false)
  assert.equal(req.rejectUnauthorized, true)
  assert.deepEqual(Object.keys(req.headers).sort(), ['accept','accept-encoding','user-agent'])
  assert.match(req.path, /^\/europepmc\/webservices\/rest\/search\?query=/)
}
assert.match(sent[0].path, /query=TITLE%3A%22birdsong%22/)
assert.match(sent[1].path, /query=EXT_ID%3A102\+AND\+SRC%3AMED/)
assert.equal((await replay({}, {}, {query})).status, 'headline')
assert.equal((await replay({items:[]})).status, 'empty')
for (const invalid of [0, 3, '1', [1,2], {n:1}, undefined, NaN]) {
  const result = await replay({}, {}, {query, select:() => invalid})
  assert.equal(result.status, 'rejected')
  assert.equal(result.requests, 1)
}

// HTTP, decoding, schema and selected-record failures must never look empty or read.
for (const index of [{status:302,headers:{location:'http://127.0.0.1/'}}, {status:404}, {status:429}, {status:503},
  {complete:false}, {headers:{'content-type':'text/html'}}, {headers:{'content-encoding':'gzip'}},
  {headers:{'content-length':'196609'}}, {chunks:[Buffer.alloc(100_000), Buffer.alloc(100_000)]},
  {chunks:[Buffer.from('{')]}, {chunks:[Buffer.from([255])]}, {items:[rows[0],rows[0]]},
  {items:[{...rows[0],id:'101&x=private'}]}, {items:[{...rows[0],title:'<script>bad</script>'}]},
  {items:[{...rows[0],isOpenAccess:'N'}]}, {items:[{...rows[0],source:'OTHER'}]},
  {patch:data => { data.hitCount = 0 }}, {patch:data => { data.request.queryString = 'different' }},
  {patch:data => { delete data.resultList }}]) {
  const result = await replay(index)
  assert.equal(result.status, 'error')
  assert.equal(result.requests, 1)
  assert.deepEqual(result.sources, [])
}
for (const entry of [{status:404}, {status:410}, {items:[]}, {items:[{...detail,abstractText:null}]}]) {
  const result = await replay({}, entry)
  assert.equal(result.status, 'missing')
  assert.equal(result.sources[1].depth, 'headline')
  assert.equal(result.sources[1].text, null)
}
for (const entry of [{status:301}, {status:503}, {items:[{...detail,id:'105'}]},
  {items:[{...detail,title:'Replaced'}]}, {items:[{...detail,abstractText:detail.title}]},
  {items:[{...detail,abstractText:'<iframe src="file://private">bad</iframe>'}]}]) {
  const result = await replay({}, entry)
  assert.equal(result.status, 'error')
  assert.equal(result.sources[1].status, 'error')
  assert.equal(result.sources[1].text, null)
}

// Cancel before transport, during selection, and while a non-cooperative reader
// is pending. A late selection must never open the second connection.
const cancelled = new AbortController()
cancelled.abort()
assert.equal((await publicSearch({...options,live:true,signal:cancelled.signal})).status, 'revoked')
const stop = new AbortController()
let calls = 0, resume
const pending = replayPublicSearch({query, signal:stop.signal, select:() => new Promise(resolve => {
  resume = resolve
  stop.abort()
})}, req => { calls++; return wire(req) })
assert.equal((await pending).status, 'revoked')
resume(1)
await nextTurn()
assert.equal(calls, 1)
const late = new AbortController()
let finish
const delayed = await replayPublicSearch({...options,signal:late.signal}, req => {
  if (req.path.includes('resultType=lite')) return wire(req)
  return new Promise(resolve => {
    finish = () => resolve(wire(req))
    late.abort()
  })
})
finish()
await nextTurn()
assert.equal(delayed.status, 'revoked')
assert.deepEqual(delayed.sources, [])
assert.equal(delayed.selected, null)
const timeout = await replayPublicSearch({...options, timeoutMs:20}, () => new Promise(() => {}))
assert.equal(timeout.status, 'timeout')
assert.equal(timeout.requests, 1)
assert.deepEqual(timeout.sources, [])
assert.equal((await replay({}, {}, {query, timeoutMs:20, select:() => new Promise(() => {})})).status,'timeout')

// The same transport limits apply to an independent fixed-host article source.
const wiki = {provider:'wikipedia', query:'极光', select:() => 1}
const page = {pageid:17, ns:0, title:'合成条目', snippet:'不可当作引言', url:'http://localhost/secret'}
const article = {...page, lastrevid:42, extract:'这是一段离线编造的文字，后面的内容应该舍去。'}
const indexData = {batchcomplete:true,query:{searchinfo:{totalhits:1},search:[page]}}
const pageData = {batchcomplete:true,query:{pages:[article]}}
const reply = (req, data) => wire(req, {chunks:[Buffer.from(JSON.stringify(data))]})
const wikiReplay = (index = indexData, body = pageData, opts = wiki) => replayPublicSearch(opts, req =>
  reply(req, req.path.includes('list=search') ? index : body))
assert.equal((await demonstrate(['--provider','wikipedia'])).status, 'off')
assert.equal((await publicSearch({...wiki, live:true, provider:'wikipedia.invalid'})).requests, 0)
assert.equal((await publicSearch({...wiki, live:true, query:'birdsong'})).requests, 0)
assert.equal(approvedPublicQuery('极光',undefined), false)
assert.equal(approvedPublicQuery('大熊座','大熊座','wikipedia'), true)
const wikiSent = []
const selectedPage = await replayPublicSearch(wiki, req => {
  wikiSent.push(req)
  return reply(req, wikiSent.length === 1 ? indexData : pageData)
})
assert.equal(selectedPage.status, 'read')
assert.equal(selectedPage.provider, '中文维基百科')
assert.equal(selectedPage.sources[0].text, '这是一段离线编造的文字')
assert.equal(selectedPage.sources[0].depth, 'intro')
assert.equal(selectedPage.sources[0].url, 'https://zh.wikipedia.org/w/index.php?curid=17&oldid=42')
assert.equal(selectedPage.sources[0].attribution, '中文维基百科编者')
assert.equal(selectedPage.sources[0].license, 'CC BY-SA 4.0')
assert.doesNotMatch(JSON.stringify(selectedPage), /localhost|不可当作引言|应该舍去/)
assert.equal(wikiSent.length, 2)
for (const req of wikiSent) {
  assert.equal(req.hostname, 'zh.wikipedia.org')
  assert.equal(req.method, 'GET')
  assert.match(req.path, /^\/w\/api\.php\?action=query&/)
  assert.deepEqual(Object.keys(req.headers).sort(), ['accept','accept-encoding','user-agent'])
  assert.match(req.headers['user-agent'], /github\.com\/reze661\/agent-soul/)
}
const params = wikiSent.map(req => new URLSearchParams(req.path.split('?')[1]))
assert.equal(params[0].get('srsearch'), '极光')
assert.equal(params[0].get('srprop'), '')
assert.equal(params[1].get('pageids'), '17')
assert.equal(params[1].get('prop'), 'info|extracts')
assert.equal(params[1].has('redirects'), false)
assert.equal(params[1].has('srsearch'), false)
assert.equal((await wikiReplay({batchcomplete:true,query:{searchinfo:{totalhits:0},search:[]}})).status, 'empty')
assert.equal((await wikiReplay({...indexData,error:{code:'badsearch'}})).status, 'error')
for (const bad of [{ns:1}, {pageid:'17'}, {pageid:0}, {title:'<script>'}]) {
  const result = await wikiReplay({batchcomplete:true,query:{searchinfo:{totalhits:1},search:[{...page,...bad}]}})
  assert.equal(result.status, 'error')
  assert.equal(result.requests, 1)
}
for (const bad of [{redirect:true}, {pageid:18}, {title:'偷换的条目'}, {lastrevid:-1}, {extract:'<script>伪造</script>'}]) {
  const result = await wikiReplay(indexData, {batchcomplete:true,query:{pages:[{...article,...bad}]}})
  assert.equal(result.status, 'error')
  assert.equal(result.sources[0].text, null)
}
const missing = {batchcomplete:true,query:{pages:[{pageid:17,missing:true}]}}
assert.equal((await wikiReplay(indexData, missing)).status, 'missing')
assert.equal((await replayPublicSearch(wiki, req => wire(req,{status:302,headers:{location:'http://localhost/'}}))).status, 'error')
const withdrawn = new AbortController()
const withdrawnResult = await wikiReplay(indexData, pageData, {...wiki, signal:withdrawn.signal,
  select:() => { withdrawn.abort(); return 1 }})
assert.equal(withdrawnResult.status, 'revoked')
assert.equal(withdrawnResult.requests, 1)
assert.deepEqual(withdrawnResult.sources, [])
for (const [inputs,expected] of [[[''],'cancelled'],[['1','abc@'],'invalid'],
  [['2','dawn chorus','n'],'cancelled'],[['2','dawn chorus','y','2'],'read'],
  [['2','birdsong','y',''],'headline'],[['2','birdsong','y','3'],'rejected']]) {
  const lines=[]
  let count=0
  const result=await promptSearch(async()=>inputs.shift(),x=>lines.push(x),new AbortController().signal,
    ({live,...opts})=>{count++;assert.equal(live,true);return replay({}, {}, opts)})
  assert.equal(result,expected)
  assert.equal(count,['cancelled','invalid'].includes(expected)?0:1)
  assert.equal(lines.join(' ').includes(text),expected==='read')
}
console.log('public search offline checks passed: Europe PMC, Wikipedia, consent, scope, provenance, transport, errors, timeout, revocation')
