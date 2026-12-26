// Run locally with Node.js and sharp (tested with Node 24.24 and sharp 0.35.6).
// All outputs are placed next to the source. No asset downloads or audio tracks.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const {render,cupPose}=require('./draw.cjs');
const output = name=>path.join(__dirname,name);
const meta={file:'sunset-cat.webm',codec:'VP8',width:960,height:540,fps:24,frames:192,duration:8,audioTracks:0,subtitleTracks:0};
const events = {0:'establish',53:'paw raised',74:'before contact',75:'handle contact',83:'push',88:'release',92:'fall',94:'first rim impact',97:'rebound',100:'second rim impact',105:'at rest',158:'looks toward viewer',191:'end'};
const quality=84;
const cat=parts=>Buffer.concat(parts);
function num(n,k=0) {
  if(!k) k=Math.max(1, Math.ceil(Math.log2(n+1)/8));
  const a=Buffer.alloc(k); a.writeUIntBE(n,0,k); return a;
}
function flt(n){const a=Buffer.alloc(8);a.writeDoubleBE(n,0);return a;}
function size(n) {
  let w=1;
  while(n>=2**(7*w)-1) ++w;
  return num(2**(7*w)+n,w);
}
function tag(id,data) {
  const body=Array.isArray(data)?cat(data):Buffer.isBuffer(data)?data:typeof data==='number'?num(data):Buffer.from(data,'utf8');
  return cat([num(id),size(body.length),body]);
}
function extractFrame(webp) {
  assert.equal(webp.toString('ascii',0,4),'RIFF');
  assert.equal(webp.toString('ascii',8,12),'WEBP');
  let off=12;
  while(off+8<webp.length){
    const length=webp.readUInt32LE(off+4);
    if(webp.toString('ascii',off,off+4)==='VP8 ') {
      const frame=webp.subarray(off+8,off+8+length);
      assert.equal(frame[0]&1,0);
      assert.equal(frame.toString('hex',3,6),'9d012a');
      assert.equal(frame.readUInt16LE(6),meta.width);
      assert.equal(frame.readUInt16LE(8),meta.height);
      return frame;
    }
    off+=8+length+(length%2);
  }
  throw Error('An opaque lossy WebP frame was expected.');
}
function envelope(frame) {
  const head=Buffer.alloc(20);
  head.write('RIFF',0);head.writeUInt32LE(12+frame.length+(frame.length%2),4);
  head.write('WEBPVP8 ',8);head.writeUInt32LE(frame.length,16);
  return cat([head,frame,Buffer.alloc(frame.length%2)]);
}
function mux(frames) {
  const header=tag(0x1a45dfa3,[
    tag(0x4286,1),tag(0x42f7,1),tag(0x42f2,4),tag(0x42f3,8),tag(0x4282,'webm'),tag(0x4287,2),tag(0x4285,2)]);
  const scale=100000, ticks=1e9/scale;
  const time=i=>Math.round(i*ticks/meta.fps);
  const info=tag(0x1549a966,[tag(0x2ad7b1,scale),tag(0x4489,flt(meta.duration*ticks)),
    tag(0x4d80,'Sunset Cat'),tag(0x5741,'Sunset Cat')]);
  const tracks=tag(0x1654ae6b,[tag(0xae,[
    tag(0xd7,1),tag(0x73c5,175),tag(0x83,1),tag(0x9c,0),tag(0x23e383,Math.round(1e9/meta.fps)),tag(0x86,'V_VP8'),
    tag(0xe0,[tag(0xb0,meta.width),tag(0xba,meta.height),tag(0x54b0,meta.width),tag(0x54ba,meta.height)])])]);
  const clusters=[];
  for(let i=0;i<frames.length;i+=12){
    const origin=time(i);
    const blocks=frames.slice(i,i+12).map((frame,j)=>tag(0xa3,[
      num(0x81),num(time(i+j)-origin,2),num(0x80),frame]));
    clusters.push(tag(0x1f43b675,[tag(0xe7,origin),...blocks]));
  }
  const seek=(infoPos,trackPos,cuePos)=>tag(0x114d9b74,[[0x1549a966,infoPos],[0x1654ae6b,trackPos],[0x1c53bb6b,cuePos]].map(([id,pos])=>
    tag(0x4dbb,[tag(0x53ab,num(id)),tag(0x53ac,num(pos,4))])));
  const infoPos=seek(0,0,0).length, trackPos=infoPos+info.length, cuePos=trackPos+tracks.length;
  const positions=Array(clusters.length).fill(0);
  const makeCues=()=>tag(0x1c53bb6b,positions.map((pos,i)=>tag(0xbb,[
    tag(0xb3,time(i*12)),tag(0xb7,[tag(0xf7,1),tag(0xf1,num(pos,4))])])));
  let clusterPos=cuePos+makeCues().length;
  for(let i=0;i<clusters.length;i++){positions[i]=clusterPos;clusterPos+=clusters[i].length;}
  return cat([header,tag(0x18538067,[seek(infoPos,trackPos,cuePos),info,tracks,makeCues(),...clusters])]);
}
// Independently read the written EBML file and decode the actual VP8 payloads.
function children(bytes) {
  let i=0; const result=[];
  function vint(keep){
    const lead=bytes[i]; assert(lead);
    const k=Math.clz32(lead)-23;
    const n=bytes.readUIntBE(i,k);i+=k;
    return keep?n:n-2**(7*k);
  }
  while(i<bytes.length) {
    const offset=i,id=vint(true),n=vint(false);
    assert(i+n<=bytes.length);
    result.push({id,offset,data:bytes.subarray(i,i+n)});
    i+=n;
  }
  return result;
}
async function verify() {
  const bytes=fs.readFileSync(output(meta.file));
  const segment=children(bytes).find(z=>z.id===0x18538067);
  const elems=children(segment.data);
  const clusters=elems.filter(t=>t.id===0x1f43b675);
  const cues=children(elems.find(t=>t.id===0x1c53bb6b).data);
  const tracks=children(elems.find(t=>t.id===0x1654ae6b).data);
  assert.equal(tracks.length,1);
  assert.equal(children(tracks[0].data).find(t=>t.id===0x86).data.toString(),'V_VP8');
  let i=0;
  const sampled=[];
  for(const [clusterID,c] of clusters.entries()) {
    const where=children(children(cues[clusterID].data).find(x=>x.id===0xb7).data).find(x=>x.id===0xf1).data;
    assert.equal(where.readUInt32BE(0),c.offset);
    const els=children(c.data);
    const start=els[0].data.readUIntBE(0,els[0].data.length);
    for(const {id,data} of els.slice(1)){
      assert.equal(id,0xa3);assert.equal(data[0],0x81);assert.equal(data[3],0x80);
      const ticks=start+data.readInt16BE(1);
      assert.equal(ticks,Math.round(i*10000/meta.fps));
      const decoded=sharp(envelope(data.subarray(4)));
      if(events[i]){
        const file='f'+String(i).padStart(3,'0')+'.png';
        const info=await decoded.png().toFile(output('frames/'+file));
        assert.equal(info.width,meta.width);assert.equal(info.height,meta.height);
        sampled.push({frame:i,seconds:ticks/10000,file:'frames/'+file,event:events[i],angleDegrees:cupPose(i).angle});
      } else {
        const raw = await decoded.raw().toBuffer();
        assert.equal(raw.length,meta.width*meta.height*3);
      }
      i++;
    }
  }
  assert.equal(i,meta.frames);
  fs.writeFileSync(output('frames.json'),JSON.stringify({...meta,bytes:bytes.length,keyframes:sampled},null,2)+'\n');
  console.log(`${i} frames decoded, ${clusters.length} indexed clusters, ${bytes.length} bytes.`);
}
async function main() {
  fs.mkdirSync(output('frames'),{recursive:true});
  if(!process.argv.includes('--verify-only')) {
    const frames=[];
    for(let i=0;i<meta.frames;i+=4) {
      frames.push(...await Promise.all([i,i+1,i+2,i+3].map(async k=>
        extractFrame(await sharp(Buffer.from(render(k))).flatten().webp({quality,effort:4}).toBuffer()))));
      if((i+4)%24===0) console.log(i+4,'/',meta.frames);
    }
    fs.writeFileSync(output(meta.file),mux(frames));
  }
  await verify();
}
main().catch(e=>{console.error(e);process.exitCode=1;});
