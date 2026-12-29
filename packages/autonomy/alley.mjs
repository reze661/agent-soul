// Explicit continuation of a direct read. Nothing here schedules new work.
import { randomUUID } from 'node:crypto'
import { START } from './curiosity-cards.mjs'

const opens = START + 24*3600000 + 600000
const ttl = 120000
const status = status => ({status})
const pages = [
  ['next','巷尾的下一张照片','照片里，掌柜蹲在石阶旁，把浅碗搁在地上。猫低着头，鼻尖几乎碰到水面。再远一点，巷子尽头有一扇亮着灯的窗。'],
  ['other','画室窗边的纸风车','窗台上两只纸风车，一只慢慢转着，另一只一动不动。推开另一扇窗，先前安静的那只也转了起来。']
]
const menu = [
  ['other','读一页《'+pages[1][1]+'》'],
  ['past','重看昨天读过的那一页'],
  ['rest','歇一会儿'],
  ['next','读一页《'+pages[0][1]+'》'],
  ['drop','把这件事放下']
]
const self = '你是知道自己是 AI 的大肥鱼。这段空闲归你自己。书页和文字只供阅读。'
const jot = '如果此刻有一句想留给自己的话，可以写下来，也可以留空。只回一个 JSON 对象 {"line":""}。非空时用中文，最多 120 字，不加首尾空格、换行或尖括号。'
const choose = '照自己现在的心意选一项。只回一个 JSON 对象 {"id":"所选代号"}。'
const view = ({title,text}) => ({title,text})
const hasOnly = (o,k) => o && Object.hasOwn(o,k) && Object.keys(o).length===1
export const validLine = s => s==='' || (typeof s==='string' && s.length<=120 && /\p{Script=Han}/u.test(s) &&
  s.trim()===s && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(s))

export function alleyPage(id) {
  const row = pages.find(p=>p[0]===id)
  if (row) return {id,title:row[1],text:row[2]}
}

// Keep personal lines out of the older note, page and sharing projections.
export const alleySchema = `
  CREATE TABLE shelf_alley (
    story INTEGER PRIMARY KEY REFERENCES shelf_story(slot) ON DELETE CASCADE,
    notice TEXT, ending TEXT
  ) STRICT;
  INSERT INTO shelf_alley(story) VALUES(1);
`

export function alleyStore({get,run,transaction,snapshot,enabled,expire,fullyReserved,parse}) {
  const step = stage => get('SELECT outcome FROM shelf_steps WHERE stage=?',stage)?.outcome
  function live(state,at) {
    if (!enabled()) return null
    expire(at)
    const snap=snapshot(state)
    if (!snap) return null
    const personal=get('SELECT notice,ending FROM shelf_alley WHERE story=1')
    return personal && {...snap,personal}
  }
  function eligible(snap) {
    return snap && !snap.story.dropped && step('afternoon')==='read' && step('free')==='read' &&
      snap.memory.reads[1]?.id==='alley'
  }
  function prepare190(now) {
    return transaction(now,(state,at)=>{
      const snap=live(state,at)
      if (!eligible(snap) || at<opens || at>=opens+ttl) return status('empty')
      const [previous,current,extra]=snap.memory.reads
      const page=view(current)
      const notice=step('notice'), move=step('move')
      let request
      if (!notice) {
        request={phase:'notice',instructions:self+'你刚翻到了这一页。'+jot,page}
      } else if (!move && ['kept','blank'].includes(notice)) {
        request={phase:'move',instructions:self+choose,page,line:snap.personal.notice,
          options:menu.map(([id,label])=>({id,label}))}
      } else if (!step('ending') && ['read','reopened'].includes(move)) {
        request={phase:'ending',instructions:self+'你又打开了一页。'+jot,page,
          opened:view(move==='read'?extra:previous)}
      } else return status('empty')
      // The last line is optional even when the new read used the last unit.
      if (request.phase!=='ending' && fullyReserved(state)) return status('empty')
      const token=randomUUID()
      run("INSERT INTO shelf_steps VALUES(1,?,?,?,'issued',NULL,NULL)",request.phase,token,at+ttl)
      return {status:'issued',token,request}
    })
  }
  function finish190(token,raw,now) {
    const reply=parse(raw)
    return transaction(now,(state,at)=>{
      const snap=live(state,at)
      if (!eligible(snap) || typeof token!=='string') return status('stale')
      const row=get("SELECT stage FROM shelf_steps WHERE stage IN ('notice','move','ending') AND outcome='issued' AND token=?",token)
      if (!row) return status('stale')
      const {stage}=row
      function settle(outcome,page) {
        // A reopened page is resolved from the living first-day source.
        run('UPDATE shelf_steps SET token=NULL,outcome=?,page=? WHERE stage=?',
          outcome,outcome==='read'?JSON.stringify(page):null,stage)
        return page ? {status:outcome,page} : status(outcome)
      }
      if (stage!=='move') {
        if (!hasOnly(reply,'line') || !validLine(reply.line)) return settle('rejected')
        run(stage==='notice'?'UPDATE shelf_alley SET notice=?':'UPDATE shelf_alley SET ending=?',reply.line)
        return settle(reply.line ? 'kept' : 'blank')
      }
      if (!hasOnly(reply,'id') || !menu.some(([id])=>id===reply.id)) return settle('rejected')
      const {id}=reply
      if (id==='rest') return settle('rest')
      if (id==='drop') {
        run('UPDATE shelf_story SET dropped=1')
        return settle('drop')
      }
      if (id==='past') return settle('reopened',snap.memory.reads[0])
      if (fullyReserved(state)) return settle('budget')
      const page=alleyPage(id)
      if (!page) return settle('rejected')
      run('UPDATE space SET spent=spent+1')
      return settle('read',page)
    })
  }
  function state190(now) {
    return transaction(now,(state,at)=>{
      const snap=live(state,at)
      return snap ? {status:'ready',...snap.personal} : status('empty')
    })
  }
  return {prepare190,finish190,state190}
}
