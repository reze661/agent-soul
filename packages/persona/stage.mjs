// Local administration. Always stage a new sibling, never overwrite or activate.
import { dirname, isAbsolute } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { readProfile, profileBinding } from './profile.mjs'
import { updateGrowth } from './growth.mjs'

export function stageProfile(c, destination, operation) {
  const src=readProfile(c)
  if (!src || !isAbsolute(destination) || dirname(destination)!==dirname(c.ownerProfilePath) ||
      !destination.endsWith('.json')) throw Error('expected a new sibling JSON file')
  const raw=readFileSync(c.ownerProfilePath,'utf8')
  if (createHash('sha256').update(raw).digest('hex')!==src.revision) throw Error('source changed')
  const next=updateGrowth(JSON.parse(raw),profileBinding(c),operation)
  const data=JSON.stringify(next,null,2)+'\n'
  if (Buffer.byteLength(data)>131072) throw Error('profile too large')
  writeFileSync(destination,data,{flag:'wx',mode:0o600})
  return readProfile({...c,ownerProfilePath:destination}).revision
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [configPath,operationPath,destination]=process.argv.slice(2)
    const read=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
    stageProfile(read(configPath).channels.onebot,destination,read(operationPath))
    console.log('Staged private revision. The active profile has not changed.')
  } catch {
    console.error('Cannot stage profile. Check binding, input, time and output location.')
    process.exitCode=1
  }
}
