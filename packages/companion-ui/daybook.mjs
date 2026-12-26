// Construct one view from the notebook's authorized snapshot. No persistence,
// model, system telemetry, group messages or guesses from a missing day.
export function journalView(data,chosen) {
  const local=at=>new Date(at+28800000).toISOString().slice(0,16)
  const toDay=at=>local(at).slice(0,10)
  const known=new Set(), events=[], pages=[], quotes=[], plans=[]
  const today=data.today
  const day=chosen && chosen<=today ? chosen : today
  const atDay=(kind,row,date,at,text,label,icon,tab)=>{
    if (date>today) return
    known.add(date)
    if (date===day) events.push({kind,row,date,at,text,label,icon,tab,time:at?local(at).slice(11):''})
  }
  for (const row of data.memories) {
    const date=toDay(row.at)
    if (date>today)continue
    quotes.push(row)
    atDay('quote',row,date,row.at,row.text,row.correction?'原话 · 后来有纠正':row.source==='migration'?'从旧记录迁入的原话':'你说过','chat','sources')
    if (row.correction) {
      const c=row.correction
      atDay('correction',row,toDay(c.at),c.at,c.text,'人工纠正 · 待核实','pen','sources')
    }
  }
  for (const row of data.agenda?.plans||[]) {
    const date=toDay(row.at)
    if (date>today)continue
    plans.push(row)
    // Mention time and original words belong to the source day. An edited due
    // date is never evidence that the activity actually happened on that day.
    const label={held:'提过的约定 · 跟进已暂停',moved:'提过的约定 · 后来改期',kept:'提过的约定 · 沿用原约定',open:'提过的约定'}[row.state]
    atDay('plan',row,date,row.at,row.original,label,'clock','agenda')
  }
  if (!data.suspended) for (const row of data.diary) {
    if (row.day>today)continue
    // A reviewed page can have been written later. Do not invent a clock time.
    if (row.day===day) pages.push(row)
    atDay('diary',row,row.day,null,row.text,'这一天的日记 · 已复核','pen','diary')
  }
  events.sort((a,b)=>(b.at||0)-(a.at||0))
  const profile=data.suspended?null:data.people.find(r=>toDay(r.at)<=today)
  const note=pages.sort((a,b)=>b.at-a.at)[0]
  // Curate only the three-line home excerpt. Do not infer shared
  // provenance or remove either record from the full day.
  const seen=new Set(),visible=[]
  for (const e of events) {
    if (e.kind==='diary' || seen.has(e.text))continue
    if (e.kind==='quote' && ((e.row.correction && toDay(e.row.correction.at)===day) || events.some(p=>p.kind==='plan' && p.at===e.at && p.text===e.text))) continue
    if (e.kind==='plan' && e.row.state==='moved' && events.some(c=>c.kind==='correction'&&c.text===e.row.text))continue
    seen.add(e.text);visible.push(e)
    if (visible.length===3) break
  }
  const latest=quotes.sort((a,b)=>b.at-a.at)
  const pending=plans.filter(p=>p.state!=='held').sort((a,b)=>(a.due??Infinity)-(b.due??Infinity)||b.at-a.at)
  const next=pending.find(p=>p.due && toDay(p.due)>=today) || pending.find(p=>p.due===null) || pending[0]
  const memory=latest.find(r=>!seen.has(r.correction?.text||r.text) &&
    (r.correction?.text||r.text)!==next?.text && !visible.some(e=>e.row===r))
  return {today,day,quoteCount:latest.length,planCount:pending.length,repeated:!!next && seen.has(next.text),dates:[...known].sort().reverse(),events,visible,note,profile,memory,next,
    limited:data.truncated||!!data.agenda?.truncated,suspended:!!data.suspended}
}
