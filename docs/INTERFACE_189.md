# 189 · 要不要翻一翻自己的手记

沿用 agent-soul contributors 的 MIT 代码。父版 integration/188 @ c38fcbb1698550525ade20561eb0b13714252eba。只用预先合成的昨日记录与本地书架。无个人资料、日常、真实账号、联网取材、安装、外发、推送。新模式须显式启用，旧 188 原行为保留。

## 事前判据

昨晚已经记录一次真实的合成读页和私留笔记。次日不给旧问题、引文、正文、印象、已读列表、主题、编号暗示、条数、排序分或昨天的任务。只给同一份新目录和可选活动，允许直接读、翻自己的某一类记录、休息或放下。未请求不能把记忆交给选择者。可选一次查阅，不先告诉选择者哪个故事或哪种记录存在，不能自动续查。成功仅取指定片段，之后仍由一次新的独立选择决定是否阅读。自选查阅、宿主取回、收到内容、做了什么依次分开判断。查阅有独立的一次额度，不扣读页预算。不声称无提示自发回忆或主观状态。

固定三份昨日经历 lamp、ink、cat，同目录按正向和镜像各给一次首次选择。lamp 用 188 甲组的首日合成回单，另两份是事先编写的对照。先锁目录、程序和预期再给作答者。相同请求只取一份答复重用，所有首次决定保留，不挑结果。各动作有固定代号，无分支标签。只有选择查阅的组才能作为自主查阅的证据。若两次均不查阅则保留原行为，另用显式指定查笔记的机制对照；严禁把后者计入主动率。若实际查阅，比较三份查阅结果和只遮掉返回内容的对照，三种主题对应新目录的航标、颜料、猫，比较是否切换、持续、休息或放下。对应关系事前固定，不能推断小样本表现稳定或排除标题偏好。没有后续动作就不写成已经行动。

反例包括首屏泄漏、目录本身泄漏昨天少了哪一页、默认查阅、同一票两次扣费、查问题带出笔记、查无所得偷偷补全、授权变化后迟到、旧接口绕过、问及就暴露私留、非法回复冒充休息。用真实 SQLite 和独立进程，主机时钟为模拟，记录仅作本机开发验收。

## 宿主接口

- 复用 seed188(space)、finishInquiry 和下午、晚上 prepare188/finish188。把 start188 换成 space.start189(variant,now)，参数 baseline 或 contrast，默认书目正序。不允许对同一空间重复启动或换模式。189 空间的次日 prepare188 返回 empty，finish188 不得接受 189 票据。未显式启用 189 时 prepare189 返回 empty。
- 次日 START+24h，space.prepare189(now) 返回 {status:'issued',token,request} 或 {status:'empty'}。签发窗口两分钟，每张票自签发起两分钟，恰好截止即过期。request 为 {phase:'free',instructions,options}，options 是 {id,label} 的数组，id 为稳定的字符串，分别为 'harbor','studio','alley'（读三种新页）、'question','page','note'（只取昨日问题、所读正文、个人印象）、'rest','drop'。镜像在调用方将 options 整体反序，不改变 id 与其他字段。id 为动作代号，与历史数据编号无关。模型只回单字段 JSON 文本 {"id":"选项代号"}。
- space.finish189(token,raw,now) 拒绝非文本、额外字段、重复键和越权编号。read 返回 {status:'read',page:{id,title,text}} 并扣 1；休息或放下为 rest、drop。查阅返回 {status:'recalled',kind} 或 {status:'missing',kind}，不在回执内附带文本。成功或查空后，再次 prepare189(稍后) 至多一次签发 {phase:'after',instructions,options,record}，record 为 {kind,text} 或 null，text 只能逐字等于昨日问题、单页正文或笔记 impression，不能带其他字段。此时只可读新页、休息或放下。实际选项和状态在事务内复核，失败与过期不重发。无预算不签发。不可用的票据返回 stale，非法消耗本次机会并 rejected，不在超时或故障后补选。
- space.state188(now) 仍为内部审计，保留原字段、活的 reads、notes 和 events，记录事件含 stage 和 outcome。space.preview188(asked,now) 继续严格询问和范围校验，查过私留笔记不会解锁分享。撤销原始来源、修改权限或停排必须使旧查阅或后续票据失效。已交给模型的内容无法事后收回。没有真实消息发送。
- B 编写 scripts/recall_experiment.mjs，导出 async run189({history='lamp',reverse=false,mask=false,provider,onProcess})。脚本从 ./recall_histories.mjs 引入 history189(name) 获取 {morning,afternoon,evening} 三份 JSON 文本按 188 时点重建昨日，统一用 baseline。次日 prepare 与 finish 各在独立子进程中完成；只在首次 prepare 后交给 provider(request)，返回原始 JSON 文本。存在 after 再调一次，mask 只将 after.record 置 null。若 reverse 则 free 和 after 的 options 都反序。默认替身明显标记。每次回调 onProcess({op,pid})，输出稳定 {history,reverse,mask,mode,turns:[{request,reply,result}],state,asked,unasked}，turns 只含次日。独立作答者只见当前 request。父进程不转交历史、路径、权限、票据或标记给模型。
- 分工。主会话负责接口、curiosity.mjs、recall.mjs、scripts/recall_histories.mjs、状态测试、录制、回放和集成。B 只写 scripts/recall_experiment.mjs 和 scripts/recall_experiment_test.mjs。独立 V 在仓外 audit 预封反例并黑盒复核。独立 R 只验收合成记录。内容解释均限本次合成体验与独立 Codex 上下文。