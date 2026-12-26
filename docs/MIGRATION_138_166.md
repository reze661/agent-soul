# 166 · 从 138 迁到 Agent Soul 的 46 项功能核对

**结论依旧是先补齐基础功能，日常端留在 138。** 对照 [153 的原始清单](MIGRATION_138_152.md) 和 165.1 开发基线 `d6516a8`，连发改口、深层召回、群限频、来源纠正与遗忘、逐人复核已经有执行路径和合成测试。最先要处理的是第 09 项。后续优先补聊天表达、网上见闻、成长和日常功能，再做真实资料交接。

## 如何使用这张表

- 138 一侧沿用 153 当时核对过的宿主、注入插件和服务记录。本次按 46 个原编号回查开发副本、[DSH 打包清单](../scripts/build_dsh.mjs)和专项脚本。未重新读取运行中的 138、真实聊天或账号配置。
- **已接**表示表中描述的核心行为进入目标路径。**部分**表示同一项仍缺一段能力。**独立**表示工具或解析代码可复用，尚未接入目标插件。**未接**说明目标路径未提供所列功能。**替代**表示新架构承担了原有职责。多个编号可能共用同一段实现，不合计完成率。
- 各行的源码和测试链接用于定位依据。没有列测试的行只代表代码核对。已有的隔离结果见表后索引，测试文件存在不能证明此次运行通过。所有行均未做本轮真人账号、真实模型或生产库验收。
- [原版 31 个菜单](FEATURE_COVERAGE.md)、[完整首页的 6 组 29 个子页](PROJECT_REVIEW.md)和这张表分别衡量界面、导航与实际行为。浏览器能打开某页，只证明它有入口。

## 优先顺序

1. 先处理 09 的低频漏记，回归 01、02、07、08、10、29 和 46 的归属、撤回、备份与去重边界。重启恢复整理不能触发消息补发。
2. 接着处理 03、05、19、23 的聊天表达，再接 24、39、15、21、22、38 的查询和公开见闻。先区分只读查询、按兴趣浏览、主动分享和对外互动的权限。
3. 继续补 10–13、16、17 的成长、日记、周记和提醒。按能力同步完善 42–45 涉及的现有页面，保留已接通的私密查看和逐人复核。
4. 功能齐备后，先用隔离数据演练 06、18、20、28–30、40、46，再另行安排真实资料副本、媒体服务和桥接验收。31、37、41 分别评估，任何一项都不应自动启用新账号或代发。

## 私聊与收发

| 编号 | 功能 | 状态 | 基线已有能力 | 仍需补齐或复验 | 证据入口 |
| --- | --- | --- | --- | --- | --- |
| 01 | 身份与私人关系 | 已接 | 私人角色卡绑定主人和机器人，群内只用公开身份。 | 迁卡时检查称呼、换号、换卡和群内隔离。 | [profile](../packages/persona/profile.mjs) · [测试](../scripts/persona_test.mjs) |
| 02 | 连发、补充和改口 | 已接 | 新改口可以作废未提交的旧答，两个独立问题仍依次回答。 | 补跨媒体改口和已交给平台后的边界。 | [pending-turns](../packages/channels/core-protocol/pending-turns.mjs) · [测试](../scripts/turn_runtime_test.mjs) |
| 03 | 回复速度与分段 | 部分 | 一次确认对应一份投递载荷。 | 补按语义分段、已发首段时取消后段、缺回执不补发。 | [server](../packages/channels/onebot-qq/server.mjs) |
| 04 | 情绪接续与改口语气 | 已接 | 只从已确认轮次承接语气，转述、告别和换题分别判断。 | 用真实模型盲评短答、反话和严肃话题。 | [tone](../packages/persona/tone.mjs) · [测试](../scripts/persona_test.mjs) |
| 05 | 说话风格、玩梗与收尾 | 部分 | 可抑制重复开场和连续追问，区分严肃场景。 | 结合第 23 项测试懂梗、跟梗和明确拒绝后的停用。 | [style](../packages/expression/style.mjs) · [测试](../scripts/expression_test.mjs) |
| 06 | QQ 收发与会话恢复 | 替代 | HTTP 和正向 WebSocket 择一，验证账号、断线及迟到回包。 | 用目标桥验证登录、时钟、撤回和重连，旧端交接见 40。 | [forward](../packages/channels/onebot-qq/forward.mjs) · [测试](../scripts/onebot_ws_test.mjs) |

## 记忆、人格与日常

