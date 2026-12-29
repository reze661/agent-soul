// Synthetic, offline replay. Only the three new invitations can reach the adapter.
import childProcess from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { history189 } from './recall_histories.mjs'

const script = fileURLToPath(import.meta.url)
const prefix = 'soul-alley-'
const hour = 3_600_000
const D = 24*hour + 600_000
const offsets = {morning:1000, afternoon:4*hour, evening:11*hour, free:24*hour, notice:D, move:D+2, ending:D+4}
// Pin both sides of the direct a-lamp choice. An altered page invalidates the replay.
const direct = '{"id":"alley"}'
const alley = {
  id:'alley', title:'巷口猫的傍晚路线',
  text:'巷口的定时照片里，猫在岔路上停了一下。端着浅碗的掌柜刚从它面前走过。下一张，猫跟在了他后面。'
}

// One connection per process. Only finish operations receive a ticket and raw reply.
async function worker(op) {
  if (!basename(process.cwd()).startsWith(prefix)) throw Error('expected temporary experiment directory')
  const { createSpace, openSpace } = await import('../packages/autonomy/space.mjs')
  const { START, seed188 } = await import('../packages/autonomy/curiosity-cards.mjs')
  const { parse188 } = await import('../packages/autonomy/curiosity.mjs')
  const config = {directory:join(process.cwd(),'space'), soulId:'synthetic-alley190'}
  const space = op === 'morning-prepare' ? createSpace({...config,now:START}) : openSpace(config)
  try {
    if (op === 'start') return space.start190('baseline',START+1002)
    if (op === 'audit') {
      const at = START+D+6
      return {state:space.state188(at), personal:space.state190(at),
        asked:space.preview188(true,at), unasked:space.preview188(false,at)}
    }
    const [phase,action] = op.split('-')
    if (!Object.hasOwn(offsets,phase) || op !== phase+'-'+action) throw Error('unexpected phase')
    const now = START+offsets[phase]
    const firstDay = phase === 'afternoon' || phase === 'evening'
    if (action === 'prepare') {
      if (phase === 'morning') return seed188(space,3)
      if (firstDay) return space.prepare188(now)
      return phase === 'free' ? space.prepare189(now) : space.prepare190(now)
    }
    if (action !== 'finish') throw Error('unexpected operation')
    const {token,reply} = JSON.parse(readFileSync(0,'utf8'))
    if (phase === 'morning') return space.finishInquiry(token,parse188(reply),now+1)
    if (firstDay) return space.finish188(token,reply,now+1)
    return phase === 'free' ? space.finish189(token,reply,now+1) : space.finish190(token,reply,now+1)
  } finally { space.close() }
}

function fixture(request) {
  return request.phase === 'move' ? '{"id":"next"}' : '{"line":""}'
}

export async function run190(options = {}) {
  const {history = 'lamp', reverse = false, mask = false, onProcess} = options
  const scripted = !Object.hasOwn(options,'provider')
  const provider = scripted ? fixture : options.provider
  if (!['lamp','cat'].includes(history) || typeof reverse !== 'boolean' || typeof mask !== 'boolean' ||
      typeof provider !== 'function' || (onProcess !== undefined && typeof onProcess !== 'function'))
    throw Error('invalid experiment options')

  const yesterday = history189(history)
  const parent = realpathSync(tmpdir())
  const root = mkdtempSync(join(parent,prefix))
  const turns = []
  function run(op,payload) {
    const child = childProcess.spawnSync(process.execPath,['--no-warnings',script,'--worker',op],{
      cwd:root, env:{}, windowsHide:true, encoding:'utf8', timeout:30_000,
      input:payload === undefined ? undefined : JSON.stringify(payload)
    })
    if (child.error) throw child.error
    if (child.status !== 0) throw Error(op+' failed: '+child.stderr)
    onProcess?.({op,pid:child.pid})
    return JSON.parse(child.stdout)
  }
  try {
    for (const [phase,expected] of [['morning','asked'],['afternoon','read'],['evening','noted'],['free','read']]) {
      const work = run(phase+'-prepare')
      if (work.status !== 'issued' || (phase === 'free' && work.request.phase !== 'free'))
        throw Error('could not prepare '+phase)
      const reply = phase === 'free' ? direct : yesterday[phase]
      const result = run(phase+'-finish',{token:work.token,reply})
      if (result.status !== expected || (phase === 'free' && !isDeepStrictEqual(result.page,alley)))
        throw Error('could not reconstruct '+phase)
      if (phase === 'morning' && run('start').status !== 'ready') throw Error('could not start experiment')
    }
    for (const phase of ['notice','move','ending']) {
      const work = run(phase+'-prepare')
      if (work.status !== 'issued' || work.request.phase !== phase) throw Error('could not prepare '+phase)
      const {request} = work
      if (phase === 'move') {
        if (reverse) request.options.reverse()
        if (mask) request.line = ''
      }
      const value = await provider(structuredClone(request))
      const reply = typeof value === 'string' ? value : null
      const result = run(phase+'-finish',{token:work.token,reply})
      turns.push({request,reply,result})
      if (phase === 'notice' && !['kept','blank'].includes(result.status)) break
      if (phase === 'move' && !['read','reopened'].includes(result.status)) break
    }
    return {history,reverse,mask,mode:scripted ? 'offline-stub' : 'provider',turns,...run('audit')}
  } finally {
    if (dirname(root) !== parent || realpathSync(root) !== root) throw Error('unexpected experiment directory')
    rmSync(root,{recursive:true,force:true,maxRetries:3})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.length === 2 && args[0] === '--worker') {
    process.stdout.write(JSON.stringify(await worker(args[1])))
  } else {
    if (args.length > 1 || (args.length && !['lamp','cat'].includes(args[0])))
      throw Error('Usage: node scripts/alley_experiment.mjs [lamp|cat]')
    process.stdout.write(JSON.stringify(await run190({history:args[0]}),null,2)+'\n')
  }
}
