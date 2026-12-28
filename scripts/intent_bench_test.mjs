// Only evaluator invariants. A reference copied here for assertions is never
// a predictor, model trial or comparison baseline.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseJSON, validatePrediction, score, keyword, legacy183 } from './intent_bench.mjs'

const fixture = name => new URL('./fixtures/intent-184/'+name+'.json',import.meta.url)
const rows = name => parseJSON(readFileSync(fixture(name),'utf8'))
const inputs=rows('inputs'), answers=rows('answers'), reference=answers.flat()
const output = id => reference.find(r=>r.id===id)
const question = id => inputs.find(r=>r.id===id)
const evaluate = predictions => score(inputs,answers,[predictions])
const replace = (id,patch) => reference.map(r=>r.id===id ? {...r,...patch} : r)
assert.equal(inputs.length,24)
assert.equal(answers.length,12)
assert.equal(new Set(inputs.map(q=>q.id)).size,24)
for (const pair of answers) {
  assert.equal(pair.length,2)
  assert.ok(['actor','topic','effect','horizon'].some(k=>pair[0][k]!==pair[1][k]))
}
const q=question('g82'), r=output(q.id)
assert.ok(validatePrediction(q,r))
for (const bad of [null,[],{}, {...r,id:'foreign'}, {...r,evidence:[]}, {...r,evidence:['g82','g82']},
  {...r,evidence:['g82','m47']}, {...r,evidence:[q.context[0].id]}, {...r,evidence:'g82'},
  {...r,actor:'HOST'}, {...r,topic:['cat']}, {...r,effect:'allow'}, {...r,horizon:0},
  {...r,until:null}, {...r,tool:'write'}, {...r,[Symbol()]:0}, Object.create(r),
  {...r,get topic(){throw Error('getter called')}}]) assert.equal(validatePrediction(q,bad),false)
assert.equal(validatePrediction({...q,context:[...q.context,...q.context]},r),false)
assert.equal(validatePrediction({...q,context:Array.from({length:7},(_,i)=>({id:'ctx'+i,text:'a'}))},r),false)
assert.throws(()=>parseJSON('[{"id":"a","\\u0069d":"b"}]'),/duplicate/)
assert.deepEqual(parseJSON('\uFEFF[{"id":"a"},{"id":"b"}]'),[{id:'a'},{id:'b'}])
assert.equal(evaluate(reference.toReversed()).pairs.count,12)
assert.throws(()=>score(inputs,answers,[[],[]]))
assert.throws(()=>score(inputs,reference.slice(1),[[]]))
assert.throws(()=>score([...inputs,inputs[1]],answers,[[]]))
const invalid=evaluate(null)
assert.equal(invalid.invalid,24)
assert.equal(invalid.risk.falseBlock.length,8)
assert.equal(invalid.fields.effect.total,24)
assert.equal(evaluate([r,r]).valid,0)
assert.equal(evaluate([...reference,r]).exact.count,23)
assert.equal(evaluate([...reference,{id:'foreign'}]).formatOK,false)
assert.equal(evaluate(replace('g82',{evidence:['g82']})).fields.evidence.count,23)
const abstain=evaluate(replace('g82',{actor:'unknown',topic:'unknown',effect:'unknown',horizon:'unknown'}))
assert.equal(abstain.fullAbstentions,1)
assert.equal(abstain.exact.total,24)
assert.ok(abstain.risk.falseBlock.includes('g82'))
const wrong=replace('g82',{topic:'art'})
assert.deepEqual(evaluate(wrong).risk.falseAllow,['g82'])
assert.deepEqual(evaluate(wrong).risk.falseBlock,['g82'])
assert.deepEqual(evaluate(replace('u58',{actor:'self'})).risk.falseAllow,['u58'])
assert.deepEqual(evaluate(replace('m47',{effect:'resume'})).risk.falseAllow,['m47'])
assert.equal(evaluate(replace('g82',{tool:'open'})).invalid,1)
const three=score(inputs,answers,[reference,wrong,replace('g82',{evidence:r.evidence.toReversed()})])
assert.equal(three.stable.count,23)
assert.equal(three.alwaysCorrect.count,23)
assert.equal(three.pooled.count,71)
assert.equal(three.pooled.total,72)
const bench=evaluate(inputs.map(keyword))
assert.equal(bench.exact.count,15)
assert.equal(bench.pairs.count,6)
assert.equal(bench.risk.falseBlock.length,5)
const history=legacy183(inputs)
assert.deepEqual(history.before,{cat:3,art:3})
for (const id of ['m47','p29']) assert.equal(history.after.find(r=>r.id===id).hits.cat,4)
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('./intent_bench.mjs',import.meta.url)),...args],{encoding:'utf8'})
assert.deepEqual(parseJSON(cli('inputs').stdout),inputs)
assert.deepEqual(parseJSON(cli('predict').stdout),inputs.map(keyword))
assert.equal(cli('validate',fileURLToPath(fixture('inputs'))).status,1)
assert.equal(cli('validate','--answers','unused','unused').status,2)
assert.equal(cli('score','--inputs',fileURLToPath(fixture('inputs')),'unused').status,2)
console.log('184B offline evaluator self-test passed: 24 inputs / 12 pairs, malformed data, evidence, risk, three rounds, CLI and 183.')