| 编号 | 功能 | 状态 | 基线已有能力 | 仍需补齐或复验 | 证据入口 |
| --- | --- | --- | --- | --- | --- |
| 07 | 长期记忆和原话证据 | 已接 | 先筛选证据再排序。合成库的第 241、521 条事实及第 81、173 条约定均可检出。 | 补真实规模下的耗时、旧称呼、同义改写和无答案样例。 | [owner-store](../packages/core-memoryd/owner-store.mjs) · [测试](../scripts/deep_recall_test.mjs) |
| 08 | 纠正、遗忘和核心记忆 | 部分 | 支持来源失效、恢复代次检查和暂停后过滤同源重复事实，关联页面见 44。 | 私人核心卡另行核对。主库和独立标记同时回退时需离线对账。 | [owner-retention](../packages/core-memoryd/owner-retention.mjs) · [测试](../scripts/owner_agenda_test.mjs) |
| 09 | 自动反思和会话隔离 | 部分 | 165.1 依赖最近 4 轮、20 分钟的已确认窗口。零散消息可能在满足整理条件前过期或因重启丢失。 | 166 重点。验证单条等待、跨重启、撤回、重复回执和换会话，见下文。 | [owner-reflection](../packages/core-memoryd/owner-reflection.mjs) · [测试](../scripts/owner_writer_test.mjs) |
| 10 | 待办、心境与学到的说法 | 部分 | 能记录约定、工作心境和表达候选，日程可复核。 | 补候选的出处、采纳、撤销和过期处理，避免把模仿当经历。 | [owner-writer](../packages/core-memoryd/owner-writer.mjs) · [测试](../scripts/owner_writer_test.mjs) |
| 11 | 日记、周记、每日安排和人物印象 | 部分 | 可按日翻看获准的旧日记、主人摘要和足迹，能回到对应来源。 | 补新日记、周记生成和每日安排。材料不足时留空，来源变化要能失效。 | [daybook](../packages/companion-ui/daybook.mjs) · [测试](../scripts/journal_test.mjs) |
| 12 | 性格成长和观点变化 | 部分 | 已有多日证据、相反观察、候选复核和到期规则。 | 补自动提取和页面查看、采纳与撤销。 | [growth](../packages/persona/growth.mjs) · [测试](../scripts/persona_test.mjs) |
| 13 | 跨天惦记与到点提醒 | 部分 | 有完整证明且逐条核准的旧约定可参与事后回访，支持取消和改期复核。 | 显式准点提醒另做任务。需测错过时间、改期、取消和重启。 | [owner-plan-review](../packages/core-memoryd/owner-plan-review.mjs) · [测试](../scripts/reviewed_followup_test.mjs) |
| 14 | 对话中断后自然追问 | 已接 | 确认回复后才产生续聊机会，考虑安静时段、收尾、撤回和冷却。 | 以自然措辞和时机验收，重启后不补发旧续聊。 | [scheduler](../packages/initiative/scheduler.mjs) · [测试](../scripts/initiative_test.mjs) |
| 15 | 顺着你近期兴趣分享 | 部分 | 按主人、会话、时效和偏好挑选已有时段便笺。 | 补近期话题关联，分别核对被问起、顺聊和主动分享。 | [discoveries](../packages/initiative/discoveries.mjs) · [测试](../scripts/initiative_test.mjs) |
| 16 | 她自己的兴趣和联想 | 部分 | 可选取已核准的自身兴趣，区分他人的偏好。 | 补增量更新、反例和旧兴趣淡出，不把网页标题当亲历。 | [interests](../packages/persona/interests.mjs) · [测试](../scripts/persona_test.mjs) |
| 17 | 自身心情与行动意愿 | 部分 | 私聊短期状态跟随确认结果，超时或异常时恢复中性。 | 核对长期情绪与主动意愿的用途，防止旧计时器重放。 | [profile](../packages/persona/profile.mjs) · [测试](../scripts/persona_test.mjs) |

## 媒体、平台与工具

