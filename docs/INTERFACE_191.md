# 191 · 两次经过

父版 integration/190 @ 3d3e21b2988f9642b6b6e725e45b1860b1cbbd4e。MIT，agent-soul contributors。仅限显式启用的本机合成实验，模拟时钟，SQLite 与真实子进程。日常、真实账号、产品模型、安装、网络取材和外发均不在范围内。旧入口行为不变。

## 事前判据

190 出现了两种兴趣。一种要拿另一天同一路段的观察作比较，另一种要跟着同一段情景往下看。两份材料都关于同一只猫，题名只给时间和地点，不写“答案”、观察结果或建议。也可换兴趣、休息或放下。选择前仅允许看到已读的两页、按条件可见的自留句、动作菜单和中性说明。可在选页的同时顺手留一句想看的东西，也可完全不写，不追问理由。

主条件保留两句。对照只保留较早一句、只保留较晚一句、两句全遮。每种各做正序和菜单反序，合计八份选择。只改变规定字段，不对答案做筛选。若两种顺序下，仅较早一句时都选另日、仅较晚一句时都选当晚，才称为“两种兴趣对应的选择出现一致切换”。只要一边不满足就不下这个结论。两句全遮也选同页时，保留故事惯性或标题偏好解释。每份不同请求只在独立 Codex 上下文取最先一份答复，相同请求原答复用。

选择后核对程序是否实际取页、扣费、交付。只有在打开前写出了可区分情形的观察目标，且实际打开了对应材料，才把该条记为有明确目标的查证尝试。只选对书名不计。新页之后只给已读的两页与新页正文，可再留一句，不给之前的私句、选择时的想法或期待答案。新窗口读到了文字不能证明原先的目标持续存在。单次观察不足以认定固定习性。拒答、休息、放下都不再追问，不做强制补测。测试驱动中写定的动作不计为参与者选择。

## 实现合同

- 以 190 a-lamp 为上游。先用 seed188(space,4) 和 history189('lamp')，将启动改成 start191('baseline',START+1002)，回放 189 直读 alley 及 190 的 notice、move（next）、ending。沿用 190 全部时点。三页均为真实活读页。库内旧私句由宿主取回，不在仓内写死录制。188–190 旧启动均不能启用 191。未直接读猫、未取 next、未结算 ending（kept 或 blank）、无剩余读页额度、撤回或停排均不得开始。
- T=START+24h+1200000。prepare191(now) 只在 [T,T+120000) 依序签发，{status:'issued',token,request} 或 {status:'empty'}，票自签发起 120000ms 有效，等于截止即失效。finish191(token,raw,now) 一次性消费，拒绝非文本、未知动作、额外字段、重复键或非法私句，返回 {status:'rejected'} 且停在本阶段。错票、旧入口、过期、跨空间或撤回均 stale。撤权级联清理。不重领，不补答。
- pick 请求严格为 {phase:'pick',instructions,pages:[{title,text},{title,text}],lines:[notice,ending],options:[{id,label}]}。pages 为 190 的 alley、next，绝无昨日材料。五项代号 u（当晚后续），v（另一日同地），w（换到画室），rest，drop。只收 JSON 文本 {"id":"u"} 或 {"id":"u","line":""} 这种格式，line 可省略或空串，其余规则同 190，最多 120 UTF-16 单元。read 回 {status:'read',page:{id,title,text}}，仅扣一页。rest/drop 只返回对应 status，后者置 dropped，不再签发。选择时的可选私句和动作一起提交，只供审计。
- 仅真读后可领 seen（即使刚用尽额度），请求严格为 {phase:'seen',instructions,pages:[{title,text},{title,text}],opened:{title,text}}，不提供任何私句或其它菜单。按 190 标准收 {"line":"..."}，结果 kept 或 blank。state191(now) 仅本机审计，{status:'ready',pick,seen}，未答字段 null，答过但没写为 ''。未启用或已撤销返回 {status:'empty'}。原 state188 增加读页与 pick/seen 事件，旧 notes、state190 与 preview188 不接收新私句。
- B 仅写 scripts/fork_experiment.mjs 和 scripts/fork_experiment_test.mjs。参考 190 的驱动，实现 async run191({prior,visible='both',reverse=false,provider,onProcess})。prior 为调用者传入的三份 190 原答文本组成的对象 {notice,move,ending}，move 必须成功读 next。默认 prior 使用自拟、与本次真实私句无关的合成例。189 固定 {"id":"alley"}。每次准备、提交和审计均分子进程重开，回调 onProcess({op,pid})。provider 只接收深拷贝的 191 请求。visible='both'|'first'|'last'|'neither' 只把 pick.lines 中不可见的位置改为 ''，reverse 仅反转 pick.options。时点 T+0/1、2/3、审计+4。返回 {visible,reverse,mode,turns:[{request,reply,result}],state,personal,current,asked,unasked}，仅收录 191 阶段，分别取 state188、state190、state191、两种 preview188。无 provider 的程序自测标记 offline-stub。不得出错后代答或重试。
- 主会话负责核心、故障测试、录制、回收与集成。V 先在仓外预封再用公开接口独立黑盒复测。R 仅对录制和来源作独立复算及语义复核。所有上下文独立，禁止读取私人目录或把原始私句抄入报告。