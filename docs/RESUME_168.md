# 168 · 在完整首页审核学到的说法

开发包 `dsh-agent-soul@1.2.0-dev.168` 延续状态协议 161。入口在“日常 → 学到的说法”。离线首页用虚构内容展示待复核、已采纳、已撤销三种状态，不读取专库，也没有提交按钮。宿主版默认关闭，启用条件见 [DSH 运行插件](DSH_RUNTIME.md#学到的说法)。

## 从原话到一条人工决定

1. 反思只留下有私聊回执的主人原话片段。查询先核对当前账号、专库交接、有效写入租约、同批次的输入与回执、唯一来源和撤回标记，再按更新时间最多返回 200 条。没有可靠证据的旧记录会隐藏。
2. 本机查看密钥解锁列表。浏览器收到的是本次运行内的不透明引用、原话片段、可选说明、状态、计数和时间，不包含账号、会话号、原始消息编号、数据库编号或内部证据摘要。
3. 用户核对单条原话与决定，手动复核取得 120 秒单次票据。它绑定本次运行版本、来源、操作和可见内容。新复核替换旧票，普通读取和轮询不会换票或续期。
4. 最终勾选并提供独立维护密钥后，宿主在专库写入事务中重新检查证据和摘要，同时写入状态与审核记录。审核保留当前正常对话上下文。来源被撤回或整条遗忘时关联表达和审核记录一起清除。
5. 浏览器解锁最多 90 秒，期间每 5 秒核对列表。取消或取消勾选丢弃本次复核，关闭、隐藏、超时、权限丢失或异常会清空查看内容和密钥。提交结果不确定时需重新查看，不会自动重试。

采纳暂不改变实际回复，不增加命中，也不触发群聊、模型或投递。当前版本未验证真实账号、生产数据迁移或旧备份回退后的实际运行。

## DSH 本机接口

两个接口都使用需要宿主授权的同源回环 POST，要求 JSON、`x-agent-soul: panel` 和当前 `revision`。消息体上限为 2048 字节，拒绝重复或额外字段。响应禁止缓存。页面不调用独立的 core-memoryd 维护接口。

| 操作 | 路径 | 请求字段 |
| --- | --- | --- |
| 列表 | `/api/agent-soul-runtime/expressions` | `key, revision, status` |
| 手动复核 | `/api/agent-soul-runtime/expressions` | `key, revision, ref, action` |
| 单次提交 | `/api/agent-soul-runtime/expressions/apply` | `key, revision, ref, action, digest, ticket, correctionKey, confirmed` |

`status` 可选 `all`、`candidate`、`active`、`rejected`、`retired`。候选可以 `approve` 或 `reject`，已采纳条目可以 `retire`。提交要求 `confirmed` 为布尔值 true。

## 验收步骤

在隔离目录中使用虚构数据。脚本沿用 Node.js 内置 SQLite，构建需要系统 tar。浏览器及 WebSocket 测试依赖见 [DSH 运行插件](DSH_RUNTIME.md#可选的宿主组件联调)，另需将 ws 放在测试进程的模块搜索路径。

```sh
npm run check
node --no-warnings scripts/build_dsh.mjs <仓库外的新构建目录>
node --no-warnings scripts/plugin_test.mjs <构建目录>/dsh-agent-soul-1.2.0-dev.168.tgz
node --no-warnings scripts/expression_panel_test.mjs <构建目录>/package
node --no-warnings scripts/onebot_ws_test.mjs <构建目录>/package
node scripts/preview_dsh.mjs <新文件.html> --workspace
node scripts/workspace_ui_test.cjs <新文件.html> <Chromium绝对路径> <截图目录>
node --no-warnings scripts/dsh_host_test.cjs <构建目录>/package <隔离宿主测试目录> <Chromium绝对路径>
```

- [专库测试](../scripts/expression_review_runtime_test.mjs)覆盖旧库补表、证明缺失、审核回滚、会话保留和撤回。
- [接口测试](../scripts/expression_panel_test.mjs)覆盖开关、密钥隔离、严格字段、时钟回拨、急停、复核后变化、重复和并发提交，以及模拟 OneBot 撤回。
- [宿主浏览器测试](../scripts/expression_browser.cjs)由宿主脚本运行，核对解锁、取消、复核、权限变化、锁定、错误密钥、三条状态转换与重载。离线测试另验五档宽度和 29 个子页。

## 参考与取舍

对照 [Fish Soul](https://github.com/Britneycode/dsh-fish-soul) 的说法管理入口和[原版页面盘点](FEATURE_COVERAGE.md)，保留“日常”下的独立入口。参考 [MaiBot 审核记录](https://github.com/Mai-with-u/MaiBot/blob/main/src/learners/expression_review_store.py) 把审核操作和来源关联起来，复用 [167 的状态机](RESUME_167.md)，不额外写出含有原话的日志文件。对照 [W3C 模态对话框示例](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/dialog/) 安排解锁输入框、列表标题、确认控件的焦点和 Esc 关闭。没有复制第三方代码或增加运行依赖。
