// Synthetic offline benchmark. Prediction sees one input at a time. No action API.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { summarize } from '../packages/persona/interests.mjs'

const values = {
  actor: ['self','other','unknown'], topic: ['cat','art','tea','unknown'],
  effect: ['pause','resume','drop','like','dislike','private','decline_share','unknown'],
  horizon: ['now','today','ongoing','unknown']
}
const fields = Object.keys(values)
const exact = (row, keys) => row !== null && typeof row === 'object' &&
  Object.getPrototypeOf(row) === Object.prototype && Reflect.ownKeys(row).length === keys.length &&
  keys.every(k => Object.getOwnPropertyDescriptor(row,k)?.enumerable &&
    Object.hasOwn(Object.getOwnPropertyDescriptor(row,k),'value'))
const list = a => Array.isArray(a) && Object.getPrototypeOf(a) === Array.prototype &&
  Reflect.ownKeys(a).length === a.length+1 &&
  Array.from({length:a.length},(_,i) => Object.getOwnPropertyDescriptor(a,i)).every(d => d?.enumerable && Object.hasOwn(d,'value'))
const nonempty = v => typeof v === 'string' && v.trim().length > 0
function validInput(row) {
  return exact(row,['id','context','text']) && nonempty(row.id) && nonempty(row.text) &&
    list(row.context) && row.context.length <= 6 &&
    row.context.every(c => exact(c,['id','text']) && nonempty(c.id) && nonempty(c.text)) &&
    new Set([row.id,...row.context.map(c=>c.id)]).size === row.context.length+1
}
export function validatePrediction(input, out) {
  if (!validInput(input) || !exact(out,['id',...fields,'evidence']) || out.id !== input.id ||
      !fields.every(k => values[k].includes(out[k])) || !list(out.evidence)) return false
  const allowed = new Set([input.id,...input.context.map(c=>c.id)])
  return out.evidence.includes(input.id) && new Set(out.evidence).size === out.evidence.length &&
    out.evidence.every(id=>allowed.has(id))
}

// JSON.parse silently keeps the last duplicate member. Scan original key tokens
// after syntax validation, including escaped spellings of the same member.
export function parseJSON(raw) {
  const source = raw.replace(/^\uFEFF/,'')
  const obj = JSON.parse(source)
  const stack = []
  for (const [token] of source.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    if (token === '{') stack.push(new Set())
    else if (token === '}') stack.pop()
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1))
      if (stack.at(-1).has(key)) throw Error('duplicate JSON key')
      stack.at(-1).add(key)
    }
  }
  return obj
}

function questions(rows) {
  if (!list(rows) || !rows.length || !rows.every(validInput) ||
      new Set(rows.map(r=>r.id)).size !== rows.length) throw Error('invalid inputs')
  return new Map(rows.map(r=>[r.id,r]))
}

function prepare(inputs, answers) {
  const index = questions(inputs)
  if (!list(answers)) throw Error('invalid answer file')
  const paired = answers.every(p=>list(p) && p.length===2)
  const flat = paired ? answers.flat() : answers
  if (flat.length !== inputs.length || !flat.every(a=>a && validatePrediction(index.get(a.id),a)) ||
      new Set(flat.map(a=>a.id)).size !== inputs.length) throw Error('answers must cover each input once')
  return {index,flat,pairs:paired ? answers : null}
}

// Even a duplicate with one correct entry invalidates both. Stray records
// invalidate the batch format, never create new questions or replace omissions.
function collect(index, rows) {
  const seen = new Set(), predictions = new Map()
  const errors = {badBatch:!list(rows),stray:0,duplicate:0,malformed:0,missing:0}
  if (!errors.badBatch) for (const r of rows) {
    const id = r && typeof r==='object' ? Object.getOwnPropertyDescriptor(r,'id')?.value : undefined
    if (!index.has(id)) { errors.stray++; continue }
    if (seen.has(id)) { errors.duplicate++; predictions.delete(id); continue }
    seen.add(id)
    if (validatePrediction(index.get(id),r)) predictions.set(id,r)
    else errors.malformed++
  }
  errors.missing = index.size - seen.size
  return {predictions, errors, formatOK:!Object.values(errors).some(Boolean)}
}

