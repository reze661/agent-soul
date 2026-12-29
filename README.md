# Agent Soul

**给 AI 助手一份能带走、能追溯的长期记忆。**

Agent Soul 把原话、约定和人物印象留在本地 SQLite 中。你可以从一条记忆回到它的来源，查看还有哪些记录来自同一条消息，再决定该核对什么。它能作为独立服务运行，也能通过 MCP 或 DeepSeek Harness 接入已有助手。

[174–199 开发进展与恢复限制](docs/STATUS_199.md) · [离线体验](#离线体验) · [本地运行](#本地运行) · [DSH 运行插件](docs/DSH_RUNTIME.md) · [只读检索与问题复核](docs/RESUME_174.md) · [视频与私人收藏](docs/RESUME_175.md) · [小鱼留下了什么](docs/RESUME_176.md) · [本次更新](CHANGELOG.md) · [MIT 许可](LICENSE)

![肥鱼的一天，桌面首页、六组导航和晚霞手账。画面来自离线演示。](docs/images/companion-home.png)

## 离线体验

准备 Git 和 **Node.js 22.13 或以上版本**，推荐 Node.js 24。生成预览无需安装 npm 依赖、初始化数据库或填写 API 密钥。

```sh
git clone https://github.com/reze661/agent-soul.git
cd agent-soul
node scripts/preview_dsh.mjs agent-soul.html --workspace
```

用浏览器打开仓库目录下的 `agent-soul.html`。页面使用虚构数据，禁止外部网络请求。脚本不会覆盖已有文件，再次生成时请换一个文件名。

从“今天的足迹”点开白鹭那一条，可以直接找到原话。选“查看动态”回到前一天，再点日记，就能看到窗台上的薄荷。演示把 12 月 25 日设为今天，真实插件使用本机核验过的 UTC+8 日期。

试着按 **Ctrl K** 搜索“薄荷”。你会看到一篇日记和三段原话。打开“窗边的薄荷今天长出了四片新叶”旁的“预览影响”，就能看到另一条同源记忆和可能一起失效的约定。切换到“纠正预览”，点“起草纠正”，试着把“四片”改为“五片”。逐项勾选后点“复核来源”。草稿只留在当前窗口，关闭后清空，原话仍是“四片”。

在 **日常 → 学到的说法 → 查看只读示例** 里，可以看到待复核、已采纳和已撤销的说法。演示不会索要密钥。运行插件的[逐条审核](docs/EXPRESSION.md#学到的说法审核)需要另行授权，采纳后暂不影响聊天。

<details>
<summary>查看影响预览和手机菜单</summary>

<p>
  <img src="docs/images/impact-preview.png" width="74%" alt="只读预览显示两条同源记忆、四个原话片段和关联约定">
  <img src="docs/images/mobile-menu.png" width="24%" alt="手机左上角展开的六组导航">
</p>

</details>

另有一件独立的[纸船比较作品](docs/RESUME_176.md)。在仓库根目录运行 `npm run demo:piece -- piece-demo`，用浏览器打开新目录里的《小鱼留下了什么.html》。它会保留失败的逐项对照，重算平均数，并把是否讲给别人听留成单独决定。

另有一段独立的[八秒钟短片](docs/RESUME_175.md)。在仓库根目录运行 `npm run demo:video -- video-demo`，用浏览器打开新目录里的《小鱼看见了什么.html》。看看杯子倒下前后，画面、声音、字幕、弹幕和评论分别能告诉你什么。演示只用原创材料，重放已记录的模型判断，无需登录视频平台。

还可以在[隔离工作台](docs/RESUME_178.md)换两组用时，看看平均数和中位数会不会选出不同的船。演示命令为 `npm run demo:studio -- ../studio-demo`，请用一个尚不存在的目录。另见[选定窗口的共享范围](docs/RESUME_177.md)和[求助前后的核验](docs/RESUME_179.md)。

[试装和回退](docs/RESUME_180.md)使用内置合成声明。运行 `npm run demo:extension -- extension-demo` 可生成一次试装记录。工作台、求助、窗口和试装实验都不会自动接入日常插件。

## 选择接入方式

| 想做什么 | 使用入口 | 如何开始 |
| --- | --- | --- |
| 在浏览器管理本地记忆、人格和语料 | 独立控制台与 CLI · `1.1.0` | [本地运行](#本地运行) |
| 为已有的智能体提供记忆工具 | MCP · 标准输入输出 | [宿主配置与工具清单](docs/QUICKSTART.md) |
| 在 DSH 设置里使用已启动的独立服务 | 通用适配器 · `packages/adapter-dsh` | [通用适配器](docs/QUICKSTART.md) |
| 在 DSH 侧栏使用上图的首页，管理 QQ、记忆与主动联系 | 运行插件 · `dsh-agent-soul@1.2.0-dev.168` | [构建、预览与交接](docs/DSH_RUNTIME.md) |

**运行插件目前是开发版。** 主界面和模块管理已经过隔离宿主验证。实际 QQ 消息桥、模型服务、语音与视觉服务需要在目标环境单独核对。请用完整构建包加载插件，单独复制 `packages/dsh-plugin` 会缺少共享模块。

## 本地运行

从仓库根目录执行以下命令。默认配置使用本机回环地址，首次初始化会创建本地配置、数据库和合成语料。

```sh
npm run init
npm start
npm run status
```

打开 [本地控制台](http://127.0.0.1:8780)。没配模型密钥也可以测试检索。在“语料与梗库”里输入“下雨忘带伞站地铁口好纠结”，看看示例风格语料如何命中。默认关闭 OneBot 时，状态中的 `onebot.ok` 可以为 `false`。试用结束后运行 `npm stop`。

## 记忆与对话

| 能力 | 工作方式 |
| --- | --- |
| [记忆与来源](docs/NOTEBOOK.md) | 核对主人身份、有效交接和证据，按日期查看获准的旧日记与主人印象。搜索仅处理当前解锁的可见记录。 |
| [记忆写入与反思](docs/OWNER_WRITER.md) | 根据已确认的私聊回执整理事实和约定，处理撤回并避免重复写入。 |
| [主动联系](docs/INITIATIVE.md) | 结合安静时段、近期对话、约定和发送结果决定是否接着聊。 |
| [角色成长](docs/PERSONA.md)与[表达](docs/EXPRESSION.md) | 分开维护公开角色、私人关系、待核对的成长候选、表情和语音。 |
| [QQ 接入](docs/ONEBOT.md)与[群聊边界](docs/GROUP_SOCIAL.md) | 提供 OneBot HTTP 和正向 WebSocket 两种入口。群聊前文、印象、允许分享与主动转述分别授权。 |

首页有记忆、角色、日常、平台、模型、系统六组导航，共 29 个子页。部分页面只提供状态和接入说明。[纠正、日程复核、整条来源遗忘与群分享逐人复核](docs/NOTEBOOK.md)分别授权，写入默认关闭。原话纠正后，同源约定会暂停跟进，直到逐条核对。日程支持沿用、暂停、取消和符合条件的改期。周记、自建日历、准点提醒以及其他平台实际登录与浏览仍待接入。[群分享](docs/GROUP_SOCIAL.md)保留旧版声明。启用逐人复核后，每位贡献者都需同意同一份定稿，管理员无法代为同意。详见[页面能力对照](docs/PROJECT_REVIEW.md)和[平台接入范围](docs/PLATFORM_ADAPTERS.md)。

## 部署与验证

- 先用隔离目录和虚构账号验证。切换已运行的账号前，按[迁移与回退指南](docs/OWNER_MIGRATION.md)核对备份、回执和唯一写入方，避免两个进程同时收发消息。
- 私有配置、凭据、聊天记录、审核清单及本地数据库请留在仓库外或受保护的忽略目录中。运行插件默认关闭私人查看，解锁后有 90 秒查看期限。
- 运行 `npm run check` 执行隐私检查和隔离测试，构建及验包需要系统 `tar`。另用 `node --no-warnings scripts/onebot_ws_test.mjs` 检查 WebSocket。浏览器与宿主复测需要额外测试环境，见 [168 验收步骤](docs/RESUME_168.md)。

[架构与协议](docs/ARCHITECTURE.md) · [维护手册](docs/HANDOFF.md) · [可选外部桥接](docs/FISH_SOUL_BRIDGE.md) · [第三方许可与致谢](THIRD_PARTY_NOTICES.md)

感谢 [Fish Soul](https://github.com/Britneycode/dsh-fish-soul) 等开源项目在记忆检索、宿主接入与界面组织上的启发。项目采用 [MIT 许可证](LICENSE)。
