# Agent Soul 的 DSH 运行插件

开发包 `dsh-agent-soul` 把 QQ 入口、模型请求、私聊记忆、角色、表达和主动联系放进同一个宿主生命周期。它采用 [Cordis](https://github.com/cordiverse/cordis) 的插件模式，使用宿主的 `webServer`、`ctx.effect` 和 `settings.section`。独立 CLI、通用工具插件 `packages/adapter-dsh` 与本插件各有入口。请避免给同一个账号重复配置发送方。

## 构建和验收

从源码根目录运行，使用带内置 SQLite 的 Node.js 22.13 或更高版本和系统 tar。将命令中的目标换成仓库外尚不存在的绝对目录，父目录要已存在。

```sh
npm run build:dsh -- <新目录>
node --no-warnings scripts/plugin_test.mjs <新目录>/dsh-agent-soul-1.2.0-dev.158.tgz
```

构建器按文件清单导出 `package/` 和压缩包，在旁边生成 `SHA256SUMS` 与逐文件摘要 `contents.json`。宿主应加载完整的构建包。源码里的 `packages/dsh-plugin` 依赖同级模块，单独复制会缺文件。测试会解压本地构建包，使用模拟宿主、本机回环服务、虚构账号和临时 SQLite 库，不需要真实 QQ 或模型凭证。只把可信的本地构建产物传给测试脚本。

## 首次预览

1. 复制包内 `dsh.runtime.example.json` 到包外。配置文件和 `dataDir` 应使用本机绝对路径。预先建立独立数据目录，避开现有数据库、仓库和云同步目录。
2. 设置 `dshRuntime.enabled` 和 `channels.onebot.enabled` 为 true。以下通道参数均在 `channels.onebot` 内。用两个不同的十进制字符串填写 `selfId` 和 `ownerId`。`allowedPrivateUsers` 只填该 ownerId。自行指定非空 `sessionId` 和 `revision`。更换会话时更新这两项。角色和持有者的内部标识由 `persona.characterId` 和 `persona.ownerId` 绑定，换标识会选择另一份库。
3. 从受信的宿主进程注入 `ONEBOT_ADAPTER_TOKEN`，使用至少 16 个字符的随机令牌。通过环境变量 `AGENT_SOUL_DSH_CONFIG` 或注入参数 `configPath` 指向私有配置。未给路径时插件保持关闭。配置变更在卸载并重新加载后生效。
4. 保留 `deliveryEnabled=false`、`readOwnerStore=false`、空群列表及其他默认开关。此时可以在设置页核对模块，使用带令牌的模拟事件验证 `POST /onebot/event`。入口只监听 127.0.0.1，端口由 `ports.onebot` 指定。预览会创建本地运行锁和预算配置，不向模型或 QQ 发请求。不要把生产回调切到预览端口。

### 151 的可选正向 WebSocket

默认使用 HTTP。若使用正向 WebSocket，在隔离配置把 `channels.onebot.transport` 设为 `ws`，通过 `ONEBOT_WS_URL` 指向本机模拟服务的根路径。令牌从 `ONEBOT_ADAPTER_TOKEN` 读取，收发共用连接。此时无需 `ONEBOT_SEND_URL`，也不会启动 HTTP 上报监听。预览仍会向配置的服务查询登录号与在线状态。配置和测试细节见 [OneBot 说明](ONEBOT.md)。

## 交接顺序

- 先核对私聊身份、角色、独立备份和回退办法，再按 [迁移说明](OWNER_MIGRATION.md) 操作。插件不会自行搜索原库、停止旧进程或导入历史。迁移库必须已激活且 `handoffId` 一致。只读接入也核验账号绑定与交接状态。未迁移的新库保留空交接编号。
- 确认旧发送方和写入器确已停用后才可设置 `legacyWriterStopped=true`。这个声明由运维人员核实。只允许一个真实回调目标。设置 `llm.baseURL`、`llm.model`，从宿主注入 `LLM_API_KEY`，HTTP 投递另需 `ONEBOT_SEND_URL`。模型使用 HTTPS 或本机回环，发送服务仅限回环。真实投递需要显式设置 `deliveryEnabled=true`。
- [私聊记忆](OWNER_CONTEXT.md) 默认关闭。只读接入要求 `readOwnerStore=true` 且账号专库已存在。[自动反思](OWNER_WRITER.md) 另需 `ownerWriter="agent-soul"` 和 `allowReflection=true`，仅在允许真实投递时启用。写入权失效会停止投递。不要与另一个写入器共用该目录。
- [关系卡](PERSONA.md) 通过 `ownerProfilePath` 指定。[表达](EXPRESSION.md) 由 `expression.enabled`、`packDir` 和 `voice` 控制。资源需在本机另行绑定。语音依赖宿主注入可用的 `voiceService`，缺少时退回文字。包内不提供私人内容或语音引擎。
- [主人私聊引用、图片理解、语音转写](ONEBOT.md) 通过 `inbound.quotes`、`inbound.images`、`inbound.records` 分别设置，三项默认关闭。QQ 消息入口详情只读显示开关和宿主服务配置。识图和转写须由宿主注入获准使用的识别服务，无法从旧插件的私有配置直接恢复。
- [主动联系](INITIATIVE.md) 默认 off。shadow 只观察主动联系机会，deliver 才允许主动发出。普通回复与主动消息均受预算和急停约束，主动消息另受冷却限制。迁入的旧约定默认只供查询，`initiative.reviewedPlans` 默认关闭，须在本机逐条复核后才有机会参与事后回访。
- [群聊](ONEBOT.md) 默认关闭。只有明确授权的群可以加入 `allowedGroups`，并须同时确认 `participantsInformed` 和 `allowModelProcessing`。群聊使用公开提示，无法调用私聊关系卡和私聊记忆。
- 152 的[群聊前文、兴趣与转述](GROUP_SOCIAL.md)默认关闭。`socialPolicyPath` 为空时不授予任何额外能力。临时暂停群聊也会阻止转述。

## 暂停与故障

侧栏和设置页共用同一块管理面板。通过 `GET /api/agent-soul-runtime/status` 读取绑定情况，页面不回显消息、账号、密钥或本地路径。模块已接入表示插件侧的绑定情况，外部服务是否可达需要单独验证。内置模型代理只在本机随机端口提供插件所需的有限接口。

启用投递后，绑定账号私聊发送“急停”会在数据目录留下 STOP 标记。重载不会清除该标记。查明原因后由本机维护者处理。卸载会取消等待中的生成、清理定时器、关闭监听并释放锁。已经提交给外部服务的内容无法通过卸载撤回。出现端口冲突或重复启动时先核对旧实例，避免强行释放占用。回退前先停止新入口，核对记忆差异，再按迁移说明恢复旧入口。

## 管理面板

158 的主面板与设置页沿用两张内置背景。请用构建脚本生成安装包，构建时将选择器与两张 PNG 原样嵌入单个客户端文件。仅在本地浏览器记录背景编号，切换不需要管理密钥，不触发暂停或恢复操作。运行状态接口使用 157 版协议。新版面板仍能读取旧版 148 状态，旧版不显示日记入口。支持 `transport`、`social` 和可选的 `inbound` 字段。群聊详情汇总四项可选授权。154 另在限频库故障时显示“限频异常”。群频率、可选快速追问和恢复条件见 [OneBot 接入说明](ONEBOT.md)。

面板展示互动、记忆与人格、接入与保护三组模块。没有主面板插槽的宿主仍可使用设置页。需要生成独立离线演示时运行 `node scripts/preview_dsh.mjs <新文件.html>`。演示只使用内置样例，页面禁止网络请求，刷新会重置样例。

- 默认只读。在受信的本机宿主环境中单独设置 `AGENT_SOUL_PANEL_KEY` 后重载插件即可开放临时控制。使用密码管理器生成 32 至 128 位无空格可见 ASCII 随机字符，不要复用模型密钥或入口令牌。仅在可信的本机管理页输入，注意同一页面上的其他插件也必须可信。不要在宿主日志中记录请求正文。
- `POST /api/agent-soul-runtime/pause` 要求回环客户端、同源 HTTP(S) 页面、指定请求头、独立密钥、当前状态版本和单一操作。非本机页面、无密钥、权限外模块、过期页面和异常运行状态均无法调整。面板不保存密钥。本机宿主若使用自定义协议或代理转发，控制保持关闭。
- 只能临时暂停或恢复已接入的群聊回应、主动联系、表情发送和语音回复。状态在页面刷新后保留，插件重新加载后恢复本地配置。无法开启真实投递、添加群、修改记忆、接管写入权、清除急停或把仅观察升级为投递。需要长期关闭某项能力时请修改私有配置。
- 暂停群聊会作废尚未交给 QQ 的旧回复。暂停主动联系会丢弃等待中的跟进。暂停媒体保留已审核素材和纠正记录，文字可继续发送。已提交外部服务的操作无法撤回。

### 日记与人物印象

[只读接入和逐条审核](NOTEBOOK.md)说明了独立密钥、交接状态、旧资料核对、撤回边界和查看期限。这项功能默认关闭。状态页不会自动请求正文。158 通过可选的 `notebookImpact` 标志开放只读影响预览。解锁后可从日记或记忆来源查看同源记忆、摘录、约定、表达和心境的影响范围。旧日记与人物印象单列为人工核对项。面板没有执行纠正或遗忘的接口。

## 151 接入检查

展开“接入检查”即可按项查看当前状态，选择项目可跳转至相关模块。检查仅复用本地运行状态和已有预算记录，不读取聊天正文，不调用外部模型，不合成语音，也不发送测试消息。

- 本地配置显示是否已载入。HTTP 入口显示本机监听状态，WebSocket 入口须通过账号与在线核验。没有宿主授权、接口不可用或前后端版本不一致时，面板会关闭临时操作并给出提示。
- 模型配置与实际投递分开显示。预览时跳过模型凭证检查。允许投递只代表插件侧条件满足，不代表服务在线或对方已经收到。预算达到上限、急停或写入权失效时，不再显示允许投递。
- 私聊记忆区分未开启、只读、读写、交接失效与写入权失效。语音区分未启用、暂不可用和就绪，临时暂停单独展示。面板权限仅描述本地管理功能。

- 运行时新增四项。连接显示账号核验结果，模型显示最近一次上游调用结果，回执显示最近一次 OneBot 发送请求的结果，去重库显示能否持久保存短期处理记录。回执确认不代表对方已读。加载前没有历史结果，刷新页面不会主动探测模型。
- 非正常退出后，旧写入租约最多可能还剩 150 秒。等待中不会接收普通消息。若账号或目录已被其它实例占用，先查清来源，再准备重载。禁止删除锁文件抢占。旧宿主、独立 CLI 与另一台电脑的发送方仍须人工核对。

### 可选的宿主组件联调

在隔离环境运行 `node scripts/dsh_host_test.cjs <绝对路径的构建包目录> <独立测试目录> <Chromium 可执行文件>`。脚本只使用虚构账号和预览模式。将 playwright-core 放入测试环境的模块搜索路径。测试目录需要 React 18 的 UMD 文件 react.js、react-dom.js，以及 node_modules 下的 @deepseek-ai/cordis、@deepseek-ai/dsh-host-webserver、@deepseek-ai/dsh-client-ui-slots 和相应运行依赖。测试脚本不自动安装它们。这些依赖仅供联调，不包含在开发包中。

本次验证采用 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 WebServer 和 SlotCore 0.3.0-rc.1、Cordis 4.2.0、React 18.3.1。测试用本机回环 HTTP、临时身份和最小页面外壳，核对未授权请求、反复加载、插槽注册和释放、管理权限与刷新。它不覆盖实际 Electron 桌面的登录、页面协议、插件安装器和现用 QQ 回调。运行插件不会自动替换这些配置。
