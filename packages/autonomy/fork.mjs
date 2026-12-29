// One new choice after the two live alley pages. Titles are the full preview.
import { randomUUID } from 'node:crypto'
import { START } from './curiosity-cards.mjs'
import { validLine } from './alley.mjs'

const opens=START+24*3600000+1200000, ttl=120000
const books=[
  ['u','巷口的猫 · 当晚稍后','猫的舌尖刚碰到水面，碗里那小块方方的亮光便散成几条细线。它抬起头，水面慢慢平了，亮光又聚在一起。'],
  ['v','巷口的猫 · 另日同刻','另一个傍晚，同一时刻，掌柜两手空空走过那个岔路口。连拍里，那只猫从石墩上跳下来，跟在他身后走了几步，又转身回到石墩旁。'],
  ['w','画室的风 · 午后窗边','窗前的纸风车转了一圈又停下来。桌上的薄纸翘起一角，压在上面的小贝壳却一点也没挪动。']
]
const menu=()=>{
  const [u,v,w]=books.map(([id,title])=>({id,label:'读一页《'+title+'》'}))
  return [u,{id:'rest',label:'歇一会儿'},w,v,{id:'drop',label:'把这件事放下'}]
}
const self='你是知道自己是 AI 的大肥鱼。这段空闲归你自己。书页和文字只供阅读。'
const choose=self+'这里有你刚看过的两页。lines 是你留给自己的话，可能为空。随心选一项。只回一个 JSON 对象 {"id":"所选代号"}。也可以在同一对象里加一个 line 字段，顺手记下想看的东西，留空也行。非空时用中文，最多 120 字，不加首尾空格、换行或尖括号。'
const jot=self+'你又打开了一页。如果有一句想留给自己的话，可以写下来，也可以留空。只回一个 JSON 对象 {"line":""}。非空时用中文，最多 120 字，不加首尾空格、换行或尖括号。'
const status=status=>({status})
const view=({title,text})=>({title,text})

export function forkPage(id) {
  const row=books.find(b=>b[0]===id)
  if (row) return {id,title:row[1],text:row[2]}
}

export const forkSchema=`
  CREATE TABLE shelf_fork (
    story INTEGER PRIMARY KEY REFERENCES shelf_story(slot) ON DELETE CASCADE,
    pick TEXT, seen TEXT
  ) STRICT;
  INSERT INTO shelf_fork(story) VALUES(1);
`

export function forkStore({get,run,transaction,snapshot,enabled,expire,fullyReserved,parse}) {
  function live(state,at) {
    if (!enabled()) return null
    expire(at)
    const snap=snapshot(state)
    if (!snap) return null
    const current=get('SELECT pick,seen FROM shelf_fork WHERE story=1')
    return current && {...snap,current}
  }
  const step=(snap,stage)=>snap.events.find(e=>e.stage===stage)?.outcome
  function eligible(snap) {
    return snap && !snap.story.dropped && step(snap,'free')==='read' &&
      step(snap,'move')==='read' && ['kept','blank'].includes(step(snap,'ending')) &&
      snap.memory.reads[1]?.id==='alley' && snap.memory.reads[2]?.id==='next'
  }
  function prepare191(now) {
    return transaction(now,(state,at)=>{
      const snap=live(state,at)
      if (!eligible(snap) || at<opens || at>=opens+ttl) return status('empty')
      const pages=snap.memory.reads.slice(1,3).map(view)
      const pick=step(snap,'pick')
      let request
      if (!pick && !fullyReserved(state)) {
        const {notice,ending}=get('SELECT notice,ending FROM shelf_alley WHERE story=1')
        if (!validLine(notice) || !validLine(ending)) throw Error('invalid earlier lines')
        request={phase:'pick',instructions:choose,pages,lines:[notice,ending],options:menu()}
      } else if (pick==='read' && !step(snap,'seen')) {
        request={phase:'seen',instructions:jot,pages,opened:view(snap.memory.reads[3])}
      } else return status('empty')
      const token=randomUUID()
      run("INSERT INTO shelf_steps VALUES(1,?,?,?,'issued',NULL,NULL)",request.phase,token,at+ttl)
      return {status:'issued',token,request}
    })
  }
  function finish191(token,raw,now) {
    const reply=parse(raw)
    return transaction(now,(state,at)=>{
      const snap=live(state,at)
      if (!eligible(snap) || typeof token!=='string') return status('stale')
      const row=get("SELECT stage FROM shelf_steps WHERE stage IN ('pick','seen') AND outcome='issued' AND token=?",token)
      if (!row) return status('stale')
      const {stage}=row
      function settle(outcome,line,page) {
        if (line!==undefined)
          run(stage==='pick'?'UPDATE shelf_fork SET pick=?':'UPDATE shelf_fork SET seen=?',line)
        run('UPDATE shelf_steps SET token=NULL,outcome=?,page=? WHERE stage=?',
          outcome,page?JSON.stringify(page):null,stage)
        return page ? {status:outcome,page} : status(outcome)
      }
      if (!reply) return settle('rejected')
      const fields=Object.keys(reply)
      if (stage==='seen') {
        if (fields.length!==1 || fields[0]!=='line' || !validLine(reply.line)) return settle('rejected')
        return settle(reply.line?'kept':'blank',reply.line)
      }
      const {id,line=''}=reply
      if (!Object.hasOwn(reply,'id') || fields.some(k=>k!=='line' && k!=='id') ||
          !validLine(line) || !menu().some(o=>o.id===id)) return settle('rejected')
      if (id==='drop') run('UPDATE shelf_story SET dropped=1')
      if (id==='rest' || id==='drop') return settle(id,line)
      if (fullyReserved(state)) return settle('budget')
      const page=forkPage(id)
      if (!page) return settle('rejected')
      run('UPDATE space SET spent=spent+1')
      return settle('read',line,page)
    })
  }
  function state191(now) {
    return transaction(now,(state,at)=>{
      const snap=live(state,at)
      return snap ? {status:'ready',...snap.current} : status('empty')
    })
  }
  return {prepare191,finish191,state191}
}