| 编号 | 功能 | 状态 | 基线已有能力 | 仍需补齐或复验 | 证据入口 |
| --- | --- | --- | --- | --- | --- |
| 18 | 图片理解与动态 GIF | 部分 | 主人私聊可输入图文，宿主提供识别。GIF 抽帧依赖可选解码器。 | 实测取件格式、损坏图、动态图和服务精度。视频与群附件未开放。 | [recognize](../packages/channels/onebot-qq/recognize.mjs) · [测试](../scripts/recognize_test.mjs) |
| 19 | 表情选择、手动纠正与撤销 | 部分 | 有绑定图库、引用纠图、暂停、恢复和冷却逻辑。 | 核对实际图库标签、冲突及引用失效，接入图库审核页。 | [owner](../packages/expression/owner.mjs) · [测试](../scripts/expression_test.mjs) |
| 20 | 语音收发与文字回退 | 部分 | 可按段转写和处理失败，出站合成支持文字回退及静音。 | 核验目标桥、口音、音色、额度与实际费用。 | [inbound](../packages/channels/onebot-qq/inbound.mjs) · [测试](../scripts/inbound_runtime_test.mjs) |
| 21 | 抖音浏览、见闻与互动 | 独立 | 可解析宿主提供的公开视频候选，转换器未随 DSH 主包交付。 | 先做有出处的只读浏览。保存、私信和发布分别授权。 | [observations](../packages/channels/adapters/observations.mjs) · [测试](../scripts/observations_test.mjs) |
| 22 | B 站、QQ 群聊及其他接入 | 部分 | QQ 直接提及与可选群能力已接。B 站仅能离线解析已有公开结果。 | 群边界见 32–35。B 站需单独接入，其他身份见 37。 | [social](../packages/channels/onebot-qq/social.mjs) · [测试](../scripts/social_runtime_test.mjs) |
| 23 | 语料学习、懂梗与模仿 | 独立 | 仓库有分级语料处理。QQ 私聊由专用上下文处理，未接通通用语料召回。 | 核对语料许可、作者和场景，保留严肃场景过滤、拒绝及撤销。 | [corpus_pipeline](../packages/learning-p2/corpus_pipeline.mjs) |
| 24 | 查资料与调用宿主工具 | 未接 | QQ 私聊拒绝模型工具调用，记忆页仅做本地文字搜索。 | 先接可查出处的只读搜索。区分查无结果和服务失败。 | [index](../packages/channels/core-protocol/index.mjs) |
| 25 | 资料处理、检索和技能沉淀 | 独立 | 仓库有独立 MCP 入口，DSH 运行包没有接入完整资料处理流程。 | 按需接入文档或视频工具，分开审核资料去向与技能启用。 | [server](../packages/adapter-mcp/server.mjs) |

## 运行、归档与观察

| 编号 | 功能 | 状态 | 基线已有能力 | 仍需补齐或复验 | 证据入口 |
| --- | --- | --- | --- | --- | --- |
| 26 | 早期独立服务与控制台 | 替代 | DSH 托管运行生命周期，独立 CLI 和 WebUI 仍保留入口。 | 按实际用途补管理动作，避免并行启用两个收发方。 | [runtime](../packages/dsh-plugin/runtime.mjs) · [测试](../scripts/plugin_test.mjs) |
| 27 | 独立开源核心与桌面插件 | 已接 | 构建脚本按明确清单打包共享模块并核对解包文件。 | 每次复验安装包、宿主加载卸载、第三方声明及隐私扫描。 | [index](../packages/dsh-plugin/index.mjs) · [测试](../scripts/plugin_test.mjs) |
| 28 | 预算、急停和外发边界 | 已接 | 对话走本机代理，主动投递有独立资格和次数约束。 | 新增联网或识别服务时逐项验证计费、急停和授权变化。 | [server](../packages/guard-proxy/server.mjs) · [测试](../scripts/plugin_test.mjs) |
| 29 | 归档、备份与回退 | 部分 | 专库支持冻结、验证副本和受限回退。受信 QQ 入口不写通用全文归档。 | 分列聊天、媒体、长期记忆的备份范围。新写入后须先冻结和对账。 | [owner-migration](../packages/core-memoryd/owner-migration.mjs) · [测试](../scripts/owner_migration_test.mjs) |
| 30 | 自动检查、回放和长期观察 | 部分 | 已有进程中断、模拟重连、授权、记忆和完整首页的隔离测试。 | 补跨日与长期观察。页面遍历无法证明在线服务已经可用。 | [onebot_recovery_test](../scripts/onebot_recovery_test.mjs) · [测试](../scripts/workspace_ui_test.cjs) |
| 31 | Hindsight 影子检索 | 未接 | 主人专库自行检索，未依赖外部影子引擎。 | 可选对照，先验证收益和隐私范围。未检查外部服务健康状态。 | [owner-store](../packages/core-memoryd/owner-store.mjs) |

## 群聊、引用与跨平台

