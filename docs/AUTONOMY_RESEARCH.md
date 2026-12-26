# 从七个开源项目和 Muse 学到什么

本轮面向 [169 的架构决策](AUTONOMY_DESIGN.md)。先检查 Agent Soul 已有实现，再下载指定提交中的公开源文件、清单和测试做静态解析。只运行本项目的实验与检查。没有安装上游依赖、执行外部程序、复刻提示词或引入新运行时依赖。下文区分源代码行为、测试意图与本项目的设计建议。读过测试不代表已经在本地复现它。Muse 单列为产品研究。

| 要回答的问题 | 开源参照 | 采用的方法与核验点 |
| --- | --- | --- |
| 到点就要执行吗 | OpenClaw、Fish Soul | 恢复时间后重查条件，关闭日程也能计数。无事时零工具和投递。 |
| 一件事做到哪了 | Hermes、Letta | 意向、一次尝试和已证实的结果分开。崩溃后看收据，未确认不重放。 |
| 谁的兴趣，为什么改主意 | Generative Agents | 保留观察与想法的关系，撤掉依据后重算。不得用占位记录补证据。 |
| 有话了就要说吗 | MaiBot、Fish Soul | 把等待列为有效选择。表达另过时机、权限和重复检查。 |
| 共享一个窗口意味着什么 | AIRI | 分开采集、推理、更新上下文、留存。关共享时连未完成的请求也要作废。 |
| 哪个方法真的学会了 | Hermes | 在另一会话里用新输入做成，再计有效复用。 |
| 插件可以替自己申请更多权限吗 | OpenClaw | 绑定包、操作与已审能力。升级增权重新决定，外来内容不能扩大范围。 |

169 实验实际复用的是仓库已有的 `summarize`。从这些研究中选取可推进时间、独立处理问题与结果、允许等待、核对证据和重复唤醒五种机制，另写最小验证程序。正式的并发认领、模型决策、桌面权限和技能管理都还在设计阶段。

## 从观察到判断

### Generative Agents 如何把偶然的留意变成有根据的想法

