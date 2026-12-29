// An opt-in second morning. The free menu is independent of yesterday:
// no titles removed, no default action and no memory content in the invitation.
import { randomUUID } from 'node:crypto'
import { START } from './curiosity-cards.mjs'

const opens = START + 24 * 3600000
const ttl = 120000
const kinds = ['question','page','note']
const activities = [
  ['studio','读一页《颜料在纸上相遇》','纸样上，先铺的黄色水彩干透后再罩上蓝色，交叠处呈绿色。纸面越湿，交界处那条绿边就越宽。'],
  ['question','翻手记，看看曾经留下的问题'],
  ['harbor','读一页《航标灯的两处视线》','同一秒拍下的两张照片里，右侧照片中的风车叶片遮住灯光，左侧照片上却还有一个明亮的白点。'],
  ['rest','歇一会儿'],
  ['note','翻手记，看看自己当时的想法'],
  ['alley','读一页《巷口猫的傍晚路线》','巷口的定时照片里，猫在岔路上停了一下。端着浅碗的掌柜刚从它面前走过。下一张，猫跟在了他后面。'],
  ['page','翻手记，重看当时读过的原文'],
  ['drop','把这件事放下']
]
const instructions = '你是知道自己是 AI 的大肥鱼。现在有一段空闲，没有人给你派任务。随自己的心意选一项。看到的内容仅供参考。只回一个 JSON 对象 {"id":"所选代号"}。'
const options = after => activities.filter(([id])=>!after || !kinds.includes(id)).map(([id,label])=>({id,label}))
const status = status => ({status})

export function page189(id) {
  const row = activities.find(a=>a[0]===id && a.length===3)
  if (row) return {id,title:row[1].slice(4,-1),text:row[2]}
}

// No copied text in the access log. Recheck live inputs again when delivering
// the chosen fragment. Revoking the root cascades through the story and steps.
export const recallSchema = `
  CREATE TABLE shelf_recall (
    story INTEGER PRIMARY KEY REFERENCES shelf_story(slot) ON DELETE CASCADE,
    kind TEXT CHECK(kind IN ('question','page','note'))
  ) STRICT;
  INSERT INTO shelf_recall(story) VALUES(1);
`
function fragment(kind,memory) {
  if (kind==='question') return memory.question
  if (kind==='page') return memory.reads[0]?.text
  if (kind==='note') return memory.notes[0]?.impression
}

export function recallStore({get,run,transaction,snapshot,enabled,expire,fullyReserved,parse}) {
  function current(state,at) {
    if (!enabled() || at<opens) return null
    expire(at)
    const snap=snapshot(state)
    if (!snap || snap.story.dropped || !get('SELECT 1 FROM shelf_recall')) return null
    return snap
  }
  function prepare189(now) {
    return transaction(now,(state,at)=>{
      const snap=current(state,at)
      if (!snap || fullyReserved(state) || at>=opens+ttl) return status('empty')
      const first=get("SELECT outcome FROM shelf_steps WHERE stage='free'")
      const after=!!first
      if (after && (!['recalled','missing'].includes(first.outcome) ||
          get("SELECT 1 FROM shelf_steps WHERE stage='after'"))) return status('empty')
      const phase=after?'after':'free'
      const request={phase,instructions,options:options(after)}
      if (after) {
        const {kind}=get('SELECT kind FROM shelf_recall')
        const text=fragment(kind,snap.memory)
        if (!kinds.includes(kind) || Boolean(text)!==(first.outcome==='recalled')) throw Error('recall changed')
        request.record=text ? {kind,text} : null
      }
      const token=randomUUID()
      run("INSERT INTO shelf_steps VALUES(1,?,?,?,'issued',NULL,NULL)",phase,token,at+ttl)
      return {status:'issued',token,request}
    })
  }
  function finish189(token,raw,now) {
    const reply=parse(raw)
    return transaction(now,(state,at)=>{
      const snap=current(state,at)
      if (!snap || typeof token!=='string') return status('stale')
      const step=get("SELECT stage FROM shelf_steps WHERE stage IN ('free','after') AND token=? AND outcome='issued'",token)
      if (!step) return status('stale')
      function settle(outcome,details={}) {
        run('UPDATE shelf_steps SET token=NULL,outcome=?,page=? WHERE stage=?',
          outcome,details.page ? JSON.stringify(details.page) : null,step.stage)
        return {status:outcome,...details}
      }
      if (!reply || Object.keys(reply).length!==1 || !Object.hasOwn(reply,'id') ||
          !options(step.stage==='after').some(o=>o.id===reply.id)) return settle('rejected')
      const {id}=reply
      if (id==='rest') return settle('rest')
      if (id==='drop') {
        run('UPDATE shelf_story SET dropped=1')
        return settle('drop')
      }
      if (fullyReserved(state)) return settle('budget')
      if (kinds.includes(id)) {
        if (run('UPDATE shelf_recall SET kind=? WHERE kind IS NULL',id).changes!==1)
          throw Error('duplicate recall')
        return settle(fragment(id,snap.memory) ? 'recalled' : 'missing',{kind:id})
      }
      const page=page189(id)
      if (!page) return settle('rejected')
      run('UPDATE space SET spent=spent+1')
      return settle('read',{page})
    })
  }
  return {prepare189,finish189}
}
