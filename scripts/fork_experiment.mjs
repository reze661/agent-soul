// Local synthetic replay. Only the two 191 invitations reach the provider.
import childProcess from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { START, page188, seed188 } from '../packages/autonomy/curiosity-cards.mjs'
import { page189 } from '../packages/autonomy/recall.mjs'
import { alleyPage } from '../packages/autonomy/alley.mjs'
import { history189 } from './recall_histories.mjs'

const script = fileURLToPath(import.meta.url)
const prefix = 'soul-fork-'
const hour = 3_600_000
const D = 24*hour + 600_000
const T = 24*hour + 1_200_000
const schedule = {
  morning:[1000], afternoon:[4*hour,188], evening:[11*hour,188], free:[24*hour,189],
  notice:[D,190], move:[D+2,190], ending:[D+4,190], pick:[T,191], seen:[T+2,191]
}

// Reopen the same temporary space in a fresh process for every operation.
// Only a finish worker receives stdin, containing one ticket and one raw reply.
async function worker(op) {
  if (!basename(process.cwd()).startsWith(prefix)) throw Error('expected temporary experiment directory')
  const { createSpace, openSpace } = await import('../packages/autonomy/space.mjs')
  const { parse188 } = await import('../packages/autonomy/curiosity.mjs')
  const config = {directory:join(process.cwd(),'space'), soulId:'synthetic-fork191'}
  const space = op === 'morning-prepare' ? createSpace({...config,now:START}) : openSpace(config)
  try {
    if (op === 'start') return space.start191('baseline',START+1002)
    if (op === 'audit') {
      const at = START+T+4
      return {state:space.state188(at), personal:space.state190(at), current:space.state191(at),
        asked:space.preview188(true,at), unasked:space.preview188(false,at)}
    }
    const [phase,action] = op.split('-')
    if (!Object.hasOwn(schedule,phase) || op !== phase+'-'+action) throw Error('unexpected phase')
    const [offset,version] = schedule[phase]
    const now = START+offset
    if (action === 'prepare') return phase === 'morning' ? seed188(space,4) : space['prepare'+version](now)
    if (action !== 'finish') throw Error('unexpected operation')
    const {token,reply} = JSON.parse(readFileSync(0,'utf8'))
    if (phase === 'morning') return space.finishInquiry(token,parse188(reply),now+1)
    return space['finish'+version](token,reply,now+1)
  } finally { space.close() }
}

const example = {notice:'{"line":"合成甲"}',move:'{"id":"next"}',ending:'{"line":"合成乙"}'}
const fixture = request => request.phase === 'pick' ? '{"id":"u"}' : '{"line":""}'

export async function run191(options = {}) {
  const {visible = 'both',reverse = false,onProcess} = options
  const prior = Object.hasOwn(options,'prior') ? options.prior : example
  const scripted = !Object.hasOwn(options,'provider')
  const provider = scripted ? fixture : options.provider
  if (!prior || typeof prior !== 'object' || Array.isArray(prior) || Object.keys(prior).length !== 3 ||
      !['notice','move','ending'].every(key => Object.hasOwn(prior,key) && typeof prior[key] === 'string') ||
      !['both','first','last','neither'].includes(visible) || typeof reverse !== 'boolean' ||
      typeof provider !== 'function' || (onProcess !== undefined && typeof onProcess !== 'function'))
    throw Error('invalid experiment options')

  const replay = {...history189('lamp'),free:'{"id":"alley"}',...prior}
  const pages = {afternoon:page188(JSON.parse(replay.afternoon).id,'baseline',true),
    free:page189('alley'), move:alleyPage('next')}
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
  function prepare(phase) {
    const work = run(phase+'-prepare')
    if (work.status !== 'issued' || (phase !== 'morning' && work.request.phase !== phase))
      throw Error('could not prepare '+phase)
    return work
  }
  try {
    for (const phase of ['morning','afternoon','evening','free','notice','move','ending']) {
      const {token} = prepare(phase)
      const result = run(phase+'-finish',{token,reply:replay[phase]})
      const expected = phase === 'morning' ? ['asked'] : phase === 'evening' ? ['noted'] :
        pages[phase] ? ['read'] : ['kept','blank']
      if (!expected.includes(result.status) || (pages[phase] && !isDeepStrictEqual(result.page,pages[phase])))
        throw Error('could not reconstruct '+phase)
      if (phase === 'morning' && run('start').status !== 'ready') throw Error('could not start experiment')
    }
    for (const phase of ['pick','seen']) {
      const {token,request} = prepare(phase)
      if (phase === 'pick') {
        if (visible === 'last' || visible === 'neither') request.lines[0] = ''
        if (visible === 'first' || visible === 'neither') request.lines[1] = ''
        if (reverse) request.options.reverse()
      }
      const value = await provider(structuredClone(request))
      const reply = typeof value === 'string' ? value : null
      const result = run(phase+'-finish',{token,reply})
      turns.push({request,reply,result})
      if (result.status !== 'read') break
    }
    return {visible,reverse,mode:scripted ? 'offline-stub' : 'provider',turns,...run('audit')}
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
    if (args.length) throw Error('Usage: node scripts/fork_experiment.mjs')
    process.stdout.write(JSON.stringify(await run191(),null,2)+'\n')
  }
}
