// Fully synthetic containers, silent structure bytes and local provider mocks.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const root=process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../',import.meta.url))
const url=name=>pathToFileURL(resolve(root,'packages',name))
const {recognize}=await import(url('channels/onebot-qq/recognize.mjs'))
const hex=s=>Buffer.from(s,'hex')
const change=(b,offset,value)=>{ const copy=Buffer.from(b); copy[offset]=value; return copy }
const extra=b=>Buffer.concat([b,Buffer.alloc(1)])
const signal=new AbortController().signal

function chunk(name,bytes) {
  const b=Buffer.alloc(bytes.length+12)
  b.writeUInt32BE(bytes.length)
  b.write(name,4)
  bytes.copy(b,8)
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4)
  return b
}
const red=deflateSync(hex('00ff0000ff'))
function png(width=1,compressed=red) {
  const head=hex('00000001000000010806000000')
  head.writeUInt32BE(width)
  return Buffer.concat([hex('89504e470d0a1a0a'),chunk('IHDR',head),chunk('IDAT',compressed),chunk('IEND',Buffer.alloc(0))])
}

// One DC and one AC code, both zero, for an all-neutral 8x8 block.
function jpeg(width=1,scan='3f') {
  const segment=(tag,body)=>Buffer.from([255,tag,0,body.length+2,...body])
  const code=[1,...Array(15).fill(0),0]
  return Buffer.concat([hex('ffd8'),segment(0xdb,[0,...Array(64).fill(1)]),
    segment(0xc0,[8,0,1,width>>8,width&255,1,1,17,0]),
    segment(0xc4,[0,...code,16,...code]),segment(0xda,[1,1,0,0,63,0]),hex(scan+'ffd9')])
}
const frame='21f904000a0000002c0000000001000100000202'
const gif=hex('47494638396101000100800000000000ffffff'+frame+'440100'+frame+'4c01003b')
const wav=Buffer.concat([hex('524946466401000057415645666d74201000000001000100401f0000803e0000020010006461746140010000'),Buffer.alloc(320)])
const silentFrame=Buffer.concat([hex('fffb9000'),Buffer.alloc(413)])
const mp3=Buffer.concat([silentFrame,silentFrame])

// Each metadata-bearing fixture has an exact known clean byte sequence.
const privateTag=Buffer.from('PRIVATE_FIXTURE')
const description=Buffer.concat([privateTag,Buffer.alloc(1)])
const exif=Buffer.concat([hex('49492a000800000001000e010200100000001a00000000000000'),description])
const app=(tag,body)=>Buffer.concat([Buffer.from([255,tag,0,body.length+2]),body])
const withExif=Buffer.concat([hex('ffd8'),app(0xe1,Buffer.concat([Buffer.from('Exif\0\0'),exif])),
  app(0xef,privateTag),app(0xfe,privateTag),jpeg().subarray(2)])
const indexedHead=Buffer.concat([hex('89504e470d0a1a0a'),chunk('IHDR',hex('00000001000000010803000000')),
  chunk('PLTE',hex('ff0000'))])
const idat=chunk('IDAT',deflateSync(hex('0000'))), end=chunk('IEND',Buffer.alloc(0))
const transparency=chunk('tRNS',hex('80'))
const indexed=Buffer.concat([indexedHead,transparency,idat,end])
const withText=Buffer.concat([indexedHead,chunk('eXIf',exif),transparency,chunk('vpAg',privateTag),idat,
  chunk('tEXt',Buffer.concat([Buffer.from('Comment\0'),privateTag])),end])
function riffChunk(tag,body) {
  const head=Buffer.alloc(8)
  head.write(tag)
  head.writeUInt32LE(body.length,4)
  return Buffer.concat([head,body,Buffer.alloc(body.length%2)])
}
const withInfo=Buffer.concat([wav.subarray(0,36),
  riffChunk('LIST',Buffer.concat([Buffer.from('INFO'),riffChunk('ICMT',description)])),
  wav.subarray(36),riffChunk('JUNK',privateTag)])
withInfo.writeUInt32LE(withInfo.length-8,4)
const title=Buffer.concat([Buffer.from('TIT2'),Buffer.from([0,0,0,privateTag.length+1,0,0,3]),privateTag])
const tagged=Buffer.concat([hex('494433040000000000'),Buffer.from([title.length]),title,mp3])

