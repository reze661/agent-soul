// Finite local demonstrations only. No daemon, external clock or host.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpace, openSpace } from '../packages/autonomy/space.mjs'
import { startClock } from '../packages/autonomy/clock.mjs'
import { history, start } from './autonomy_probe.mjs'

const minute = 60_000, hour = 60 * minute, day = 24 * hour
const evening = start + 2 * hour
const intervalMs = 30 * minute
const morning = evening + 12 * hour
const soulId = 'synthetic-twilight'
const frame = at => ({ origin:'synthetic', revision:1, actor:'self', scope:'self', topic:'cat',
  kind:'sample', depth:'labels', observedAt:at, expiresAt:at+10*day })

export function seed(directory, now) {
  const space = createSpace({ directory, soulId, now })
  try {
    space.configure({ enabled:true, budget:2 }, now)
    for (const [i, row] of history('cat').entries()) {
      space.observe({ ...frame(now), kind:'impression', depth:'reaction', ref:'look-'+i,
        observedAt:now-(start-row.at), value:row.impression }, now)
    }
    space.observe({ ...frame(now), ref:'evening', value:['窗边','纸箱','窗边','窗边'] }, now)
    return space
  } catch (err) {
    space.close()
    throw err
  }
}

export function addMorning(space, now) {
  return space.observe({ ...frame(now), ref:'morning', value:['纸箱','椅背','椅背','窗边'] }, now)
}

function night(root, scenario) {
  const directory = join(root, scenario)
  let space = seed(directory, evening)
  const timeline = []
  function record(at, event) {
    timeline.push({ at, status:event.status, nextAt:event.nextAt ?? null,
      missed:event.missed ?? 0, reviewed:event.reviewed ?? false })
  }
  try {
    const initial = space.schedule({ enabled:true, intervalMs }, evening)
    const wake = at => record(at, space.wake(at,initial.generation))
    wake(evening + intervalMs)
    wake(evening + hour)
    if (scenario === 'paused') record(evening+hour, space.schedule({ enabled:false }, evening+hour))
    space.close()
    space = openSpace({ directory, soulId })
    if (scenario === 'new' || scenario === 'paused') addMorning(space,morning)
    if (scenario === 'withdrawn') space.withdraw('look-1',1,morning)
    if (scenario === 'paused') {
      record(morning, space.schedule({ enabled:true,intervalMs },morning))
      wake(morning) // A callback from before the pause must not take the new slot.
    } else {
      wake(morning)
    }
    const end = morning + intervalMs
    record(end, space.wake(end,space.clockState().generation))
    const view = space.inspect(end)
    const { checks, reviews } = space.clockState()
    space.schedule({enabled:false}, end)
    const result = view.results[0]
    return { scenario, timeline, checks, reviews, questions:view.questions.length,
      results:view.results.length, spent:view.spent,
      ...(result ? { before:result.before, after:result.after } : {}) }
  } finally { space.close() }
}

// Short real timer run. No busy wait, shell service or wall-clock changes.
// Inject the second sample only after one completely quiet interval.
export async function live(directory) {
  const initial = Date.now()
  const space = seed(directory,initial)
  const events = []
  let timer, watchdog
  try {
    space.schedule({enabled:true,intervalMs:200},initial)
    await new Promise((resolveRun,reject) => {
      watchdog = setTimeout(() => reject(Error('timer did not settle')), 10_000)
      timer = startClock(space, {
        onTick(event) {
          events.push({ status:event.status, reviewed:event.reviewed, elapsedMs:Date.now()-initial })
          if (events.length === 2) addMorning(space,Date.now())
          if (events.length === 3) {
            timer.stop()
            resolveRun()
          }
        },
        onError:reject
      })
    })
    const { checks, reviews } = space.clockState()
    const { spent, results } = space.inspect(Date.now())
    space.schedule({enabled:false},Date.now())
    return { events, checks, reviews, spent, results:results.length,
      stopped:!timer.active && space.clockState().status === 'off' }
  } finally {
    clearTimeout(watchdog)
    timer?.stop()
    space.close()
  }
}

export async function demonstrate(root) {
  const nights = ['new','unchanged','paused','withdrawn'].map(scenario => night(root,scenario))
  return { synthetic:true, intervalMs, nights, live:await live(join(root,'live')) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(),'soul-clock-'))
  if (process.argv[2]) mkdirSync(root)
  const report = await demonstrate(root)
  const output = join(root,'clock-report.json')
  writeFileSync(output, JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  for (const night of report.nights)
    console.log(night.scenario,night.timeline.map(row=>row.status).join(' → '),'spent='+night.spent)
  console.log('live',report.live.events.map(row=>row.status).join(' → '),'stopped='+report.live.stopped)
  console.log(output)
}
