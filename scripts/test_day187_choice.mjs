import assert from 'node:assert/strict'
import test from 'node:test'
import { DAY187_INSTRUCTIONS, DAY187_SCHEMAS, validateDayChoice } from '../packages/autonomy/day187-choice.mjs'

const choose = { phase:'choose', options:['cat','art','rest'] }
const reflect = { phase:'reflect' }
const share = { phase:'share', allowed:[8,2,5] }

function accept(choice, request) {
  for (const reply of [choice, JSON.stringify(choice)]) {
    const result = validateDayChoice(reply, request)
    assert.deepEqual(result, { status:'accepted', choice })
    assert.notEqual(result.choice, choice)
  }
}

function reject(reply, request) {
  assert.deepEqual(validateDayChoice(reply, request), { status:'rejected' })
}

test('closed JSON schemas and instructions cover all stages without mutable policy', () => {
  const schemas = JSON.parse(JSON.stringify(DAY187_SCHEMAS))
  assert.deepEqual(Object.keys(schemas), ['choose','reflect','share'])
  for (const [phase, schema] of Object.entries(schemas)) {
    assert.ok(DAY187_INSTRUCTIONS.includes(phase))
    assert.equal(schema.type, 'object')
    assert.equal(schema.additionalProperties, false)
    assert.deepEqual(schema.required, Object.keys(schema.properties))
  }
  assert.equal(schemas.share.properties.entries.uniqueItems, true)
  assert.throws(() => DAY187_SCHEMAS.choose.properties.activity.enum.push('send'), TypeError)
  assert.throws(() => { DAY187_SCHEMAS.reflect.required.length = 0 }, TypeError)
  assert.throws(() => { DAY187_SCHEMAS.share.properties.entries.items.type = 'string' }, TypeError)
})

test('choose accepts only an enumerated option currently offered by the host', () => {
  for (const activity of ['cat','art','rest']) {
    accept({ activity }, choose)
    reject({ activity }, { phase:'choose', options:choose.options.filter(x => x !== activity) })
  }
  for (const activity of ['send','CAT','art ',null,1,['rest'],{ topic:'cat' }])
    reject({ activity }, { phase:'choose', options:[...choose.options,'send'] })
  for (const options of [null,undefined,[],['cat',0],'cat',Array(2)])
    reject({ activity:'cat' }, { phase:'choose', options })
  assert.deepEqual(validateDayChoice(' \n { "activity" : "c\\u0061t" } ', choose),
    { status:'accepted', choice:{ activity:'cat' } })
})

test('reflect never accepts delivery authority, a replacement result or a free-form plan', () => {
  for (const next of ['again','switch','open','rest'])
    for (const sharing of ['private','asked']) accept({ next, sharing }, reflect)
  const valid = { next:'open', sharing:'private' }
  for (const bad of [{ next:'again' },{ sharing:'asked' },{ ...valid, next:'cat' },
    { ...valid, next:null },{ ...valid, sharing:'public' },{ ...valid, sharing:true },
    { ...valid, permit:true },{ ...valid, after:42 },{ ...valid, text:'HIDDEN' }]) {
    reject(bad, reflect)
    reject(JSON.stringify(bad), reflect)
  }
})

test('share uses the host ordering, permits silence, and detaches the result', () => {
  for (const entries of [[],[8],[2],[5],[8,2],[2,5],[8,5],[8,2,5]]) accept({ entries }, share)
  accept({ entries:[] }, { phase:'share', allowed:[] })
  for (const entries of [[2,8],[5,2],[9],[8,8],['2'],[2.1],[true],[null],[{}],[NaN],
    [Infinity],Array(1),null,{},'8']) reject({ entries }, share)
  reject({ entries:[8,8] }, { phase:'share', allowed:[8,8] })
  reject({ entries:[Number.MAX_SAFE_INTEGER + 1] }, { phase:'share', allowed:[Number.MAX_SAFE_INTEGER + 1] })
  for (const allowed of [undefined,null,'8',[8,'2'],Array(1)]) reject({ entries:[] }, { phase:'share', allowed })
  const source = { entries:[8,5] }
  const { choice } = validateDayChoice(source, share)
  source.entries[0] = 2
  assert.deepEqual(choice, { entries:[8,5] })
})

test('invalid JSON, ambiguous duplicate keys and cross-stage fields fail closed', () => {
  for (const reply of [null,false,22,[],{},undefined,'','null','[]','{','"cat"',
    '前缀 {"activity":"cat"}','{"activity":"cat"} {}','{"activity":"cat","activity":"rest"}',
    '{"\\u0061ctivity":{"send":"HIDDEN"},"activity":"cat"}','{"__proto__":{},"activity":"cat"}',
    { activity:'cat', tool:'HIDDEN' },{ next:'again', sharing:'private' },{ entries:[] },
    { activity:'cat', [Symbol('hidden')]:true }, Object.create({ activity:'cat' }),
    Object.defineProperty({}, 'activity', { value:'cat' }),
    Object.defineProperty({ activity:'cat' }, 'hidden', { value:true })]) reject(reply, choose)
  reject('{"next":"open","sharing":"private","sharing":"asked"}', reflect)
  reject('{"entries":[8],"entries":[]}', share)
  for (const request of [undefined,null,[],{}, { phase:'toString' }, { phase:['choose'] }])
    reject({ activity:'cat' }, request)
})

test('accessors and proxies never run, and unrelated host context is never copied', () => {
  let reads = 0
  function trap() { reads++; throw Error('HIDDEN') }
  const wrap = value => new Proxy(value, { get:trap, getPrototypeOf:trap, ownKeys:trap, getOwnPropertyDescriptor:trap })
  const accessor = Object.defineProperty([8], 0, { get:trap })
  const revoked = Proxy.revocable({}, {})
  revoked.revoke()
  reject({ get activity() { return trap() } }, choose)
  reject(wrap({ activity:'cat' }), choose)
  reject(revoked.proxy, choose)
  reject({ activity:'cat' }, wrap(choose))
  reject({ activity:'cat' }, { phase:'choose', get options() { return trap() } })
  reject({ activity:'cat' }, { phase:'choose', options:wrap(choose.options) })
  reject({ get entries() { return trap() } }, share)
  for (const entries of [accessor,wrap([8]),Object.assign([8], { send:true }),
    Object.defineProperty([8], Symbol('hidden'), { value:1 })]) reject({ entries }, share)
  reject({ entries:[8] }, { phase:'share', allowed:accessor })
  accept({ activity:'cat' }, { ...choose, get context() { return trap() } })
  assert.equal(reads, 0)
})