const requests=[]
const vision=async (...args)=>{ requests.push(args); return '  一张\u200b图\n 有\t文字。 \u202e' }
const calls=[]
const voice={
  readyFor:k=>{ calls.push(['ready',k]); return true },
  quotaLeft:k=>{ calls.push(['quota',k]); return 1 },
  transcribe:async (...args)=>{ calls.push(['transcribe',...args]); return '  收到。\n 谢谢。 ' }
}
const opts={signal,vision,voice}
for (const [b,mediaType] of [[png(),'image/png'],[jpeg(),'image/jpeg'],[jpeg(16,'0f'),'image/jpeg']]) {
  assert.equal(await recognize('image',b,opts),'一张图 有 文字。')
  assert.equal(requests.length,1)
  const [instruction,images,options]=requests.pop()
  assert.match(instruction,/客观/)
  assert.deepEqual(images,[{data:b.toString('base64'),mediaType}])
  assert.equal(options.signal,signal)
}
const require=createRequire(url('expression/gif.mjs'))
let available=true
try { require.resolve('omggif'); require.resolve('pngjs') } catch { available=false }
assert.equal(await recognize('image',gif,opts),available ? '一张图 有 文字。' : null)
if (available) {
  const [instruction,[image],options]=requests.pop()
  assert.match(instruction,/抽帧/)
  assert.equal(image.mediaType,'image/png')
  const preview=Buffer.from(image.data,'base64')
  assert.equal(preview.toString('hex',0,8),'89504e470d0a1a0a')
  assert.equal(preview.readUInt32BE(16),440)
  assert.equal(preview.readUInt32BE(20),220)
  assert.equal(options.signal,signal)
}
assert.deepEqual(requests,[])
assert.deepEqual(calls,[])
console.log('PASS bounded PNG, baseline JPEG, GIF '+(available ? 'two-frame preview' : 'without optional decoders'))

for (const b of [wav,mp3]) {
  assert.equal(await recognize('record',b,opts),'收到。 谢谢。')
  assert.deepEqual(calls,[['ready','stt'],['quota','stt'],['transcribe',b,{signal}]])
  calls.length=0
}
for (const [source,clean,mediaType] of [[withExif,jpeg(),'image/jpeg'],[withText,indexed,'image/png'],
  [withInfo,wav],[tagged,mp3]]) {
  const original=Buffer.from(source)
  assert(source.includes(privateTag))
  let received
  if (mediaType) {
    assert.equal(await recognize('image',source,opts),'一张图 有 文字。')
    const [,[image]]=requests.pop()
    assert.equal(image.mediaType,mediaType)
    received=Buffer.from(image.data,'base64')
  } else {
    assert.equal(await recognize('record',source,opts),'收到。 谢谢。')
    received=calls.pop()[1]
    assert.equal(received.byteLength,received.buffer.byteLength,'no ID3 in shared backing store')
    calls.length=0
  }
  assert(!received.includes(privateTag))
  assert.deepEqual(received,clean)
  assert.deepEqual(source,original)
}
console.log('PASS removed JPEG EXIF/APP/comments, PNG text/private chunks, WAV LIST/JUNK and MP3 ID3, kept transparency')

for (const b of [null,'file:///fixture','https://fixture.invalid/',new Uint8Array(png()),Buffer.alloc(0),
  Buffer.alloc(6*1024*1024+1),Buffer.from('not media')]) {
  for (const kind of ['record','image']) assert.equal(await recognize(kind,b,opts),null)
}
for (const b of [png(0),png(4097),png(2),change(png(),30,0),png(1,extra(red)),png(1,deflateSync(hex('05ff0000ff'))),
  png(1,deflateSync(Buffer.alloc(6))),png().subarray(0,8),png().subarray(0,-1),extra(png()),jpeg(0),jpeg(4097),
  jpeg(16),jpeg(1,''),jpeg(1,'ff00'),jpeg(1,'00'),jpeg().subarray(0,-1),extra(jpeg()),hex('ffd8ffe00002ffd9'),
  Buffer.concat([indexedHead,transparency,transparency,idat,end]),Buffer.concat([indexedHead,idat,transparency,end]),
  Buffer.concat([indexedHead,chunk('tRNS',hex('ffff')),idat,end]),gif.subarray(0,6),gif.subarray(0,-1),wav,mp3]) assert.equal(await recognize('image',b,opts),null)
