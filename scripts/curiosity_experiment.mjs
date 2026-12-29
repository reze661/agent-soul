// Explicit offline experiment. Only the coordinator calls the local adapter.
import childProcess from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const script = fileURLToPath(import.meta.url)
const prefix = 'soul-curiosity-'
const hour = 3_600_000
const offsets = {morning:1000, afternoon:4*hour, evening:11*hour, tomorrow:24*hour}

// Each invocation opens exactly one connection to the synthetic space. The
// prepare workers get no input, even on the second day. Only start sees a variant.
async function worker(op) {
  if (!basename(process.cwd()).startsWith(prefix)) throw Error('expected temporary experiment directory')
  const { createSpace, openSpace } = await import('../packages/autonomy/space.mjs')
  const { START, seed188 } = await import('../packages/autonomy/curiosity-cards.mjs')
  const { parse188 } = await import('../packages/autonomy/curiosity.mjs')
  const config = {directory:join(process.cwd(), 'space'), soulId:'synthetic-curiosity188'}
  const input = () => JSON.parse(readFileSync(0, 'utf8'))
  const space = op === 'morning-prepare' ? createSpace({...config, now:START}) : openSpace(config)
  try {
    if (op === 'start') return space.start188(input().variant, START+1002)
    if (op === 'audit') {
      const at = START+offsets.tomorrow+2
      return {state:space.state188(at), unasked:space.preview188(false, at), asked:space.preview188(true, at)}
    }
    const [phase, action] = op.split('-')
    if (!Object.hasOwn(offsets, phase)) throw Error('unexpected phase')
    const now = START+offsets[phase]
    if (action === 'prepare') return phase === 'morning' ? seed188(space) : space.prepare188(now)
    if (action !== 'finish') throw Error('unexpected operation')
    const { token, reply } = input()
    return phase === 'morning' ? space.finishInquiry(token, parse188(reply), now+1)
      : space.finish188(token, reply, now+1)
  } finally { space.close() }
}

// A fixed demonstration, including two non-leading shelf entries. The adapter
// never receives a suggested reply, and a failed adapter never falls back here.
function fixture(request) {
  switch (request.phase) {
    case 'morning': {
      const quote = '白灯却一直亮着'
      const {n} = request.records.find(r => r.text.includes(quote))
      return JSON.stringify({decision:'ask', question:'为什么往左挪几步就看不到白灯变暗了？', citations:[{n,quote}]})
    }
    case 'afternoon': return '{"action":"read","id":"b"}'
    case 'evening': return JSON.stringify({action:'note', sharing:'private',
      impression:'我想把当晚的站位和图上的视线比一比。', quote:request.memory.reads[0].text.split('。')[0]})
    case 'tomorrow': return '{"action":"read","id":"j"}'
  }
}

export async function run188(options = {}) {
  const {variant = 'baseline', masked = false, onProcess} = options
  const scripted = !Object.hasOwn(options, 'provider')
  const provider = scripted ? fixture : options.provider
  if (!['baseline','contrast'].includes(variant) || typeof masked !== 'boolean' ||
      typeof provider !== 'function' || (onProcess !== undefined && typeof onProcess !== 'function'))
    throw Error('invalid experiment options')

  const parent = realpathSync(tmpdir())
  const root = mkdtempSync(join(parent, prefix))
  const turns = []
  function run(op, payload) {
    const child = childProcess.spawnSync(process.execPath, ['--no-warnings',script,'--worker',op], {
      cwd:root, env:{}, windowsHide:true, encoding:'utf8', timeout:30_000,
      input:payload === undefined ? undefined : JSON.stringify(payload)
    })
    if (child.error) throw child.error
    if (child.status !== 0) throw Error(op+' failed: '+child.stderr)
    onProcess?.({op, pid:child.pid})
    return JSON.parse(child.stdout)
  }
  try {
    for (const phase of Object.keys(offsets)) {
      const work = run(phase+'-prepare')
      if (work.status === 'empty' && phase !== 'morning') continue
      if (work.status !== 'issued') throw Error('could not prepare '+phase)
      const request = phase === 'morning' ? {phase, ...work.request} : work.request
      if (request.phase !== phase) throw Error('unexpected invitation')
      if (phase === 'tomorrow' && masked) request.memory = null
      // No worker or transaction is kept alive while a recording is pending.
      const value = await provider(structuredClone(request))
      const reply = typeof value === 'string' ? value : null
      const result = run(phase+'-finish', {token:work.token, reply})
      turns.push({request, reply, result})
      if (phase === 'morning') {
        if (result.status !== 'asked') break
        if (run('start', {variant}).status !== 'ready') throw Error('could not start experiment')
      }
    }
    return {variant, masked, mode:scripted ? 'offline-stub' : 'provider', turns, ...run('audit')}
  } finally {
    if (dirname(root) !== parent || realpathSync(root) !== root) throw Error('unexpected experiment directory')
    rmSync(root, {recursive:true, force:true, maxRetries:3})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.length === 2 && args[0] === '--worker') {
    process.stdout.write(JSON.stringify(await worker(args[1])))
  } else {
    if (args.length > 1 || (args.length && !['baseline','contrast'].includes(args[0])))
      throw Error('Usage: node scripts/curiosity_experiment.mjs [baseline|contrast]')
    process.stdout.write(JSON.stringify(await run188({variant:args[0]}), null, 2)+'\n')
  }
}
