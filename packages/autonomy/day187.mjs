// A single simulated day in a disposable SQLite space. Only the supplied
// provider sees requests. No adapter, user profile, account or delivery path.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { types } from 'node:util'
import { createSpace, openSpace } from './space.mjs'
import { observation, repeatedLabel } from './choice.mjs'
import { DAY187_INSTRUCTIONS, validateDayChoice } from './day187-choice.mjs'

const hour = 3_600_000
const morning = Date.parse('2026-05-08T09:00:00+08:00')
const times = ['09:00', '13:00', '18:00']
const topics = ['cat', 'art']
const impressions = {
  cat: ['小猫伸爪好可爱', '猫咪趴在窗边真有趣', '我喜欢猫爪的小动作', '小猫钻进纸箱真好玩'],
  art: ['我喜欢这组配色', '傍晚的光影很美', '画面上的色调好看', '这幅画的构图很有趣']
}
// Both shelves are fixed in advance. Reveal the first set at choice time.
// Admit just the selected pair to 185's scheduler, never both shelves.
const shelf = {
  cat: [
    [['纸箱','窗边','纸箱','纸箱'], ['纸箱','花架','纸箱','窗边']],
    [['靠垫','地毯','靠垫','窗边'], ['窗边','靠垫','花架','窗边']],
    [['窗台','窗台','纸箱','窗台'], ['窗台','地毯','窗台','窗台']]
  ],
  art: [
    [['橙','蓝','橙','灰'], ['橙','米白','橙','橙']],
    [['紫','暗红','紫','紫'], ['紫','蓝','灰','紫']],
    [['青','青','靛','灰'], ['白','蓝','灰','靛']]
  ]
}
const contrast = {cat:['靠垫','花架','地毯','窗边'], art:['黄','米白','蓝','灰']}

function expect(item, status) {
  if (item.status !== status) throw Error('day187 expected ' + status + ', got ' + item.status)
  return item
}

function input(topic, ref, value, observedAt) {
  const sample = Array.isArray(value)
  return { origin:'synthetic', scope:'self', actor:'self', topic, ref, revision:1, observedAt,
    expiresAt:morning + 24*hour, kind:sample ? 'sample' : 'impression',
    depth:sample ? 'labels' : 'reaction', value }
}

function initialize(binding, budget, paused, dropped) {
  const now = morning - 1000
  const space = createSpace({...binding, now})
  try {
    expect(space.configure({enabled:true, budget}, now), 'enabled')
    for (const topic of topics) {
      // Fixed strong synthetic interests. Even a prior miss leaves enough
      // interest for the same activity. These are not provider responses.
      for (const [i, text] of impressions[topic].entries()) {
        const at = morning - [73,49,25,1][i]*hour
        expect(space.observe(input(topic, 'seed-'+topic+'-'+i, text, at), now), 'observed')
      }
      if (paused.includes(topic) || dropped.includes(topic)) {
        const drop = dropped.includes(topic)
        expect(space.decideIntent({topic, mode:drop ? 'drop' : 'pause',
          until:drop ? null : morning+12*hour}, now), 'recorded')
      }
    }
    expect(space.scheduleIdle({enabled:true, intervalMs:1000}, now), 'scheduled')
  } finally { space.close() }
}

function offer(activity, step) {
  const first = shelf[activity][step-1][0]
  return {activity, focus:repeatedLabel({content:JSON.stringify(first)}), first}
}

// Count only receipts that can still be joined to both live source revisions.
// No question IDs, lease tokens, paths or provider-generated text in the diary.
function live(view, entry) {
  const r = entry.result
  const question = view.questions.find(q => q.state === 'done' && q.topic === r.activity &&
    r.sources.every(s => q.evidence.includes(s.ref)))
  const row = view.results.find(item => item.question === question?.id)
  return row && row.before === r.before && row.after === r.after &&
    r.sources.every(source => view.observations.some(o => o.ref === source.ref &&
      o.revision === source.revision && o.fingerprint === source.fingerprint))
}

