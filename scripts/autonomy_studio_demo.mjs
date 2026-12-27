// Explicit local rehearsal. CLI output must be a new directory outside the repository.
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stageStudio, studioFingerprint, verifyStudio } from '../packages/autonomy/studio.mjs'

export function studioExample() {
  return {origin:'synthetic',soulId:'synthetic-studio',tool:'compare-durations',
    left:[8,9,10,11,42],right:[12,13,14,15,16]}
}

export function demonstrate(directory) {
  const job=studioExample(),now=1_700_000_000_000
  const grant={enabled:true,soulId:job.soulId,directory,fingerprint:studioFingerprint(job),since:now,until:now+1000}
  const run=stageStudio(job,grant,now)
  run.finish(now+10)
  return verifyStudio(directory,job).report
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const path=process.argv[2]
  if(process.argv.length>3||path===''||path?.split(/[\\/]/).includes('..'))throw Error('supply one new output directory')
  const directory=path!==undefined?resolve(path):join(mkdtempSync(join(realpathSync(tmpdir()),'soul-studio-')),'178')
  const report=demonstrate(directory)
  console.log(join(directory,report.page))
}
