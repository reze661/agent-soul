import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Socket } from 'node:net'
import { sha, selectEvidence } from '../packages/autonomy/video-evidence.mjs'
import { demonstrate, material, readCue } from './autonomy_video_demo.mjs'
import { makeFoley } from './video175_sound.mjs'
import { renderReader } from './autonomy_video_reader.mjs'

const load=name=>readFileSync(new URL(name,import.meta.url))
const clip=load('./fixtures/window175.webm')
const wav=makeFoley()
const cover=load('../packages/companion-ui/chibi.png')
const temp=mkdtempSync(join(tmpdir(),'soul-video-replay-'))
const originalFetch=globalThis.fetch,originalConnect=Socket.prototype.connect
let connected=false
function noNetwork(){connected=true;throw Error('offline test attempted a connection')}

try {
  globalThis.fetch=Socket.prototype.connect=noNetwork
  const vtt=load('./fixtures/window175.vtt').toString('utf8')
  const cue={id:'sub',kind:'subtitle',from:4480,to:7420,text:'我什么都没干。'}
  assert.deepEqual(readCue(vtt,8000),cue)
  assert.deepEqual(readCue('\uFEFF'+vtt.replace(/\r?\n/g,'\r\n'),8000),cue)
  for(const bad of [vtt.replace('WEBVTT',''),vtt.replace('04.480','07.420'),
    vtt.replace('04.480','62.111'),vtt.replace('07.420','09.000'),vtt.replace(' --> ',' -> '),
    vtt.replace('07.420','07.420 align:start'),vtt.replace('我','<em>我</em>'),
    vtt.replace('我','\u200B我'),vtt+vtt,vtt+'x'.repeat(600)])assert.throws(()=>readCue(bad,8000))
  assert.throws(()=>material(clip.subarray(1),wav),/clip differs/)
  const changed=Buffer.from(wav)
  changed[90000]^=1
  assert.throws(()=>material(clip,changed),/tracks differ/)
  const out=join(temp,'one'), report=demonstrate(out)
  assert.throws(()=>demonstrate(out),{code:'EEXIST'})
  assert.deepEqual(demonstrate(join(temp,'two')),report)
  assert.deepEqual(JSON.parse(readFileSync(join(out,'video-report.json'),'utf8')),report)
  assert.equal(report.mode,'recorded-blind-trials')
  assert.deepEqual(report.hits.map(h=>h.at),[3917,4167])
  assert(report.hits[0].peak>report.hits[1].peak)
  assert.deepEqual(report.tracks.filter(r=>r.kind==='frame').map(r=>r.from),[800,2750,3167,3458,3667,3958,4583,7200])
  assert.deepEqual(report.tracks.find(r=>r.kind==='subtitle'),cue)
  assert.equal(report.tracks.find(r=>r.kind==='comment').from,null)
  assert.deepEqual(report.citations.map(x=>x.id),['f2750','f3167','f3458','f3667','f3958','a3917','a4167','sub'])
  assert.deepEqual(selectEvidence({decision:'note',citations:report.citations},report.tracks),report.citations)
  assert.deepEqual(report.bookmark,{before:null,saved:'saved',reopened:true,removed:'removed'})
  assert.equal(report.withdrawn,true)
  assert.doesNotMatch(JSON.stringify(report),/token|synthetic-video-demo|personal\.sqlite|https?:\/\//)
  const html=readFileSync(join(out,'小鱼看见了什么.html'),'utf8')
  assert.equal(sha(html),sha(readFileSync(join(temp,'two','小鱼看见了什么.html'))))
  assert.equal(sha(cover),'e791519defe60ffa517276f944771fe2d0227e898507190af81e851cb6723b95')
  for(const [type,data,hash] of [['video/webm',clip,report.mediaHash],['audio/wav',wav,report.audioHash],
    ['image/png',cover,sha(cover)]]) {
    assert.equal(sha(data),hash)
    assert.ok(html.includes('data:'+type+';base64,'+data.toString('base64')))
  }
  assert.match(html,/connect-src 'none'/)
  assert.doesNotMatch(html,/@@(?:clip|cover|wav|report)@@|<script[^>]*\bsrc=/)
  const attack='</script><script>throw 1</script>'
  const tiny=Buffer.from('sample')
  const escaped=renderReader({clip:tiny,wav:tiny,cover:tiny,report:{attack}})
  assert(!escaped.includes(attack))
  assert.equal(JSON.parse(escaped.match(/id="data">([^<]+)<\/script>/)[1]).attack,attack)
  assert.equal(connected,false)
  console.log('PASS recorded blind trials, WebVTT bounds, exact media, saved and removed bookmark, deterministic offline reader')
} finally {
  globalThis.fetch=originalFetch
  Socket.prototype.connect=originalConnect
  rmSync(temp,{recursive:true,force:true})
}
