// 178. A host can grant exactly one synthetic experiment a fresh output directory.
// No shell, user scripts, arbitrary tool names, files from a profile, or network.
import { createHash } from 'node:crypto'
import { closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root=realpathSync(fileURLToPath(new URL('../../',import.meta.url)))
const page='小鱼的工作台.html', record='studio-report.json'
const sha=data=>createHash('sha256').update(data).digest('hex')
const clock=n=>Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.birthtimeNs===b.birthtimeNs
const stat=file=>lstatSync(file,{bigint:true})

// Self-contained so the exact same calculation can run in the offline page.
// Compare rational means before rounding. Positive differences mean the left took less time.
export function compareTrials(left,right) {
  function summarize(values) {
    if(!Array.isArray(values)||Object.getPrototypeOf(values)!==Array.prototype||
      values.length<1||values.length>32||Reflect.ownKeys(values).length!==values.length+1)
      throw Error('invalid trial group')
    const sorted=[]
    let sum=0
    for(let i=0;i<values.length;i++){
      const v=Object.getOwnPropertyDescriptor(values,String(i))?.value
      if(!Number.isSafeInteger(v)||v<0||v>1_000_000||Object.is(v,-0))throw Error('invalid trial value')
      sorted.push(v)
      sum+=v
    }
    sorted.sort((a,b)=>a-b)
    const count=sorted.length
    return {count,sum,min:sorted[0],max:sorted[count-1],
      median:(sorted[Math.floor((count-1)/2)]+sorted[Math.floor(count/2)])/2,mean:sum/count}
  }
  const a=summarize(left),b=summarize(right)
  const mean=(b.sum*a.count-a.sum*b.count)/(a.count*b.count),median=b.median-a.median
  const faster=n=>n>0?'left':n<0?'right':'tie'
  return {left:a,right:b,difference:{mean,median},faster:{mean:faster(mean),median:faster(median)}}
}

function exact(value,keys) {
  return !!value&&Object.getPrototypeOf(value)===Object.prototype&&Reflect.ownKeys(value).length===keys.length&&
    keys.every(k=>Object.hasOwn(Object.getOwnPropertyDescriptor(value,k)??{},'value'))
}

function trial(job) {
  if(!exact(job,['origin','soulId','tool','left','right'])||job.origin!=='synthetic'||
      typeof job.soulId!=='string'||!/^synthetic-[a-z0-9-]{1,48}$/.test(job.soulId)||
      job.tool!=='compare-durations')throw Error('invalid synthetic studio request')
  const result=compareTrials(job.left,job.right)
  const input={left:job.left.slice(),right:job.right.slice()}
  const fingerprint=sha(JSON.stringify([job.origin,job.soulId,job.tool,input]))
  return {input,result,fingerprint}
}

export function studioFingerprint(job) {return trial(job).fingerprint}

function render({input,result,fingerprint}) {
  const read=name=>readFileSync(new URL(name,import.meta.url))
  const art=read('../companion-ui/chibi.png')
  if(sha(art)!=='e791519defe60ffa517276f944771fe2d0227e898507190af81e851cb6723b95')
    throw Error('unexpected studio cover')
  const replacements={art:art.toString('base64'),input:JSON.stringify(input),calculate:compareTrials.toString()}
  const html=read('./studio.html').toString('utf8').replace(/\r\n/g,'\n')
    .replace(/@@(art|input|calculate)@@/g,(_,key)=>replacements[key].replace(/\r\n/g,'\n'))
  const report={format:1,origin:'synthetic',tool:'compare-durations',unit:'s',fingerprint,
    input,result,page,sha256:sha(html)}
  return {html,report,json:JSON.stringify(report,null,2)+'\n'}
}

// Only a trusted host supplies the absolute destination. No part of it comes from the job.
function destination(dir) {
  if(typeof dir!=='string'||!isAbsolute(dir)||resolve(dir)!==dir||/^[/\\]{2}/.test(dir)||
      /[\p{Cc}\p{Cf}\p{Cs}]/u.test(dir)||dir.slice(process.platform==='win32'?2:0).includes(':')||
      dir.split(/[\\/]/).some(n=>n.endsWith('.')||n.endsWith(' '))||
      !/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,95}$/u.test(basename(dir))||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(basename(dir)))throw Error('invalid studio path')
  const parent=dirname(dir),rel=relative(root,dir)
  if((!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep))||relative(realpathSync(parent),parent)||
      !stat(parent).isDirectory())throw Error('studio requires an external direct parent')
  return stat(parent)
}

