# OneBot 11 接入边界

示例配置默认关闭接入、模型许可和投递。空名单不接受任何来源。群、主人私聊与本地控制台分别处理。

- enabled 须为 true，paused 和 backfill 均须为 false。填写 selfId 和非空 revision。授权、账号或连接变化时轮换版本并重启适配器。磁盘配置不会自动热更新。
- 群须在 allowedGroups 内，并开启 participantsInformed 和 allowModelProcessing。两个开关覆盖名单内所有群。仅在各群用途一致且都已同意时使用。配置数组格式上报，仅支持一次明确提及本账号和纯文字。单独提及时本地回应，其他文字仅用当条请求。昵称、引用和原始字符串不能代替提及。
- 私聊仅允许 ownerId 指定的好友，须在 allowedPrivateUsers 内且 allowOwnerContext 为 true。该映射授权使用本地 persona.ownerId 对应的私人上下文。群临时会话拒绝。两条 QQ 路径均不写聊天归档。私聊可按 [记忆读取范围](OWNER_CONTEXT.md) 使用已确认送达的近期对话和只读数据源。不会调用通用检索、心境或风格服务。
- 在单个已认证上报进程内，按机器人、会话类型、目标与消息编号去重。只接受 90 秒内消息，允许最多 5 秒时钟误差，保留去重和撤回标记 100 秒。满载时拒绝新消息。重启会丢失内存状态，务必禁用历史重放。已发出的请求和消息无法由本地取消逻辑收回。
- 文本预筛不能判断全部语义。只把已授权的当前消息交给配置的模型提供方。

## 投递

旧发送方停用并完成交接验证后才可考虑开启 deliveryEnabled 和发送地址。关闭或缺少地址时 HTTP 入口只判断接收权限，不请求模型、不投递。仅绑定本机，发送目标需为可信的 OneBot HTTP 实现。

模型前后检查急停，未知或失败时静默。发送前复核许可、撤回、35 秒时限和外发预算。默认按纯文字投递。主人私聊可单独启用[表情、语音与纠错](EXPRESSION.md)。所有投递均要求 HTTP 成功、status 为 ok、retcode 为 0 且包含有效消息编号。结果未知不自动重试。响应仅返回状态。

主动联系默认关闭。主人私聊的续聊、到期约定和见闻分享见[主动联系说明](INITIATIVE.md)。

## 复验

运行 `npm run check`。可选用 `node scripts/compare_gate.mjs HOST_LIB_DIR` 将合成群消息与可信本机旧版 group-policy123.mjs 对照。只导入独立判断模块。测试集不能证明生产行为完全相同。

当前未接管真实渠道、跨进程防重和群聊上下文。长期记忆写入和反思须单独完成[写入交接](OWNER_WRITER.md)。

参考 [OneBot 11 消息事件](https://github.com/botuniverse/onebot-11/blob/master/event/message.md) 和 [NoneBot OneBot 适配器](https://github.com/nonebot/adapter-onebot/blob/master/nonebot/adapters/onebot/v11/bot.py)。未引入外部运行依赖。
