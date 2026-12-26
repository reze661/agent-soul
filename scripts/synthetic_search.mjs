// Original fictional records for local replay. The .test URLs are citations only.
import { once } from 'node:events'
import { createServer } from 'node:http'

const articles={
  'window-log':{
    title:'栖灯院东窗值日簿 · 雨停后的两处石阶',
    text:'五月八日十六点，栖灯院的雨停了。十六点二十，我拿白纸轻按南北两面墙下的第三级石阶。北墙的纸没有湿，南墙的纸留了水印。按这次记录，北墙的石阶先干。'
  },
  'gate-log':{
    title:'栖灯院门房手记 · 五月八日的白纸试验',
    text:'五月八日十六点二十，雨停了二十分钟。我用白纸按过栖灯院南北两面墙下的第三级石阶。南墙的纸是干的，北墙的纸上还有水印。我记下的是南墙的石阶先干。'
  },
  'old-notice':{title:'栖灯院旧告示 · 雨后石阶观察表'},
  'paper-damp':{
    title:'纸张卷曲和湿度变化 · 同批试纸的对照记录',
    text:'同一张纸裁成的二十条试纸分成两组。靠近湿布的一组卷边更早。一个月后揭下时，两组各有一条从胶点处断开。没有测量拉力。'
  },
  'paper-light':{
    title:'日光老化会伴随脆化吗 · 六周后的抗张强度读数',
    text:'窗边十张样纸有三张卷起。六周后，向阳组的平均拉断力比避光组低。没有逐张标注卷曲先后，也没有记录揭下时是否断裂。'
  },
  'lamp':{title:'纸灯制作 · 湿度变化与灯罩颜色',text:'旧纸灯的灯罩换过两次。手记只记了每次更换的颜色，没有留下使用的纸种和日期。'},
  'ferry':{title:'渡口的木椅 · 船靠岸时的轻响',text:'渡口管理员只记下了船到岸的时刻，候船厅里当时有几把木椅在响并没有留下记录。'}
}
const library=['paper-damp','paper-light','lamp','ferry','window-log','gate-log']
// Deterministic whole-term ranking. A different query can return different pages.
export function rankTitles(query) {
  const terms=[...new Set(query.split(/ +/u).filter(Boolean))]
  return library.map(slug=>({slug,score:terms.filter(t=>articles[slug].title.includes(t)).length}))
    .filter(hit=>hit.score>0).sort((a,b)=>b.score-a.score).slice(0,8).map(hit=>hit.slug)
}
const pages={
  library,
  skip:[], headline:['window-log'], empty:[], broken:['old-notice'], error:[],
  read:['window-log'], conflict:['window-log','gate-log']
}
const urlFor=slug=>'https://example.test/article/'+slug

// Tests can intercept a request with async (req,res) => { ...; return true }.
// Returning false falls through to the usual response, e.g. after a delay.
export async function startFixture(mode,override) {
  if (!Object.hasOwn(pages,mode) || (override!==undefined && typeof override!=='function'))
    throw Error('unknown synthetic search fixture')
  const requests=[], slugs=pages[mode]
  const server=createServer(async (req,res)=>{
    requests.push(req.url)
    function send(code,body) {
      if (res.destroyed || res.writableEnded) return
      res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'})
      res.end(JSON.stringify(body))
    }
    try {
      if (req.method!=='GET') return send(405,{error:'method'})
      if (override && await override(req,res)) return
      if (req.url.startsWith('/search?')) {
        const params=new URLSearchParams(req.url.slice(8))
        if (params.size!==1 || !params.get('q')?.trim()) return send(400,{error:'query'})
        if (mode==='error') return send(503,{error:'unavailable'})
        const found=mode==='library'?rankTitles(params.get('q')):slugs
        const results=found.map(slug=>({title:articles[slug].title,url:urlFor(slug)}))
        return send(200,{results,unresponsive_engines:[]})
      }
      const slug=slugs.find(id=>req.url==='/article/'+id)
      if (!slug || !articles[slug].text) return send(404,{error:'missing'})
      return send(200,{url:urlFor(slug),text:articles[slug].text})
    } catch {
      if (res.headersSent) res.destroy()
      else send(500,{error:'fixture'})
    }
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  async function close() {
    if (!server.listening) return
    const closed=once(server,'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  return {port:server.address().port,requests,close}
}