| 编号 | 功能 | 状态 | 基线已有能力 | 仍需补齐或复验 | 证据入口 |
| --- | --- | --- | --- | --- | --- |
| 32 | 分群限频与快速追问 | 已接 | 有群与个人配额、裸提及预留。可选快速追问限同人、已确认且间隔满 6 秒又不足 45 秒。 | 真实桥复查多成员、重载与时钟边界，快速追问默认关闭。 | [group-pacing](../packages/channels/onebot-qq/group-pacing.mjs) · [测试](../scripts/group_pacing_test.mjs) |
| 33 | 同群前文与本人兴趣 | 部分 | 按群和成员分开，近期上下文与本人兴趣分别授权、可撤回。 | 验证同主题完整问句和换题，避免把转述当本人偏好。 | [social](../packages/channels/onebot-qq/social.mjs) · [测试](../scripts/social_runtime_test.mjs) |
| 34 | 群里趣事的问答与主动转述 | 已接 | 获准的定稿只发绑定主人，问起和主动共享一次占用。回执不明不重发。 | 真实退群、平台漏报和离线撤回另验。逐人入口见 45。 | [social-policy](../packages/channels/onebot-qq/social-policy.mjs) · [测试](../scripts/share_review_test.mjs) |
| 35 | 公开答复、称呼与长度 | 已接 | 过滤无依据的代发声明和不合适的长度，明确要求详细说明时放宽。 | 用实际模型复查私人称呼、敏感话题和空提及。 | [public-reply](../packages/channels/onebot-qq/public-reply.mjs) · [测试](../scripts/public_reply_test.mjs) |
| 36 | 普通引用和回复对象 | 已接 | 仅限同一主人私聊 4 轮、20 分钟内有回执的文字，撤回后作废。 | 实际桥核对引用编号与方向。图片、跨会话和更早历史未开放。 | [owner-context](../packages/channels/core-protocol/owner-context.mjs) · [测试](../scripts/owner_quote_test.mjs) |
| 37 | 微信与其他平台的身份对应 | 未接 | 现有运行配置绑定 OneBot 主人，没有跨平台身份表。 | 先验同名、换号、解绑、会话与回复去向，禁止按昵称并表。 | [config](../packages/dsh-plugin/config.mjs) |
| 38 | 贴吧与独立浏览任务 | 独立 | 可以离线解析公开主题结果，主动模块只读现成便笺。 | 查明已有任务与授权后接公开只读来源，避免重复调度和自动互动。 | [observations](../packages/channels/adapters/observations.mjs) · [测试](../scripts/observations_test.mjs) |
| 39 | 被问起今天看过什么 | 未接 | 普通私聊未接入网上见闻便笺。群趣事问答已有第 34 项的单独入口。 | 按日期、时效和来源回答，区分看到标题、读过正文和没有材料。 | [owner-context](../packages/channels/core-protocol/owner-context.mjs) |

## 切换、管理与恢复

| 编号 | 功能 | 状态 | 基线已有能力 | 仍需补齐或复验 | 证据入口 |
| --- | --- | --- | --- | --- | --- |
| 40 | 迁移前停写与单一发送 | 部分 | 有写入权、独占账号和交接校验，插件无法替外部进程停写。 | 基础版完成后再盘点旧守护、任务、队列和游标，先用副本演练回退。 | [owner-migration](../packages/core-memoryd/owner-migration.mjs) · [测试](../scripts/onebot_recovery_test.mjs) |
| 41 | 熟人传话与跨平台代发 | 未接 | 群趣事的接收者固定，未开放任意收件人代发。 | 可选扩展。需明确双方许可、收件人核验与未知回执处理。 | [server](../packages/channels/onebot-qq/server.mjs) |
| 42 | 分功能模型、用量与诊断 | 部分 | 已有主模型、预算统计和状态显示。页面未提供分功能选型与费用明细。 | 补实际调用服务、回退、用量和估算标识。 | [budget](../packages/guard-proxy/budget.mjs) |
| 43 | 把日记、人物和记忆页接入专库 | 已接 | 可解锁查看专库原话、获准旧日记与主人印象，并从首页足迹回看出处。 | 旧资料需另行逐条审核，其他人物及周记未接。无权和空态不填样例。 | [workspace](../packages/companion-ui/workspace.mjs) · [测试](../scripts/notebook_runtime_test.mjs) |
| 44 | 跨页面纠正、遗忘与影响预览 | 已接 | 逐条纠正、整条来源遗忘和日程复核分别授权。复核时列出同源人工纠正。 | 保留原话和待核实标记。页面遗忘不清除平台原文或外部备份。 | [notebook](../packages/companion-ui/notebook.mjs) · [测试](../scripts/owner_correction_runtime_test.mjs) |
| 45 | 按参与人复核和撤销群分享 | 已接 | 第二版授权格式提供个人复核、拒绝与撤销。改稿需重审，暂停时可撤销。 | 真实身份交付另验。重启后旧票据作废，已提交决定需重新核验。 | [social-store](../packages/channels/onebot-qq/social-store.mjs) · [测试](../scripts/share_review_runtime_test.mjs) |
| 46 | 重启占位、去重与不明回执 | 替代 | 提交前持久占位，连接换代后旧结果失效，回执不明不补发。 | 验证目标桥重放、旧守护晚起和故障恢复，确保只有一个发送方。 | [journal](../packages/channels/onebot-qq/journal.mjs) · [测试](../scripts/onebot_recovery_test.mjs) |

