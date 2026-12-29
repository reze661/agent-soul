import assert from 'node:assert/strict'
import { createLife, commandLife, advanceLife, viewLife } from '../packages/autonomy/life192.mjs'
import { page188 } from '../packages/autonomy/curiosity-cards.mjs'
import { page189 } from '../packages/autonomy/recall.mjs'
import { alleyPage } from '../packages/autonomy/alley.mjs'
import { forkPage } from '../packages/autonomy/fork.mjs'

const topics = ['cat', 'art', 'harbor']
const t = 1760000000000
const normal = 300000, quick = 15000
const start = (s, at = t) => commandLife(s, {type:'start'}, at)
const pause = (s, at) => commandLife(s, {type:'pause'}, at)
const pace = (s, value, at) => commandLife(s, {type:'pace', value}, at)
const access = (s, topic, enabled, at = s.lastAt ?? t) =>
  commandLife(s, {type:'access', topic, enabled}, at)
const reload = s => JSON.parse(JSON.stringify(s))
const tick = s => advanceLife(s, s.nextAt)
const keys = (o, names) => assert.deepEqual(Object.keys(o).sort(), names.split(' ').sort())
const publicText = s => assert.ok(typeof s === 'string' && s.trim() && !/[<>]/.test(s))
function freeze(o) {
  if (o && typeof o === 'object') {
    for (const x of Object.values(o)) freeze(x)
    Object.freeze(o)
  }
  return o
}

const initial = freeze(createLife(t))
const base = viewLife(initial)
keys(base, 'v running pace nextAt startedAt energy access events pending interests')
keys(base.access, topics.join(' '))
keys(base.interests, topics.join(' '))
assert.deepEqual(base, reload(base))
assert.deepEqual(base.events, [])
assert.equal(base.running, false)
assert.equal(base.v, 1)
assert.equal(base.pace, 'normal')
assert.equal(base.nextAt, null)
assert.equal(base.pending, null)
assert.equal(base.startedAt, null)
assert.deepEqual(advanceLife(initial, t + normal), initial)
const one = freeze(start(initial))
assert.deepEqual(viewLife(initial), base)
assert.equal(viewLife(one).startedAt, t)
assert.equal(viewLife(one).nextAt, t + normal)
assert.equal(viewLife(one).events[0].kind, 'read')
assert.equal(viewLife(one).events[0].at, t)
assert.equal(viewLife(one).pending.topic, viewLife(one).events[0].topic)
assert.deepEqual(advanceLife(one, t + normal - 1), one)
assert.deepEqual(start(one, t + normal), one)
assert.deepEqual(pace(one, 'normal', t + normal), one)
const two = freeze(tick(one))
assert.deepEqual(advanceLife(reload(two), t + normal), two)
assert.equal(viewLife(two).events.length, 2)
assert.equal(viewLife(two).events[1].kind, 'compare')
assert.deepEqual(viewLife(two).events[1].sources[0], viewLife(one).events[0].sources[0])
assert.ok(viewLife(two).events[1].reason.includes(viewLife(one).pending.title))
const three = freeze(tick(two))
assert.equal(viewLife(three).events.at(-1).kind, 'make')
assert.deepEqual(viewLife(three).events.at(-1).sources, viewLife(two).events.at(-1).sources)
assert.equal(viewLife(three).pending, null)
assert.notEqual(viewLife(three).interests.cat, viewLife(two).interests.cat)
assert.ok(viewLife(three).energy < viewLife(one).energy)
const late = t + 100 * normal + 111
const woke = advanceLife(reload(one), late)
assert.equal(woke.nextAt, late + normal)
assert.deepEqual(viewLife(woke).events.map(e => e.at), [t, late])
assert.deepEqual(advanceLife(reload(woke), late), woke)
assert.deepEqual(advanceLife(woke, t), woke)
const paused = freeze(pause(one, one.nextAt))
assert.equal(paused.running, false)
assert.equal(paused.nextAt, null)
assert.deepEqual(viewLife(paused).events, viewLife(one).events)
assert.deepEqual(advanceLife(paused, late), paused)
const resumed = start(reload(paused), late)
assert.deepEqual(viewLife(resumed).events, viewLife(paused).events)
assert.equal(resumed.nextAt, late + normal)
assert.equal(resumed.startedAt, t)
assert.equal(tick(resumed).events.length, 2)
const fast = pace(one, 'quick', t + 109)
assert.equal(fast.nextAt, t + 109 + quick)
assert.equal(pace(fast, 'normal', t + 110).nextAt, t + 110 + normal)
assert.equal(pace(paused, 'quick', late).nextAt, null)
assert.equal(start(pace(initial, 'quick', t)).nextAt, t + quick)
const epoch = start(createLife(0), 0)
assert.equal(epoch.startedAt, 0)
assert.equal(start(pause(epoch, 0), 0).events.length, 1)
assert.equal(tick(epoch).startedAt, 0)

