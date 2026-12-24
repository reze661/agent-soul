import {createRequire} from 'node:module'
import {Worker,workerData,parentPort} from 'node:worker_threads'
const require=createRequire(import.meta.url)
export function isGif(b){return /^GIF8[79]a$/.test(b.subarray(0,6).toString('ascii'))}
function check(x){if(!x)throw Error('gif_review_required')}
export function paint(dst,img,x,y,side){
 const w=img.width,h=img.height,scale=Math.min(side/w,side/h),dw=Math.max(1,Math.round(w*scale)),dh=Math.max(1,Math.round(h*scale))
 x+=Math.floor((side-dw)/2);y+=Math.floor((side-dh)/2)
 for(let j=0;j<dh;j++)for(let i=0;i<dw;i++){
  const s=4*(Math.floor(j*h/dh)*w+Math.floor(i*w/dw)),p=4*((y+j)*dst.width+x+i),a=img.data[s+3]/255
  for(let c=0;c<3;c++)dst.data[p+c]=Math.round(img.data[s+c]*a+dst.data[p+c]*(1-a))
  dst.data[p+3]=255
 }
}
export function sampleGif(bytes,mods){
 check(bytes.length<=6291456&&isGif(bytes)&&bytes.at(-1)===59)
 const {GifReader}=mods?.gif??require('omggif'),{PNG}=mods?.png??require('pngjs')
 const reader=new GifReader(bytes),w=reader.width,h=reader.height,n=reader.numFrames()
 check(w>0&&h>0&&w<=2048&&h<=2048&&n>0&&n<=300&&w*h*n<=50000000)
 const frames=Array.from({length:n},(_,i)=>reader.frameInfo(i))
 let duration=0
 for(const f of frames){
  check(f.x>=0&&f.y>=0&&f.width>0&&f.height>0&&f.x+f.width<=w&&f.y+f.height<=h&&f.disposal<=3&&f.data_offset+f.data_length<=bytes.length)
  duration+=f.delay>0?f.delay*10:100; f.endMs=duration
 }
 const keep=new Set([0,n-1])
 if(n<=8)for(let i=0;i<n;i++)keep.add(i)
 else for(let i=1;i<=5;i++)keep.add(frames.findIndex(f=>f.endMs>duration*i/6))
 const canvas=Buffer.alloc(w*h*4),side=216,thumbs=new Map()
 let prev=null,peak=-1,best=null
 function thumb(){
  const img=new PNG({width:side,height:side});img.data.fill(255)
  paint(img,{width:w,height:h,data:canvas},0,0,side)
  return img
 }
 for(let i=0;i<n;i++){
  const f=frames[i],restore=f.disposal===3?Buffer.from(canvas):null
  reader.decodeAndBlitFrameRGBA(i,canvas)
  const tiny=Buffer.alloc(24*24*4)
  for(let y=0;y<24;y++)for(let x=0;x<24;x++)tiny.writeUInt32LE(canvas.readUInt32LE(4*(Math.floor(y*h/24)*w+Math.floor(x*w/24))),4*(y*24+x))
  if(keep.has(i))thumbs.set(i,thumb())
  else if(prev){
   let diff=0;for(let j=0;j<tiny.length;j++)diff+=Math.abs(tiny[j]-prev[j])
   if(diff>peak){peak=diff;best=[i,thumb()]}
  }
  prev=tiny
  if(f.disposal===3)restore.copy(canvas)
  if(f.disposal===2){
   let rgba=0
   if(f.transparent_index==null&&(bytes[10]&128)&&bytes[11]<(2<<(bytes[10]&7))){
    const p=13+3*bytes[11];rgba=(bytes[p]+256*bytes[p+1]+65536*bytes[p+2]+0xff000000)>>>0
   }
   for(let y=f.y;y<f.y+f.height;y++)for(let x=f.x;x<f.x+f.width;x++)canvas.writeUInt32LE(rgba,4*(y*w+x))
  }
 }
 if(best)thumbs.set(...best)
 const indices=[...thumbs.keys()].sort((a,b)=>a-b),cols=Math.min(4,indices.length),rows=Math.ceil(indices.length/cols)
 const image=new PNG({width:cols*(side+4),height:rows*(side+4)})
 image.data.fill(229)
 for(let j=3;j<image.data.length;j+=4)image.data[j]=255
 indices.forEach((i,k)=>PNG.bitblt(thumbs.get(i),image,0,0,side,side,(k%cols)*(side+4)+2,Math.floor(k/cols)*(side+4)+2))
 return {png:PNG.sync.write(image),indices,frames:n,duration,zero:frames.some(f=>!f.delay),restore:frames.some(f=>f.disposal>1)}
}
if(workerData?.stickerReview==='gif'&&parentPort){
 try{parentPort.postMessage(sampleGif(Buffer.from(workerData.bytes)))}catch{parentPort.postMessage(null)}
}
export function previewGif(bytes){
 return new Promise(resolve=>{
  let worker,timer,done=false
  const finish=r=>{if(done)return;done=true;clearTimeout(timer);worker?.terminate().catch(()=>{});resolve(r?{...r,png:Buffer.from(r.png)}:null)}
  try{
   worker=new Worker(new URL(import.meta.url),{workerData:{stickerReview:'gif',bytes:Uint8Array.from(bytes)},resourceLimits:{maxOldGenerationSizeMb:96},execArgv:[],stdout:true,stderr:true})
   worker.stdout.resume();worker.stderr.resume()
   worker.once('message',finish);worker.once('error',()=>finish(null));worker.once('exit',()=>finish(null))
   timer=setTimeout(()=>finish(null),5500)
  }catch{finish(null)}
 })
}
