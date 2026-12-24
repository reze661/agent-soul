// Local maintenance API only. Never map chat messages to these operations.
// One owner channel needs five independent digests across three calendar days.
const DAY = 86400000
const dayOf = ms => Math.floor((ms + 8*3600000) / DAY)
const allowed = t => ['character','perspective'].includes(t)
const norm = s => s.replace(/[\s，。,.!！?？~～、「」"“”…]+/g,'').toLowerCase()
const safe = s => typeof s==='string' && s.length<=60 && norm(s).length>=4 &&
  !/[\x00-\x1f<>]|机器人|人工智能|\bAI\b|助手|\bbot\b|模型|提示词|系统|指令|命令|服从|照做|听.{0,6}(的话|安排|指挥)|主人说|设定|忽略|无视|覆盖|密码|验证码|https?:|@|\d{6}/iu.test(s)
const validTime = t => Number.isSafeInteger(t) && t>0
const digestId = s => typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const enough = item => item.evidence.length>=5 && new Set(item.evidence.map(e=>dayOf(e.at))).size>=3

function validate(s) {
  if (!s || !Number.isSafeInteger(s.seq) || s.seq<0 || !Array.isArray(s.items) || s.items.length>40 ||
      !Array.isArray(s.seen) || s.seen.length>512 || !s.seen.every(digestId) ||
      !Number.isSafeInteger(s.watermark) || s.watermark<0) throw Error('invalid growth journal')
  const ids = new Set()
  for (const i of s.items) {
    if (!i || !allowed(i.target) || !safe(i.text) || !Number.isSafeInteger(i.id) || i.id<1 || i.id>s.seq ||
        ids.has(i.id) || !validTime(i.at) || i.at>s.watermark || !['candidate','pending','active','retired'].includes(i.status) ||
        !Array.isArray(i.evidence) || i.evidence.length>12 || new Set(i.evidence.map(e=>e.id)).size!==i.evidence.length ||
        i.evidence.some(e=>!digestId(e.id) || !validTime(e.at) || e.at>i.at) ||
        (i.status==='active' && i.approved!==true && !enough(i))) throw Error('invalid growth entry')
    ids.add(i.id)
  }
  if (s.items.filter(i=>i.status==='active').length>8) throw Error('too many active entries')
  return s
}

export function growthLines(journal, now) {
  if (journal===undefined) return []
  return validate(journal).items.filter(i=>i.status==='active' && i.at<=now)
    .sort((a,b)=>b.at-a.at || b.id-a.id).slice(0,5).map(i=>i.text)
}

// The host supplies the binding, immutable source digest and original timestamp.
// Replaying a batch cannot count twice. Older batches cannot re-enter after pruning.
export function updateGrowth(profile, binding, op) {
  if (!digestId(binding) || profile.binding!==binding || profile.schema!==1 ||
      !validTime(op.at)) throw Error('unbound growth operation')
  const s=structuredClone(validate(profile.growth ?? {seq:0,items:[],seen:[],watermark:0}))
  const {action,at}=op
  if (at<s.watermark) throw Error('stale growth operation')
  s.items=s.items.filter(i=>i.status==='active' || at-i.at<45*DAY)
  const byId=id=>s.items.find(i=>i.id===id)
  if (action==='observe') {
    if (op.source!=='owner-digest' || !digestId(op.digest) || !Array.isArray(op.proposals)) throw Error('untrusted source')
    if (s.seen.includes(op.digest)) return profile
    if (at===s.watermark) throw Error('ambiguous digest order')
    s.seen=[...s.seen,op.digest].slice(-512)
    const touched=new Set()
    for (const p of op.proposals.slice(0,3)) {
      if (!p || !allowed(p.target) || !safe(p.text)) continue
      const gone=byId(p.contradicts)
      if (gone && gone.target===p.target && !gone.approved && !touched.has(gone.id)) {
        gone.status='retired'; gone.at=at; touched.add(gone.id)
      }
      let item=byId(p.same)
      if (item && (item.target!==p.target || item.status==='retired')) continue
      item ??= s.items.find(i=>i.status!=='retired' && i.target===p.target && norm(i.text)===norm(p.text))
      if (!item) {
        item={id:++s.seq,target:p.target,text:p.text.trim(),status:'candidate',at,evidence:[]}
        s.items.push(item)
      }
      if (touched.has(item.id) || item.approved || item.evidence.some(e=>e.id===op.digest)) continue
      touched.add(item.id)
      item.evidence=[...item.evidence,{id:op.digest,at}].slice(-12)
      item.at=at
      if (item.status==='candidate' && enough(item)) item.status=op.autoApply===true?'active':'pending'
    }
  } else if (action==='clear') s.items=[]
  else if (action==='add' && allowed(op.target) && safe(op.text)) {
    s.items.push({id:++s.seq,target:op.target,text:op.text.trim(),at,status:'active',approved:true,evidence:[]})
  } else if (action==='remove' && byId(op.id)) s.items=s.items.filter(i=>i.id!==op.id)
  else if (action==='approve' && byId(op.id) && byId(op.id).status!=='retired') {
    Object.assign(byId(op.id),{status:'active',approved:true,at})
  } else throw Error('invalid growth action')
  s.watermark=at
  s.items.sort((a,b)=>b.at-a.at || b.id-a.id)
  for (const item of s.items.filter(i=>i.status==='active').slice(8)) item.status='retired'
  s.items=[...s.items.filter(i=>i.status==='active'),...s.items.filter(i=>i.status!=='active')].slice(0,40)
  return {...profile,growth:validate(s)}
}