function perform(space, step, activity, now, variant, missing) {
  const {first, focus} = offer(activity, step)
  const second = variant === 'contrast' && step === 1 ? contrast[activity] : shelf[activity][step-1][1]
  const before = space.inspect(now).spent
  const samples = missing ? [first] : [first, second]
  const sources = samples.map((labels, i) => {
    const record = input(activity, 'day-'+step+'-'+activity+'-'+(i+1), labels, now-1+i)
    expect(space.observe(record, now), 'observed')
    const {ref, revision, fingerprint} = observation(record, now)
    return {ref, revision, labels:[...labels], fingerprint}
  })
  const tick = space.wake(now, space.clockState().generation)
  const view = expect(space.inspect(now), 'ready')
  if (tick.status !== 'done') {
    if (view.spent !== before) throw Error('unsettled work charged')
    for (const source of sources) expect(space.withdraw(source.ref, source.revision, now), 'withdrawn')
    return {status:tick.status === 'rest' ? 'scheduler-declined' : tick.status}
  }
  const row = view.results.find(r => r.verified === now)
  if (!row || view.spent !== before+1) throw Error('missing day187 settlement')
  const {before:count, after, repeated} = row
  const result = {activity, focus, before:count, after, repeated, sources}
  if (!live(view, {result})) throw Error('day187 evidence mismatch')
  return {status:'done', result}
}

async function ask(provider, request, timeoutMs) {
  const controller = new AbortController()
  const expired = Symbol()
  const cutoff = performance.now() + timeoutMs
  const timeout = () => {
    controller.abort()
    return {status:'timeout'}
  }
  let timer
  try {
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => { resolve(expired); controller.abort() }, timeoutMs)
    })
    const output = provider(structuredClone(request), controller.signal)
    // Only await native promises. A data object must not get a chance to
    // execute its own then getter before the validator inspects it.
    const reply = types.isPromise(output) ? await Promise.race([deadline, output]) : output
    // A provider can block the event loop. A delayed timer cannot make an
    // already-late response timely, even if the response won Promise.race.
    if (reply === expired || performance.now() >= cutoff) return timeout()
    const decision = validateDayChoice(reply, request)
    return performance.now() >= cutoff ? timeout() : decision
  } catch { return performance.now() >= cutoff ? timeout() : {status:'failed'} }
  finally { clearTimeout(timer) }
}

async function turn(space, diary, step, now, variant, missing, invoke) {
  const time = times[step-1]
  const view = expect(space.inspect(now), 'ready')
  const remaining = view.budget - view.spent
  const available = topics.filter(topic => space.readIntent(topic, now).status === 'open')
  if (!remaining || !available.length)
    return {step, time, status:remaining ? 'blocked' : 'budget', activity:null}
  const selected = await invoke({phase:'choose', step, time, options:[...available,'rest'],
    offers:available.map(t => offer(t, step)), history:diary, remaining})
  if (selected.status !== 'accepted') return {step, time, status:selected.status, activity:null}
  const {activity} = selected.choice
  if (activity === 'rest') return {step, time, status:'rest', activity}
  const work = perform(space, step, activity, now, variant, missing)
  const entry = {step, time, activity, ...work}
  if (work.status === 'done') {
    entry.reflection = await invoke({phase:'reflect', step, time, result:work.result})
  }
  return entry
}

function presence(space, soulId, availability, now) {
  expect(space.setWindow({enabled:true, limit:0}, now), 'enabled')
  if (availability !== 'unknown') {
    const windowId = 'window-day'
    const {generation} = expect(space.shareWindow({origin:'synthetic', soulId, windowId, revision:1,
      scope:'busy', since:now, until:now+60_000}, now), 'shared')
    expect(space.observeWindow({origin:'synthetic', windowId, generation, availability, observedAt:now}, now), 'observed')
  }
  return space.windowPresence(now).availability
}

function visible(diary, view) {
  return diary.filter(e => e.status === 'done' && e.reflection.status === 'accepted' &&
    e.reflection.choice.sharing === 'asked' && live(view, e))
    .map(({step, time, result}) => ({step, time, result}))
}

async function share(space, diary, asked, free, now, invoke) {
  if (!asked || !free) return {status:'silent', reason:asked ? 'unavailable' : 'unasked'}
  const entries = visible(diary, space.inspect(now))
  if (!entries.length) return {status:'silent', reason:'no-entries'}
  const allowed = entries.map(e => e.step)
  const reply = await invoke({phase:'share', allowed, entries})
  if (reply.status !== 'accepted') return reply
  if (!reply.choice.entries.length) return {status:'silent', reason:'declined'}
  const current = visible(diary, space.inspect(now))
  if (space.windowPresence(now).availability !== 'free' ||
      JSON.stringify(entries) !== JSON.stringify(current)) return {status:'silent', reason:'stale'}
  return {status:'preview', entries:current.filter(e => reply.choice.entries.includes(e.step))}
}