for (const now of [null, false, -1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER, '1']) {
  assert.throws(() => createLife(now), TypeError)
  assert.throws(() => advanceLife(one, now), TypeError)
  assert.throws(() => start(initial, now), TypeError)
}
for (const action of [
  null, true, undefined, 1, 'start', [], {}, {type:'missing'}, {type:['start']},
  {type:'pause', value:true}, {type:'start', extra:undefined},
  {type:'pace'}, {type:'pace', value:'Quick'}, {type:'pace', value:15},
  {type:'pace', value:'normal', topic:'cat'},
  {type:'access', topic:'cat'}, {type:'access', topic:'cat', enabled:0},
  {type:'access', topic:'art', enabled:'false'}, {type:'access', topic:'__proto__', enabled:true},
  {type:'access', topic:'toString', enabled:true}, {type:'access', topic:'harbor', enabled:true, extra:1},
  Object.create({type:'pause'}), {type:'start', [Symbol('hidden')]:true},
  Object.defineProperty({type:'start'}, 'extra', {value:1}),
  Object.defineProperty({}, 'type', {get() { throw new Error('must not read getters') }})
]) assert.throws(() => commandLife(one, action, t), TypeError)
for (const broken of [null, {}, {v:1}, {...one, v:2}, {...one, energy:150}, {...one, nextAt:null},
  {...one, events:[{...one.events[0], topic:'unknown'}]}, {...one, tracks:{}}, {...one, access:{}}]) {
  assert.throws(() => viewLife(broken))
  assert.throws(() => advanceLife(broken, late))
  assert.throws(() => pause(broken, late))
}

// Explicit projections only. Mutating a public response must never change the
// saved state, another public response, or a book shared with another life.
const marked = reload(three)
const marker = 'TEST_ONLY_PRIVATE_TEXT'
marked.private = marker
marked.access.extra = marker
marked.tracks.cat.private = marker
marked.events[0].line = marker
marked.events[1].sources = [{title:marker, text:marker}]
marked.events[2].work = {title:marker, lines:[marker]}
assert.deepEqual(viewLife(marked), viewLife(three))
const mutated = viewLife(marked)
mutated.events[0].sources[0].text = marker
mutated.events[2].work.lines[0] = marker
mutated.interests.cat = 0
mutated.access.art = false
assert.deepEqual(viewLife(marked), viewLife(three))
assert.ok(!JSON.stringify(viewLife(three)).includes(marker))

// Match both pace settings by logical step. A changed clock alone cannot
// manufacture a different decision, or sneak in a second action.
let slow = one, speedy = start(pace(initial, 'quick', t)), returned = false
const pages = new Map(), art = new Set(), kinds = new Set()
const withoutTime = ({at, ...event}) => event
let open = new Map()
for (let i = 0; i < 125; ++i) {
  const v = viewLife(slow), e = v.events.at(-1)
  assert.deepEqual(withoutTime(e), withoutTime(viewLife(speedy).events.at(-1)))
  assert.equal(e.at, t + normal * i)
  assert.equal(viewLife(speedy).events.at(-1).at, t + quick * i)
  assert.ok(v.energy >= 0 && v.energy <= 100)
  keys(e, 'id at kind topic title detail reason sources work')
  for (const s of [e.id, e.title, e.detail, e.reason]) publicText(s)
  if (v.pending) {
    keys(v.pending, 'topic title')
    assert.ok(v.access[v.pending.topic])
    publicText(v.pending.title)
  }
  kinds.add(e.kind)
  for (const page of e.sources) {
    keys(page, 'title text')
    publicText(page.title)
    publicText(page.text)
    pages.set(page.title, page.text)
  }
  if (e.kind === 'rest') {
    assert.equal(e.topic, null)
    assert.deepEqual(e.sources, [])
    assert.equal(e.work, null)
    assert.ok(v.energy > slow.events.at(-1).energy)
  } else {
    assert.ok(topics.includes(e.topic) && v.access[e.topic])
    if (e.kind === 'read') {
      assert.equal(e.sources.length, 1)
      assert.equal(e.work, null)
      open.set(e.topic, {i, sources:e.sources})
    } else {
      const prior = open.get(e.topic)
      assert.ok(prior)
      assert.equal(e.sources.length, 2)
      assert.deepEqual(e.sources.slice(0, prior.sources.length), prior.sources)
      if (i > prior.i + 1 && v.events.slice(prior.i + 1, -1).some(x => x.topic && x.topic !== e.topic)) {
        assert.match(e.reason, /隔了/)
        returned = true
      }
      if (e.kind === 'compare') {
        assert.equal(e.work, null)
        open.set(e.topic, {i, sources:e.sources})
      } else {
        keys(e.work, 'title lines')
        publicText(e.work.title)
        assert.equal(e.work.lines.length, 3)
        e.work.lines.forEach(publicText)
        art.add(e.work.lines.join(''))
        open.delete(e.topic)
      }
    }
  }
  slow = tick(slow)
  speedy = tick(reload(speedy))
}
assert.deepEqual([...kinds].sort(), ['compare','make','read','rest'])
assert.ok(returned)
assert.equal(pages.size, 24)
assert.ok(art.size >= 20)
for (const page of [
  ...['m','b','s','t','n','j'].map(id => page188(id, 'base', false)),
  ...['alley','studio','harbor'].map(page189), ...['next','other'].map(alleyPage),
  ...['u','v','w'].map(forkPage)
]) assert.equal(pages.get(page.title), page.text)

