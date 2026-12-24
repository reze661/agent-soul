# OneBot 11 接入与重启恢复

152 的 DSH 运行插件支持两种互斥的接入方式。默认保留 HTTP。示例的入口和投递都关闭，群名单为空。独立 CLI 保持原有的 HTTP 接入。先在隔离目录使用模拟账号，切换前按 [DSH 运行说明](DSH_RUNTIME.md) 核对旧发送方、写入权和回退方案。

## 选择通道

| `channels.onebot.transport` | 入口与发送 | 运行要求 |
| --- | --- | --- |
| `http` | 本机 `POST /onebot/event` 接收事件，按 `ONEBOT_SEND_URL` 发起单次 HTTP 请求。 | 上报须带 `Authorization: Bearer …` 或 `X-Adapter-Token`。发送服务需为可信回环地址。现有 HTTP 发送不附带上报令牌。如桥接器要求单独的发送鉴权，先保持关闭并另做适配。 |
| `ws` | 插件主动连向本机 OneBot 11 的正向 WebSocket 根路径。事件、API 和回执走同一条连接，不监听 HTTP 上报端口。 | 配置 `wsUrlEnv` 指定的环境变量，默认 `ONEBOT_WS_URL`。仅接受 `ws://127.0.0.1:端口/` 或 IPv6 回环等价地址。拒绝账号、密码、查询串、片段和分离的事件/API 路径。令牌由 `tokenEnv` 注入握手头。无需 HTTP 发送地址。 |

WS 接入使用 Node 内置 WebSocket，已在 Node 24.22.3 的本机回环验证请求头。更换运行时须在模拟端再次验证握手。预览模式下显式配置 WS 也会连到所填地址、查询账号和在线状态，并接收事件。请使用模拟服务。不会为测试自动登录、改造聊天客户端或切换原来的回调。

每次连接先调用 `get_login_info` 和 `get_status`，只在登录号匹配且 `online`、`good` 都为 true 时接收新消息。核验阶段只暂存有限的撤回标识。未登录、连接失败或离线按 0.5、1、2、4、8 秒直至最多 10 秒的间隔重试。就绪后每 30 秒复核，离线心跳立即断开。确认账号变更后暂停重连，核对绑定并重载插件。每条请求使用独立的 `echo`，等待回执最多 5 秒。断线时结束未决请求，作废旧连接的回复、短期对话和待跟进任务，新连接不等待旧模型返回。

## 接收边界

- `enabled=true`、`paused=false`、`backfill=false`。配置机器人 `selfId` 和非空 `revision`。调整授权、账号或会话后轮换版本并重载。必须在上游禁用历史重放，并保留事件原始时间和消息编号。
- 群须列入 `allowedGroups` 且同时启用 `participantsInformed` 和 `allowModelProcessing`。仅接收正常群消息的数组段，恰好一次真实提及本账号，可以附带纯文字。单独提及可本地回应。昵称、引用、字符串 CQ 码、其他人的提及和匿名消息均不替代此条件。默认只用当条消息。另行启用[群聊授权](GROUP_SOCIAL.md)后，才可在各自许可内接续前文、使用有限兴趣或向绑定主人发送经复核的转述。
- 私聊仅允许绑定的好友 `ownerId`，须在 `allowedPrivateUsers` 且 `allowOwnerContext=true`。拒绝群临时会话。可独立配置[主人记忆](OWNER_CONTEXT.md)、[表达](EXPRESSION.md)、[主动联系](INITIATIVE.md)和[反思写入](OWNER_WRITER.md)。不得用群聊同意推导私聊或跨场景分享许可。
- 只接受 90 秒内事件，容许最多 5 秒未来偏差。DSH 从 HTTP 开始监听或 WS 核验通过后的下一个完整秒开始处理普通消息。OneBot 只提供秒级时间，连接当秒的真实新消息也可能被略过。经验证的主人急停仍可在该秒生效。撤回先于排序和时间过滤处理。桥未上报的离线撤回无法凭本地状态还原。

## 投递和恢复

1. 内置模型代理先在随机回环端口就绪。真实投递还要求显式开启 `deliveryEnabled` 并确认旧写入和发送流程已停用。模型不可达、急停、预算不足、权限变化、来源撤回或超过 35 秒处理时限时，不补发该轮。恢复后接收新请求。
2. DSH 使用专用目录锁。Windows 和 Linux 上，新版插件另用本机账号互斥，避免两个不同目录的新版实例同时投递。同一个账号的旧插件、独立 CLI、其他机器和未采用此机制的桥仍需单独完成交接。碰到未过期的旧写入租约时保留锁并等待，到期后自动复核，等待期间不开 QQ 入口。不会抢占活动写入者。
3. DSH 将机器人、会话类型、目标和消息编号组成的键做 SHA-256 摘要，存入独立的 `onebot-inbox.sqlite`。更换端口、配置版本或连接不会改变键。模型调用前占位，外发前记录尝试，撤回立即标记。记录只含摘要、处理状态和时间，不含消息正文、原始账号、凭证或回复内容。有效期 5 分钟，下一次写入清理过期行，最多 8192 条。满载拒收新任务，无法保存撤回时临时阻止新消息。时钟回拨、库出错或写锁冲突时停止投递，排查后重载。独立 CLI 只有原进程内的 100 秒去重。
4. 普通回复和主动联系使用同一发送通道。HTTP 须成功，WS 须匹配当前连接与请求。两者都要求 `status=ok`、`retcode=0` 和有效 `data.message_id`。超时、异常或回执缺失均不重试，不切换到另一通道，不把未确认内容写入已确认上下文。主动联系另保留原有的尝试账本与冷却。OneBot 的确认不能证明对方已经收到或阅读。
5. 进程中断后只接新消息，不从去重库恢复待发正文。如此可能有一轮没有回复。无法撤回已经交给外部服务的内容。上游若重写历史时间与编号，或者换用另一数据目录，无法保证识别此前事件。

## 离线复验

- `npm run check` 包含快速崩溃恢复测试。只有测试副本的遗留租约会被缩短。
- `node --no-warnings scripts/onebot_recovery_test.mjs --full-lease` 保留完整 150 秒租约，观察子进程中断、独占、重新绑定和首次新投递。
- `node --no-warnings scripts/onebot_ws_test.mjs` 需要测试环境提供 `ws` 服务端。两个脚本均可在脚本名之后传入解包的 `package` 目录，参数放在选项之前。仅使用合成事件、虚构身份和回环服务。
- 可选用 `node scripts/compare_gate.mjs HOST_LIB_DIR` 对照旧版的独立群权限模块。以上结果不包含真实账号、实际桥或断电硬件测试。

## 协议与参考

依据 OneBot 11 的[正向 WebSocket](https://github.com/botuniverse/onebot-11/blob/master/communication/ws.md)、[鉴权](https://github.com/botuniverse/onebot-11/blob/master/communication/authorization.md)、[公开 API](https://github.com/botuniverse/onebot-11/blob/master/api/public.md)和[消息事件](https://github.com/botuniverse/onebot-11/blob/master/event/message.md)设计。参考 [NoneBot OneBot 适配器](https://github.com/nonebot/adapter-onebot/blob/master/nonebot/adapters/onebot/v11/adapter.py) 的请求关联方式。互斥机制使用 [Node IPC](https://nodejs.org/api/net.html#ipc-support)。未打包桥接软件、其他适配器源码或测试依赖。