// Deliberately scripted demonstration. This is not an independent decision maker.
export function day187Stub(request) {
  if (request.phase === 'share') return {entries:request.allowed}
  if (request.phase === 'reflect') return {
    next:request.step >= 2 ? 'rest' : request.result.repeated ? 'again' : 'switch',
    sharing:request.result.repeated ? 'asked' : 'private'
  }
  const prior = request.history.at(-1)
  const next = prior?.reflection?.choice?.next
  const target = next === 'rest' ? 'rest' : next === 'switch'
    ? topics.find(t => t !== prior.activity) : prior?.activity
  return {activity:request.options.includes(target) ? target : request.options[0]}
}

export async function runDay187(options = {}) {
  const {budget=3, asked=true, availability='free', variant='baseline', timeoutMs=30_000} = options
  const explicit = Object.hasOwn(options, 'provider')
  const provider = explicit ? options.provider : day187Stub
  // A stateful daytime adapter may still remember private work. A caller can
  // route the share request to a fresh context that never saw the diary.
  const separate = Object.hasOwn(options, 'shareProvider')
  const shareProvider = separate ? options.shareProvider : provider
  if (typeof provider !== 'function' || typeof asked !== 'boolean' ||
      (separate && (!explicit || typeof shareProvider !== 'function')) ||
      !Number.isSafeInteger(budget) || budget < 0 || budget > 1000 ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600_000 ||
      !['free','busy','unknown'].includes(availability) || !['baseline','contrast'].includes(variant))
    throw Error('invalid day187 options')
  function list(key, allowed) {
    const values = Object.hasOwn(options, key) ? options[key] : []
    if (!Array.isArray(values) || values.length > allowed.length ||
        !Array.from(values).every(v => allowed.includes(v)) || new Set(values).size !== values.length)
      throw Error('invalid day187 ' + key)
    return [...values]
  }
  const paused = list('paused', topics), dropped = list('dropped', topics)
  if (paused.some(t => dropped.includes(t))) throw Error('contradictory holds')
  const withdraw = list('withdraw', [1,2,3]), missing = list('missing', [1,2,3])
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'soul-day187-'))
  const binding = {directory:join(root, 'space'), soulId:'synthetic-day187'}
  const diary = []
  const invoke = request => ask(request.phase === 'share' ? shareProvider : provider,
    {...request, instructions:DAY187_INSTRUCTIONS}, timeoutMs)
  try {
    initialize(binding, budget, paused, dropped)
    for (const [i, offset] of [0,4,9].entries()) {
      const space = openSpace(binding)
      try {
        diary.push(await turn(space, diary, i+1, morning+offset*hour, variant, missing.includes(i+1), invoke))
      } finally { space.close() }
    }
    const space = openSpace(binding)
    try {
      const now = morning + 11*hour
      for (const step of withdraw) {
        const entry = diary[step-1]
        if (entry.status !== 'done') continue
        const source = entry.result.sources[1]
        expect(space.withdraw(source.ref, source.revision, now), 'withdrawn')
        if (live(space.inspect(now), entry)) throw Error('day187 withdrawal failed')
        diary[step-1] = {step, time:entry.time, status:'withdrawn'}
      }
      const free = presence(space, binding.soulId, availability, now) === 'free'
      const sharing = await share(space, diary, asked, free, now, invoke)
      const {spent, results} = expect(space.inspect(now), 'ready')
      if (results.length !== diary.filter(e => e.status === 'done').length ||
          spent !== diary.filter(e => ['done','withdrawn'].includes(e.status)).length)
        throw Error('day187 ledger mismatch')
      return {mode:explicit ? 'explicit-provider' : 'offline-stub', variant, synthetic:true,
        asked, availability, paused, dropped, withdraw, missing, budget, spent, remaining:budget-spent,
        diary, sharing}
    } finally { space.close() }
  } finally { rmSync(root, {recursive:true, force:true}) }
}
