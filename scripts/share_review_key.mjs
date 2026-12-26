// Each contributor runs this locally. Never print the private credential.
import { randomBytes } from 'node:crypto'
import { lstatSync, writeFileSync, realpathSync } from 'node:fs'
import { dirname, basename, resolve, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { personalKeyHash } from '../packages/channels/onebot-qq/social-policy.mjs'

try {
  const [file]=process.argv.slice(2)
  const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)))
  if (process.argv.length!==3 || !file || !isAbsolute(file) || file!==resolve(file) ||
      /^[/\\]{2}/.test(file) || file.replace(/^[A-Za-z]:[/\\]/,'').includes(':') ||
      !/^[^./\\][^/\\]*\.share-key$/.test(basename(file))) throw Error()
  for (let dir=dirname(file);dir!==dirname(dir);dir=dirname(dir)) if (!lstatSync(dir).isDirectory()) throw Error()
  const parent=realpathSync(dirname(file))
  const rel=relative(root,parent)
  if (parent!==dirname(file) || !(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))) throw Error()
  const key='asr1_'+randomBytes(32).toString('hex')
  writeFileSync(file,key,{flag:'wx',mode:0o600,flush:true})
  console.log(JSON.stringify({reviewKeyHash:personalKeyHash(key)}))
} catch {
  console.error('Use a new absolute .share-key file in a private local folder outside this project.')
  process.exitCode=1
}
