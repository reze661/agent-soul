import { lifeBooks192 } from './life192-books.mjs'

// One local clock, no timers, external reads, private text or generated timestamps.
// Keep references to material within its own topic so withdrawal is transitive.
const topics192 = ['cat', 'art', 'harbor']
const affinity192 = {cat: 62, art: 55, harbor: 50}
const labels192 = {cat: '巷子里的猫', art: '画室', harbor: '旧码头'}
const limit192 = 576
const interval192 = pace => pace === 'quick' ? 15000 : 300000
const map192 = make => Object.fromEntries(topics192.map(topic => [topic, make(topic)]))
const fresh192 = (topic, last = 0) => ({
  interest: affinity192[topic], last, previous: null, task: null,
  visits: lifeBooks192[topic].map(() => 0)
})
const integer192 = (n, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= 0 && n <= max
const instant192 = n => integer192(n, 8640000000000000)
const book192 = (topic, n) => integer192(n, lifeBooks192[topic].length - 1)
const isPace192 = p => p === 'quick' || p === 'normal'

function time192(now) {
  if (!instant192(now) || now > 8640000000000000 - 300000) throw new TypeError('Invalid life time')
}

function check192(s) {
  function requireField(ok) { if (!ok) throw new Error('Invalid life state') }
  requireField(s?.v === 1 && typeof s.running === 'boolean' && isPace192(s.pace) &&
    integer192(s.energy, 100) && integer192(s.serial) && Array.isArray(s.events) &&
    s.events.length <= limit192 && (s.running ? instant192(s.nextAt) : s.nextAt === null))
  requireField(s.serial === 0
    ? s.startedAt === null && s.lastAt === null && !s.running
    : instant192(s.startedAt) && instant192(s.lastAt) && s.lastAt >= s.startedAt &&
      (!s.running || s.nextAt > s.lastAt))
  for (const topic of topics192) {
    const allowed = s.access?.[topic], track = s.tracks?.[topic]
    requireField(typeof allowed === 'boolean')
    if (!allowed) { requireField(track === null); continue }
    requireField(integer192(track?.interest, 100) && integer192(track.last, s.serial) &&
      (track.previous === null || book192(topic, track.previous)) &&
      Array.isArray(track.visits) && track.visits.length === lifeBooks192[topic].length &&
      track.visits.every(n => integer192(n, s.serial)))
    const task = track.task
    requireField(task === null || (['compare', 'make'].includes(task?.kind) &&
      book192(topic, task.book) && track.visits[task.book] > 0))
  }
  let last = 0, at = -1
  for (const event of s.events) {
    requireField(integer192(event?.n, s.serial) && event.n > last && instant192(event.at) &&
      event.at >= s.startedAt && event.at > at && event.at <= s.lastAt && integer192(event.energy, 100))
    last = event.n
    at = event.at
    const {kind, topic} = event
    if (kind === 'rest') {
      requireField(topic === null && typeof event.empty === 'boolean')
    } else {
      requireField(['read', 'compare', 'make'].includes(kind) && topics192.includes(topic) &&
        s.access[topic] && book192(topic, event.book) && integer192(event.interest, 100) &&
        integer192(event.wait, event.n) && integer192(event.pass, event.n) &&
        (event.previous === null || book192(topic, event.previous)) && integer192(event.form, 17))
    }
  }
}

export function createLife(now) {
  time192(now)
  return {
    v: 1, running: false, pace: 'normal', nextAt: null, startedAt: null,
    lastAt: null, serial: 0, energy: 88, access: map192(() => true),
    tracks: map192(fresh192), events: []
  }
}

// Read less familiar pairs first. Among equally familiar ones, favor a short
// first page when tired and follow the shelf's order when rested.
function choice192(s, topic) {
  const track = s.tracks[topic]
  const wait = s.serial - track.last
  const kind = track.task?.kind ?? 'read'
  const books = lifeBooks192[topic]
  let book = track.task?.book
  if (book === undefined) {
    const least = Math.min(...track.visits)
    const options = track.visits.map((n, i) => i).filter(i => track.visits[i] === least)
    if (s.energy < 50) options.sort((a, b) => books[a].pages[0].text.length - books[b].pages[0].text.length)
    book = options.find(i => i !== track.previous) ?? options[0]
  }
  const pair = books[book]
  const cost = kind === 'make' ? 20 : kind === 'compare'
    ? 11 + Math.ceil(pair.pages[1].text.length / 16) : 6 + Math.ceil(pair.pages[0].text.length / 14)
  const pull = kind === 'compare' ? 13 : kind === 'make' ? 12 : 6
  const streak = wait === 0 && s.events.at(-1)?.topic === topic ? (s.events.at(-2)?.topic === topic ? 19 : 6) : 0
  const score = track.interest + pull + Math.min(80, wait * 2) - streak
  return {topic, kind, book, wait, cost, score}
}

function options192(s) {
  return topics192.filter(topic => s.access[topic]).map(topic => choice192(s, topic))
    .sort((a, b) => b.score - a.score)
}

function act192(s, now) {
  const choices = options192(s)
  const pick = choices.find(item => s.energy >= item.cost + 6)
  const event = {n: ++s.serial, at: now, energy: s.energy}
  if (!pick) {
    Object.assign(event, {kind: 'rest', topic: null, empty: !choices.length})
    s.energy = Math.min(100, s.energy + 56)
  } else {
    const {topic, kind, book, wait, cost} = pick
    const track = s.tracks[topic]
    if (kind === 'read') track.visits[book]++
    const pass = track.visits[book] - 1
    // Revisions shift the opening, middle and close independently. Picking up
    // a bookmark later or with little energy changes the line selection too.
    const form = (pass * 5 + (wait > 0 ? 3 : 0) + (s.energy < 40 ? 6 : 0)) % 18
    Object.assign(event, {topic, kind, book, wait, interest: track.interest,
      previous: track.previous, pass, form})
    track.last = event.n
    s.energy -= cost
    if (kind === 'make') {
      track.task = null
      track.previous = book
      track.interest = Math.max(35, track.interest - 28)
    } else {
      track.task = {kind: kind === 'read' ? 'compare' : 'make', book}
      const gain = kind === 'read' ? 8 : 4
      track.interest = Math.min(100, track.interest + Math.max(2, gain - pass))
    }
  }
  s.events.push(event)
  if (s.events.length > limit192) s.events.shift()
  s.startedAt ??= now
  s.lastAt = now
  s.nextAt = now + interval192(s.pace)
  return s
}

export function advanceLife(state, now) {
  time192(now)
  check192(state)
  if (!state.running || now < state.nextAt) return state
  return act192(structuredClone(state), now)
}

function action192(action) {
  const invalid = () => { throw new TypeError('Invalid life action') }
  if (!action || typeof action !== 'object' || Array.isArray(action) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(action))) invalid()
  const keys = Reflect.ownKeys(action)
  if (!keys.includes('type') || keys.some(k => !Object.hasOwn(Object.getOwnPropertyDescriptor(action, k), 'value'))) invalid()
  const {type} = action
  if (type === 'start' || type === 'pause') {
    if (keys.length !== 1) invalid()
  } else if (type === 'pace') {
    if (keys.length !== 2 || !keys.includes('value') || !isPace192(action.value)) invalid()
  } else if (type === 'access') {
    if (keys.length !== 3 || !keys.includes('topic') || !keys.includes('enabled') ||
        !topics192.includes(action.topic) || typeof action.enabled !== 'boolean') invalid()
  } else invalid()
}

