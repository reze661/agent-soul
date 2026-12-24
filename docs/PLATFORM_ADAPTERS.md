# 软件接入与公开见闻

这里区分三件事。项目里有接入代码，宿主已装相关插件，以及当前账号已经可以收发消息。源码盘点只能确认前两项。本文未连接平台、检查登录态、读取真实对话或修改现有回调。

## 五个平台

| 平台 | 可复用的代码 | Agent Soul 的范围和缺口 |
| --- | --- | --- |
| QQ | [Fish Soul](https://github.com/Britneycode/dsh-fish-soul) 的 `lib/channels/snowluma.js` 使用正向 WebSocket。另有 [Aurabot](https://github.com/aureth-labs/dsh-aurabot-qq) 的 `src/onebot/client.js` 和 `outbox.js`。 | 152 的 DSH 插件已有 [OneBot HTTP 和正向 WebSocket](ONEBOT.md)，回环验证覆盖绑定私聊、群明确提及、断线与回执。真实桥的认证、时间戳和旧发送方交接仍待核对。[同群前文、本人兴趣和审核转述](GROUP_SOCIAL.md)已用模拟身份验证，默认关闭。 |
| 微信 | 本机旧版 Fish Soul 在 `lib/index.js` 的 `POST /ingest` 接 WeChatAgent，`lib/gateway.js` 有 `ingestWechat` 和 `sendWechat`。本机另有 `dsh-social-bridge-plugin/native-context.mjs` 的会话桥。 | 未接入。桥接器不等于微信客户端。已安装版的 `personKeyOf` 和 `ingestWechat` 会把部分微信私聊映射至主人身份，但 `sessionOwnerChat` 原样返回会话。迁移时分别核对身份、会话、记忆范围和回复去向。未确认本机会话桥的再分发许可，不随包复制。 |
| 抖音 | [dsh-douyin-agent](https://github.com/LockyBee/dsh-douyin-agent) 1.5.0 的 `dsh-plugin.mjs` 注册工具，`core.mjs` 生成页面状态。旧版 Fish Soul 还有独立的 `lib/channels/douyin.js`。 | 可离线核对已有 `douyin_status` 的公开视频元数据。没有启动浏览器、浏览、私信、评论、转发或同步记录。 |
| 贴吧 | [dsh-tieba-dive](https://github.com/Nekomeow114/dsh-tieba-dive) 1.34.0 的 `mcp-server.mjs` 提供只读工具，`lib/tieba.js` 的 `parseList` 按帖子返回标题和编号。 | 可离线核对已有 `tieba_list` 的单条公开帖子。没有连接 MCP 服务、读取楼层、签到、发帖或回帖。 |
| B站 | 本机 Fish Soul 0.19.18 的 `lib/channels/bilibili.js` 分开实现 `BiliClient` 推荐、热门、搜索和 `BiliChannel` 私信轮询。 | 可离线核对推荐、热门或搜索中已有的单条公开视频结果。未接入登录、推荐请求、关注动态、私信或互动操作。 |

## 只读候选适配器

`packages/channels/adapters/observations.mjs` 只处理调用者传来的普通 JSON 数据。它不运行第三方插件、不读写文件、不请求模型、不联网、不把内容写进私聊记忆，也不向定时器或消息入口投递。没有实时订阅。第三方工具本身可能有副作用，例如独立抖音插件的 `state()` 默认可能记录观看状态，不能把调用第三方工具等同于离线核对。

| event.source | event.payload | grant.url 的规范格式 |
| --- | --- | --- |
| `tieba_list` | 已解码的 `{ threads: [{ id, title, reply }] }`，或 MCP 的单段文本结果 `{ content: [{ type: "text", text }] }` | `https://tieba.baidu.com/p/帖子编号` |
| `douyin_status` | DSH 的 `{ tool: "douyin_status", result: { pageKind, video, videoSelection, ... } }`，要求作品身份唯一，无登录、验证、私信遮挡或直播 | `https://www.douyin.com/video/作品编号` |
| `bili.recommend`、`bili.popular`、`bili.search` | `BiliClient` 返回的 `[{ bvid, title, source, ... }]`，行内来源要对应方法 | `https://www.bilibili.com/video/BV编号` |

先由可信宿主确认来源、公开范围、会话与只读授权，再解析单个目标。工具返回值、网页和聊天消息不能代替授权。宿主负责验证对外部内容的访问资格、复核者身份与摘要是否真实，撤销后应立即停止提供授权。指纹用于识别复核期间的目标、时间或标题变化，无法证明登录身份或内容真实性。

以下示例只用虚构数据。真实宿主需从独立的复核流程获取 `review`，不可给所有候选自动批准。

```js
import { observationFingerprint, reviewObservation } from './packages/channels/adapters/observations.mjs'

const now = Date.now()
const event = {
  source: 'tieba_list', audience: 'public', session: 'demo', observedAt: now - 1000,
  payload: { threads: [{ id: '42', title: '小猫钻进纸箱，尾巴露在外面', reply: '7' }] }
}
const grant = {
  enabled: true, publicRead: true, source: 'tieba_list', session: 'demo',
  since: now - 60000, until: now + 60000, url: 'https://tieba.baidu.com/p/42'
}
const fingerprint = observationFingerprint(event, grant, now)
const review = {
  approved: true, reviewedAt: now, fingerprint, topic: 'cat',
  detail: '小猫藏进纸箱却漏了一条尾巴', reaction: '尾巴露馅啦'
}
const candidate = reviewObservation(event, { ...grant, review }, now)
```

时间为毫秒。授权须覆盖观察和复核时刻，观察距今至多 18 小时。两步遇到格式错误、条目重复、页面身份冲突、来源错配、超期或权限不足均返回 `null`。摘要与感受另经 `safePublicText`、`parseNote` 筛选。只返回冻结的候选对象，字段为 `platform, source, topic, detail, reaction, at, key, reviewOnly`。不会附带原始页面、作者、会话、网址、附件和复核指纹。去重键与现有见闻解析器一致。候选不带主动分享标记，不能直接写入[主动联系便签](INITIATIVE.md)。

## 迁移顺序与复验

1. 对照[138 至 152 移植核对](MIGRATION_138_152.md)，优先确认 QQ 的实际传输方式、单一发送方和群限频。对照旧系统 `lib/group-route123.mjs` 的 `plan138`、`remember138`、`reviewed138` 与 `ownerStory138`，分别验证本人授权、群与成员分享许可、撤回、遗忘和时效。不能把群聊全文并入私聊。
2. 用合成样例跑三个公开来源，核对授权、可见范围和复核结果。未来再由宿主提供受限读取接口，先做只读预览。浏览、记录、主动分享分别授权。
3. 微信与其他私信通道单独验证账号绑定、会话隔离、重复消息、回执和回退。旧平台插件如自带自动回复或定时动作，需要避免两个实例同时发信。

在源码根目录运行 `node --no-warnings scripts/observations_test.mjs`。覆盖三平台六种输入、源地址错配、权限与复核时间、身份冲突、私信页面、指纹变更、去重及输出最小化。离线通过不代表真实账号已接通。