## 09 的基线与复验方法

165.1 的[确认窗口](../packages/channels/core-protocol/owner-context.mjs)和[反思条件](../packages/core-memoryd/owner-reflection.mjs)共用短期材料。上次整理成功后不足六小时且新消息少于四条时，整理器可能继续等待。此时若没有新消息，原句可能先从 20 分钟窗口退出。进程重启也会清空该窗口。如需复现此缺口，请使用 165.1 快照。

用虚构会话先成功整理一次，半小时后只发一条明确的个人偏好并模拟有效回执。分别在保持运行和结束后重新打开临时库两种情况下检查后续整理结果。另测同一回执重放、撤回、明确不记录、切换会话、写入权变化与旧结果迟到。检查已处理记录和真实写入条数，不能只看调度器是否触发。

**166 结果**见 [166 技术交接](RESUME_166.md) 和本版的隔离验收记录。低频待整理的 19/21 分钟与 6 小时门槛、重启、撤回、旧备份、模型迟到和隐私筛查见 scripts/owner_recovery_test.mjs。

## 166 重新跑过哪些对照

先核对 138 开发补丁清单中的 18 份文件，分别为宿主 12 份、记忆注入 1 份和服务 5 份。文件摘要都与清单中的更新后摘要一致。152 安装包和内容清单的摘要符合交付记录，插件目录内的 64 份文件逐一匹配清单。核查限于留存的开发产物，未扫描日常安装目录。

| 对照场景 | 复测结果与限制 |
| --- | --- |
| 138 与当前入口 | [群入口对照](../scripts/compare_gate.mjs)的 42 例分类和放行正文一致，28 例忽略、4 例本地招呼、10 例单条处理。[续聊节奏](../scripts/initiative_test.mjs)的 36 组情境各试 4 种节奏，144 次判断一致。只对比决策函数，未验证模型口吻。 |
| 历史缺口是否可复现 | [152 专用探针](../scripts/migration_probe.mjs)仍能复现旧约定仅可查、第 241 条事实漏检、改口前后都发送、9 次提及回 9 次、放行无依据的代发声明和普通长答、混合媒体与普通引用未接通。这些是旧版观察，不作为新版通过条件。 |
| 改口和群聊 | [旧群策略](../scripts/migration_group_138.mjs)在模拟宿主运行。当前[轮次处理](../scripts/turn_runtime_test.mjs)、[限频](../scripts/group_pacing_test.mjs)和[公开答复](../scripts/public_reply_test.mjs)通过，已受理的改口阻止旧稿，群聊突发 9 次仅模拟发送 1 次。 |
| 深层记忆与旧约定 | [深层检索](../scripts/deep_recall_test.mjs)在两种库格式通过。[已审核约定回访](../scripts/reviewed_followup_test.mjs)另测授权和失效，检索到旧约定不会自动取得回访资格。 |
| 引用和媒体 | [文字引用](../scripts/owner_quote_test.mjs)、[回环入口](../scripts/inbound_runtime_test.mjs)和[模拟 WebSocket](../scripts/inbound_ws_test.mjs)通过。识别使用合成材料与测试服务。 |

## 已有隔离证据

- [154 的对照](RESUME_154.md)记录了连发改口、独立问题、同群 9 次提及和公开答复过滤。[155 的对照](RESUME_155.md)记录了深层事实、约定检索和迁入约定复核。
- [156 的对照](RESUME_156.md)使用模拟识别和回环服务验证引用、图文、语音与撤回。识图、听写、合成质量和真实费用均要另验。
- [162](RESUME_162.md)、[163](RESUME_163.md)、[164](RESUME_164.md)分别记录单条纠正、日程与来源遗忘、首页与最近动态。[165](RESUME_165.md)和 [165.1](RESUME_165.1.md)记录群授权、暂停约定、原话及整条来源复核的边界。
- 复验插件时按 [DSH 运行说明](DSH_RUNTIME.md)使用新构建目录和临时宿主。[离线首页](../scripts/workspace_ui_test.cjs)和[隔离宿主](../scripts/dsh_host_test.cjs)要分别核查。涉及数据交接前另读[专库迁移与恢复限制](OWNER_MIGRATION.md)。
