import assert from 'node:assert/strict'
import {journalView} from '../packages/companion-ui/daybook.mjs'
import {notebookExample} from './notebook_example.mjs'
const blank={today:'2026-12-25',diary:[],people:[],memories:[],truncated:false}
const old=Date.parse('2026-12-24T15:59:59Z'), now=old+1000
const profile={text:'一条已审核的印象',at:now}
const quote={text:'原话',at:old,source:'native',correction:{text:'更新的说法',at:now}}
const late={text:'补写的日记',day:'2026-12-24',at:now}
const plan={at:old,due:now,original:'曾经的时间',text:'新的时间',state:'moved'}
const held={at:now,due:now,original:'待核对',text:'不可当作主动提醒',state:'held'}
const snap={...blank,people:[profile],memories:[quote],agenda:{plans:[plan,held],truncated:true},diary:[late]}
const initial=JSON.stringify(snap)
const today=journalView(snap)
assert.deepEqual(today.events.map(x=>x.kind),['correction','plan'])
assert.equal(today.events[0].text,quote.correction.text)
assert.equal(today.events[0].label,'人工纠正 · 待核实')
assert.equal(today.memory,undefined) // The same source is already in today's excerpt.
assert.equal(today.events[0].time,'00:00')
assert.equal(today.events[1].text,held.original)
assert.equal(today.next,plan)
assert.equal(today.note,undefined)
assert.equal(today.profile,profile)
assert.equal(today.limited,true)
const past=journalView(snap,'2026-12-24')
assert.deepEqual(past.events.map(x=>x.kind),['quote','plan','diary'])
assert.equal(past.events[0].text,quote.text)
assert.equal(past.events[0].label,'原话 · 后来有纠正')
assert.equal(past.events[0].time,'23:59')
assert.equal(past.events[1].text,plan.original)
assert.equal(past.events[2].time,'')
assert.equal(past.note,late)
assert.deepEqual(past.dates,['2026-12-25','2026-12-24'])
assert.equal(JSON.stringify(snap),initial)
assert.deepEqual(journalView({...blank,modules:{listener:'running'},social:{share:true},other:[profile]}).events,[])
assert.equal(journalView({...snap,suspended:true},past.day).note,undefined)
assert.equal(journalView({...snap,suspended:true}).profile,null)
assert.equal(journalView({...blank,agenda:{plans:[held]}}).next,undefined)
assert.equal(journalView({...blank,memories:[{text:'未来',at:now+86400000}]}).memory,undefined)
assert.equal(journalView(snap,'2026-12-27').day,today.day)
assert.equal(journalView(snap,'2001-01-01').events.length,0)
const same=journalView({...blank,memories:[{at:now,text:'赶集'}],agenda:{plans:[{original:'赶集',text:'赶集',at:now,state:'open'}]}})
assert.equal(same.events.length,2)
assert.equal(same.visible.length,1)
assert.equal(same.visible[0].kind,'plan')
assert.equal(same.repeated,true)
assert.equal(same.memory,undefined)
assert.equal(same.quoteCount,1)
// The home card displays the source, even when a correction was made later.
const corrected={...quote,at:old-1000,correction:{...quote.correction,at:old}}
const fallback={at:old-2000,text:'另一段原话',source:'native'}
const withTrace=text=>journalView({...blank,memories:[corrected,fallback,{at:now,text,source:'native'}]})
assert.equal(withTrace(corrected.text).memory,fallback)
assert.equal(withTrace(corrected.correction.text).memory,corrected)
const withPlan=text=>journalView({...blank,memories:[corrected,fallback],agenda:{plans:[{...plan,text}]}})
assert.equal(withPlan(corrected.text).memory,fallback)
assert.equal(withPlan(corrected.correction.text).memory,corrected)
const demo=journalView(notebookExample(true).notebook)
assert.equal(demo.visible.length,3)
assert(demo.note && demo.memory && demo.profile && demo.next)
assert(demo.visible.some(e=>e.kind==='plan' && e.row.state==='held'))
assert(!demo.visible.some(e=>e.kind==='diary'))
console.log('PASS journal UTC+8 midnight, late diary, original plan, corrected date, empty days, revoked review and no telemetry')
