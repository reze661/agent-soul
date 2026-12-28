# 185 · 空闲时，昨天的经历会改变今天的选择吗

基线为 integration/184 的 8d9c5da9fb1417acd95fb6e12a3fa6b8c00f6f6e，独立 work/185/agent-soul。仅复用本仓 agent-soul contributors 的 MIT 代码，无新增依赖。按跨项目协作原则，先约定可推翻的观察，再独立复核。只用本机合成标签、合成时间和合成身份，禁止真实聊天、模型、日常、账号、安装、外发、公开推送。启动时没有默认定时器。只评估一个显式规则，不推断主观感受。

## 事前约定

同样的空闲时刻、有效偏好、预算余额和两套待用标签。前夜只改一次已经结算的比对，或者同一比对后明确暂停一项。退出进程。次日宿主只给时间与代次，不派题、不投喂、不指定答案。观察实际比对、花费和保留的倾向。撤回旧比对独有的第二份材料，保持今天可用材料、偏好、已花预算相同，重跑对应分支。另验交换主题、相同经历不同偏好强度、无历史、暂停恰到期、主动不做、缺材料、无预算、故障、没有新材料时重复触发和重启。若凭固定顺序选、仅换口吻、靠撤回当前资源制造差异、一天必做、把无反复当成故障或感情、把受限当休息，均推翻对应结论。

仅在“寻找再次重复的标签”这一预设目标下，第二份出现至少两次算达成，零次算未达，一次为中性。反证本身也有信息价值，不代表她真的受挫。用每个主题最近一次仍有效的已验证结果，不用计划、更新时间或口头自评。基础分沿用 choice.preference 对每个主题单独计算。附加分为 clamp(after - 1, -1, 1) × max(0, 1 - 距结算毫秒数 / 7天)，不永久改写喜好。仅考虑有偏好、未受限且有两份未用标签的主题。最高分不超过 2.5 则 rest，超过但并列为 undecided。参数在试跑前固定，用于测试机制，未做用户偏好校准。每轮最多花一份预算，以较早样本中唯一最高频且重复的标签为焦点，在严格较晚样本中重新计数。材料提前备齐，不假设次日收到新输入。

## 接口

- 原有 createSpace/openSpace、configure、observe、withdraw、begin/claim/finish、decideIntent/readIntent 及 inspect 不改调用约定。可用旧 begin/claim/finish 完成前夜比对。请在空闲排程前结束旧任务。空间只用于合成标签，不与原自动排程并开。明确调用 space.scheduleIdle({enabled:true,intervalMs},now) 进入独立试验，沿用 100 至 86400000 毫秒和原 scheduled 回执、clockState()、wake(now,generation)、startClock。关闭用 scheduleIdle({enabled:false},now)。关闭、切换代次、时钟倒退和过早回调沿用原约束。与正在运行的另一种排程或未结旧问题冲突返回 busy。空闲模式期间不允许手工开题。原 schedule 不得绕过代次。
- space.idleOptions(now) 在空闲排程生效时提供本机诊断，返回 {status,topic,candidates}。可做为 ready，topic 是 cat 或 art。无行动时 topic 为 null。候选含 {topic,base,bonus,score,availability}，无偏好 base/score 为 null，availability 取 no-interest、paused、eligible、dropped、no-material 或 ready。无候选依次检查 budget、no-interest、blocked（所有有效兴趣都被限制）、no-material。rest 只由上述阈值产生。不启用返回 {status:'off'}。不输出原文和令牌。
- space.wake(now,generation) 按同一策略在写锁中重算。成功为 done，非行动状态同上，沿用原 nextAt、missed、reviewed，不输出主题原文或答案。活动留下两份材料的实际计数并且只结算一次。space.inspect(now).spent 为累计花费。space.idleHistory(now) 在空间开启时返回 {status:'ready',items:[{topic,before,after,verified}]}，按完成顺序，只列 185 新完成且仍有来源的活动。不将选择解释当作新经历。不重用已消耗样本。失效来源不得再贡献计分或暴露失效比对，不倒退历史支出。暂停期间、恰到期和放下均不自动解锁，另一个可用主题仍可选。不给分享或恢复授权。
- 内部纯函数 packages/autonomy/idle-choice.mjs 导出 chooseIdle({rows,results,holds,used,remaining,now})，rows 为 observations() 的有效记录，results 为按时间升序的 {topic,after,verified} 数组，同毫秒最后一条优先。holds 为 {cat,art}，值 open/paused/eligible/dropped。used 为已用 ref 的 Set，remaining 为剩余预算数。返回 {status,topic,candidates,pair}，pair 仅 ready 时为 [firstRow,secondRow]，否则 null。每主题用按 observed、ref 升序的最早可用合法配对。其余数值不舍入，用 1e-9 容差比较。调用者只把前三个字段给诊断接口。

## 文件归属与复核

主会话负责接口、接入 space.mjs、空闲存储 idle.mjs、集成回归 scripts/idle_state_test.mjs、测试入口、交接和验收。独立 A 仅写 idle-choice.mjs 和 scripts/idle_choice_test.mjs。独立 B 仅写 scripts/idle_experiment.mjs，在 trial 下放临时记录。独立 V 仅写同级 audit，先封存反例再黑盒验证。独立上下文，无跨模型保证。复跑用 Node 24 内置 SQLite。
