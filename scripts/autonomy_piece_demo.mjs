// Rehearsal in three processes. There is no channel or background sender.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createSpace,openSpace} from '../packages/autonomy/space.mjs'
import {renderPiece} from './autonomy_piece_reader.mjs'
import {readFileSync} from 'node:fs'

const script=fileURLToPath(import.meta.url)
export const start=Date.parse('2026-05-09T03:00:00Z'),day=86400000
export const soulId='synthetic-paper-boats'
export const refs=[{ref:'white-sail',revision:1},{ref:'orange-sail',revision:1}]
export const records=['白帆船|秒|4,8,9','橘帆船|秒|5,6,7,6']
export const scenario=(availability,trigger='idle')=>({origin:'synthetic',audience:'owner',trigger,availability})
export function seed(s,data=records,limit=3) {
  s.configure({enabled:true,budget:3},start)
  s.schedule({enabled:true,intervalMs:3600000},start)
  s.setInquiry({enabled:true,limit:3},start)
  s.setPieces({enabled:true,limit},start)
  data.forEach((value,i)=>assert.equal(s.observe({...refs[i],origin:'synthetic',scope:'self',actor:'self',
    kind:'present',depth:'read',topic:'open',value,observedAt:start,expiresAt:start+3*day},start).status,'observed'))
}
export const grant=(s,id,now)=>({soulId,digest:s.ownPiece(id,now).digest,audience:'owner',until:start+2*day})

function stage(which,directory,id) {
  const opts={directory,soulId}
  const s=which==='first'?createSpace({...opts,now:start}):openSpace(opts)
  try {
    if (which==='first') {
      seed(s)
      const job=s.startPiece(refs,start)
      assert.equal(job.status,'issued')
      const failed=s.attemptPiece(job.token,'paired',start+1)
      assert.equal(failed.status,'retry')
      const draft=s.attemptPiece(failed.token,'mean',start+2)
      assert.equal(draft.status,'draft')
      const kept=s.finishPiece(draft.token,'asked',start+3)
      assert.equal(kept.status,'kept')
      assert.equal(s.permitPiece(kept.id,grant(s,kept.id,start+4),start+4).status,'permitted')
      return {id:kept.id,busy:s.presentPiece(kept.id,scenario('busy'),start+5).status,
        thenFree:s.presentPiece(kept.id,scenario('free'),start+6).status}
    }
    if (which==='next') {
      const now=start+day
      const preview=s.presentPiece(id,scenario('free','asked'),now)
      assert.equal(preview.status,'preview')
      return preview
    }
    if(which!=='withdraw')throw Error('unknown stage')
    const t=start+day+1
    s.withdraw(refs[0].ref,1,t)
    return {owner:s.presentPiece(id,scenario('free','asked'),t).status,self:s.ownPiece(id,t).status}
  } finally {s.close()}
}

export function demonstratePiece() {
  const root=mkdtempSync(join(tmpdir(),'paper-work-'))
  try {
    function call(stage,id='none'){
      const r=spawnSync(process.execPath,['--no-warnings',script,'--step',stage,join(root,'island'),id],
        {windowsHide:true,encoding:'utf8',timeout:30000})
      if(r.status!==0) throw Error(r.stderr||'isolated stage failed')
      return JSON.parse(r.stdout)
    }
    const {id,busy,thenFree}=call('first')
    const next=call('next',id),withdrawn=call('withdraw',id)
    assert.deepEqual([busy,thenFree,withdrawn.owner,withdrawn.self],['silent','silent','silent','missing'])
    return {mode:'synthetic-rehearsal',choice:'asked',busy,thenFree,next,withdrawn}
  } finally {rmSync(root,{recursive:true,force:true})}
}

if(process.argv[1]&&resolve(process.argv[1])===script){
  if(process.argv[2]==='--step')console.log(JSON.stringify(stage(...process.argv.slice(3))))
  else {
    const report=demonstratePiece()
    if(process.argv[2]){
      const out=resolve(process.argv[2])
      mkdirSync(out)
      writeFileSync(join(out,'piece-report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
      writeFileSync(join(out,'小鱼留下了什么.html'),renderPiece({report,cover:readFileSync(new URL('../packages/companion-ui/chibi.png',import.meta.url))}),{flag:'wx'})
    }else console.log(JSON.stringify(report,null,2))
  }
}