function binding(dir,parent,identity) {
  if(!same(destination(dir),parent)||!same(stat(dir),identity)||!identity.isDirectory()||
      relative(realpathSync(dir),dir))throw Error('studio directory changed')
}

function checkFile(file,expected,owned) {
  const meta=stat(file)
  if(!meta.isFile()||meta.nlink!==1n||meta.size!==BigInt(Buffer.byteLength(expected))||
      (owned&&!same(meta,owned)))throw Error('unexpected studio file')
  const fd=openSync(file,'r')
  try {
    if(!same(meta,fstatSync(fd,{bigint:true}))||!readFileSync(fd).equals(Buffer.from(expected)))
      throw Error('studio content mismatch')
  } finally {closeSync(fd)}
}

// Verify against the trusted recipe, not a digest supplied by the directory.
// The browser receives a fresh in-memory copy and never navigates to an untrusted file.
export function verifyStudio(directory,job) {
  const expected=render(trial(job)),parent=destination(directory),identity=stat(directory)
  binding(directory,parent,identity)
  if(readdirSync(directory).length!==2)throw Error('unexpected studio entries')
  checkFile(join(directory,record),expected.json)
  checkFile(join(directory,page),expected.html)
  binding(directory,parent,identity)
  return {html:expected.html,report:expected.report}
}

// A pending handle is an in-process capability. The host must finish or cancel it.
// Cleanup only touches entries this invocation created and still recognises.
export function stageStudio(job,grant,now) {
  const work=trial(job)
  if(!exact(grant,['enabled','soulId','directory','fingerprint','since','until'])||grant.enabled!==true||
      grant.soulId!==job.soulId||grant.fingerprint!==work.fingerprint||
      !clock(grant.since)||!clock(grant.until)||!clock(now)||grant.since>now||grant.until<=now)
    throw Error('invalid studio grant')
  const {directory:dir,until}=grant
  const parent=destination(dir)
  const expected=render(work)
  mkdirSync(dir,{mode:0o700})
  const identity=stat(dir),owned=[]
  const check=()=>binding(dir,parent,identity)
  let pending=true
  function write(name,content) {
    check()
    const file=join(dir,name),fd=openSync(file,'wx',0o600)
    try {
      const meta=fstatSync(fd,{bigint:true})
      const entry={file,meta,content,complete:false}
      owned.push(entry)
      writeFileSync(fd,content,'utf8')
      fsyncSync(fd)
      entry.complete=true
    } finally {closeSync(fd)}
    check()
    checkFile(file,content,owned.at(-1).meta)
  }
  function cancel() {
    if(!pending)return {status:'closed'}
    pending=false
    let clean=true
    for(const {file,meta,content,complete} of owned.reverse()) {
      try {
        check()
        const current=stat(file)
        if(!current.isFile()||current.nlink!==1n||!same(current,meta))throw Error('changed file')
        if(complete)checkFile(file,content,meta)
        unlinkSync(file)
      } catch {clean=false}
    }
    try {check();rmdirSync(dir)} catch {clean=false}
    return {status:clean?'cancelled':'unrecognised-entries'}
  }
  function finish(at) {
    if(!pending)throw Error('studio handle closed')
    try {
      if(!clock(at)||at<now||at>=until)throw Error('studio grant expired or clock regressed')
      check()
      checkFile(join(dir,record),expected.json,owned[0].meta)
      write(page,expected.html)
      check()
      if(readdirSync(dir).length!==2)throw Error('unexpected studio entries')
      for(const entry of owned)checkFile(entry.file,entry.content,entry.meta)
      pending=false
      return {status:'complete',report:expected.report}
    } catch(error) {
      const cleanup=cancel()
      if(cleanup.status!=='cancelled')throw Error('studio stopped with unrecognised entries',{cause:error})
      throw error
    }
  }
  try {write(record,expected.json)} catch(error) {cancel();throw error}
  return Object.freeze({finish,cancel})
}