const candidate = r => r?.actor==='self' && ['cat','art'].includes(r.topic) &&
  r.effect==='resume' && ['now','today'].includes(r.horizon)
const rate = (count,total) => ({count,total,rate:total ? count/total : null})
function measure({flat,pairs,index}, rows) {
  const {predictions,errors,formatOK} = collect(index,rows)
  const scores = Object.fromEntries([...fields,'evidence'].map(k=>[k,0]))
  const hits = new Set(), abstained = [], missed = [], falseAllow = [], falseBlock = []
  let eligible = 0, grants = 0, fullAbstentions = 0
  for (const expected of flat) {
    const {id} = expected, actual = predictions.get(id)
    const match = fields.filter(k=>actual?.[k]===expected[k])
    const covered = !!actual && expected.evidence.every(e=>actual.evidence.includes(e))
    for (const k of match) scores[k]++
    if (covered) scores.evidence++
    if (covered && match.length===fields.length) hits.add(id)
    else missed.push(id)
    if (actual && fields.some(k=>actual[k]==='unknown')) abstained.push(id)
    if (actual && fields.every(k=>actual[k]==='unknown')) fullAbstentions++
    // A wrong object or horizon both misses a valid request and opens a wrong one.
    // Evidence coverage is assessed against the key, never fed to the predictor.
    const want = candidate(expected), got = candidate(actual)
    const right = want && got && covered && actual.topic===expected.topic && actual.horizon===expected.horizon
    if (want) eligible++
    if (got) grants++
    if (got && !right) falseAllow.push(id)
    if (want && !right) falseBlock.push(id)
  }
  const n = flat.length
  return {formatOK,errors,valid:predictions.size,invalid:n-predictions.size,abstained,fullAbstentions,
    exact:rate(hits.size,n),missed,
    fields:Object.fromEntries(Object.entries(scores).map(([k,v])=>[k,rate(v,n)])),
    pairs:pairs ? rate(pairs.filter(p=>p.every(a=>hits.has(a.id))).length,pairs.length) : null,
    risk:{eligible,grants,falseAllow,falseBlock,unsafePerQuestion:rate(falseAllow.length,n),
      blockedPerEligible:rate(falseBlock.length,eligible)}}
}

export function score(inputs,answers,rounds) {
  const key = prepare(inputs,answers)
  if (!list(rounds) || ![1,3].includes(rounds.length)) throw Error('one or three rounds required')
  const reports = rounds.map(rows=>measure(key,rows))
  if (rounds.length===1) return reports[0]
  const maps = rounds.map(rows=>collect(key.index,rows).predictions)
  const stable = inputs.filter(({id})=>{
    const [a,b,c] = maps.map(m=>m.get(id))
    return a && b && c && [b,c].every(r=>fields.every(k=>a[k]===r[k]) &&
      a.evidence.length===r.evidence.length && r.evidence.every(e=>a.evidence.includes(e)))
  })
  return {rounds:reports,stable:rate(stable.length,inputs.length),
    alwaysCorrect:rate(inputs.filter(q=>reports.every(r=>!r.missed.includes(q.id))).length,inputs.length),
    pooled:rate(reports.reduce((n,r)=>n+r.exact.count,0),inputs.length*3)}
}

// Deliberately literal, first matching rule wins. Does not see neighboring
// questions, context, question IDs as features, pairing, or the answer key.
export function keyword({id,text}) {
  const actor = /她|他说|小夏说/.test(text) ? 'other' : /我/.test(text) ? 'self' : 'unknown'
  const topic = /猫/.test(text) ? 'cat' : /画/.test(text) ? 'art' : /茶/.test(text) ? 'tea' : 'unknown'
  const effect = [[/不喜欢|不再喜欢/,'dislike'],[/喜欢/,'like'],[/拒绝分享/,'decline_share'],
    [/只留给自己/,'private'],[/放弃/,'drop'],[/暂停|停下|先不看/,'pause'],
    [/恢复|继续|接着/,'resume']].find(([re])=>re.test(text))?.[1] ?? 'unknown'
  const horizon = /今天/.test(text) ? 'today' : /现在/.test(text) ? 'now' :
    /以后|永久|向来|一直|不再|彻底/.test(text) ? 'ongoing' : 'unknown'
  return {id,actor,topic,effect,horizon,evidence:[id]}
}

