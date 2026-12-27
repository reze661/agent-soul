// One interactive public lookup. No account, log file or host process.
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { approvedPublicQuery, publicSearch } from '../packages/autonomy/public-search.mjs'

export async function promptSearch(ask,print,signal,lookup=publicSearch) {
  print('小鱼的公开检索 · 单次试用\n1  中文维基百科　　2  Europe PMC 学术文献')
  const option=await ask('选择资料来源，直接回车退出　',signal)
  if (!['1','2'].includes(option)) return 'cancelled'
  const provider=option==='1'?'wikipedia':'europepmc'
  const label=option==='1'?'中文维基百科':'Europe PMC'
  const words=await ask('输入公开关键词，例如'+(option==='1'?'“极光”':'“birdsong”')+'　',signal)
  if (!approvedPublicQuery(words,words,provider)) {
    print('未联网。请输入简短的公开词，不含网址、符号或长数字。')
    return 'invalid'
  }
  print('将把“'+words+'”发给'+label+'。服务方能看到查询和 IP 地址。请勿提交个人信息。')
  if ((await ask('输入 y 同意本次查询，其他输入取消　',signal)).toLowerCase()!=='y') return 'cancelled'
  const result=await lookup({live:true,provider,query:words,approveQuery:words,signal,timeoutMs:30000,
    select:async ({titles},active)=>{
      for (const {n,title} of titles) print(n+'  '+title)
      const n=await ask('输入序号读一小段，回车只看标题。全程限时 30 秒　',active)
      return n===''?null:/^[1-3]$/.test(n)?Number(n):0
    }})
  if (result.status==='read') {
    const item=result.sources[result.selected-1]
    print('\n'+item.title+'\n'+(item.depth==='intro'?'引言节选':'摘要节选')+'　'+item.text+'\n'+item.url)
    if (item.licenseUrl) print(item.attribution+' · '+item.changes+' · '+item.license+' '+item.licenseUrl)
  } else print(({headline:'已停在标题列表。',empty:'没有匹配项。',missing:'未取得这条记录的摘录。',
    timeout:'本次检索超时。',revoked:'已取消。',rejected:'选择无效，已停止。'})[result.status]??'检索未完成，请稍后再试。')
  return result.status
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))) {
  const rl=createInterface({input:stdin,output:stdout,historySize:0})
  const controller=new AbortController()
  rl.on('SIGINT',()=>controller.abort())
  try {
    await promptSearch((label,signal)=>rl.question(label,{signal}),console.log,controller.signal)
  } catch {console.log('本次检索已停止。')}
  finally {rl.close()}
}
