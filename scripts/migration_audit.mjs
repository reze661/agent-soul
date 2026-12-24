// Offline evidence for the 138 -> 152 review. Node 24 with --experimental-vm-modules.
// Compile the static imports, never link/evaluate host source. No account settings or DBs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, lstatSync, realpathSync } from 'node:fs'
import { relative, join, isAbsolute, sep, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
assert(args.length === 5 && args.every(s => isAbsolute(s) && !/^[/\\]{2}/.test(s)),
  'Supply absolute directories: PATCH138 HOST_ROOT MEMORY_PLUGIN SERVICE_ROOT DIST152')
assert(vm.SourceTextModule, 'Use Node 24 with --experimental-vm-modules')
const [patch,host,brain,service,dist] = args.map(s => realpathSync(s))
function file(dir, name) {
  assert(/^[A-Za-z0-9_./-]+$/.test(name) && !name.split('/').some(s => !s || s==='.' || s==='..'))
  const path = join(dir,name)
  const actual = realpathSync(path)
  const rel = relative(dir,actual)
  assert(!rel.startsWith('..'+sep) && !isAbsolute(rel) && actual===path && lstatSync(path).isFile())
  return readFileSync(path)
}
const json = (dir,name) => JSON.parse(file(dir,name).toString().replace(/^\uFEFF/,''))
const manifest = json(patch,'manifest.json')
const groups = [
  ['host/',host, ['gateway-session.js','continuity119.mjs','group-policy123.mjs','group-route123.mjs',
    'rhythm.mjs','semantics116.mjs','media.mjs','perspective120.mjs','gateway-dispatch.js',
    'conversation117.mjs','memoryd-write.js','gateway.js'].map(n=>'lib/'+n)],
  ['brain/plugin-feiyu-memory/',brain,['inject.js']],
  ['service/',service,['tools/mind_reflect.mjs','tools/memoryd/scope.mjs','tools/memoryd/server.mjs',
    'tools/memoryd/qq_memory.mjs','tools/memoryd/ingest.js']]
]
assert.equal(Object.keys(manifest).length,18)
for (const [prefix,dir,names] of groups) for (const name of names) {
  const expected=manifest[prefix+name]?.after
  assert.equal(sha(file(patch,prefix+name)),expected,'patch drift: '+name)
  assert.equal(sha(file(dir,name)),expected,'installed code drift: '+name)
}
const pkg=join(dist,'package')
const hashes=json(dist,'contents.json')
assert.equal(json(pkg,'package.json').version,'1.2.0-dev.152')
assert.equal(json(host,'package.json').version,'0.19.18')
const archive='dsh-agent-soul-1.2.0-dev.152.tgz'
const sum=sha(file(dist,archive))
assert.equal(file(dist,'SHA256SUMS').toString().trim(),sum+'  '+archive)
let compared=0
for (const [name,expected] of Object.entries(hashes)) {
  assert(/^(?:packages\/[a-z0-9-]+\/(?:[a-z0-9-]+\/)?[a-z0-9_-]+\.m?js|docs\/[A-Z_]+\.md|LICENSE|package\.json|client\.js|index\.mjs|cordis\.patch\.yml|(?:dsh\.runtime|soul\.config)\.example\.json)$/.test(name))
  assert.equal(sha(file(pkg,name)),expected,'release drift: '+name)
  if (name.startsWith('packages/')) {
    assert.equal(sha(file(root,name)),expected,'checkout differs from the 152 snapshot: '+name)
    compared++
  }
}
assert.equal(Object.keys(hashes).length,64)
assert.equal(compared,48)
// Static reachability is a dependency signal, never a statement of feature activation.
// External specifiers and dynamic import() are deliberately outside this walk.
function graph(directory,start) {
  const found=new Map([[start,[start]]])
  let edges=0
  for (const [name,chain] of found) {
    const src=file(directory,name).toString('utf8')
    const m=new vm.SourceTextModule(src,{identifier:name})
    for (const spec of m.dependencySpecifiers) {
      if (!spec.startsWith('.')) continue
      const next=posix.join(posix.dirname(name),spec)
      assert(!next.startsWith('../') && /\.m?js$/.test(next))
      edges++
      if (!found.has(next)) found.set(next,[...chain,next])
    }
  }
  return {found,edges}
}
const before=graph(host,'lib/index.js'), after=graph(pkg,'index.mjs')
const outside=Object.keys(hashes).filter(k=>k.startsWith('packages/') && !after.found.has(k)).sort()
const pick=(g,names)=>names.map(name=>g.found.get(name)??[name,'no static path'])
const result={
  installedPatchMatches:18,packageFiles:64,checkoutModules:compared,archiveSha256:sum,
  host:{files:before.found.size,localImports:before.edges,
    examples:pick(before,['lib/gateway.js','lib/group-route123.mjs','lib/discovery122.mjs','lib/life.js','lib/weekly.js','lib/voice.js'])},
  dsh:{filesIncludingEntry:after.found.size,localImports:after.edges,packagedOutsideEntryGraph:outside,
    examples:pick(after,['packages/channels/onebot-qq/server.mjs','packages/initiative/scheduler.mjs',
      'packages/core-memoryd/owner-store.mjs','packages/channels/archive/index.mjs'])}
}
console.log(JSON.stringify(result,null,2))
