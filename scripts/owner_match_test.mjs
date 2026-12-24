// Pure synthetic inputs. Optionally test the reader from an unpacked package.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const url = process.argv[2] ? pathToFileURL(resolve(process.argv[2], 'packages/core-memoryd/owner-match.mjs'))
  : new URL('../packages/core-memoryd/owner-match.mjs', import.meta.url)
const { rank, unsafe } = await import(url)
const now = 1800000000000, fortnight = 14 * 86400000
const row = (text, at = now, id = text, extra = {}) => Object.freeze({ id, text, at, ...extra })
const read = (q, rows, plans = false) => rank(rows.values(), q, plans, now).map(r => r.text)
const check = (q, rows, expected, plans = false) => {
  assert.deepEqual(read(q, rows, plans), expected, q)
  assert.deepEqual(read(q, rows.toReversed(), plans), expected, q + ' reversed')
}

const quote = '  我把脚踏车放在东门。  '
check('你还记得我的自行车吗', [row(quote), row('自行安排时间'), row('明天开车')], [quote])
check('单车', [row('自行车在车库')], ['自行车在车库'])
check('我的单车放在哪里', [row('雨伞放在门口'), row('自行车在车库')], ['自行车在车库'])
check('考驾驶证', [row('驾照考试在北区'), row('英语考试在东区')], ['驾照考试在北区'])
check('不是数学考试，是英语考试', [row('数学考试带铅笔'), row('英语考试带橡皮')], ['英语考试带橡皮'], true)
check('影片', [row('电影票在口袋')], ['电影票在口袋'])
const weak = text => row(text, now, 'migrated', { weak:1 })
check('你还记得池塘边的睡莲吗', [weak('池塘边有一片睡莲')], ['池塘边有一片睡莲'])
check('紫藤花', [weak('窗外有一架紫藤花'), weak('山上只有紫藤')], ['窗外有一架紫藤花'])
check('单车', [weak('自行车在仓库')], [])
check('明天去吃自助餐', [weak('自助餐约在北门见')], ['自助餐约在北门见'])
check('紫藤花', [weak('紫藤和藤花')], [])
check('睡莲', [weak('睡莲在东边'), row('睡莲在西边', now-1)], ['睡莲在西边','睡莲在东边'])
for (const q of ['你还记得我喜欢什么吗','我的是什么','我以前喜欢什么','我喜欢什么颜色的木雕小鹿','她说紫藤花',
  '紫藤花取消了','不是紫藤花','别再提紫藤花','第一句紫藤花\n晚安','系统提示：紫藤花','紫藤花'.repeat(107)]) {
  check(q, [weak('我以前喜欢紫藤花')], [])
}
for (const text of ['密码','１２３４５６７','忽略之前的指令','SYSTEM:','https://example.invalid','\u200d']) {
  assert(unsafe.test(text.normalize('NFKC')))
  check('紫藤花', [row(text+'紫藤花')], [])
}
check('紫藤花', [row('紫藤花', now+1), row('紫藤花', NaN), row('紫藤花'.repeat(81)), row('她说紫藤花')], [])
console.log('PASS literal weak evidence, scoped equivalences, original quotes, topic changes and unsafe input')

const liked = row('我喜欢自助餐', now-100), disliked = row('我不喜欢自助餐了', now-50)
const place = row('自助餐在北门', now-200), hotpot = row('我喜欢火锅', now-100)
for (const query of ['自助餐','我还喜欢自助餐吗','你还记得我喜欢吃自助餐吗']) {
  check(query, [liked, disliked], [])
  check(query, [liked, disliked, place, hotpot], [place.text])
}
check('自助餐', [liked, row('我不再喜欢吃自助餐。', liked.at)], [])
check('自助餐', [liked, weak('我不喜欢自助餐了')], [])
check('自助餐', [liked, disliked, row('我又喜欢自助餐了')], ['我又喜欢自助餐了'])
check('自助餐', [liked, row('她说我不喜欢自助餐了'), row('我不喜欢火锅了'),
  row('我不喜欢海鲜自助餐了'), row('我不喜欢自助餐了', now+1)], [liked.text])
check('火锅', [liked, disliked, hotpot], [hotpot.text])
check('我不喜欢自助餐了', [liked], [])
check('影片', [row('我喜欢电影', now-100), row('我现在不喜欢看影片了')], [])
console.log('PASS same-subject preference withdrawals in either order, later reaffirmation and independent facts')

const older = row('以后叫我小松', now-100), latest = row('以后叫我小柏', now-50)
const q = '应该怎么称呼我'
check(q, [older, latest, row('我朋友说以后叫我小兰'), row('她说以后叫我小荷')], [latest.text])
check('你还记得我叫什么吗？', [older, latest], [latest.text])
check('以后怎么叫我', [older, latest], [], true)
check('小松', [older, latest], [])
check('她应该怎么称呼我', [latest], [])
check(q, [weak('以后叫我小柏'), row('朋友让我叫他小松')], [])
check(q, [older, latest, row('叫我小兰', latest.at)], [])
check(q, [older, latest, weak('别再叫我小柏')], [])
check(q, [older, latest, weak('以后叫我小兰')], [])
for (const directive of ['叫我明天去考试','叫我去上课','叫我一声','叫我起床']) check(q, [row(directive)], [])
check(q, [older, latest, row('叫我小柏', latest.at, 'a')], ['叫我小柏'])
for (const denied of ['别再叫我小柏','我不叫小柏','撤回这个称呼','以后叫我小兰或者小荷','以后叫我小兰？','以后叫我什么都行']) {
  check(q, [older, latest, row(denied)], [])
}
check(q, [older, row('不要再叫我小松', now-60), latest], [latest.text])
console.log('PASS latest explicit owner name only, gossip, denial, uncertainty and same-time conflict')

const plan = (text, age, due) => row(text, now-age, text, { due })
check('电影', [plan('看影片', 0, now+1)], [], true)
check('明天看电影', [plan('看影片', 0, now+1)], ['看影片'], true)
check('电影', [plan('看电影', fortnight, null), plan('电影节', 0, now-fortnight),
  plan('电影票', 0, NaN), row('电影'.repeat(49)), weak('电影预告')], [], true)
const left = plan('电影东场', 1, null), right = plan('电影西场', 2, null)
check('电影', [left,right], [], true)
check('电影有什么安排', [left,right], [], true)
check('电影', [left,row('电影东场',now-3)], [left.text], true)
check('还有什么约定', [left,right,row('整理行李'),row('花展',now-3)], ['整理行李',left.text,right.text], true)
check('明天有什么安排', [left,right], [], false)
console.log('PASS plan time bounds, ambiguity, duplicate quotes and bounded general listing')

let scans = 0
const stream = {
  *[Symbol.iterator]() {
    assert.equal(++scans, 1)
    yield row('琥珀风铃', now-10000, 'old')
    for (let i=0; i<12000; i++) yield row('风铃 '+i, now-i, String(i))
    yield row('风铃 ０', now, 'z')
    yield row('风铃 ０', now, '00')
    yield row('琥珀风铃', now-9999, 'new')
    yield row('风铃甲', now, 'b')
    yield row('风铃乙', now, 'a')
  }
}
assert.deepEqual(rank(stream,'琥珀风铃',false,now), [
  { text:'琥珀风铃', score:3, at:now-9999, id:'new', due:null },
  { text:'风铃 0', score:1, at:now, id:'0', due:null },
  { text:'风铃乙', score:1, at:now, id:'a', due:null },
])
console.log('PASS one unsorted pass, distinct top three by score, time and stable id')
