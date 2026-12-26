// Offline reproduction of a recorded blind comparison. No inference at replay time.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { sha, normalizeVideo, videoFingerprint } from '../packages/autonomy/video-evidence.mjs'
import { makeFoley, transients } from './video175_sound.mjs'
import { renderReader } from './autonomy_video_reader.mjs'

const load=name=>readFileSync(new URL(name,import.meta.url))
const start=1_700_000_000_000
export const clipHash='8a93cbc84cfb8d1e93b762a195745e9c978bfaff48650f6adb8739a57262c648'
const audioHash='a176cc035fb05a3029ab4d404705747ed9a47c33ad3325abcd9e4820a64a75ce'

// Deliberately narrow WebVTT subset for this fixture. No settings, markup or multiple cues.
export function readCue(vtt,duration) {
  const lines=vtt.replace(/^\uFEFF/,'').replaceAll('\r\n','\n').replace(/\n+$/,'').split('\n')
  function time(value) {
    const m=/^(\d{2}):([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value)
    if (!m) throw Error('invalid cue time')
    return ((+m[1]*60 + +m[2])*60 + +m[3])*1000 + +m[4]
  }
  if (vtt.length>512 || lines.length!==4 || lines[0]!=='WEBVTT'|| lines[1]!=='' ||
      !lines[3].trim() || lines[3]!==lines[3].trim() || lines[3].length>240 ||
      /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(lines[3])) throw Error('invalid cue')
  const pair=lines[2].split(' --> ')
  if (pair.length!==2) throw Error('invalid cue interval')
  const [from,to]=pair.map(time)
  if (!Number.isSafeInteger(duration)||from>=to||to>duration) throw Error('invalid cue span')
  return {id:'sub',kind:'subtitle',from,to,text:lines[3]}
}

// Frame descriptions transcribed from a visual-only session with eight decoded stills.
// Each point is a single frame (the next frame starts about 42 ms later).
const frames=[
  [800,'杯子直立在橘猫旁边。'],[2750,'橘猫抬起前爪伸向杯把。'],
  [3167,'爪尖碰到杯把，杯子仍直立。'],[3458,'猫爪继续前伸，杯子向右倾斜。'],
  [3667,'杯子向右倾斜的角度增大。'],[3958,'猫爪已离开杯把，杯子侧倒，杯口朝右。'],
  [4583,'橘猫收回前爪，杯子仍侧躺着。'],[7200,'杯子仍侧躺着。']
]
const trials={
  text:'无法确定谁碰倒了杯子。字幕显示了台词，但仅凭文字无法确认是否有人说过这句话。',
  vision:'画面左侧的橘猫伸出前爪碰到杯把，蓝绿色杯子随即向右倾倒。',
  limits:'这八帧没有字幕或音频，无法确认有无对白、具体原话或声音，也无法判断橘猫是否故意碰倒杯子。',
  combined:'橘猫伸爪碰到杯把，杯子随即向右倒下。音轨里只有两声轻响，没人说话，“我什么都没干”是字幕，无法判断橘猫是否故意，也没有画面证据支持狗或风的说法。',
  reason:'猫爪碰到杯把、杯子倾倒和随后出现的否认字幕形成了值得回看的反差。'
}
const selection=['f2750','f3167','f3458','f3667','f3958','a3917','a4167','sub']
export function material(clip,wav) {
  if (sha(clip)!==clipHash) throw Error('clip differs from the recorded visual trial')
  const hits=transients(wav)
  const sub=readCue(load('./fixtures/window175.vtt').toString('utf8'),8000)
  if (sub.from!==4480||sub.to!==7420||sub.text!=='我什么都没干。'||sha(wav)!==audioHash)
    throw Error('tracks differ from the recorded trial')
  const tracks=[
    ...frames.map(([from,text])=>({id:'f'+from,kind:'frame',from,to:from+42,text})),
    ...hits.map(({at},i)=>({id:'a'+at,kind:'sound',from:at,to:at+200,
      text:i===0?'第一声轻响。':'第二声更轻。'})),
    sub,{id:'dan',kind:'danmaku',from:4900,to:7650,text:'是狗干的！'},
    {id:'msg',kind:'comment',from:null,to:null,text:'我猜是风吹的。'}
  ]
  const input=normalizeVideo({origin:'synthetic',platform:'local',ref:'window-evening',revision:1,
    title:'窗边的八秒钟',observedAt:start,expiresAt:start+86_400_000,durationMs:8000,
    mediaHash:clipHash,audioHash:sha(wav),tracks})
  return {input,hits}
}

function replay(input) {
  const root=mkdtempSync(join(tmpdir(),'soul-video-demo-'))
  const opts={directory:join(root,'island'),soulId:'synthetic-video-demo'}
  const grant={enabled:true,soulId:opts.soulId,fingerprint:videoFingerprint(input),since:start,until:input.expiresAt}
  let s
  try {
    s=createSpace({...opts,now:start})
    assert.equal(s.configure({enabled:true,budget:1},start).status,'enabled')
    assert.equal(s.setVideo({enabled:true,limit:1,allowBookmarks:true},start).status,'enabled')
    const item=s.observeVideo(input,grant,start)
    assert.equal(item.status,'observed')
    const {id}=item
    const {token,request,status}=s.takeVideo(id,start+1)
    assert.equal(status,'issued')
    const citations=selection.map(key=>{
      const {id,kind,from,to,text}=request.tracks.find(t=>t.id===key)
      return {id,kind,from,to,quote:text}
    })
    assert.equal(s.finishVideo(token,{decision:'note',citations},start+2).status,'note')
    assert.equal(s.videos(start+3).items[0].savedAt,null)
    // A separate explicit host action reproduces the recorded opt-in in this disposable space.
    const saved=s.bookmarkVideo(id,true,start+4).status
    assert.equal(saved,'saved')
    s.close()
    s=openSpace(opts)
    const reread=s.videos(start+5)
    assert.equal(reread.used,1)
    assert.deepEqual(reread.items[0].citations,citations)
    assert.equal(reread.items[0].savedAt,start+4)
    const removed=s.bookmarkVideo(id,false,start+6).status
    assert.equal(removed,'removed')
    assert.equal(s.videos(start+7).items[0].savedAt,null)
    assert.equal(s.withdrawVideo(input.ref,input.revision,start+8).status,'withdrawn')
    assert.deepEqual(s.videos(start+9).items,[])
    return {citations:reread.items[0].citations,bookmark:{before:null,saved,reopened:true,removed},withdrawn:true}
  } finally {
    s?.close()
    rmSync(root,{recursive:true,force:true})
  }
}

export function demonstrate(out) {
  const clip=load('./fixtures/window175.webm'),wav=makeFoley()
  const {input,hits}=material(clip,wav)
  const report={format:1,mode:'recorded-blind-trials',title:input.title,durationMs:input.durationMs,
    mediaHash:input.mediaHash,audioHash:input.audioHash,hits,tracks:input.tracks,trials,...replay(input)}
  const cover=load('../packages/companion-ui/chibi.png')
  const html=renderReader({clip,wav,report,cover})
  mkdirSync(out)
  writeFileSync(join(out,'video-report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  writeFileSync(join(out,'小鱼看见了什么.html'),html,{flag:'wx'})
  return report
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const out=process.argv[2]?resolve(process.argv[2]):join(mkdtempSync(join(tmpdir(),'soul-reader-')),'175')
  demonstrate(out)
  console.log(join(out,'小鱼看见了什么.html'))
}
