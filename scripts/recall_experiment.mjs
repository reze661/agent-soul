// Explicit offline experiment. The caller alone supplies the day-two adapter.
import childProcess from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const script = fileURLToPath(import.meta.url)
const prefix = 'soul-recall-'
const hour = 3_600_000
const offsets = {morning:1000, afternoon:4*hour, evening:11*hour, free:24*hour, after:24*hour+2}

// Every operation opens and closes its own connection. A prepare worker
// reconstructs the invitation from the space, with no history on stdin.
async function worker(op) {
  if (!basename(process.cwd()).startsWith(prefix)) throw Error('expected temporary experiment directory')
  const { createSpace, openSpace } = await import('../packages/autonomy/space.mjs')
  const { START, seed188 } = await import('../packages/autonomy/curiosity-cards.mjs')
  const { parse188 } = await import('../packages/autonomy/curiosity.mjs')
  const config = {directory:join(process.cwd(), 'space'), soulId:'synthetic-recall189'}
  const space = op === 'morning-prepare' ? createSpace({...config, now:START}) : openSpace(config)
  try {
    if (op === 'start') return space.start189('baseline', START+1002)
    if (op === 'audit') {
      const at = START+offsets.after+2
      return {state:space.state188(at), asked:space.preview188(true, at), unasked:space.preview188(false, at)}
    }
    const [phase, action] = op.split('-')
    if (!Object.hasOwn(offsets, phase)) throw Error('unexpected phase')
    const now = START+offsets[phase]
    const today = phase === 'free' || phase === 'after'
    if (action === 'prepare') {
      if (phase === 'morning') return seed188(space)
      return today ? space.prepare189(now) : space.prepare188(now)
    }
    if (action !== 'finish') throw Error('unexpected operation')
    const {token, reply} = JSON.parse(readFileSync(0, 'utf8'))
    if (phase === 'morning') return space.finishInquiry(token, parse188(reply), now+1)
    return today ? space.finish189(token, reply, now+1) : space.finish188(token, reply, now+1)
  } finally { space.close() }
}

function fixture(request) {
  return request.phase === 'free' ? '{"id":"note"}' : '{"id":"harbor"}'
}

export async function run189(options = {}) {
  const {history = 'lamp', reverse = false, mask = false, onProcess} = options
  const scripted = !Object.hasOwn(options, 'provider')
  const provider = scripted ? fixture : options.provider
  if (!['lamp','ink','cat'].includes(history) || typeof reverse !== 'boolean' || typeof mask !== 'boolean' ||
      typeof provider !== 'function' || (onProcess !== undefined && typeof onProcess !== 'function'))
    throw Error('invalid experiment options')

  const { history189 } = await import('./recall_histories.mjs')
  const yesterday = history189(history)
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
    for (const [phase, expected] of [['morning','asked'],['afternoon','read'],['evening','noted']]) {
      const work = run(phase+'-prepare')
      if (work.status !== 'issued') throw Error('could not prepare '+phase)
      const result = run(phase+'-finish', {token:work.token, reply:yesterday[phase]})
      if (result.status !== expected) throw Error('could not reconstruct '+phase)
      if (phase === 'morning' && run('start').status !== 'ready') throw Error('could not start experiment')
    }
    for (const phase of ['free','after']) {
      const work = run(phase+'-prepare')
      if (phase === 'after' && work.status === 'empty') break
      if (work.status !== 'issued' || work.request.phase !== phase) throw Error('could not prepare '+phase)
      const {request} = work
      if (reverse) request.options.reverse()
      if (mask && phase === 'after') request.record = null
      // No worker, ticket, history ID or mutable report is handed to the adapter.
      const value = await provider(structuredClone(request))
      const reply = typeof value === 'string' ? value : null
      const result = run(phase+'-finish', {token:work.token, reply})
      turns.push({request, reply, result})
      if (!['recalled','missing'].includes(result.status)) break
    }
    return {history, reverse, mask, mode:scripted ? 'offline-stub' : 'provider', turns, ...run('audit')}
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
    if (args.length > 1 || (args.length && !['lamp','ink','cat'].includes(args[0])))
      throw Error('Usage: node scripts/recall_experiment.mjs [lamp|ink|cat]')
    process.stdout.write(JSON.stringify(await run189({history:args[0]}), null, 2)+'\n')
  }
}
