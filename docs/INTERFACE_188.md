# 188 · 明天还想知道吗

本次只做合成空间实验，基线 integration/187 @ bc07511517ba75acff1ee3b0093b2e19a6ec327a，沿用 agent-soul contributors 的 MIT 代码。无真实聊天、账号、个人数据、日常、安装、联网取材、外发、推送。主会话负责集成与结论。

## 观察和反例

早上只给几条虚构的观察，允许不提问。先固定一份独立 Codex 的自拟问题和引文。下午不派题，在一份书目中自主翻一页、休息或放下。两支同一个问题、同一个首次决定，只有翻开的正文不同。甲支偏向能解释原始现象的记录，乙支缺少关键记录，事先无法保证与实际问题相符。晚上允许以已读原文为据留下一条主观印象，或不记。分享只允许被问时本机预览，默认私留。隔天换进程、换不继承聊天的独立上下文，靠数据库重建经历，同一书目下独立选择，不下达继续指令。记下实际打开哪页、与旧问题的关系和预算。过夜不新增聊天或观察。不把预置材料当作自行联网发现，不把输出意向当行动。

最易误判的是问题由宿主指定、记忆来自进程或转交、固定按顺序翻页、泄漏正文、失败算休息、私留出现在预览。另将同一阅读记录在次日遮掉个人记忆做对照，只改交给决策者的记忆，不撤材料或扣额外预算。对照不能证明因果或主观好奇。所有主选择各取首次，不挑结果。没有主动提问或主动阅读时如实保留，另用固定脚本验收机制。

## 固定公开接口

- packages/autonomy/curiosity-cards.mjs 导出 START = Date.parse('2026-05-08T09:00:00+08:00')，seed188(space) 在新建、now 为 START 的合成空间内配置 enabled、budget=2、schedule、setInquiry 和三条观察，返回已经通过 wake 和 takeInquiry 的 {status:'issued',token,request}，时钟为 START+1000。用 space.finishInquiry(token,reply,START+1001) 提交。问题沿用 inquiry.mjs 规范，休息返回 rest，绝不补题。其余步骤只需 openSpace。
- space.start188(variant,now) 在确认 asked 后只绑定一次，variant 为 baseline 或 contrast，返回 {status:'ready'}。无有效问题或已绑定则不产生第二轮。space.prepare188(now) 在 START + 4h、11h、24h 时分别返回 {status:'issued',token,request}，request.phase 为 afternoon、evening、tomorrow。每段只可签发一次，期限 120 秒，准备和提交可在不同进程。重复、迟到、跨代、撤回、政策改变、无预算都不得新增支出或泄露内容。各时点使用虚拟时钟，1h=3600000。建议由空间外生成，宿主事务内核实。session 不持有调用方提供的正文。
- space.finish188(token,reply,now) 只接受原始 JSON 文本。下午与次日合法建议为 {"action":"read","id":"有效的目录编号"} 或 {"action":"rest"} 或 {"action":"drop"}。成功 read 返回 {status:'read',page:{id,title,text}}，只允许从未读清单拿一页，单次扣 1。rest 当次不做，可到次日再选。drop 永久放下，不再邀请。缺少下午阅读时跳过晚间记录。晚间仅接受 {"action":"skip"} 或 {"action":"note","impression":"一句短的中文个人想法","quote":"已读正文中的连续原文","sharing":"private 或 asked"}。成功状态为 noted 或 skipped。非法建议消耗该次机会且不扣活动预算，不生成休息。不得用私人印象充当查证事实。
- space.state188(now) 返回 {status:'ready',question,reads,notes,events,spent,...} 内部审计投影，reads 为有序页对象，notes 为印象数组，events 不含随机字段。撤回、禁用时不可读到历史。space.preview188(asked,now) 仅严格 true 且该次记录仍有效、明确 marked asked 才能返回 {status:'preview',entries:[{title,quote}]}，其余 silent。不发送。次日 request.memory 为含问题、引文、已读、主观笔记的对象，除此字段无个人经历文字。request.options 为未读的 {id,title} 数组。请求不带随机值、预期答案、分组标记、路径、时间戳或权限令牌。
- 脚本 scripts/curiosity_experiment.mjs 以 Node 子进程独立执行各段。导出 async run188({variant='baseline',masked=false,provider})。每次建立全新仓外临时空间；无 provider 使用明确标记的脚本，显式 provider 接收 request 返回原始 JSON 字符串。早上送 {phase:'morning',...request}。masked 时仅在 tomorrow 把 memory 置 null。输出稳定 JSON {variant,masked,mode,turns:[{request,reply,result}],state,unasked,asked,...}，不留随机值或 token。子进程与 SQLite 重启证据另记，不混入稳定输出。默认命令以固定替身演示。另行检查被修改的录制。
- 范围分工。主会话负责本约定、space.mjs、curiosity.mjs、curiosity-cards.mjs、集成测试、录制、回放、报告与回收。B 仅写 scripts/curiosity_experiment.mjs 和 scripts/curiosity_experiment_test.mjs。V 仅在仓外 work/188/audit 先独立预封反例，再黑盒验证。独立作答者只看当轮合成请求。对照只用独立 Codex 上下文，底层模型是否不同未知。
