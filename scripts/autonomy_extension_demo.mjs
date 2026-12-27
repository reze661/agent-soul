// Offline catalogue only. Report includes no installation or execution credentials.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createExtensionLab,discoverExtensions,openExtensionLab} from '../packages/autonomy/extension.mjs'

const self=fileURLToPath(import.meta.url),soulId='synthetic-makers',t=1_700_000_000_000
const example={origin:'synthetic',samples:[8,9,10,11,42]}
const [v1,broken,v3,twin]=discoverExtensions()
const result=(lab,edition,op)=>lab.use(lab.issue(edition,op,t).token,example,t)
function resume(directory) {
  const lab=openExtensionLab(directory,soulId)
  try {return {version:lab.inspect(t).active.version,mean:result(lab,v1,'mean').value}}
  finally{lab.close()}
}

export function demonstrateExtension() {
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'soul-extension-'))
  const directory=join(dir,'trial')
  let lab
  try {
    lab=createExtensionLab(directory,soulId,t)
    const decision=edition=>({origin:'synthetic',soulId,edition,epoch:lab.inspect(t).epoch,until:t+60000})
    const approve=edition=>lab.approve(decision(edition),t).token
    const first=decision(v1)
    const installed=lab.install(lab.approve(first,t).token,v1,t)
    assert.equal(installed.status,'installed')
    const wrongPublisher=lab.issue(twin,'mean',t).status
    const old=lab.issue(v1,'mean',t).token
    const failed=lab.install(approve(broken),broken,t)
    const oldTicket=lab.use(old,example,t).status
    const oldGrant=lab.approve(first,t).status
    assert.deepEqual([wrongPublisher,failed.status,oldTicket,oldGrant],['denied','rolled-back','stale','denied'])
    lab.close();lab=null
    const child=spawnSync(process.execPath,['--no-warnings',self,'--readback',directory],
      {encoding:'utf8',windowsHide:true,timeout:15000})
    if(child.status!==0)throw Error(child.error?.message||child.stderr)
    const reopened=JSON.parse(child.stdout)
    assert.deepEqual(reopened,{version:1,mean:16})
    lab=openExtensionLab(directory,soulId)
    const extraWithoutReview=lab.issue(v3,'median',t).status
    const incomplete=lab.approve(decision({...v3,permissions:['mean']}),t).status
    const upgrade=lab.install(approve(v3),v3,t)
    const median=result(lab,v3,'median').value
    assert.deepEqual([extraWithoutReview,incomplete,upgrade.status,median],['denied','denied','installed',10])
    const disabled=lab.disable(t).status
    const whileOff=lab.issue(v3,'median',t).status
    const reinstalled=lab.install(approve(v3),v3,t).status
    const withdrawn=lab.withdraw(v3,t).status
    const after=lab.approve(decision(v1),t).status
    assert.deepEqual([disabled,whileOff,reinstalled,withdrawn,after],
      ['disabled','denied','installed','withdrawn','denied'])
    return {mode:'offline-declarations',catalogue:discoverExtensions(),installed,wrongPublisher,failed,
      oldTicket,oldGrant,reopened,extraWithoutReview,incomplete,upgrade,median,disabled,whileOff,
      reinstalled,withdrawn,after}
  } finally {lab?.close();rmSync(dir,{recursive:true,force:true})}
}

if(process.argv[1]&&resolve(process.argv[1])===self) {
  if(process.argv[2]==='--readback')console.log(JSON.stringify(resume(process.argv[3])))
  else {
    const report=demonstrateExtension()
    if(process.argv[2]){
      const out=resolve(process.argv[2])
      mkdirSync(out)
      writeFileSync(join(out,'extension-report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
      console.log(join(out,'extension-report.json'))
    }else console.log(JSON.stringify(report,null,2))
  }
}