export function commandLife(state, action, now) {
  action192(action)
  time192(now)
  check192(state)
  const s = structuredClone(state)
  const {type, topic} = action
  if (type === 'pause') {
    s.running = false
    s.nextAt = null
  } else if (type === 'start' && !s.running) {
    s.running = true
    if (s.startedAt === null) return act192(s, now)
    s.nextAt = Math.max(now, s.lastAt) + interval192(s.pace)
  } else if (type === 'pace' && s.pace !== action.value) {
    s.pace = action.value
    if (s.running) s.nextAt = Math.max(now, s.lastAt) + interval192(s.pace)
  } else if (type === 'access' && action.enabled !== s.access[topic]) {
    s.access[topic] = action.enabled
    s.tracks[topic] = action.enabled ? fresh192(topic, s.serial) : null
    if (!action.enabled) s.events = s.events.filter(event => event.topic !== topic)
  }
  return s
}

// Rebuild from explicit fields and the synthetic shelf, never from stored prose.
function publicEvent192(event) {
  const {n, at, kind, topic, book, energy, interest, wait, previous, pass, form} = event
  const item = {id: 'life-' + n, at, kind, topic, sources: [], work: null}
  if (kind === 'rest') {
    item.title = event.empty ? '留一段空白' : '歇一会儿'
    item.detail = energy === 100 ? '这会儿没有翻书，也没有写东西。'
      : '这一段留给休息，余力从 ' + energy + ' 回到 ' + Math.min(100, energy + 56) + '。'
    item.reason = event.empty ? '书架上没有开放的材料，先空着。' : '只余 ' + energy + ' 点力气，再做一件事就不够留给自己了。'
    return item
  }
  const pair = lifeBooks192[topic][book]
  item.sources = pair.pages.slice(0, kind === 'read' ? 1 : 2).map(({title, text}) => ({title, text}))
  const [first, second] = pair.pages
  const later = wait > 0 ? '隔了 ' + wait + ' 回，' : ''
  if (kind === 'read') {
    item.title = (pass ? '重读' : '翻开') + '《' + first.title + '》'
    item.detail = pair.observation
    const past = previous === null ? '' : '上回写完《' + lifeBooks192[topic][previous].name + '》，'
    const why = energy < 50 ? '余力还剩 ' + energy + '，先挑一页短的。'
      : wait ? '隔了 ' + wait + ' 回，想' + (past ? '再' : '') + '翻翻《' + labels192[topic] + '》。'
        : '《' + labels192[topic] + '》的兴趣值是 ' + interest + '，想从这里读起。'
    item.reason = n === 1 ? '还没有旧书签，先挑最感兴趣的《' + labels192[topic] + '》来读。'
      : past + (pass ? '这一组读过 ' + pass + ' 回了。' : '这一页还没读过。') + why
  } else if (kind === 'compare') {
    item.title = '对照《' + second.title + '》'
    item.detail = pair.finding
    item.reason = later + '接着《' + first.title + '》留下的问题往下看。' + pair.question
  } else {
    item.title = '写下《' + pair.name + '》'
    item.detail = '从《' + first.title + '》里取开头，再让《' + second.title + '》里的变化接进来。'
    item.reason = later + '两页已经对照过了，余力还有 ' + energy + '，够把这点发现写成三行。'
    item.work = {title: pair.name, lines: [
      pair.opening[form % 3], pair.turn[Math.floor(form / 3) % 2], pair.ending[Math.floor(form / 6)]
    ]}
  }
  return item
}

export function viewLife(state) {
  check192(state)
  const {running, pace, nextAt, startedAt, energy} = state
  const todo = options192(state).find(item => item.kind !== 'read')
  let pending = null
  if (todo) {
    const {topic, kind, book} = todo, pair = lifeBooks192[topic][book]
    pending = {topic, title: kind === 'compare' ? pair.question : '把两页写成三行《' + pair.name + '》'}
  }
  return {
    v: 1, running, pace, nextAt, startedAt, energy,
    access: map192(topic => state.access[topic]),
    events: state.events.map(publicEvent192), pending,
    interests: map192(topic => state.tracks[topic]?.interest ?? 0)
  }
}