// Withdraw at each stage and after moving on. No source, work, stale bookmark
// or copied explanation may survive. Reopening alone adds no history.
for (const topic of topics) {
  let solo = initial
  for (const other of topics.filter(x => x !== topic)) solo = access(solo, other, false)
  let s = start(solo)
  for (let n = 0; n < 9; n++) {
    const old = viewLife(s)
    const revoked = freeze(access(s, topic, false))
    const v = viewLife(revoked)
    assert.deepEqual(v.events, old.events.filter(e => e.topic === null))
    assert.equal(v.pending, null)
    assert.equal(v.interests[topic], 0)
    assert.equal(revoked.tracks[topic], null)
    const again = access(reload(revoked), topic, true)
    assert.deepEqual(viewLife(again).events, v.events)
    assert.equal(viewLife(again).pending, null)
    assert.deepEqual(again.tracks[topic].visits, [0,0,0,0])
    assert.deepEqual(access(again, topic, true), again)
    assert.deepEqual(viewLife(s), old)
    s = tick(s)
  }
  const after = access(slow, topic, false)
  const others = viewLife(slow).events.filter(e => e.topic !== topic)
  assert.deepEqual(viewLife(after).events, others)
  assert.notEqual(viewLife(after).pending?.topic, topic)
  assert.deepEqual(viewLife(access(reload(after), topic, true)).events, others)
}
const empty = start(topics.reduce((s, topic) => access(s, topic, false), initial))
assert.equal(viewLife(empty).events[0].kind, 'rest')
assert.equal(viewLife(empty).pending, null)
assert.equal(viewLife(tick(access(empty, 'art', true))).events.at(-1).topic, 'art')
const artFirst = start(access(initial, 'cat', false))
assert.equal(viewLife(artFirst).events[0].topic, 'art')
assert.notDeepEqual(viewLife(artFirst).events, viewLife(one).events)
assert.equal(viewLife(tick(access(one, 'cat', false))).events[0].kind, 'read')

// The same restored shelf, same energy, same clock. The first page actually
// read changes whether a second look wins over trying something different.
const harborFirst = start(access(access(initial, 'cat', false), 'art', false))
const a = access(artFirst, 'cat', true)
const b = access(access(harborFirst, 'cat', true), 'art', true)
assert.deepEqual(a.access, b.access)
assert.equal(a.energy, b.energy)
assert.equal(a.nextAt, b.nextAt)
assert.equal(a.serial, b.serial)
assert.equal(viewLife(tick(reload(a))).events.at(-1).kind, 'compare')
assert.equal(viewLife(tick(reload(b))).events.at(-1).kind, 'read')
const switched = tick(reload(b))
assert.equal(viewLife(switched).pending.topic, 'cat')
assert.equal(viewLife(access(switched, 'cat', false)).pending.topic, 'harbor')

for (let i = slow.serial; i < 720; ++i) slow = tick(slow)
const history = viewLife(reload(slow)).events
assert.equal(history.length, 576)
assert.equal(new Set(history.map(e => e.id)).size, history.length)
assert.ok(history.every((e, i) => !i || e.at > history[i - 1].at))
assert.equal(history.at(-1).at, t + (720 - 1) * normal)
assert.deepEqual(advanceLife(reload(slow), history.at(-1).at), slow)
console.log('life engine ok | 24 pages, 14 earlier pages verified, ' + art.size +
  ' distinct pieces in 125 turns | pace, pause, restart, withdrawal, projections, 720-turn cap')
