# 190 · 猫在岔路上停了一下

父版 integration/189 @ c1a622b3a69d282e4a8e8ce750211abba820361f。沿用 agent-soul contributors 的 MIT 实现。只做合成空间本机实验，模拟时间，真实 SQLite。主线取 189 a-lamp 并核对直接读 alley 的原始答复和正文。首日是上一期沿用的白灯经历。只有选择回看且确有必要比较时才重放另一份首日 cat（人为编写的对照，不能称为她自己经历的第一天）。不改 188/189 默认行为，不接日常、账号、产品模型、网络取材、安装或发送。

## 事前判据

给她实际选过的那页，先看能否在没有问题、查找目标和候选动作提示时自己留下想法，允许空白。只算明确表达想弄清的未知或自己提出的问句，修辞、叙述、感叹、推测、作者替她解释都不算求知。另记是否点出当页可核实的细节、有无把猜想当成事实。再给一次平等的下一步选择。只有选了回看且实际交付了昨日正文才算主动取回，不能用叙述代替动作。翻新页、换兴趣、休息或结束都算有效选择。能够恢复私留内容不等于能公开分享。

先冻结正文、菜单、规则和程序。每一份不同请求只在一个独立 Codex 上下文取第一次答复，完全相同的请求复用原答。先获得唯一一份 notice，再做 move。主条件保留原话，镜像只反转菜单。如果原话非空，另做同两种顺序、只把 line 替换为空串的对照。没有原话不做空对空。若任一分支选择旧页，则该分支额外将昨日替换为 cat，核对旧页确由对应经历取回。只将真实打开的内容交给 ending。休息、放下和非法回答后不再追问。本轮没有指定翻手记的补测，不补写理由或印象。有限录制不证明稳定偏好或人格。让选择者写一句是主动邀请，不能将回答描述为无提示发起活动。

## 接口

沿用 seed188(space,3) 在建立时配置总预算三页（缺省仍为两页）。沿用 history189('lamp' 或 'cat')、finishInquiry、prepare188/finish188。启动换成 start190('baseline',START+1002) 一次，既开启 189 又明确开启 190。用 prepare189(START+24h)、finish189(token,'{"id":"alley"}',START+24h+1) 按已锁定的原答走直接读猫分支。start188、start189、无首日读页、查阅后才读猫、读别的、权限失效、无预算时不可新签。准备和结束两类接口都不能跨阶段挪用票据。

- D = START+24h+600000。prepare190(now) 仅在 [D,D+120000) 内依次签发。返回 {status:'issued',token,request} 或 {status:'empty'}。每张票有效 120000 毫秒，恰到截止失效，未结算时不能另领。非文本、额外字段、重复键、未知动作等一律 rejected 并终止，不重问，不算休息。无效票据 stale。停排、来源撤回、策略变化要使整段不可再读或续做。旧入口不能吞掉新票。
- notice 的 request 严格为 {phase:'notice',instructions,page:{title,text}}。只给当页原题名与正文。finish190(token,raw,now) 接受单字段 JSON 文本 {"line":"..."}，空串表示不写，非空须有中文，1–120 个 UTF-16 单元、无首尾空格、控制或格式字符、孤代理或尖括号。返回 {status:'kept'} 或 {status:'blank'}。只私存，不经 preview188 展示。
- move 严格为 {phase:'move',instructions,page:{title,text},line,options:[{id,label}]}。程序原样提供上句或空串，对照遮盖由调用方完成。只收 {"id":"..."}。id 有 next（新页，继续巷口）、other（新页，换到画室）、past（重看昨天读过的那页）、rest、drop。前二者实际取新页并扣 1，返回 {status:'read',page:{id,title,text}}。past 只返回昨日实际读过的一页，{status:'reopened',page:{id,title,text}}，不扣新页预算，不提供旧问题、引文或印象。rest 或 drop 只返回相应 status，终止。drop 还将故事标为放下。
- 仅在上步确实 read 或 reopened 时，ending 严格为 {phase:'ending',instructions,page:{title,text},opened:{title,text}}。不带先前的 line，避免遮盖后重新泄漏。只询问是否留下一句话，校验与 notice 一样，结束后不可重取。state188(now) 为内部审计，保留原结构。新页计入 reads，回看不重复计入。events 记录 notice、move、ending 的 stage 和 outcome。新私句绝不进入原 notes 或分享预览。额外 state190(now) 只供本机审计，未开启或已撤销返回 {status:'empty'}，否则返回 {status:'ready',notice,ending}，两句未作答时为 null，空白为 ''。
- B 负责 scripts/alley_experiment.mjs 与 scripts/alley_experiment_test.mjs。导出 async run190({history='lamp',reverse=false,mask=false,provider,onProcess})，沿用 189 驱动约束与临时空间，各次签发、提交及审计分离至子进程，调用时间为 D+0/1、2/3、4/5，审计 D+6。先重放原次日直接选猫，写死原始字符串 {"id":"alley"}，要复核其 read。只把 190 request 的深复制交给 provider，reverse 仅反序 move.options，mask 仅令 move.line=''。返回 {history,reverse,mask,mode,turns:[{request,reply,result}],state,personal,asked,unasked}，turns 仅为 190 阶段，state 为 state188，personal 为 state190。provider 异常不代答。保留标明 offline-stub 的默认路径。
- 主会话负责核心、状态测试、录制、集成和回收。独立 V 在仓外预封反例，随后只按公开接口作黑盒检查。独立 R 限合成录制独立复算，自行判断结论。均不读私人背景、不继承讨论、不外发。