for (const b of [wav.subarray(0,44),wav.subarray(0,-2),extra(wav),change(wav,20,6),change(wav,28,0),change(wav,32,1),
  change(wav,40,0),mp3.subarray(0,-1),silentFrame,extra(mp3),change(mp3,2,0),change(mp3,4,1),
  change(mp3,417,0),change(tagged,9,128),png(),jpeg()]) assert.equal(await recognize('record',b,opts),null)
assert.equal(await recognize('video',png(),opts),null)
assert.equal(await recognize('image',png(),{}),null)
assert.equal(await recognize('record',wav,{}),null)
assert.deepEqual(requests,[])
assert.deepEqual(calls,[])
console.log('PASS silent PCM and Layer III fixtures, malformed containers blocked before providers')

let attempted=0
const provider={readyFor:()=>true,quotaLeft:()=>1,transcribe:()=>{attempted++; return '不应调用'}}
for (const patch of [{readyFor:()=>1},{readyFor:()=>false},{readyFor:undefined},{quotaLeft:undefined},
  ...[null,0,-1,NaN,Infinity,'1'].map(value=>({quotaLeft:()=>value})),{quotaLeft:()=>{ throw Error('fixture') }}]) {
  assert.equal(await recognize('record',wav,{voice:{...provider,...patch}}),null)
}
for (const [kind,b] of [['image',png()],['record',wav]]) {
  for (const reason of ['deny','throw','abort']) {
    const ctl=new AbortController()
    let checks=0
    const before=async()=>{
      checks++
      if (reason==='throw') throw Error('fixture')
      if (reason==='abort') ctl.abort()
      return reason!=='deny'
    }
    assert.equal(await recognize(kind,b,{signal:ctl.signal,before,voice:provider,vision:provider.transcribe}),null)
    assert.equal(checks,1)
  }
}
for (const reason of ['readiness','quota']) {
  let ready=true, quota=1
  const before=async()=>{ if (reason==='quota') quota=0; else ready=false; return true }
  const voice={...provider,readyFor:()=>ready,quotaLeft:()=>quota}
  assert.equal(await recognize('record',tagged,{voice,before}),null)
  assert(!ready || !quota)
}
assert.equal(attempted,0)
const source=Buffer.from(tagged)
const before=async()=>{source.fill(0); return true}
assert.equal(await recognize('record',source,{...opts,before}),'收到。 谢谢。')
assert.deepEqual(calls,[['ready','stt'],['quota','stt'],['ready','stt'],['quota','stt'],['transcribe',mp3,{signal}]])
calls.length=0
console.log('PASS pre-provider callback, late cancellation, readiness and quota changes, immutable audio snapshot')
for (const value of [null,42,{},'',' \n \u200b\u202e','[CQ:at,qq=1]','［Ｃ\u200bＱ：at］','&#91;CQ:record]','x'.repeat(1001)]) {
  assert.equal(await recognize('image',png(),{vision:()=>value}),null)
  assert.equal(await recognize('record',wav,{voice:{...provider,transcribe:()=>value}}),null)
}
for (const [kind,b] of [['image',png()],['record',wav]]) {
  const fail=async()=>{throw Error('fixture')}
  assert.equal(await recognize(kind,b,{vision:fail,voice:{...provider,transcribe:fail}}),null)
  assert.equal(await recognize(kind,b,{...opts,signal:AbortSignal.abort()}),null)
  const ctl=new AbortController(), abort=async()=>{ctl.abort(); return '迟到'}
  assert.equal(await recognize(kind,b,{signal:ctl.signal,vision:abort,voice:{...provider,transcribe:abort}}),null)
  assert(ctl.signal.aborted)
}
const ctl=new AbortController()
const pending=recognize('image',png(),{vision,signal:ctl.signal})
ctl.abort()
assert.equal(await pending,null)
assert.deepEqual(requests,[])
assert.deepEqual(calls,[])
console.log('PASS readiness, quota, cancellation, provider failures and one-line text filtering')