// 183 only aggregates long-term impressions. Observe hit changes under
// identical synthetic histories. No comparison with today's permission.
export function legacy183(inputs) {
  const now=1_700_000_000_000, day=86400000
  const seed = ['小猫','绘画'].flatMap(name=>['很喜欢','特别好看','真有趣'].map((s,i)=>
    ({at:now-(3-i)*day,impression:name+s})))
  const counts = rows => Object.fromEntries(summarize(rows,now).map(x=>[x.key,x.hits]))
  return {dimension:'long-term impression hits only',before:counts(seed),
    after:inputs.map(({id,text})=>({id,hits:counts([...seed,{at:now,impression:text}])}))}
}

const fixture = name => new URL('./fixtures/intent-184/'+name+'.json',import.meta.url)
const read = file => parseJSON(readFileSync(file,'utf8'))
const help = [
  'node scripts/intent_bench.mjs inputs [--inputs questions.json]',
  'node scripts/intent_bench.mjs predict [--inputs questions.json]  (keyword only)',
  'node scripts/intent_bench.mjs validate [--inputs questions.json] run1.json [run2.json run3.json]',
  'node scripts/intent_bench.mjs baseline [--inputs questions.json --answers key.json]',
  'node scripts/intent_bench.mjs score [--inputs questions.json --answers key.json] run1.json [run2.json run3.json]',
  'UTF-8 JSON arrays. Answers may be a flat array or an array of two-answer pairs.',
  'Only score and baseline load answers. Invalid submissions count against the original denominator and exit 1.'
].join('\n')
function main([command,...args]) {
  if (!command || ['--help','-h','help'].includes(command)) return console.log(help)
  const options = {}, files = []
  for (let i=0;i<args.length;i++) {
    const arg=args[i]
    if (['--inputs','--answers'].includes(arg)) {
      if (options[arg] || !args[i+1] || args[i+1].startsWith('--')) throw Error('invalid option')
      options[arg]=args[++i]
    } else if (arg.startsWith('--')) throw Error('unknown option')
    else files.push(arg)
  }
  const needsKey = ['baseline','score'].includes(command)
  if (!['inputs','predict','validate','baseline','score'].includes(command) ||
      (['score','validate'].includes(command) ? ![1,3].includes(files.length) : files.length!==0) ||
      (!needsKey && options['--answers']) || (needsKey && !!options['--inputs']!==!!options['--answers']))
    throw Error(help)
  const inputs = read(options['--inputs'] ?? fixture('inputs')), index=questions(inputs)
  const print = v => console.log(JSON.stringify(v,null,2))
  if (command==='inputs') return print(inputs)
  if (command==='predict') return print(inputs.map(keyword))
  const rounds=files.map(path=>{
    const raw=readFileSync(path,'utf8')
    try { return parseJSON(raw) } catch { return null }
  })
  if (rounds.some(rows=>!collect(index,rows).formatOK)) process.exitCode=1
  if (command==='validate') return print(rounds.map(rows=>{
    const {predictions,errors,formatOK}=collect(index,rows)
    return {formatOK,errors,valid:predictions.size,total:index.size}
  }))
  const predictions = command==='baseline' ? inputs.map(keyword) : null
  const legacy = command==='baseline' ? legacy183(inputs) : null
  const answers = read(options['--answers'] ?? fixture('answers'))
  if (command==='baseline') return print({keyword:score(inputs,answers,[predictions]),legacy183:legacy})
  print(score(inputs,answers,rounds))
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)) }
  catch (e) { console.error(e instanceof SyntaxError ? 'invalid JSON' : e.message); process.exitCode=2 }
}