[论文作者](https://arxiv.org/abs/2304.03442)公开的实现位于 `joonspk-research/generative_agents`，本次固定在 `fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4`。采用 [Apache-2.0](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/LICENSE#L1-L6)，[依赖清单](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/requirements.txt#L14-L48)列有 Django 2.2、NumPy 1.25.2、OpenAI 0.27.0 和 SciPy 1.11.1。

一次[模拟步进](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/persona.py#L220-L231)依次感知、检索、规划、反思，再执行已经选好的计划。[规划器](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/cognitive_modules/plan.py#L953-L987)先处理新的一天和已经结束的活动，再从感知事件中选一个焦点，允许交谈、等待或维持原来的安排。[反思触发器](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/cognitive_modules/reflect.py#L149-L185)要求重要性计数耗尽且至少有事件或想法。围绕焦点[重新检索](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/cognitive_modules/retrieve.py#L224-L269)时，程序排除空闲记录，分别归一化近期程度、相关性和重要性，额外乘以 0.5、3 和 2。被取出的条目还会刷新访问时间。

[新想法](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/cognitive_modules/reflect.py#L109-L132)记录证据节点，标注三十天后的到期时间。[保存函数](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/memory_structures/associative_memory.py#L112-L150)将节点、关键词强度与向量分写到 JSON。一个值得规避的细节是[证据序号转换异常](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/cognitive_modules/reflect.py#L48-L55)时会返回占位想法并把来源指向 `node_1`。[同目录的 test.py](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/test.py#L1-L20)包含外部模型调用示例，不能据此认定有回归覆盖。

**对小鱼的启发**　沿用 `persona/interests.mjs` 对自身感受的筛选。她连续几天留意不同作品的配色，可以先留下一条“想再看看光影”的候选。每条候选保留可撤回的来源引用。查看页面不增加兴趣强度，来源失效后重算，缺少依据就让候选消失。仅仅想到一件事，也无需当场打断用户。

### Letta 如何让一次失败的反思还有机会重来

`letta-ai/letta` 固定在 `8816d3a8516893bfdc0fa14bfb1235226012e295`。[当前入口](https://github.com/letta-ai/letta/blob/8816d3a8516893bfdc0fa14bfb1235226012e295/README.md#L3-L6)将开发指向 `letta-ai/letta-code`，并将[旧服务端标为归档](https://github.com/letta-ai/letta/blob/8816d3a8516893bfdc0fa14bfb1235226012e295/README.md#L36-L38)。实际分析的运行时代码为 `1f254e08d8c570ecea0951bc6f6fafe4828c1869`。[入口仓](https://github.com/letta-ai/letta/blob/8816d3a8516893bfdc0fa14bfb1235226012e295/LICENSE#L1-L6)与[运行时](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/LICENSE#L1-L6)均为 Apache-2.0。后者[声明](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/package.json#L130-L142)了 Bun、Node.js 与 Letta Agent SDK 版本。以下只覆盖客户端反思路径。

[回合收尾](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/src/cli/helpers/post-turn-reflection.ts#L33-L70)先检查代理身份和记忆文件系统，再依据关闭、上下文压缩或累计步数决定是否发起反思。[启动器](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/src/cli/helpers/reflection-launcher.ts#L719-L736)还检查平台开关、退避时间以及服务端是否已接管。[原生 Windows 默认关闭客户端自动反思](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/README.md#L31-L33)，手动入口可以单独使用。运行时为候选修改[创建独立 Git 工作树](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/src/cli/helpers/reflection-launcher.ts#L450-L470)，在其中检查和整理提案。[合入时发生冲突或与主库未提交改动重叠](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/src/agent/memory-worktree.ts#L788-L819)，收尾逻辑会报告失败并清理候选工作树。

[上游回归用例](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/src/cli/helpers/reflection-retry.test.ts#L150-L172)要求失败后保留尚未反思的对话位置，后续回合和已排队的请求都先暂停。[重试表](https://github.com/letta-ai/letta-code/blob/1f254e08d8c570ecea0951bc6f6fafe4828c1869/src/cli/helpers/reflection-retry.ts#L3-L49)按代理保存在进程内，自动重试从一分钟起倍增，最多三十分钟，手动触发可跳过等待。单靠这张表无法跨重启恢复冷却。

**对小鱼的启发**　沿用 `owner-reflection.mjs` 的会话范围校验和待处理队列。把“想过了”和“已经保存”分开，保存成功后才推进处理位置。重启时重验身份、授权版本和来源，旧范围的内容直接作废。模拟提交前断电与提交后重复唤醒，检查同一来源最多落一次。无需为每次念头新建 Git 仓库，也不沿用上游云同步。

### MaiBot 如何把等待当作一次有效选择

`Mai-with-u/MaiBot` 固定在 `63208b6c22e29d8a2918e9624ab1ee3222bbcee7`，使用 [GNU GPL 第三版](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/LICENSE#L1-L6)。[项目依赖](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/pyproject.toml#L10-L55)包括 Python 3.12 及以上、jsonschema、SQLAlchemy 和 SQLModel。此处只研究行为和测试设计，不移植其实现或提示词。

[聊天循环](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/src/maisaka/chat_loop_service.py#L1680-L1704)只在指定的群聊、私聊和焦点规划场景调用动作补判。[补判器](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/src/maisaka/planner_action_judge.py#L65-L104)要求已经有正文、还没有工具调用，而且当轮同时提供回复与等待两个工具。若任一工具限定了目标会话，则取可选目标的交集，没有共同目标就报错。快速模型只能[返回一个合法动作](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/src/maisaka/planner_action_judge.py#L108-L126)，参数还要通过当轮工具声明校验。由此可见，生成了文字仍然可以选择等待。

[推理循环](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/src/maisaka/reasoning_engine.py#L2305-L2327)按工具名与规范化参数在单轮计数，[上限为两次](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/src/maisaka/reasoning_engine.py#L117-L131)，回复和等待豁免。[回归用例](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/pytests/maisaka/test_planner_repeat_guard.py#L153-L195)分开检查相同参数被截断、不同参数仍可执行。另一路[表达学习](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/src/learners/expression_learner.py#L430-L451)先审核候选并写库，再更新向量索引。[索引同步失败](https://github.com/Mai-with-u/MaiBot/blob/63208b6c22e29d8a2918e9624ab1ee3222bbcee7/src/learners/expression_learner.py#L737-L750)会记录错误，保留已写入的表达，索引可以从库中重建。

**对小鱼的启发**　把“先留给自己”“过会儿再看”和“这次放下”都作为正常结果。与用户分享还要经过 `initiative` 现有的权限和时机检查。若两次唤醒都指向同一件事，先检查是否有新依据，避免每次重写或再次通知。涉及发消息等外部动作，首次成功即结束，不能照搬查询工具允许重复两次的规则。

## 从时间到行动

### OpenClaw · 到了时间，也可以什么都不做

固定提交 `40c50e8b9a824bfd3681ca1edad513925e4aea5b`。[MIT 许可证](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/LICENSE#L1-L21)要求复制源码或实质性部分时保留版权与许可声明，软件按原样提供。本次只借鉴机制。

调度器载入任务时，[存储层](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/cron/service/store.ts#L166-L242)会把损坏的定义连同可恢复的运行状态隔离。写回失败时，内存里仍然排除这些任务。[保存账户策略](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/cron/service/jobs-tool-policy.ts#L393-L415)时，任务所有者的会话和账户都必须匹配。运行时，`executeJobCore` 在[执行前检查](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/cron/service/timer-execution.ts#L257-L270)中核对已固定的执行目标，随后才[判断触发条件](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/cron/service/timer-execution.ts#L304-L348)。条件未满足也算一次成功检查，可以带回更新后的条件状态。需要独立运行时，最后才[调用隔离代理](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/cron/service/timer-execution.ts#L591-L622)。[上游回归用例](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/cron/service/timer-execution.tool-policy.test.ts#L34-L63)还指出一条兼容边界，已标记的限制损坏会阻止触发器、脚本和代理，未带标记的旧授权仍走原有策略。

小鱼可以保留“晚点再想想”这个选择。假如她昨天对潮汐起了兴趣，今天到点只得到一次重新考虑的机会。兴趣减弱就搁置，仍然好奇也先判断自己能否想明白。只有需要外部事实时才提出查证意向。发不发消息另交给现有主动表达模块判断。建议用虚构时钟验证三条路径。搁置时允许更新思考状态，工具和发送调用都为零。权限撤回后旧意向不能执行。旧记录缺少授权信息时也不能自动升级权限。

### Hermes Agent · 让中断的尝试留下可信记录

固定提交 `e366b0188e89e0282de9c31873a6ec794eeb6c0d`。[MIT 许可证及凭据说明](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/LICENSE#L1-L32)要求复制源码或实质性部分时保留版权与许可声明，且不提供担保。分支与再分发版本须自备 Google OAuth 客户端，不能复用 Nous 的客户端标识，接入 Connect with Gemini 另需 Google 批准。本次仅研究机制。

[调度循环](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/scheduler_tick.py#L167-L193)先推进周期任务的下次时间，跳过仍在运行的任务。[工作线程](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/scheduler.py#L4037-L4059)真正启动后才[加锁认领](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/jobs.py#L2747-L2812)，核对暂停状态和重复时段，写入每次独有的令牌。[创建代理并运行](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/scheduler.py#L2440-L2448)时，[工具配置](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/scheduler.py#L468-L504)显式填空数组会连 MCP 一起关闭，配置读取出错也不会扩大授权。非空清单则可能合入 MCP。[SQLite 执行记录](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/executions.py#L56-L113)单独保存每次尝试。[恢复逻辑](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/executions.py#L503-L546)发现其他进程已退出或长时间没有进展时，可将结果标为未知，不安排自动重试。[回归用例](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/tests/cron/test_claim_job_for_fire.py#L124-L208)检查了旧令牌不能替新执行者提交结果。

小鱼可以第二天继续琢磨同一个问题，同时分清“我还想知道”和“我已经查过”。意向和每次尝试分开记录，外部动作有没有发生说不准时，先保留未知，避免重发。建议用虚构数据模拟两个时钟同时唤醒、重启后迟到的结果，以及工具清单显式为空的场景。分别检查只认领一次、旧结果不能覆盖新记录、零工具权限下依然可以独立思考。

### Project AIRI · 让一扇共享窗口有明确的边界

Moeru AI Project AIRI Team 的 [core-agent 清单](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/packages/core-agent/package.json#L1-L12) 标记为私有工作区包 0.17.1。研究快照 `a25ef7c3bc122238a089ef64dca8a13fbba8c916`，根目录 [MIT 许可](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/LICENSE) 署名 Neko Ayaka。这里分别考察视觉模块和模型调用边界。

[桌面捕获](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/apps/stage-tamagotchi/src/renderer/composables/use-vision-screen-capture.ts#L129-L155) 管理媒体流释放。[视觉编排器](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/packages/stage-ui/src/stores/modules/vision/orchestrator.ts#L63-L105) 先推理，再按 `publishContext` 判断是否把文字与图像发往上下文。因此关掉发布仍可能已调用视觉服务。相同来源与任务复用上下文标识，后续更新替换旧帧，见[重复帧测试](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/packages/stage-ui/src/stores/modules/vision/orchestrator.test.ts#L48-L73)。[并发队列](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/packages/stage-ui/src/composables/vision/vision-read-queue.ts#L30-L65) 按服务商限流，窗口间并不共享。

[调用包装器](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/packages/core-agent/src/runtime/task-dispatch.ts#L54-L70) 在请求发给模型前复查作用域和输入，只允许本地管理的工具。[测试](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/packages/core-agent/src/runtime/task-dispatch.test.ts#L28-L52) 覆盖请求最后一刻的绑定校验。[决策步数上限](https://github.com/moeru-ai/airi/blob/a25ef7c3bc122238a089ef64dca8a13fbba8c916/packages/core-agent/src/runtime/decision-budget.ts#L3-L14) 能保留部分进度。步数、实际费用和外部权限仍需分别约束。

**落到小鱼身上**　177 把采集、发给识图服务、长期保留和转述拆成四项许可。共享关掉就释放流，并让旧请求失效。双窗口使用同一个本地配额。先用两张虚构窗口卡片测切换，在识图返回前撤权，确认没有旧内容流入记忆或对话。179 在模型调用前再核对工具集合。

### Fish Soul · 看过、记住、想分享是三件事

Britneycode 的 [dsh-fish-soul 0.20.7 清单](https://github.com/Britneycode/dsh-fish-soul/blob/a03961c0c31daf53ac31bdd714d48dd9fecbf91e/package.json#L1-L11) 标明 MIT。快照 `a03961c0c31daf53ac31bdd714d48dd9fecbf91e` 的根目录未见独立 LICENSE 文件。本次仅比较行为。项目此前参考的版本另见[既有致谢](../THIRD_PARTY_NOTICES.md)。

[生活循环](https://github.com/Britneycode/dsh-fish-soul/blob/a03961c0c31daf53ac31bdd714d48dd9fecbf91e/lib/life.js#L231-L255) 检查停用和重入、保存虚拟时间，再按角色与日期读取日程。日程关闭时仍可保留计数行。[时钟](https://github.com/Britneycode/dsh-fish-soul/blob/a03961c0c31daf53ac31bdd714d48dd9fecbf91e/lib/clock.js#L12-L42) 区分虚拟流逝和物理延时。[主动消息测试](https://github.com/Britneycode/dsh-fish-soul/blob/a03961c0c31daf53ac31bdd714d48dd9fecbf91e/test/issue-75-proactive.mjs#L49-L109) 特别覆盖虚拟时间快进时的真实冷却和关闭日程后零生成调用。[浏览收尾](https://github.com/Britneycode/dsh-fish-soul/blob/a03961c0c31daf53ac31bdd714d48dd9fecbf91e/lib/browse.js#L29-L65) 先归纳本轮浏览，再处理分享或备选推荐，后者尊重关闭分享的设置。

**落到小鱼身上**　169 借用可推进的时钟概念，不把测试时间写入日常。171 保留活动和开口两套判断。浏览时若她没有选择分享，允许一直不分享。绝不因几天没联系就把未选材料变成外发任务。计划只是预期，看到内容才算观察，只有实际回执才能证明对外完成。

## 工具怎样变成长期能力

### Hermes Agent · 怎样判断小鱼学会了一种方法

固定提交 `e366b0188e89e0282de9c31873a6ec794eeb6c0d`。[MIT 与凭据说明](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/LICENSE#L1-L31)要求复制实质性源码时保留版权和许可声明。分支和再分发版本需要自己的 Google OAuth 客户端。

[后台复盘](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/agent/background_review.py#L1487-L1526)在工具分派时限制可用操作。[复盘指引](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/agent/background_review.py#L625-L646)建议优先修订用过的技能。实际写入时，[技能管理器](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/tools/skill_manager_tool.py#L460-L500)对后台修改检查是否读过原文件，原子写入后扫描，失败时尝试恢复，归属变化就停止覆盖。后续会话先[列出简述](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/tools/skills_tool.py#L631-L654)，再按需读取 `SKILL.md`。[成功加载](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/tools/skills_tool.py#L1178-L1194)会更新 `skills/.usage.json` 的[使用次数与修订代次](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/tools/skill_usage.py#L513-L528)。[上游测试](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/tests/tools/test_skill_usage.py#L96-L131)在同一任务里重复加载也算复用，因此这项统计无法证明跨会话解决过问题。

**178–179** 可让小鱼把自己或其他 AI 提出的方法放入独立工作区，先用已知答案和反例验证，再保存适用条件、步骤、失败例和版本。新会话遇到相似问题只读摘要，选中后再展开。分别记录“读过”“验证通过”“另一会话独立复用成功”。参考[扫描失败用例](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/tests/tools/test_skill_background_review_scan.py#L66-L97)，补测错误方法未发布、旧版本仍能使用。

### OpenClaw · 插件升级后，原来的许可还算数吗

固定提交 `40c50e8b9a824bfd3681ca1edad513925e4aea5b`。[MIT 许可证](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/LICENSE#L1-L21)要求复制实质性源码时保留版权和许可声明。两项研究均只借鉴设计。

[更新入口](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/plugins/update-capability-consent.ts#L26-L49)把现有安装记录交给[能力审查](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/plugins/capability-consent.ts#L344-L415)，比较暂存包的能力变化，提交前再次检查审查令牌。[安装记录](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/plugins/capability-consent.ts#L91-L106)保存已接受的能力、摘要和时间，有可用的包完整性信息时一并绑定。官方来源等情形存在免审分支。[工具解析](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/plugins/tools.ts#L655-L694)仍按插件和操作筛选可选工具，并单独限制读取对话。[同名工具测试](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/plugins/tools.optional.test.ts#L1225-L1258)确保给甲插件的授权不会落到乙插件。[升级测试](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/plugins/capability-consent.test.ts#L355-L381)覆盖了更新时新增 MCP 服务需重新审查的情形。

**178、180** 可按工作区、插件标识、版本和操作授权，先在隔离目录试装。升级扩大权限时让旧版继续工作，试装失败或撤销时停用新实例、作废旧调用凭据，再恢复已验收的版本。验收时让两个插件声明同名工具，并在审查后替换候选包，确认两种情况下都无法借用授权。进程隔离、运行中撤权和回退需由我们另行验证，单靠清单无法保证。

## 产品体验对照

### Muse · 后台工作完成后，是否值得打扰

官方文章 [How We Designed Muse](https://muse.ai/blog/how-we-designed-muse) 描述持续的对话、后台任务与主动联系的时机控制。[运行环境说明](https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse) 描述专属虚拟机和其内的运行容器。这里仅引用产品方公开的设计，不推断内部提示词、模型、数据库或实际隔离效果。

**落到小鱼身上**　177–180 给她自己的环境。共享一个应用名不代表授权读取该应用里的对话。用户愿意共享一份作品时，她能对作品提出自己的看法。她既可以当下不提，也可以没有任何看法。没有替用户完成任务的日子同样是有效样本。

## 复查与署名

链接固定到本次取样的提交。审查时先核对入口、输入和状态存放位置，顺着调用路径检查真实副作用，再对照失败分支和上游测试。可以在对应快照搜索文中的函数名及表名。依赖清单只说明上游项目的选型。已经随 Agent Soul 发布的第三方说明见[致谢](../THIRD_PARTY_NOTICES.md)。如将来引入实现、资源或模型，需要按所选版本逐件确认范围、版权和许可，不能把仓库的代码许可套用到全部资源。
