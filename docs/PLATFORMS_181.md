# 181 · 五个平台先能读什么

2026-12-27 核对了平台文档、公开仓库的固定提交，以及本项目的[消息入口](ONEBOT.md)和[公开见闻解析器](../packages/channels/adapters/observations.mjs)。下表中的在线路径是开发建议。此次没有登录、接触真实会话、运行上游插件、申请权限或试发消息。

| 平台 | 终端用户能否免登录 | 最短可验证路径 |
| --- | --- | --- |
| QQ | 真实收信需要已获准的机器人或已认证的桥。开发者可离线测模拟事件 | 已有合规 OneBot 桥先做回环验证。新接入可用 QQ 官方机器人先收一条指定单聊 |
| 微信 | 真实绑定需要微信扫码，可能还需手机确认 | 先用合成私聊核对账号和对端。获准后只接绑定机器人的一条新文字 |
| B站 | [普通搜索、浏览可免注册](https://www.bilibili.com/blackboard/activity-dmrdauXLfI.html)。官方单稿接口需要用户授权 | 离线复核一条已有的公开视频结果。在线查自己或联合投稿人的获授权稿件 |
| 抖音 | [普通使用有限开放](https://www.douyin.com/draft/douyin_agreement/douyin_agreement_user.html?id=6773906068725565448)。官方视频搜索可不要求终端用户登录，应用仍须获批 | 现成页面状态只做离线核对。获批应用内，由用户搜一次、展示结果并跳回抖音 |
| 贴吧 | [未登录仍可用大部分功能](https://tieba.baidu.com/tb/mobile/wisemainstatic/secretright.html?noshare=1&page=page1)，具体帖子以现场可见性为准 | 先核对获准提供的一条列表记录。自动拉取要另行核实合作资格 |

**开发顺序**　已有材料可以先跑离线测试。需要新开实时入口时，先做 QQ 官方单聊。需要在线内容时，有创作者授权可先做 B站单稿，有抖音搜索资格可做应用内展示。无相应权限就保持离线。网页可见、应用有权读取、可留存或交给模型是三项不同的判断。

## QQ

- **已有入口**　[本项目正向 WS](../packages/channels/onebot-qq/forward.mjs)在本机根路径通过握手头鉴权，先查登录号和在线状态。[Fish Soul 的实现](https://github.com/Britneycode/dsh-fish-soul/blob/f3523c6376d6031bb800550ff611d4cc48e973a8/lib/channels/snowluma.js#L1-L12)采用不同的令牌传递方式，不能照搬地址。先在模拟桥验证错误账号、重复事件、断线和缺失回执。预览连接仍会请求状态并收事件，测试时不接日常桥。
- **官方入口**　按[启动接入](https://bot.q.qq.com/wiki/develop/api-v2/)创建机器人，使用应用凭据换取访问令牌。旧式 Token 已弃用。腾讯插件支持[出站 WebSocket 或 Webhook](https://github.com/tencent-connect/openclaw-qqbot/blob/1bf6ba0e9b9c399c20629a97a3b1c36e5f1f6575/README.zh.md#L490-L528)。优先选该机器人实际获准的传输。回调路线可参考 [BotGo 验签处理](https://github.com/tencent-connect/botgo/blob/fe31c0dfe469001e0f783d2f07e7de7bd08b403f/interaction/webhook/webhook.go#L45-L68)。
- **验收**　单独建官方入口，先限 [C2C_MESSAGE_CREATE](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/c2c_message_create.html)。用应用、场景、对端 OpenID 和原消息 ID 去重，拒绝跨应用复用。OpenID 不能强转成 OneBot 数字账号。首次只计数，重复到达仍为一条。群另行授权且只收[明确提及](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/group_at_message_create.html)，[全量群事件](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/overview.html)不在本次范围内。平台[更新过群回复时限和次数](https://bot.q.qq.com/wiki/develop/api-v2/changelog.html)，发送须另验。

## 微信

[腾讯微信插件说明](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/README.zh_CN.md)说明扫码、凭据保存和多账号隔离。[渠道声明](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/src/channel.ts#L236-L252)只列出单聊。[长轮询](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/src/monitor/monitor.ts#L209-L286)会推进游标，[收件日志](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/src/storage/inbound-journal.ts#L90-L119)会在提交游标前保存原消息。完整插件还会进入回复流程。

1. 先在合成数据上按渠道、机器人账号、对端隔离会话，按[消息字段](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/src/api/types.ts#L193-L210)检查消息号和原始时间。相同对端跨账号不合并，重复消息只计一次，缺身份、旧消息和解绑后的事件拒收。
2. 真实试验须先确认宿主接入资格、凭据与原文留存范围。只允许一个消费者，确认能在媒体下载、输入状态、模型和发送前截停，再用独立测试绑定收一条新文字。无法隔离就停在模拟阶段。

未核实 Agent Soul 可直接使用腾讯后端。旧版 WeChatAgent 入口和社区个人号桥都不能证明这一点。不接管普通微信好友、群、朋友圈或历史，也不沿用旧桥的主人映射。

## B站

[开放平台](https://openhome.bilibili.com/doc/)需要开发者认证和应用。[查询单一视频稿件](https://openhome.bilibili.com/doc/4/d9554788-dcef-f139-6217-b487d41c3826)要求申请 `ARC_BASE`、作者或联合投稿人授权及 2.0 请求签名。获准后按一个 `resource_id` 查询，先确认目标相符及确已公开。授权可见的非公开稿件、授权撤回或状态不明都不生成公开候选。

[Fish Soul 的三个列表方法](https://github.com/Britneycode/dsh-fish-soul/blob/f3523c6376d6031bb800550ff611d4cc48e973a8/lib/channels/bilibili.js#L484-L530)给出 `bvid`、`title` 和来源。本项目只解析已有的 `bili.recommend`、`bili.popular`、`bili.search`，目标 BV 号必须唯一，行内来源须匹配。官方单稿需另建来源，不能标成热门。未核实开放平台向本项目提供全站推荐、热门、搜索或私信读取，不启动[私信轮询](https://github.com/Britneycode/dsh-fish-soul/blob/f3523c6376d6031bb800550ff611d4cc48e973a8/lib/channels/bilibili.js#L975)。

## 抖音

- **公开搜索**　按[内测入口](https://developer.open-douyin.com/product/search)申请，确认用途和设备标识来源符合要求。[视频搜索接口](https://developer.open-douyin.com/docs/resource/zh-CN/dop/develop/openapi/douyin-search-capability/aweme-dy-video-search/)要求 `aweme.dy.video_search`、应用 `client_token`、`device_id`、关键词和条数，`open_id` 可选。首次只取一页，核对业务成功码、字符串 `item_id` 和 `link` 所指作品。按[上线规范](https://developer.open-douyin.com/docs/resource/zh-CN/dop/ability/search-management/item-search)在获批应用内展示来源、回跳并提供投诉入口。规范限制存储、缓存及向外部提供平台资源。此路径不入见闻库、不送外部模型、不跨应用分享。
- **作者列表**　[自主挂载场景](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/server/reach-marketing/mount/self_mount/get-user-video-list)要求企业开发者、小程序能力和作者授权。示例没有标题。[移动和网站应用公告](https://developer.open-douyin.com/forum/bulletin/post/6736c38048f043667b75f70a)还说明部分旧接口自 2024-12-13 起移除审核或状态字段。不可据字段缺失推断公开。
- **已有页面状态**　只核对获准提供的 [`douyin_status` 结果](https://github.com/LockyBee/dsh-douyin-agent/blob/9c49833078f4b4d18b9211ef86d024e7f2e15739/dsh-plugin.mjs#L131-L143)。登录、验证、私信遮挡、直播、多候选或作品冲突均丢弃。上游 [`state()`](https://github.com/LockyBee/dsh-douyin-agent/blob/9c49833078f4b4d18b9211ef86d024e7f2e15739/core.mjs#L760-L766)默认会记视频，关闭记录仍可能做播放计量。不要为预览启动浏览器或模拟页面状态。

## 贴吧

[官方合作页](https://tieba.baidu.com/tb/zt/tiebaapi/index.html)列出单吧内容、精华帖和申请渠道，页脚为 2014 年。未核实目前是否接受申请、接口地址、鉴权和额度。先确认合作范围，获准后只验指定吧的一页标题和帖子号。没有批准时保留离线入口。

社区 [`tieba_list`](https://github.com/Nekomeow114/dsh-tieba-dive/blob/06e1657eb5262d3d2337466debf0a7ca1c165fbf/mcp-server.mjs#L35-L39)声明 `pages`、`onlyFresh`，该提交实际固定查询第一页。[列表方法](https://github.com/Nekomeow114/dsh-tieba-dive/blob/06e1657eb5262d3d2337466debf0a7ca1c165fbf/lib/tieba.js#L274-L279)可能缓存吧号，[网络层](https://github.com/Nekomeow114/dsh-tieba-dive/blob/06e1657eb5262d3d2337466debf0a7ca1c165fbf/lib/tieba.js#L124-L142)会使用本地 Cookie 文件。离线只取已提供的 `threads` 或 MCP 单段文本，拒绝重复编号、错误结果、楼层和私信。不接签到、关注、发帖或回帖。

## 离线验收和来源

在仓库根目录运行 `node --no-warnings scripts/observations_test.mjs`。另有 `node --no-warnings scripts/onebot_ws_test.mjs` 用模拟回环服务，测试环境需提供 `ws`。这两项不验证真实账号或应用资质。

三个内容平台的[现有输入约定](PLATFORM_ADAPTERS.md)要求独立授权和复核。观察不得超过 18 小时，来源、会话、目标、时间或标题变化须重新复核。只返回 `reviewOnly` 候选。不能把网页、工具返回值或登录态当作授权，不能把标题当成看过视频的证据。在线开发另测凭据失效、撤权、限流、断网和零外发，不自动换号或切换来源。

以下为查阅快照。版本取自各提交的包清单，署名按许可文件或仓库维护者列出。未复制或分发上游实现，软件许可不授予平台数据权限。

| 项目与版本 | 署名与许可 | 核对要点 |
| --- | --- | --- |
| [OpenClaw QQBot 2.0.5](https://github.com/tencent-connect/openclaw-qqbot/blob/1bf6ba0e9b9c399c20629a97a3b1c36e5f1f6575/package.json) | sliverp、Tencent Connect，[MIT](https://github.com/tencent-connect/openclaw-qqbot/blob/1bf6ba0e9b9c399c20629a97a3b1c36e5f1f6575/LICENSE) | [传输与会话存储](https://github.com/tencent-connect/openclaw-qqbot/blob/1bf6ba0e9b9c399c20629a97a3b1c36e5f1f6575/src/gateway/qqbot-gateway.ts#L106-L117) |
| [BotGo fe31c0d](https://github.com/tencent-connect/botgo/blob/fe31c0dfe469001e0f783d2f07e7de7bd08b403f/examples/receive-and-send/main.go#L54-L66) | tencent-connect，[Apache-2.0](https://github.com/tencent-connect/botgo/blob/fe31c0dfe469001e0f783d2f07e7de7bd08b403f/LICENSE) | 回调示例。另参考 botuniverse 的 [OneBot 11 标准 d4456ee](https://github.com/botuniverse/onebot-11/blob/d4456ee706f9ada9c2dfde56a2bcfc69752600e4/communication/ws.md)，该标准仓库根目录未见独立许可文件 |
| [OpenClaw Weixin 3.0.0-beta-1](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/package.json) | Tencent，[MIT](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/LICENSE) | 预发布版，未验证宿主兼容性 |
| [Fish Soul 0.20.9](https://github.com/Britneycode/dsh-fish-soul/blob/f3523c6376d6031bb800550ff611d4cc48e973a8/package.json) | Britneycode 维护，包声明 MIT，[根目录](https://github.com/Britneycode/dsh-fish-soul/tree/f3523c6376d6031bb800550ff611d4cc48e973a8)未见独立许可文件 | 旧文所述 0.19.18 不能代表当前[身份和会话映射](https://github.com/Britneycode/dsh-fish-soul/blob/f3523c6376d6031bb800550ff611d4cc48e973a8/lib/gateway.js#L484-L490) |
| [Aurabot 2.0.0-canvas.6](https://github.com/aureth-labs/dsh-aurabot/blob/1132f124fd7bc6a1b0ba889336db3e6a9cf39ca6/package.json) | aureth-labs / Aurabot contributors，[MIT](https://github.com/aureth-labs/dsh-aurabot/blob/1132f124fd7bc6a1b0ba889336db3e6a9cf39ca6/LICENSE) | 旧仓库名已重定向，[OneBot 客户端](https://github.com/aureth-labs/dsh-aurabot/blob/1132f124fd7bc6a1b0ba889336db3e6a9cf39ca6/packages/adapters/qq/onebot-v11/src/client.ts#L235-L244)已迁至独立包 |
| [dsh-douyin-agent 1.4.7](https://github.com/LockyBee/dsh-douyin-agent/blob/9c49833078f4b4d18b9211ef86d024e7f2e15739/package.json) | LockyBee 和贡献者，[MIT](https://github.com/LockyBee/dsh-douyin-agent/blob/9c49833078f4b4d18b9211ef86d024e7f2e15739/LICENSE) | 包名为 `dsh-douyin-browser-local`。与旧文的 1.5.0 不同，两者发布关系未核实 |
| [dsh-tieba-dive 1.36.1](https://github.com/Nekomeow114/dsh-tieba-dive/blob/06e1657eb5262d3d2337466debf0a7ca1c165fbf/package.json) | Nekomeow114，许可署名 dsh-tieba-scroll contributors，[MIT](https://github.com/Nekomeow114/dsh-tieba-dive/blob/06e1657eb5262d3d2337466debf0a7ca1c165fbf/LICENSE) | 与旧文 1.34.0 分开核对 |
