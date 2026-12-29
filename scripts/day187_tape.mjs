// Record synthetic local proposals one at a time or replay a sealed sequence.
// No endpoint or credentials. This tool must be run explicitly, outside daily use.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { runDay187 } from '../packages/autonomy/day187.mjs'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const save = (file, data) => {
  assert(!existsSync(file), 'refusing to replace a recorded turn')
  writeFileSync(file + '.tmp', JSON.stringify(data, null, 2) + '\n', {flag:'wx'})
  renameSync(file + '.tmp', file)
}

// Host errors may be deliberately collapsed to a safe status. Keep an independent
// error for this harness so that a request mismatch can never pass as a timeout.
export async function replayDay(tape) {
  const {variant, turns, output} = tape
  assert(['baseline','contrast'].includes(variant))
  let index = 0, mismatch = false
  const actual = await runDay187({variant, provider: async request => {
    const turn = turns[index++]
    if (!turn || !isDeepStrictEqual(request, turn.request)) {
      mismatch = true
      throw Error('different provider request')
    }
    return turn.reply
  }})
  assert(!mismatch, 'different provider request')
  assert.equal(index, turns.length, 'unused or missing replies')
  assert.deepEqual(actual, output, 'different day result')
  return actual
}

async function record(dir, variant) {
  const subdir = join(dir, variant)
  mkdirSync(subdir)
  const turns = []
  let failure
  const output = await runDay187({variant, timeoutMs: 600000, provider: async (request, signal) => {
    try {
      const name = join(subdir, String(turns.length+1))
      save(name + '.request.json', request)
      const inbox = name + '.reply.json'
      const until = Date.now() + 590000
      while (!existsSync(inbox)) {
        if (Date.now() >= until) throw Error('no recorded reply')
        await wait(200, null, {signal})
      }
      const reply = readFileSync(inbox, 'utf8').trim()
      turns.push({request:structuredClone(request), reply})
      return reply
    } catch (error) { failure = error; throw error }
  }})
  if (failure) throw failure
  assert(turns.length > 0)
  const tape = {format:1, variant, turns, output}
  save(join(subdir, 'tape.json'), tape)
  await replayDay(tape)
  console.log(variant, turns.length, 'turns recorded and replayed')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, directory] = process.argv.slice(2)
  assert(directory && ['--record','--replay'].includes(mode),
    'use --record NEW_DIRECTORY or --replay EXISTING_DIRECTORY')
  const dir = resolve(directory)
  const names = ['baseline','contrast']
  if (mode === '--record') {
    mkdirSync(dir)
    await Promise.all(names.map(variant => record(dir,variant)))
  } else {
    const tapes = names.map(name => read(join(dir,name,'tape.json')))
    for (const [index,tape] of tapes.entries()) {
      assert.equal(tape.variant,names[index])
      await replayDay(tape)
      console.log(tape.variant,tape.turns.length,'requests and results matched')
    }
    assert.deepEqual(tapes[0].turns[0],tapes[1].turns[0])
    console.log('Same initial request and decision')
  }
}
