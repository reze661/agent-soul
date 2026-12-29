# 大肥鱼的独立生活 · 第一个可运行原型

接续 192 选页实验。第一步验证人在不在前面与她是否继续活动可以分开。用户打开独立页面、开始、离开、返回，能看到实际时间、做了什么、之前哪件事影响了选择、对应材料或作品。看不到她私留的句子。允许换兴趣、休息、留下未完事项、重新拾起、资料撤回。使用可解释的本地规则和有限合成素材，公开标出边界。没有接日常或产品模型、真实账号、网络取材、安装、开机自启、外部通知。原首页、形象和六组导航不改动。上游 MIT，agent-soul contributors。

## 模块边界

引擎为 packages/autonomy/life192.mjs。无外部依赖的 ES 模块，浏览器和 Node 同用（允许 import 仅指向同目录纯模块 ./life192-books.mjs，下游把二者合并时只去掉 import 和 export）。仅导出以下函数，供主机和页面调用。所有时间为 Unix 毫秒。与现有猫、画室、码头材料保持连续，复用获许可的合成内容或纯逻辑。避免复制程序测试原答与私人内容。选择基于经历、余力、当前可用材料与未完事项，能产生可核查的跨轮变化；不能把固定时间线当作独立判断。

- createLife(now) 创建全新暂停状态，普通可 JSON 复制对象，state.v===1。公开函数均不改变传入状态。advanceLife(state,now) 到期时至多做一件事，未到期或暂停不做，按实际 now 签时，不因进程关闭补写过去活动。同一时刻多次调用只能成功一次，重启沿用。commandLife(state,action,now) 返回下个 state。action 严格为 {type:'start'|'pause'}、{type:'pace',value:'normal'|'quick'} 或 {type:'access',topic:'cat'|'art'|'harbor',enabled:boolean}。非法输入抛错，暂停优先，start 首次立即真正做一件事，重复 start 不推进。常速每 5 分钟，观察模式每 15 秒，仅改间隔不伪造时间。暂停或休眠时不补写。关闭一类材料立即撤回相关派生记录、未完事项及可见内容，恢复许可不能凭空恢复旧经历。无材料可休息。历史有上限，不能泄漏内部私人信息。
- viewLife(state) 返回纯 JSON {v:1,running:boolean,pace:'normal'|'quick',nextAt:number|null,startedAt:number|null,energy:0..100,access:{cat:boolean,art:boolean,harbor:boolean},events:[...],pending:null|{topic,title},interests:{cat:number,art:number,harbor:number}}。事件最早在先，结构 {id:string,at:number,kind:'read'|'compare'|'make'|'rest',topic:'cat'|'art'|'harbor'|null,title:string,detail:string,reason:string,sources:[{title,text}],work:null|{title,lines:string[]}}。所有文字为可以公开展示的事实和规则依据，成果应有实际生成内容。不得假称网络、实物或产品模型行动。UI 的“今天和昨天”按本地日期由主会话从公开 events 筛选。
- 独立主机为 scripts/life_host.mjs。导入 ../packages/autonomy/life192.mjs 四函数。export async function startHost({directory,html,port=0,now=Date.now,intervalMs=1000})，directory 是主会话提供的本机绝对路径，需可新建，html 是完整 HTML 字符串。返回 {url,close}，close 可 await，多次调用安全。Node 24 内置 SQLite，独立库，服务器只在 127.0.0.1；不得访问日常或存储任何账号。setInterval 主动 tick，绝不依赖网页在前台，关闭界面后进程活着仍能活动，GET 纯读。事务处理并发和重开。无自动联网、无安装。url 形如 http://127.0.0.1:<port>/#<随机令牌>，GET / 只发 html，GET /api/view、POST /api/act（JSON action）均需 Authorization: Bearer <令牌>，返回 viewLife 直接结果，禁止跨源，限制 Host 和体积，不输出私有状态。POST /api/stop 同样校验，先暂停再退出。非法输入不变更。宿主不启动浏览器，主会话写启动器。服务端测试只用临时路径和回环。默认阻止同一目录启动第二个并发调度器，崩溃后允许恢复。
- 分工。E 负责 life192.mjs、life192-books.mjs 与 scripts/life_engine_test.mjs。H 负责 scripts/life_host.mjs 和 scripts/life_host_test.mjs。主会话负责页面、生成脚本、启动器、端到端验证与集成。V 先预封再独立验收。任何模块不得默认启动或改动旧版。
